"""Pure parsing of what the in-page JS returns. No browser here, so it's unit-tested."""

from __future__ import annotations

import re
from urllib.parse import unquote

from ..normalize import parse_count, parse_rating, unwrap_redirect

PLACE_ID = re.compile(r"!1s(0x[0-9a-f]+:0x[0-9a-f]+)", re.I)
PHONE_IN_TEXT = re.compile(r"(\+?\(?\d[\d\s().\-]{6,}\d)")
STARS = re.compile(r"([\d.,]+)\s*stars?\s*([\d.,]+[KkMm]?)?\s*(reviews?)?", re.I)
HOURS_WORDS = re.compile(r"^(open|closed|opens|closes|temporarily|permanently)\b", re.I)
RATING_LINE = re.compile(r"^(\d[.,]\d\s*\(|no reviews)", re.I)
CARD_BUTTONS = {"Website", "Directions", "Book online", "Sponsored", "Call", "Share", "Save", "Order online", "Reserve a table", "Get quote", "Request a quote"}


def place_id(url: str) -> str:
    """The stable Maps place id (0x...:0x...) in a /maps/place/ URL, or the URL path as a fallback."""
    m = PLACE_ID.search(url or "")
    if m:
        return m.group(1).lower()
    return unquote((url or "").split("?")[0])


def stars(label: str) -> tuple[float | None, int | None]:
    """'4.7 stars 1,731 Reviews' -> (4.7, 1731)."""
    m = STARS.search(label or "")
    if not m:
        return None, None
    return parse_rating(m.group(1)), parse_count(m.group(2)) if m.group(2) else None


def maps_card(card: dict) -> dict:
    """One Maps results card (from js.MAPS_CARDS) -> a raw row. Never invents a value."""
    lines = [ln.strip() for ln in (card.get("text") or "").split("\n") if ln.strip()]
    name = card.get("name") or (lines[0] if lines else "")
    rating, reviews = stars(" ".join(card.get("stars") or []))
    category = street = phone = ""
    # Card text: name, name, "4.7(1,731)", "Plumber · 12111 Menchaca Rd", "Open 24 hours · +1 512-675-4220", buttons
    for ln in lines:
        if ln == name or RATING_LINE.match(ln) or ln in CARD_BUTTONS:
            continue
        parts = [p.strip() for p in ln.split("·") if p.strip()]
        for p in parts:
            if not phone and PHONE_IN_TEXT.fullmatch(p):
                phone = p
        info = [p for p in parts if not PHONE_IN_TEXT.fullmatch(p) and not HOURS_WORDS.match(p)]
        if not category and info and not HOURS_WORDS.match(parts[0]):
            category = info[0]
            street = info[1] if len(info) > 1 else ""
    website = unwrap_redirect(card.get("website") or "")
    return {
        "source": "google_maps",
        "name": name,
        "category": category,
        "address": street,
        "phone": phone,
        "website": website,
        "rating": rating if rating is not None else "",
        "reviews": reviews if reviews is not None else "",
        "source_url": card.get("url") or "",
        "sponsored": "yes" if card.get("sponsored") else "",
    }


def maps_details(row: dict, d: dict) -> dict:
    """Fill a row from a listing page (js.MAPS_DETAILS). The listing's full address and phone beat the card's."""
    def after_colon(s: str) -> str:
        return s.split(":", 1)[1].strip() if ":" in (s or "") else (s or "").strip()

    if d.get("address"):
        row["address"] = after_colon(d["address"])
    if d.get("phone"):
        row["phone"] = d["phone"]
    if d.get("website"):
        row["website"] = unwrap_redirect(d["website"])
    if d.get("category") and not row.get("category"):
        row["category"] = d["category"]
    if d.get("name") and not row.get("name"):
        row["name"] = d["name"]
    return row


def phone_from_item_id(item_id: str) -> str:
    """data-item-id 'phone:tel:+15126754220' -> '+15126754220'."""
    return item_id.split("tel:", 1)[1] if "tel:" in (item_id or "") else ""


def yelp_card(card: dict) -> dict:
    """One Yelp results card (js.YELP_CARDS) -> a raw row."""
    rating, reviews = stars(" ".join(card.get("stars") or []))
    if reviews is None:
        m = re.search(r"\(([\d.,]+[Kk]?)\s+reviews?\)", card.get("text") or "")
        reviews = parse_count(m.group(1)) if m else None
    phone = ""
    for ln in (card.get("text") or "").split("\n"):
        ln = ln.strip()
        if PHONE_IN_TEXT.fullmatch(ln):
            phone = ln
            break
    return {
        "source": "yelp",
        "name": re.sub(r"^\d+\.\s*", "", (card.get("name") or "").strip()),  # "3. Joe's Plumbing"
        "category": card.get("category") or "",
        "address": card.get("address") or "",
        "phone": phone,
        "website": "",
        "rating": rating if rating is not None else "",
        "reviews": reviews if reviews is not None else "",
        "source_url": (card.get("url") or "").split("?")[0],
        "sponsored": "yes" if card.get("sponsored") else "",
    }


def yelp_details(row: dict, d: dict) -> dict:
    """Fill a row from a Yelp business page (js.YELP_DETAILS)."""
    if d.get("phone"):
        row["phone"] = d["phone"]
    if d.get("website"):
        row["website"] = unwrap_redirect(d["website"])
    addr = d.get("ld_address") or {}
    if addr.get("streetAddress"):
        parts = [addr.get("streetAddress"), addr.get("addressLocality"), " ".join(x for x in (addr.get("addressRegion"), addr.get("postalCode")) if x), addr.get("addressCountry")]
        row["address"] = ", ".join(p for p in parts if p)
    elif d.get("address"):
        row["address"] = d["address"].replace("\n", ", ")
    if d.get("name") and not row.get("name"):
        row["name"] = d["name"]
    return row
