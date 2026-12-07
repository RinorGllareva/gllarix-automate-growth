"""The cleaning pipeline: map -> parse -> normalize -> dedupe -> already-sent check -> contact check."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from pathlib import Path

from .config import Settings
from .dedupe import SeenStore, cluster, merge
from .models import Lead, Record
from .normalize import (
    country_for_city,
    name_key,
    normalize_name,
    normalize_phone,
    normalize_website,
    parse_address,
    parse_count,
    parse_rating,
    split_emails,
)
from .sheet import write_workbook

CANONICAL = [
    "source", "query", "name", "category", "address", "phone", "website", "email", "email_source", "phone_site",
    "owner_name", "rating", "reviews", "source_url", "sponsored", "enrich_status", "industry", "search_city", "scraped_at",
]


def _header_key(h: str) -> str:
    return re.sub(r"[\s_\-]+", "", h.strip().lower())


# ---------------------------------------------------------------- 1. map


def map_row(row: dict[str, str], aliases: dict[str, list[str]], industry: str = "", search_city: str = "") -> dict[str, str]:
    """Rename sheet headers to canonical fields (case/space/dash-insensitive). Unknown columns are dropped."""
    lookup: dict[str, str] = {_header_key(c): c for c in CANONICAL}
    for canon, names in aliases.items():
        for n in names:
            lookup.setdefault(_header_key(n), canon)
    out: dict[str, str] = {}
    for header, value in row.items():
        canon = lookup.get(_header_key(header or ""))
        if canon and value not in (None, "") and not out.get(canon):
            out[canon] = str(value).strip()
    out.setdefault("industry", industry)
    out.setdefault("search_city", search_city)
    if not out.get("industry"):
        out["industry"] = industry
    if not out.get("search_city"):
        out["search_city"] = search_city
    return out


# ---------------------------------------------------------------- 2. parse


@dataclass
class Parsed:
    row: int
    fields: dict[str, str]
    address: object  # normalize.Address
    country: str
    rating: float | None
    reviews: int | None
    emails_raw: list[str]
    phones_raw: list[tuple[str, str]]  # (raw, source)
    sponsored: bool


def parse_row(index: int, mapped: dict[str, str], default_country: str = "US") -> Parsed:
    """Break compound cells into parts: address, rating/review numbers, email list, tagged phone list."""
    city_country = country_for_city(mapped.get("search_city"), default_country)
    address = parse_address(mapped.get("address"), city_country)
    country = address.country or city_country
    source = (mapped.get("source") or "sheet").strip().lower().replace(" ", "_")
    phones: list[tuple[str, str]] = []
    for raw in re.split(r"[;|/]|\s{2,}", mapped.get("phone", "")):
        if raw.strip():
            phones.append((raw.strip(), source))
    for raw in re.split(r"[;|]", mapped.get("phone_site", "")):
        if raw.strip():
            phones.append((raw.strip(), "website"))
    return Parsed(
        row=index,
        fields=mapped,
        address=address,
        country=country,
        rating=parse_rating(mapped.get("rating")),
        reviews=parse_count(mapped.get("reviews")),
        emails_raw=re.split(r"[,;\s|]+", mapped.get("email", "")) if mapped.get("email") else [],
        phones_raw=phones,
        sponsored=mapped.get("sponsored", "").strip().lower() in ("1", "true", "yes", "y", "sponsored", "ad"),
    )


# ---------------------------------------------------------------- 3. normalize


def normalize_row(p: Parsed) -> Record:
    """Validate and clean every field. Invalid phones are dropped but noted."""
    f = p.fields
    source = (f.get("source") or "sheet").strip().lower().replace(" ", "_")
    name = normalize_name(f.get("name"))
    rec = Record(
        row=p.row,
        source=source,
        name=name,
        name_key=name_key(name),
        address=p.address,  # type: ignore[arg-type]
        category=(f.get("category") or "").strip(),
        owner_name=(f.get("owner_name") or "").strip(),
        rating=p.rating,
        reviews=p.reviews,
        source_url=(f.get("source_url") or "").strip(),
        sponsored=p.sponsored,
        email_source=(f.get("email_source") or "").strip(),
        enrich_status=(f.get("enrich_status") or "").strip(),
        query=(f.get("query") or "").strip(),
        industry=(f.get("industry") or "").strip(),
        search_city=(f.get("search_city") or "").strip(),
        country=p.country,
    )
    for raw, src in p.phones_raw:
        ph = normalize_phone(raw, p.country or "US", src)
        if ph and all(x.e164 != ph.e164 for x in rec.phones):
            rec.phones.append(ph)
        elif not ph:
            rec.notes.append(f"invalid phone dropped: {raw}")
    rec.emails = split_emails(" ".join(p.emails_raw))
    rec.website = normalize_website(f.get("website"))
    if rec.website and rec.website.is_listing:
        rec.notes.append(f"website is a listing/social page, not the business site: {rec.website.domain}")
    return rec


# ---------------------------------------------------------------- 4. dedupe + checks


@dataclass
class PipelineResult:
    leads: list[Lead] = field(default_factory=list)  # accepted (ready) and already_sent
    duplicates: list[dict] = field(default_factory=list)
    rejected: list[dict] = field(default_factory=list)
    counts: dict = field(default_factory=dict)

    @property
    def ready(self) -> list[Lead]:
        return [lead for lead in self.leads if lead.status == "ready"]


def run_pipeline(
    rows: list[dict[str, str]],
    settings: Settings,
    industry: str = "",
    search_city: str = "",
    seen: SeenStore | None = None,
) -> PipelineResult:
    """Map, parse, normalize and dedupe sheet rows; mark already-sent leads; reject leads with no phone or email."""
    cfg = settings.pipeline
    records = [normalize_row(parse_row(i, map_row(r, settings.mapping.sheet_aliases, industry, search_city), cfg.default_country)) for i, r in enumerate(rows, start=1)]
    unnamed = [r for r in records if not r.name]
    records = [r for r in records if r.name]

    result = PipelineResult()
    for r in unnamed:
        result.rejected.append({"name": "", "row": r.row, "source": r.source, "reason": "no business name"})

    for group in cluster(records, cfg):
        lead = merge(group, cfg)
        if lead.merged_from > 1:
            result.duplicates.append(
                {"kept_name": lead.name, "records": lead.merged_from, "sources": ", ".join(lead.sources), "original_names": " | ".join(lead.original_names), "rows": ", ".join(str(r.row) for r in group)}
            )
        if seen is not None:
            hit = seen.match(lead)
            if hit:
                lead.status, lead.reason = "already_sent", f"already sent ({hit})"
        if lead.status == "ready" and cfg.require_contact and not lead.phone and not lead.email:
            lead.status, lead.reason = "rejected", "no valid phone or email"
            result.rejected.append({"name": lead.name, "row": ", ".join(str(r.row) for r in group), "source": ", ".join(lead.sources), "reason": lead.reason})
            continue
        result.leads.append(lead)

    result.counts = {
        "rows": len(rows),
        "unique": len(result.leads) + sum(1 for x in result.rejected if x["name"]),
        "merged_records": sum(d["records"] for d in result.duplicates) - len(result.duplicates),
        "ready": len(result.ready),
        "already_sent": sum(1 for x in result.leads if x.status == "already_sent"),
        "rejected": len(result.rejected),
        "with_phone": sum(1 for x in result.leads if x.phone),
        "with_email": sum(1 for x in result.leads if x.email),
    }
    return result


LEAD_COLUMNS = [
    "status", "reason", "crm_id", "name", "category", "phone", "phone_national", "phone_type", "phone_source", "phone_alt",
    "email", "email_alt", "email_source", "website", "domain", "owner_name", "street", "city", "state", "postal_code",
    "country", "rating", "reviews", "sources", "maps_url", "yelp_url", "sponsored", "merged_from", "industry",
    "search_city", "enrich_status", "notes",
]


def write_clean(result: PipelineResult, path: Path, sep: str = "; ") -> Path:
    """leads_clean.xlsx: Leads (with status and CRM id), Duplicates merged, Rejected (with reasons)."""
    return write_workbook(
        path,
        {
            "Leads": (LEAD_COLUMNS, [lead.as_row(sep) for lead in result.leads]),
            "Duplicates merged": (["kept_name", "records", "sources", "original_names", "rows"], result.duplicates),
            "Rejected": (["name", "row", "source", "reason"], result.rejected),
        },
    )
