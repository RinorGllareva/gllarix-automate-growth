"""Yelp: search result pages (10 per page), then each business page for phone and website.

Yelp usually shows a captcha (DataDome) to automated browsers. The tool never solves or evades it:
the person at the PC can solve it in the open window, otherwise Yelp is skipped for this job.
"""

from __future__ import annotations

from typing import Callable
from urllib.parse import urlencode

from ..browser import Browser
from . import js
from .parse import yelp_card, yelp_details

PAGE_SIZE = 10


def search_url(query: str, city: str, start: int = 0) -> str:
    params = {"find_desc": query, "find_loc": city}
    if start:
        params["start"] = str(start)
    return "https://www.yelp.com/search?" + urlencode(params)


def scrape_query(b: Browser, query: str, city: str, limit: int, seen: set[str], log: Callable[[str], None]) -> list[dict]:
    page = b.page()
    rows: list[dict] = []
    start = 0
    while len(rows) < limit and start < 240:  # Yelp stops paging around 24 pages
        b.check_cancel()
        b.goto(page, search_url(query, city, start))
        try:
            page.wait_for_selector('a[href*="/biz/"]', timeout=15_000)
        except Exception:  # noqa: BLE001
            b.wait_if_blocked(page)
            if not page.locator('a[href*="/biz/"]').count():
                log(f"Yelp: no results for \"{query}\" (page {start // PAGE_SIZE + 1}).")
                break
        b.pause(0.6)
        got = page.evaluate(js.YELP_CARDS)
        new = 0
        for card in got["cards"]:
            if card["url"] in seen:
                continue
            seen.add(card["url"])
            rows.append(yelp_card(card))
            new += 1
            if len(rows) >= limit:
                break
        if not new:
            break
        start += PAGE_SIZE
        b.pause()
    return rows


def fill_details(b: Browser, rows: list[dict], max_deep: int, log: Callable[[str], None]) -> int:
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
            page.wait_for_selector("h1", timeout=15_000)
            b.pause(0.5)
            yelp_details(row, page.evaluate(js.YELP_DETAILS))
        except Exception as e:  # noqa: BLE001
            if type(e).__name__ in ("SourceBlocked", "Cancelled"):
                raise
            log(f"Yelp: couldn't open {row.get('name')!r}: {str(e)[:80]}")
        opened += 1
        b.pause()
    return opened
