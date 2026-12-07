"""Field-level parsing and normalization: phones, emails, websites, names, addresses, counts, countries."""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass
from urllib.parse import parse_qs, urlencode, urlsplit, urlunsplit

import phonenumbers

# ---------------------------------------------------------------- countries

US_STATES = {
    "AL": "Alabama", "AK": "Alaska", "AZ": "Arizona", "AR": "Arkansas", "CA": "California", "CO": "Colorado",
    "CT": "Connecticut", "DE": "Delaware", "DC": "District of Columbia", "FL": "Florida", "GA": "Georgia",
    "HI": "Hawaii", "ID": "Idaho", "IL": "Illinois", "IN": "Indiana", "IA": "Iowa", "KS": "Kansas",
    "KY": "Kentucky", "LA": "Louisiana", "ME": "Maine", "MD": "Maryland", "MA": "Massachusetts",
    "MI": "Michigan", "MN": "Minnesota", "MS": "Mississippi", "MO": "Missouri", "MT": "Montana",
    "NE": "Nebraska", "NV": "Nevada", "NH": "New Hampshire", "NJ": "New Jersey", "NM": "New Mexico",
    "NY": "New York", "NC": "North Carolina", "ND": "North Dakota", "OH": "Ohio", "OK": "Oklahoma",
    "OR": "Oregon", "PA": "Pennsylvania", "RI": "Rhode Island", "SC": "South Carolina", "SD": "South Dakota",
    "TN": "Tennessee", "TX": "Texas", "UT": "Utah", "VT": "Vermont", "VA": "Virginia", "WA": "Washington",
    "WV": "West Virginia", "WI": "Wisconsin", "WY": "Wyoming", "PR": "Puerto Rico",
}
_STATE_BY_NAME = {v.lower(): k for k, v in US_STATES.items()}

# Country names and codes as they appear in city inputs and addresses -> ISO 3166 alpha-2.
COUNTRIES = {
    "us": "US", "usa": "US", "united states": "US", "united states of america": "US",
    "ch": "CH", "switzerland": "CH", "schweiz": "CH", "suisse": "CH", "svizzera": "CH",
    "de": "DE", "germany": "DE", "deutschland": "DE",
    "at": "AT", "austria": "AT", "österreich": "AT", "osterreich": "AT",
    "gb": "GB", "uk": "GB", "united kingdom": "GB", "england": "GB", "scotland": "GB", "wales": "GB",
    "ie": "IE", "ireland": "IE",
    "fr": "FR", "france": "FR",
    "it": "IT", "italy": "IT", "italia": "IT",
    "es": "ES", "spain": "ES", "españa": "ES", "espana": "ES",
    "nl": "NL", "netherlands": "NL", "the netherlands": "NL", "nederland": "NL",
    "be": "BE", "belgium": "BE", "belgique": "BE", "belgië": "BE",
    "lu": "LU", "luxembourg": "LU",
    "dk": "DK", "denmark": "DK", "se": "SE", "sweden": "SE", "no": "NO", "norway": "NO",
    "fi": "FI", "finland": "FI", "pt": "PT", "portugal": "PT", "pl": "PL", "poland": "PL",
    "xk": "XK", "kosovo": "XK", "al": "AL", "albania": "AL",
}


def country_code(text: str | None) -> str | None:
    """ "Switzerland" / "CH" / "USA" -> ISO code, or None. Two-letter US state codes are not countries here."""
    if not text:
        return None
    return COUNTRIES.get(text.strip().lower().rstrip("."))


def country_for_city(city: str | None, default: str = "US") -> str:
    """Which country a searched city is in: "Austin, TX" -> US, "Zurich, Switzerland" -> CH, "Berlin" -> default."""
    if not city:
        return default
    parts = [p.strip() for p in city.split(",") if p.strip()]
    if not parts:
        return default
    last = parts[-1]
    if len(parts) > 1 and (last.upper() in US_STATES or last.lower() in _STATE_BY_NAME):
        return "US"
    code = country_code(last)
    if code and len(parts) > 1:
        return code
    if code and len(last) > 2:  # a bare country name ("Switzerland")
        return code
    return default


def state_code(text: str | None) -> str | None:
    """ "Texas" / "tx" -> "TX" (US only), else None."""
    if not text:
        return None
    t = text.strip()
    if t.upper() in US_STATES:
        return t.upper()
    return _STATE_BY_NAME.get(t.lower())


# ---------------------------------------------------------------- phones


@dataclass
class Phone:
    e164: str
    national: str
    type: str  # toll_free, landline, mobile, landline_or_mobile, voip, other
    source: str  # google_maps, yelp, website, sheet
    raw: str


_TYPE_NAMES = {
    phonenumbers.PhoneNumberType.TOLL_FREE: "toll_free",
    phonenumbers.PhoneNumberType.FIXED_LINE: "landline",
    phonenumbers.PhoneNumberType.MOBILE: "mobile",
    phonenumbers.PhoneNumberType.FIXED_LINE_OR_MOBILE: "landline_or_mobile",
    phonenumbers.PhoneNumberType.VOIP: "voip",
    phonenumbers.PhoneNumberType.SHARED_COST: "shared_cost",
    phonenumbers.PhoneNumberType.PREMIUM_RATE: "premium_rate",
}


def normalize_phone(raw: str | None, region: str = "US", source: str = "sheet") -> Phone | None:
    """Validate a phone number; None when it isn't a real number. Extensions are dropped from the E.164."""
    if not raw or not str(raw).strip():
        return None
    text = str(raw).strip()
    if text.lower().startswith("tel:"):
        text = text[4:]
    try:
        num = phonenumbers.parse(text, region)
    except phonenumbers.NumberParseException:
        return None
    if not phonenumbers.is_valid_number(num):
        return None
    num.extension = None
    return Phone(
        e164=phonenumbers.format_number(num, phonenumbers.PhoneNumberFormat.E164),
        national=phonenumbers.format_number(num, phonenumbers.PhoneNumberFormat.NATIONAL),
        type=_TYPE_NAMES.get(phonenumbers.number_type(num), "other"),
        source=source,
        raw=str(raw).strip(),
    )


# ---------------------------------------------------------------- emails

_EMAIL_RE = re.compile(r"^[a-z0-9._%+\-]+@[a-z0-9](?:[a-z0-9\-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9\-]{0,61}[a-z0-9])?)+$")
GENERIC_LOCALS = {
    "info", "office", "contact", "hello", "admin", "support", "service", "sales", "team", "mail", "email",
    "inquiries", "enquiries", "inquiry", "booking", "bookings", "appointments", "reception", "frontdesk",
    "help", "customerservice", "billing", "accounts", "marketing", "careers", "jobs", "hr", "kontakt", "info.ch",
}
JUNK_EMAIL_DOMAINS = {
    "example.com", "example.org", "domain.com", "email.com", "yourdomain.com", "sentry.io", "sentry-next.wixpress.com",
    "wixpress.com", "sentry.wixpress.com", "godaddy.com", "squarespace.com", "mysite.com", "test.com", "company.com",
}
JUNK_LOCALS = {"your", "name", "test", "user", "username", "youremail", "email", "firstname", "lastname", "me"}
_ASSET_SUFFIX = re.compile(r"\.(png|jpe?g|gif|webp|svg|ico|bmp|css|js)$")


def normalize_email(raw: str | None) -> str | None:
    """Lowercase, strip mailto: and query strings, check syntax and junk. None when unusable."""
    if not raw:
        return None
    e = str(raw).strip().lower()
    if e.startswith("mailto:"):
        e = e[7:]
    e = e.split("?")[0].strip().strip(".,;:<>()[]\"'")
    if not _EMAIL_RE.match(e) or _ASSET_SUFFIX.search(e):
        return None
    local, domain = e.rsplit("@", 1)
    if domain in JUNK_EMAIL_DOMAINS or local in JUNK_LOCALS or local.startswith(("noreply", "no-reply", "donotreply", "do-not-reply")):
        return None
    if re.fullmatch(r"\d+x", local) or "@2x" in e or "@3x" in e:
        return None
    return e


def is_generic_email(email: str) -> bool:
    """info@, office@, contact@… (a role address, not a person)."""
    return email.split("@", 1)[0] in GENERIC_LOCALS


def split_emails(cell: str | None) -> list[str]:
    """A cell with one or several emails ("a@x.com; b@x.com") -> valid, unique emails in order."""
    if not cell:
        return []
    out: list[str] = []
    for part in re.split(r"[,;\s|]+", str(cell)):
        e = normalize_email(part)
        if e and e not in out:
            out.append(e)
    return out


def email_rank(email: str, domain: str | None) -> int:
    """Lower is better: same-domain personal, same-domain generic, other-domain personal, other generic."""
    same = bool(domain) and (email.endswith("@" + domain) or email.endswith("." + domain))
    generic = is_generic_email(email)
    return (0 if same else 2) + (1 if generic else 0)


# ---------------------------------------------------------------- websites

# Listing, social and booking sites: never the business's own website, so never a dedupe key.
LISTING_DOMAINS = {
    "facebook.com", "instagram.com", "yelp.com", "linkedin.com", "twitter.com", "x.com", "tiktok.com",
    "youtube.com", "angi.com", "angieslist.com", "homeadvisor.com", "thumbtack.com", "houzz.com", "bbb.org",
    "nextdoor.com", "yellowpages.com", "mapquest.com", "google.com", "goo.gl", "g.page", "business.site",
    "housecallpro.com", "calendly.com", "squareup.com", "square.site", "booksy.com", "vagaro.com",
    "zocdoc.com", "healthgrades.com", "avvo.com", "justia.com", "findlaw.com", "lawyers.com", "zillow.com",
    "realtor.com", "redfin.com", "trulia.com", "linktr.ee", "wa.me", "porch.com", "bark.com", "local.ch",
    "search.ch", "gelbeseiten.de", "yell.com", "checkatrade.com", "trustpilot.com", "tripadvisor.com",
}
_TRACKING_PARAMS = re.compile(r"^(utm_.*|gclid|fbclid|msclkid|yclid|mc_cid|mc_eid|_ga|ref|srsltid)$", re.I)


def unwrap_redirect(url: str) -> str:
    """Google (/url?q=, /aclk?…&adurl=) and Yelp (/biz_redir?url=) redirects -> the real destination."""
    try:
        parts = urlsplit(url)
    except ValueError:
        return url
    host = (parts.hostname or "").lower()
    qs = parse_qs(parts.query)
    if host.endswith("google.com") and parts.path in ("/url", "/aclk", "/pagead/aclk"):
        for key in ("q", "url", "adurl"):
            if qs.get(key) and qs[key][0].startswith("http"):
                return qs[key][0]
    if host.endswith("yelp.com") and parts.path.startswith("/biz_redir") and qs.get("url"):
        return qs["url"][0]
    return url


def registrable_domain(host: str) -> str:
    """ "www.shop.example.co.uk" -> "example.co.uk"; "www.acme.com" -> "acme.com" (small public-suffix list)."""
    host = host.lower().strip(".")
    if host.startswith("www."):
        host = host[4:]
    labels = host.split(".")
    two_level = {"co.uk", "org.uk", "ac.uk", "com.au", "co.nz", "com.br", "co.za", "gv.at", "co.at", "or.at"}
    if len(labels) >= 3 and ".".join(labels[-2:]) in two_level:
        return ".".join(labels[-3:])
    return ".".join(labels[-2:]) if len(labels) >= 2 else host


@dataclass
class Website:
    url: str
    domain: str
    is_listing: bool


def normalize_website(raw: str | None) -> Website | None:
    """Add https, unwrap redirects, drop tracking params and fragments, derive the domain and flag listing sites."""
    if not raw or not str(raw).strip():
        return None
    url = unwrap_redirect(str(raw).strip())
    if not re.match(r"^[a-z][a-z0-9+.\-]*://", url, re.I):
        url = "https://" + url.lstrip("/")
    try:
        parts = urlsplit(url)
    except ValueError:
        return None
    if parts.scheme.lower() not in ("http", "https") or not parts.hostname or "." not in parts.hostname:
        return None
    host = parts.hostname.lower()
    query = urlencode([(k, v) for k, vs in parse_qs(parts.query, keep_blank_values=True).items() if not _TRACKING_PARAMS.match(k) for v in vs])
    netloc = host + (f":{parts.port}" if parts.port and parts.port not in (80, 443) else "")
    path = parts.path if parts.path not in ("", "/") else ""
    clean = urlunsplit((parts.scheme.lower(), netloc, path, query, ""))
    domain = registrable_domain(host)
    return Website(url=clean, domain=domain, is_listing=domain in LISTING_DOMAINS or host in LISTING_DOMAINS)


# ---------------------------------------------------------------- names

_KEEP_UPPER = {
    "HVAC", "LLC", "LLP", "PLLC", "PC", "PA", "DDS", "DMD", "MD", "USA", "US", "AC", "A/C", "LP", "INC", "CPA", "RE/MAX",
    "AG", "GMBH", "SA", "SARL", "BV", "LTD", "PLC", "UK", "EU", "CH", "NYC", "LA", "DFW", "II", "III", "IV", "ABC", "24/7",
}
_LEGAL_SUFFIXES = {
    "llc", "inc", "incorporated", "corp", "corporation", "co", "company", "ltd", "limited", "llp", "pllc", "pc", "pa",
    "lp", "plc", "gmbh", "ag", "sa", "sarl", "bv", "the",
}
_JUNK_NAME_SUFFIX = re.compile(r"\s*[-–|·]\s*(yelp|google maps|facebook|home|official site|website)\s*$", re.I)


def normalize_name(raw: str | None) -> str:
    """Unicode-normalize, strip " - Yelp"-style suffixes, fix ALL-CAPS names while keeping acronyms."""
    if not raw:
        return ""
    name = unicodedata.normalize("NFKC", str(raw)).strip()
    name = _JUNK_NAME_SUFFIX.sub("", name)
    name = re.sub(r"\s+", " ", name).strip(" -–|·")
    letters = [c for c in name if c.isalpha()]
    if letters and sum(c.isupper() for c in letters) / len(letters) > 0.8 and len(letters) > 4:
        words = []
        for w in name.split(" "):
            core = re.sub(r"[^\w/&]", "", w).upper()
            words.append(w if core in _KEEP_UPPER else w.capitalize())
        name = " ".join(words)
    return name


def name_key(name: str | None) -> str:
    """Matching key: lowercase, accents and punctuation removed, legal suffixes dropped."""
    if not name:
        return ""
    t = unicodedata.normalize("NFKD", name)
    t = "".join(c for c in t if not unicodedata.combining(c)).lower().replace("&", " and ")
    t = re.sub(r"[^a-z0-9 ]+", " ", t)
    words = [w for w in t.split() if w not in _LEGAL_SUFFIXES]
    return " ".join(words)


# ---------------------------------------------------------------- addresses


@dataclass
class Address:
    street: str = ""
    city: str = ""
    state: str = ""  # US state code, or a European region when given
    postal_code: str = ""
    country: str = ""
    raw: str = ""

    @property
    def street_number(self) -> str:
        m = re.search(r"\b(\d+[a-z]?)\b", self.street, re.I)
        return m.group(1).lower() if m else ""


_US_TAIL = re.compile(r"^(?P<state>[A-Za-z .]+?)\s*(?P<zip>\d{5})(?:-\d{4})?$")
_UK_POSTCODE = re.compile(r"\b([A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2})\b", re.I)
_EU_POSTCODE_CITY = re.compile(r"^(?:[A-Z]{1,2}-)?(?P<zip>\d{4,5}|\d{4}\s?[A-Z]{2})\s+(?P<city>.+)$", re.I)


def parse_address(raw: str | None, default_country: str = "US") -> Address:
    """Split an address into street / city / state / postal code / country.

    Handles "123 Main St, Austin, TX 78701, United States", "123 Main St, Austin, TX", street-only Google
    addresses ("123 Main St"), and European forms ("Bahnhofstrasse 1, 8001 Zürich, Switzerland",
    "10 Downing St, London SW1A 2AA, UK"). A city is never guessed: if the address has none, it stays empty.
    """
    addr = Address(raw=(raw or "").strip())
    if not addr.raw:
        return addr
    parts = [p.strip() for p in addr.raw.replace("\n", ",").split(",") if p.strip()]

    # trailing country
    if parts and country_code(parts[-1]) and (len(parts[-1]) > 2 or len(parts) > 2):
        addr.country = country_code(parts.pop()) or ""

    # US: "..., City, ST 12345" or "..., City, ST"
    if parts:
        tail = parts[-1]
        m = _US_TAIL.match(tail)
        if m and state_code(m.group("state")):
            addr.state, addr.postal_code = state_code(m.group("state")) or "", m.group("zip")
            parts.pop()
            addr.country = addr.country or "US"
        elif len(parts) > 1 and state_code(tail):
            addr.state = state_code(tail) or ""
            parts.pop()
            addr.country = addr.country or "US"
        if addr.state and parts and len(parts) > 1:
            addr.city = parts.pop()

    # Europe: "8001 Zürich" / "D-80331 München" / "1012 AB Amsterdam" / "London SW1A 2AA"
    if not addr.state and parts and len(parts) > 1:
        tail = parts[-1]
        m = _EU_POSTCODE_CITY.match(tail)
        uk = _UK_POSTCODE.search(tail)
        if m:
            addr.postal_code, addr.city = m.group("zip").upper(), m.group("city").strip()
            parts.pop()
        elif uk and (addr.country in ("", "GB")):
            addr.postal_code = uk.group(1).upper()
            addr.city = tail.replace(uk.group(1), "").strip(" ,")
            addr.country = addr.country or "GB"
            parts.pop()

    addr.street = ", ".join(parts)
    if not addr.country:
        addr.country = default_country if addr.state or not addr.postal_code else ""
    return addr


def zip_key(addr: Address) -> str:
    """Postal code for comparing (US ZIP to 5 digits, spaces dropped elsewhere)."""
    z = addr.postal_code.replace(" ", "").upper()
    return z[:5] if addr.country == "US" else z


def addresses_compatible(a: Address, b: Address) -> bool:
    """Compatible = no conflicting postal code and no conflicting street number (missing values never conflict)."""
    za, zb = zip_key(a), zip_key(b)
    if za and zb and za != zb:
        return False
    na, nb = a.street_number, b.street_number
    if na and nb and na != nb:
        return False
    return True


# ---------------------------------------------------------------- counts


def parse_count(raw: str | int | float | None) -> int | None:
    """ "3,914" -> 3914, "1.2K" -> 1200, "(94 reviews)" -> 94."""
    if raw is None or raw == "":
        return None
    if isinstance(raw, (int, float)):
        return int(raw)
    m = re.search(r"(\d[\d,.\s']*)\s*([kKmM])?", str(raw))
    if not m:
        return None
    num, unit = m.group(1).strip(), m.group(2)
    if unit:
        value = float(num.replace(",", "."))
        return int(round(value * (1000 if unit.lower() == "k" else 1_000_000)))
    return int(re.sub(r"[^\d]", "", num) or 0)


def parse_rating(raw: str | int | float | None) -> float | None:
    """ "4.8 stars" / "4,8" -> 4.8 (0–5 only)."""
    if raw is None or raw == "":
        return None
    if isinstance(raw, (int, float)):
        v = float(raw)
    else:
        m = re.search(r"\d+(?:[.,]\d+)?", str(raw))
        if not m:
            return None
        v = float(m.group(0).replace(",", "."))
    return v if 0 <= v <= 5 else None
