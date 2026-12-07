"""Run every configured source over every query of an industry, with caps. A blocked source is skipped."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Callable

from ..browser import Browser, Cancelled, SourceBlocked
from ..config import Industry, ScrapeCfg
from . import google_maps, yelp

SOURCES = {"google_maps": google_maps, "yelp": yelp}
LABELS = {"google_maps": "Google Maps", "yelp": "Yelp"}


@dataclass
class ScrapeReport:
    rows: list[dict] = field(default_factory=list)
    per_source: dict[str, int] = field(default_factory=dict)
    skipped: dict[str, str] = field(default_factory=dict)  # source -> why


def scrape_all(
    b: Browser,
    industry: Industry,
    city: str,
    cfg: ScrapeCfg,
    log: Callable[[str], None] = print,
    on_rows: Callable[[str, int], None] | None = None,
) -> ScrapeReport:
    report = ScrapeReport()
    for source in cfg.sources:
        mod = SOURCES.get(source)
        if not mod:
            report.skipped[source] = "unknown source"
            continue
        label = LABELS[source]
        rows: list[dict] = []
        seen: set[str] = set()
        try:
            for query in industry.queries:
                remaining = cfg.max_results - len(rows)
                if remaining <= 0:
                    break
                log(f"{label}: searching \"{query}\" in {city}")
                got = mod.scrape_query(b, query, city, min(cfg.max_per_query, remaining), seen, log)
                if cfg.skip_sponsored:
                    got = [r for r in got if not r.get("sponsored")]
                for r in got:
                    r["query"] = query
                rows += got
                log(f"{label}: {len(got)} new from \"{query}\" ({len(rows)} total)")
                if on_rows:
                    on_rows(source, len(rows))
                b.pause()
            if cfg.deep_details and rows:
                log(f"{label}: opening up to {cfg.max_deep_per_source} listings for full details")
                mod.fill_details(b, rows, cfg.max_deep_per_source, log)
        except SourceBlocked as e:
            report.skipped[source] = str(e)
            log(f"{label}: skipped ({e}). Keeping the {len(rows)} rows already collected.")
        except Cancelled:
            report.rows += rows
            report.per_source[source] = len(rows)
            raise
        report.rows += rows
        report.per_source[source] = len(rows)
    return report
