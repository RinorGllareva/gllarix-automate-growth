"""Duplicate clustering (union-find), merging into one lead, and the SQLite "already sent" memory."""

from __future__ import annotations

import sqlite3
from collections import defaultdict
from datetime import datetime, timezone
from itertools import combinations
from pathlib import Path

from rapidfuzz import fuzz

from .config import PipelineCfg
from .models import Lead, Record
from .normalize import addresses_compatible, email_rank, zip_key


class _UnionFind:
    def __init__(self, n: int) -> None:
        self.parent = list(range(n))

    def find(self, i: int) -> int:
        while self.parent[i] != i:
            self.parent[i] = self.parent[self.parent[i]]
            i = self.parent[i]
        return i

    def union(self, a: int, b: int) -> None:
        ra, rb = self.find(a), self.find(b)
        if ra != rb:
            self.parent[max(ra, rb)] = min(ra, rb)


def _block(r: Record) -> str:
    """Where a fuzzy name match is allowed: same postal code, else same city, else the same searched metro."""
    z = zip_key(r.address)
    if z:
        return f"zip:{r.address.country}:{z}"
    if r.address.city:
        return f"city:{r.address.city.lower()}"
    return f"metro:{r.search_city.lower()}"


def cluster(records: list[Record], cfg: PipelineCfg) -> list[list[Record]]:
    """Group records that are the same business.

    Same phone (E.164) -> same business, except toll-free numbers and numbers found on a website (franchises and
    chains share them), which also need compatible addresses. Same own-website domain or same email -> same business only with compatible addresses,
    so franchise branches on one domain stay separate. Names match fuzzily (token_sort_ratio, never token_set)
    within the same postal code / city / metro, with compatible addresses.
    """
    uf = _UnionFind(len(records))
    compatible = lambda i, j: addresses_compatible(records[i].address, records[j].address)  # noqa: E731

    by_phone: dict[str, list[int]] = defaultdict(list)
    by_domain: dict[str, list[int]] = defaultdict(list)
    by_email: dict[str, list[int]] = defaultdict(list)
    by_block: dict[str, list[int]] = defaultdict(list)
    weak: set[tuple[int, str]] = set()  # toll-free, or found on a (possibly shared chain) website
    for i, r in enumerate(records):
        for p in r.phones:
            by_phone[p.e164].append(i)
            if p.type == "toll_free" or p.source == "website":
                weak.add((i, p.e164))
        if r.own_domain:
            by_domain[r.own_domain].append(i)
        for e in r.emails:
            by_email[e].append(i)
        if r.name_key:
            by_block[_block(r)].append(i)

    for e164, idx in by_phone.items():
        for i, j in combinations(sorted(set(idx)), 2):
            if ((i, e164) in weak or (j, e164) in weak) and not compatible(i, j):
                continue
            uf.union(i, j)
    for group in (*by_domain.values(), *by_email.values()):
        for i, j in combinations(sorted(set(group)), 2):
            if compatible(i, j):
                uf.union(i, j)
    for idx in by_block.values():
        for i, j in combinations(idx, 2):
            a, b = records[i], records[j]
            need = cfg.fuzzy_threshold if a.address.street_number and b.address.street_number else cfg.fuzzy_threshold_no_street
            if fuzz.token_sort_ratio(a.name_key, b.name_key) >= need and compatible(i, j):
                uf.union(i, j)

    groups: dict[int, list[Record]] = defaultdict(list)
    for i, r in enumerate(records):
        groups[uf.find(i)].append(r)
    return [groups[k] for k in sorted(groups)]


def _rank(order: list[str], value: str) -> int:
    return order.index(value) if value in order else len(order)


def merge(group: list[Record], cfg: PipelineCfg) -> Lead:
    """One lead from a cluster: fields from the highest-priority source first, gaps filled from the others."""
    recs = sorted(group, key=lambda r: (_rank(cfg.source_priority, r.source), r.row))
    first = lambda attr: next((getattr(r, attr) for r in recs if getattr(r, attr)), "")  # noqa: E731
    addr_src = next((r for r in recs if r.address.street), None) or next((r for r in recs if r.address.city), recs[0])

    lead = Lead(name=first("name"), name_key=first("name_key"))
    lead.category = first("category")
    a = addr_src.address
    lead.street, lead.city, lead.state, lead.postal_code = a.street, a.city, a.state, a.postal_code
    for r in recs:  # fill gaps from the others
        lead.city = lead.city or r.address.city
        lead.state = lead.state or r.address.state
        lead.postal_code = lead.postal_code or r.address.postal_code
    lead.country = a.country or next((r.address.country for r in recs if r.address.country), "") or first("country")

    best = max(recs, key=lambda r: (r.reviews or -1))
    lead.rating, lead.reviews = best.rating, best.reviews

    # Phones: priority by where they came from (Yelp last: call-tracking numbers), the rest kept as alternates.
    phones = {}
    for r in recs:
        for p in r.phones:
            if p.e164 not in phones or _rank(cfg.phone_priority, p.source) < _rank(cfg.phone_priority, phones[p.e164].source):
                phones[p.e164] = p
    ordered = sorted(phones.values(), key=lambda p: _rank(cfg.phone_priority, p.source))
    if ordered:
        top = ordered[0]
        lead.phone, lead.phone_national, lead.phone_type, lead.phone_source = top.e164, top.national, top.type, top.source
        lead.phone_alt = [p.e164 for p in ordered[1:]]

    own = next((r.website for r in recs if r.website and not r.website.is_listing), None)
    if own:
        lead.website, lead.domain = own.url, own.domain

    emails: list[str] = []
    for r in recs:
        emails.extend(e for e in r.emails if e not in emails)
    found_order = {e: i for i, e in enumerate(emails)}
    emails.sort(key=lambda e: (email_rank(e, lead.domain), found_order[e]))
    if emails:
        lead.email, lead.email_alt = emails[0], emails[1:]
        lead.email_source = next((r.email_source for r in recs if emails[0] in r.emails and r.email_source), "")

    lead.owner_name = first("owner_name")
    lead.sources = list(dict.fromkeys(r.source for r in recs))
    lead.maps_url = next((r.source_url for r in recs if r.source == "google_maps" and r.source_url), "")
    lead.yelp_url = next((r.source_url for r in recs if r.source == "yelp" and r.source_url), "")
    lead.sponsored = any(r.sponsored for r in recs)
    lead.merged_from = len(recs)
    lead.original_names = list(dict.fromkeys(r.name for r in recs if r.name))
    lead.industry, lead.search_city = first("industry"), first("search_city")
    statuses = [r.enrich_status for r in recs if r.enrich_status]
    lead.enrich_status = "ok" if "ok" in statuses else (statuses[0] if statuses else "")
    lead.notes = list(dict.fromkeys(n for r in recs for n in r.notes))
    return lead


class SeenStore:
    """Businesses already sent to the CRM, so clicking "Get leads" twice never re-inserts one.

    Keys: every phone, every email, the own domain + postal code, the name key + postal code.
    """

    def __init__(self, path: Path) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        self.db = sqlite3.connect(path)
        self.db.execute(
            "create table if not exists seen (kind text not null, value text not null, zip text not null default '',"
            " name text, crm_id text, at text, primary key (kind, value, zip))"
        )
        self.db.commit()

    @staticmethod
    def _keys(lead: Lead) -> list[tuple[str, str, str]]:
        z = lead.postal_code.replace(" ", "").upper()[:5] if lead.country == "US" else lead.postal_code.replace(" ", "").upper()
        keys = [("phone", p, "") for p in [lead.phone, *lead.phone_alt] if p]
        keys += [("email", e, "") for e in [lead.email, *lead.email_alt] if e]
        if lead.domain:
            keys.append(("domain", lead.domain, z))
        if lead.name_key:
            keys.append(("name", lead.name_key, z))
        return keys

    def match(self, lead: Lead) -> str | None:
        """The first key this lead shares with something already sent ("phone +15125550100"), or None."""
        for kind, value, z in self._keys(lead):
            row = self.db.execute("select 1 from seen where kind = ? and value = ? and zip = ?", (kind, value, z)).fetchone()
            if row:
                return f"{kind} {value}"
        return None

    def remember(self, lead: Lead, crm_id: str = "") -> None:
        now = datetime.now(timezone.utc).isoformat(timespec="seconds")
        self.db.executemany(
            "insert or ignore into seen (kind, value, zip, name, crm_id, at) values (?, ?, ?, ?, ?, ?)",
            [(k, v, z, lead.name, crm_id, now) for k, v, z in self._keys(lead)],
        )
        self.db.commit()

    def forget(self, lead: Lead) -> int:
        """Delete a lead's keys (e.g. after it was deleted from the CRM). Returns rows removed."""
        cur = self.db.executemany("delete from seen where kind = ? and value = ? and zip = ?", self._keys(lead))
        self.db.commit()
        return cur.rowcount

    def count(self) -> int:
        """How many businesses are remembered."""
        return self.db.execute("select count(distinct coalesce(name, '') || '|' || coalesce(crm_id, '')) from seen").fetchone()[0]

    def clear(self) -> int:
        cur = self.db.execute("delete from seen")
        self.db.commit()
        return cur.rowcount

    def close(self) -> None:
        self.db.close()
