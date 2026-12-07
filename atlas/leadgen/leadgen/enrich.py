"""Find emails, phones and an owner name on each business's own website (async, SSRF-safe, polite)."""

from __future__ import annotations

import asyncio
import ipaddress
import json
import re
import socket
from dataclasses import dataclass, field
from typing import Callable
from urllib.parse import urljoin, urlsplit
from urllib.robotparser import RobotFileParser

import httpx
import phonenumbers
from bs4 import BeautifulSoup

from .config import EnrichCfg
from .normalize import email_rank, normalize_email, normalize_phone, normalize_website, registrable_domain

CONTACT_WORDS = ("contact", "about", "team", "location", "staff", "kontakt", "impressum", "our-team", "meet")
HTML_TYPES = ("text/html", "application/xhtml+xml")
MAX_REDIRECTS = 5


class BlockedHost(Exception):
    """The URL points at a private / local address, or isn't http(s)."""


# ---------------------------------------------------------------- SSRF guard


def _ip_allowed(ip: str) -> bool:
    addr = ipaddress.ip_address(ip)
    if isinstance(addr, ipaddress.IPv6Address) and addr.ipv4_mapped:
        addr = addr.ipv4_mapped
    return not (addr.is_private or addr.is_loopback or addr.is_link_local or addr.is_reserved or addr.is_multicast or addr.is_unspecified)


async def check_url(url: str, allow_private: bool) -> None:
    """Raise BlockedHost unless the URL is http(s) and every address its host resolves to is public."""
    parts = urlsplit(url)
    if parts.scheme not in ("http", "https") or not parts.hostname:
        raise BlockedHost(f"not an http(s) URL: {url[:80]}")
    if allow_private:
        return
    host = parts.hostname
    if host.lower() in ("localhost",) or host.lower().endswith((".localhost", ".local", ".internal")):
        raise BlockedHost(f"local host: {host}")
    try:
        infos = await asyncio.get_running_loop().getaddrinfo(host, parts.port or (443 if parts.scheme == "https" else 80), type=socket.SOCK_STREAM)
    except socket.gaierror as e:
        raise httpx.ConnectError(f"cannot resolve {host}") from e
    ips = {info[4][0] for info in infos}
    if not ips or not all(_ip_allowed(ip.split("%")[0]) for ip in ips):
        raise BlockedHost(f"private or reserved address for {host}")


REFUSED_STATUS = (401, 403, 429, 503)


class Refused(httpx.HTTPError):
    """The site said no (bot protection, rate limit). Not retried and never worked around."""

    def __init__(self, status: int) -> None:
        super().__init__(f"HTTP {status}")
        self.status = status


async def safe_get(client: httpx.AsyncClient, url: str, cfg: EnrichCfg, html_only: bool = True) -> tuple[str, str] | None:
    """GET a page following redirects by hand (each hop checked). Returns (final_url, text) or None when not usable."""
    current = url
    for _hop in range(MAX_REDIRECTS + 1):
        await check_url(current, cfg.allow_private_hosts)
        async with client.stream("GET", current, headers={"User-Agent": cfg.user_agent, "Accept": "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5"}) as resp:
            if resp.status_code in (301, 302, 303, 307, 308) and resp.headers.get("location"):
                current = urljoin(current, resp.headers["location"])
                continue
            if resp.status_code in REFUSED_STATUS:
                raise Refused(resp.status_code)
            if resp.status_code >= 400:
                return None
            ctype = resp.headers.get("content-type", "").split(";")[0].strip().lower()
            if html_only and ctype not in HTML_TYPES:
                return None
            chunks: list[bytes] = []
            size = 0
            async for chunk in resp.aiter_bytes():
                size += len(chunk)
                if size > cfg.max_bytes:
                    break
                chunks.append(chunk)
            raw = b"".join(chunks)[: cfg.max_bytes]
            return str(resp.url), raw.decode(resp.encoding or "utf-8", errors="replace")
    return None


# ---------------------------------------------------------------- extraction (pure, unit-tested)

_EMAIL_TEXT = re.compile(r"[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,24}", re.I)
_OBFUSCATED = re.compile(r"([a-z0-9._%+\-]+)\s*[\[\(\{]\s*(?:at|@)\s*[\]\)\}]\s*([a-z0-9\-]+(?:\s*[\[\(\{]\s*(?:dot|\.)\s*[\]\)\}]\s*[a-z0-9\-]+)+)", re.I)
# The keyword is case-insensitive; the name itself must be capitalised ("Owner: Jane Smith").
_OWNER_TEXT = re.compile(r"\b(?i:owner|founder|co-founder|proprietor|principal|managing (?:partner|attorney|broker)|inhaber(?:in)?)\s*[:\-–,]\s*((?:Dr\.\s+)?[A-Z][a-zA-Z'\-]+(?:\s+[A-Z]\.)?\s+[A-Z][a-zA-Z'\-]+)")


_NOT_A_PERSON = {
    "the", "and", "of", "llc", "inc", "ltd", "co", "corp", "company", "group", "services", "service", "plumbing", "roofing",
    "heating", "air", "cooling", "electric", "law", "firm", "dental", "realty", "team", "our", "your", "us", "we", "home",
    "homes", "construction", "contact", "about", "gmbh", "ag", "sa", "bv", "partners", "associates", "office", "solutions",
}


def plausible_person(name: str) -> bool:
    """'Jane Smith', 'Dr. Ana de la Cruz' yes; 'The Coolest', 'Brad', 'Acme Plumbing LLC' no. Best-effort, never invented."""
    words = name.replace(",", " ").split()
    words = [w for w in words if w.rstrip(".").lower() not in ("dr", "mr", "mrs", "ms", "jr", "sr")]
    if not 2 <= len(words) <= 4 or any(ch.isdigit() for ch in name):
        return False
    if any(w.strip(".").lower() in _NOT_A_PERSON for w in words):
        return False
    caps = [w for w in words if w[:1].isupper()]
    return len(caps) >= 2 and all(re.fullmatch(r"[A-Za-zÀ-ÿ'\-.]+", w) for w in words)


def decode_cfemail(hex_str: str) -> str:
    """Cloudflare email protection: first byte is the XOR key for the rest."""
    try:
        data = bytes.fromhex(hex_str)
    except ValueError:
        return ""
    if not data:
        return ""
    key = data[0]
    return "".join(chr(b ^ key) for b in data[1:])


def _jsonld_objects(soup: BeautifulSoup) -> list[dict]:
    out: list[dict] = []

    def walk(node: object) -> None:
        if isinstance(node, dict):
            out.append(node)
            for v in node.values():
                walk(v)
        elif isinstance(node, list):
            for v in node:
                walk(v)

    for tag in soup.find_all("script", type=lambda t: t and "ld+json" in t.lower()):
        try:
            walk(json.loads(tag.string or tag.get_text() or "null"))
        except (ValueError, TypeError):
            continue
    return out


@dataclass
class PageContacts:
    emails: list[str] = field(default_factory=list)
    phones: list[str] = field(default_factory=list)  # E.164
    owner: str = ""
    links: list[str] = field(default_factory=list)  # same-site contact-like links


def extract_contacts(html: str, base_url: str, region: str = "US") -> PageContacts:
    """Emails (mailto, JSON-LD, text, obfuscated, Cloudflare), phones (tel, JSON-LD, text), owner name, contact links."""
    soup = BeautifulSoup(html, "lxml")
    found = PageContacts()
    emails: list[str] = []
    phones: list[str] = []

    def add_email(raw: str) -> None:
        e = normalize_email(raw)
        if e and e not in emails:
            emails.append(e)

    def add_phone(raw: str) -> None:
        p = normalize_phone(raw, region, "website")
        if p and p.e164 not in phones:
            phones.append(p.e164)

    for a in soup.find_all("a", href=True):
        href = a["href"].strip()
        low = href.lower()
        if low.startswith("mailto:"):
            for part in href[7:].split("?")[0].split(","):
                add_email(part)
        elif low.startswith("tel:"):
            add_phone(href[4:])
        elif "/cdn-cgi/l/email-protection#" in low:
            add_email(decode_cfemail(href.split("#", 1)[1]))
    for tag in soup.select("[data-cfemail]"):
        add_email(decode_cfemail(tag.get("data-cfemail", "")))

    for obj in _jsonld_objects(soup):
        for key in ("email",):
            if isinstance(obj.get(key), str):
                add_email(obj[key])
        if isinstance(obj.get("telephone"), str):
            add_phone(obj["telephone"])
        for key in ("founder", "owner", "employee"):
            person = obj.get(key)
            person = person[0] if isinstance(person, list) and person else person
            if not found.owner and isinstance(person, dict) and isinstance(person.get("name"), str) and key != "employee" and plausible_person(person["name"]):
                found.owner = " ".join(person["name"].split())

    for tag in soup(["script", "style", "noscript", "template"]):
        tag.decompose()
    text = soup.get_text(" ", strip=True)
    for m in _EMAIL_TEXT.finditer(text):
        add_email(m.group(0))
    for m in _OBFUSCATED.finditer(text):
        domain = re.sub(r"\s*[\[\(\{]\s*(?:dot|\.)\s*[\]\)\}]\s*", ".", m.group(2))
        add_email(f"{m.group(1)}@{domain}")
    try:
        for match in phonenumbers.PhoneNumberMatcher(text[:200_000], region):
            p = normalize_phone(phonenumbers.format_number(match.number, phonenumbers.PhoneNumberFormat.E164), region, "website")
            if p and p.e164 not in phones:
                phones.append(p.e164)
    except Exception:  # noqa: BLE001 - the matcher can choke on odd text; text phones are a bonus
        pass
    if not found.owner:
        for m in _OWNER_TEXT.finditer(text):
            if plausible_person(m.group(1)):
                found.owner = m.group(1).strip()
                break

    site = registrable_domain(urlsplit(base_url).hostname or "")
    links: list[str] = []
    for a in soup.find_all("a", href=True):
        href = urljoin(base_url, a["href"].strip()).split("#")[0]
        parts = urlsplit(href)
        if parts.scheme not in ("http", "https") or registrable_domain(parts.hostname or "") != site:
            continue
        label = (a.get_text(" ", strip=True) + " " + parts.path).lower()
        if any(w in label for w in CONTACT_WORDS) and href not in links:
            links.append(href)

    found.emails, found.phones, found.links = emails, phones, links
    return found


# ---------------------------------------------------------------- per-site crawl


@dataclass
class SiteResult:
    status: str  # ok, no_contact_found, blocked, unreachable, skipped, error: <type>
    emails: list[str] = field(default_factory=list)
    phones: list[str] = field(default_factory=list)
    owner: str = ""
    pages: int = 0


async def _robots(client: httpx.AsyncClient, root: str, cfg: EnrichCfg) -> RobotFileParser | None:
    if not cfg.respect_robots:
        return None
    rp = RobotFileParser()
    try:
        got = await safe_get(client, root + "/robots.txt", cfg, html_only=False)
    except (httpx.HTTPError, BlockedHost):
        got = None
    rp.parse((got[1] if got else "").splitlines())
    return rp


async def crawl_site(client: httpx.AsyncClient, url: str, cfg: EnrichCfg, region: str = "US") -> SiteResult:
    """Homepage, then up to max_pages_per_site contact-like pages on the same site."""
    parts = urlsplit(url)
    root = f"{parts.scheme}://{parts.netloc}"
    try:
        robots = await _robots(client, root, cfg)
        allowed = lambda u: robots is None or robots.can_fetch(cfg.user_agent, u)  # noqa: E731
        if not allowed(url):
            return SiteResult("skipped")
        first = await safe_get(client, url, cfg)
        if first is None and parts.path not in ("", "/") and allowed(root + "/"):
            first = await safe_get(client, root + "/", cfg)  # a deep link that isn't a page: try the homepage
        if first is None:
            return SiteResult("unreachable")
    except BlockedHost:
        return SiteResult("skipped")
    except Refused:
        return SiteResult("blocked")  # e.g. Cloudflare bot protection: the listing phone still makes the lead callable
    except httpx.HTTPError:
        return SiteResult("unreachable")

    final_url, html = first
    page = extract_contacts(html, final_url, region)
    emails, phones, owner = list(page.emails), list(page.phones), page.owner
    queue = page.links + [root + p for p in cfg.contact_paths]
    seen_urls = {final_url.rstrip("/"), url.rstrip("/")}
    pages = 1
    for link in queue:
        if pages > cfg.max_pages_per_site:
            break
        key = link.rstrip("/")
        if key in seen_urls or not allowed(link):
            continue
        seen_urls.add(key)
        try:
            got = await safe_get(client, link, cfg)
        except (BlockedHost, httpx.HTTPError):
            continue
        if got is None:
            continue
        pages += 1
        more = extract_contacts(got[1], got[0], region)
        emails += [e for e in more.emails if e not in emails]
        phones += [p for p in more.phones if p not in phones]
        owner = owner or more.owner
    domain = registrable_domain(urlsplit(final_url).hostname or "")
    emails.sort(key=lambda e: email_rank(e, domain))
    return SiteResult("ok" if emails or phones else "no_contact_found", emails, phones, owner, pages)


# ---------------------------------------------------------------- rows


def crawl_key(url: str) -> str:
    """Which rows share one crawl: the site (domain, or host:port for IP addresses), plus the page path for
    branch pages (mrrooter.com/north-austin and /south-austin are different branches with different contacts)."""
    parts = urlsplit(url)
    host = (parts.hostname or "").lower()
    try:
        ipaddress.ip_address(host)
        site = parts.netloc.lower()
    except ValueError:
        site = registrable_domain(host)
    path = parts.path.rstrip("/")
    return site + path if path else site


async def enrich_rows_async(rows: list[dict], cfg: EnrichCfg, region_of: Callable[[dict], str] = lambda r: "US", client: httpx.AsyncClient | None = None, on_progress: Callable[[int, int], None] | None = None) -> list[dict]:
    """Fill email, email_source, phone_site, owner_name and enrich_status on raw sheet rows (one crawl per domain)."""
    by_domain: dict[str, list[dict]] = {}
    for r in rows:
        w = normalize_website(r.get("website"))
        if not w:
            r["enrich_status"] = "no_website"
        elif w.is_listing:
            r["enrich_status"] = "skipped"
        else:
            by_domain.setdefault(crawl_key(w.url), []).append(r)
    if not cfg.enabled:
        for group in by_domain.values():
            for r in group:
                r["enrich_status"] = "skipped"
        return rows

    own_client = client is None
    client = client or httpx.AsyncClient(timeout=cfg.timeout_seconds, follow_redirects=False)
    sem = asyncio.Semaphore(max(1, cfg.concurrency))
    done = 0

    async def one(domain: str, group: list[dict]) -> None:
        nonlocal done
        url = normalize_website(group[0].get("website")).url  # type: ignore[union-attr]
        async with sem:
            try:
                res = await asyncio.wait_for(crawl_site(client, url, cfg, region_of(group[0])), timeout=cfg.timeout_seconds * (cfg.max_pages_per_site + 3))
            except asyncio.TimeoutError:
                res = SiteResult("unreachable")
            except Exception as e:  # noqa: BLE001 - one site never stops the batch
                res = SiteResult(f"error: {type(e).__name__}")
        for r in group:
            existing = [e for e in str(r.get("email") or "").replace(",", ";").split(";") if e.strip()]
            merged = list(dict.fromkeys([*existing, *res.emails]))
            r["email"] = "; ".join(merged)
            if res.emails and not existing:
                r["email_source"] = "website"
            r["phone_site"] = res.phones[0] if res.phones else r.get("phone_site", "")
            r["owner_name"] = r.get("owner_name") or res.owner
            r["enrich_status"] = res.status
        done += 1
        if on_progress:
            on_progress(done, len(by_domain))

    try:
        await asyncio.gather(*(one(d, g) for d, g in by_domain.items()))
    finally:
        if own_client:
            await client.aclose()
    return rows


def enrich_rows(rows: list[dict], cfg: EnrichCfg, region_of: Callable[[dict], str] = lambda r: "US", on_progress: Callable[[int, int], None] | None = None) -> list[dict]:
    """Synchronous wrapper for enrich_rows_async."""
    return asyncio.run(enrich_rows_async(rows, cfg, region_of, on_progress=on_progress))
