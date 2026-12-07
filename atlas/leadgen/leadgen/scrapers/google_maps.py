"""Google Maps: search results feed, then (optionally) each listing for the full address."""

from __future__ import annotations

from typing import Callable
from urllib.parse import quote

from ..browser import Browser
from . import js
from .parse import maps_card, maps_details, place_id

MAX_IDLE_SCROLLS = 4


def search_url(query: str, city: str) -> str:
    return f"https://www.google.com/maps/search/{quote(f'{query} in {city}')}?hl=en"


def scrape_query(b: Browser, query: str, city: str, limit: int, seen: set[str], log: Callable[[str], None]) -> list[dict]:
    """Up to `limit` new rows for one query. `seen` holds place ids already collected (across queries)."""
    page = b.page()
    b.goto(page, search_url(query, city))
    try:
        page.wait_for_selector(f"{js.MAPS_FEED}, h1", timeout=20_000)
    except Exception:  # noqa: BLE001
        b.wait_if_blocked(page)
        log(f"Google Maps: no results page for \"{query}\".")
        return []
    if not page.locator(js.MAPS_FEED).count():
        # A single exact match opens the listing directly.
        b.pause(0.6)
        d = page.evaluate(js.MAPS_DETAILS)
        pid = place_id(page.url)
        if not d.get("name") or pid in seen:
            return []
        seen.add(pid)
        row = maps_details({"source": "google_maps", "name": d["name"], "source_url": page.url}, d)
        return [row]

    rows: list[dict] = []
    idle = 0
    while len(rows) < limit:
        b.check_cancel()
        got = page.evaluate(js.MAPS_CARDS)
        new = 0
        for card in got["cards"]:
            pid = place_id(card.get("url", ""))
            if not card.get("url") or pid in seen:
                continue
            seen.add(pid)
            rows.append(maps_card(card))
            new += 1
            if len(rows) >= limit:
                break
        if got["end"] or len(rows) >= limit:
            break
        idle = 0 if new else idle + 1
        if idle >= MAX_IDLE_SCROLLS:
            break
        page.evaluate(js.MAPS_SCROLL)
        b.pause(0.8)
        b.wait_if_blocked(page)
    return rows


def fill_details(b: Browser, rows: list[dict], max_deep: int, log: Callable[[str], None]) -> int:
    """Open each listing (up to max_deep) for its full address, phone and website. Returns how many were opened."""
    page = b.page()
    opened = 0
    for row in rows:
        if opened >= max_deep:
            break
        if not row.get("source_url"):
            continue
        b.check_cancel()
        try:
            b.goto(page, row["source_url"])
            page.wait_for_selector("[data-item-id], h1", timeout=15_000)
            b.pause(0.5)
            maps_details(row, page.evaluate(js.MAPS_DETAILS))
        except Exception as e:  # noqa: BLE001 - one listing failing never stops the run
            if type(e).__name__ in ("SourceBlocked", "Cancelled"):
                raise
            log(f"Google Maps: couldn't open listing for {row.get('name')!r}: {str(e)[:80]}")
        opened += 1
        b.pause()
    return opened
