"""One job end to end: scrape -> raw sheet -> enrich -> raw sheet -> read back -> clean -> CRM -> outputs.

The raw sheet is written right after scraping, so a crash during enrichment never loses the scraped rows,
and cleaning always reads the sheet back (the same path a hand-made sheet takes with `leadgen process`).
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable

from .browser import Browser, Cancelled
from .config import Industry, Settings, resolve_industry
from .crm import CrmConnector, send_leads
from .dedupe import SeenStore
from .enrich import enrich_rows
from .normalize import country_for_city
from .pipeline import run_pipeline, write_clean
from .scrapers import ScrapeReport, scrape_all
from .sheet import read_sheet, write_raw

Scraper = Callable[[Industry, str, Settings, Callable[[str], None], Callable[[], bool]], ScrapeReport]


@dataclass
class JobSpec:
    industry: str
    city: str
    max_results: int | None = None  # per source
    sources: list[str] | None = None
    live: bool = False  # only the CLI / server flag can set this, never an API caller


@dataclass
class Hooks:
    log: Callable[[str], None] = print
    stage: Callable[[str, str], None] = lambda stage, detail: None
    cancelled: Callable[[], bool] = lambda: False


@dataclass
class JobResult:
    counts: dict = field(default_factory=dict)
    files: dict[str, str] = field(default_factory=dict)
    skipped_sources: dict[str, str] = field(default_factory=dict)
    industry: str = ""
    atlas_list: str = ""


def browser_scraper(industry: Industry, city: str, settings: Settings, log: Callable[[str], None], cancelled: Callable[[], bool]) -> ScrapeReport:
    """The real scraper: one visible browser for the whole job."""
    with Browser(settings.browser, settings.scrape, settings.path("."), log=log, cancelled=cancelled) as b:
        return scrape_all(b, industry, city, settings.scrape, log)


def run_job(spec: JobSpec, settings: Settings, out_dir: Path, hooks: Hooks | None = None, scraper: Scraper = browser_scraper) -> JobResult:
    hooks = hooks or Hooks()
    log = hooks.log
    settings = settings.model_copy(deep=True)
    if spec.max_results:
        settings.scrape.max_results = spec.max_results
    if spec.sources:
        settings.scrape.sources = spec.sources
    if spec.live:
        settings.crm.dry_run = False
    industry = resolve_industry(settings, spec.industry)
    city = spec.city.strip()
    region = country_for_city(city, settings.pipeline.default_country)
    out_dir.mkdir(parents=True, exist_ok=True)
    result = JobResult(industry=industry.key, atlas_list=industry.atlas_list)

    def check() -> None:
        if hooks.cancelled():
            raise Cancelled()

    # 1. Scrape
    hooks.stage("scraping", f"{industry.label} in {city}")
    report = scraper(industry, city, settings, log, hooks.cancelled)
    result.skipped_sources = report.skipped
    now = datetime.now(timezone.utc).isoformat(timespec="seconds")
    rows = report.rows
    for r in rows:
        r.setdefault("industry", industry.key)
        r.setdefault("search_city", city)
        r.setdefault("scraped_at", now)
    raw_xlsx = out_dir / "leads_raw.xlsx"
    write_raw(rows, raw_xlsx)
    result.files.update(raw_xlsx=str(raw_xlsx), raw_csv=str(raw_xlsx.with_suffix(".csv")))
    log(f"Scraped {len(rows)} rows ({', '.join(f'{k}: {v}' for k, v in report.per_source.items()) or 'no sources'}).")
    check()

    # 2. Enrich from each business's own website
    if settings.enrich.enabled and rows:
        hooks.stage("enriching", f"visiting websites of {len(rows)} businesses")
        enrich_rows(rows, settings.enrich, region_of=lambda r: region, on_progress=lambda i, n: hooks.stage("enriching", f"{i}/{n} websites"))
        write_raw(rows, raw_xlsx)
        found = sum(1 for r in rows if r.get("email"))
        log(f"Enrichment: {found} of {len(rows)} rows have an email.")
    check()

    # 3. Clean: read the sheet back, map, parse, normalize, dedupe, skip what was already sent
    hooks.stage("cleaning", "dedupe and normalize")
    seen = SeenStore(settings.path(settings.pipeline.seen_db))
    try:
        cleaned = run_pipeline(read_sheet(raw_xlsx), settings, industry=industry.key, search_city=city, seen=seen)
        log(f"Cleaning: {cleaned.counts['ready']} ready, {cleaned.counts['already_sent']} already sent, {cleaned.counts['rejected']} rejected, {cleaned.counts['merged_records']} duplicates merged.")
        check()

        # 4. CRM (dry-run unless --live)
        crm_counts: dict = {}
        if settings.crm.enabled and cleaned.ready:
            mode = "dry-run" if settings.crm.dry_run else "LIVE"
            hooks.stage("sending", f"{len(cleaned.ready)} leads to the CRM ({mode})")
            connector = CrmConnector(settings.crm)
            try:
                ctx = {"industry": industry.key, "atlas_list": industry.atlas_list, "search_city": city}
                crm_counts = send_leads(cleaned.ready, connector, seen=seen, context=ctx, on_progress=lambda i, n: hooks.stage("sending", f"{i}/{n}"))
            finally:
                connector.close()
            log(f"CRM ({mode}): " + ", ".join(f"{k} {v}" for k, v in crm_counts.items() if v))
    finally:
        seen.close()

    # 5. Outputs
    sep = settings.pipeline.list_separator
    clean_xlsx = write_clean(cleaned, out_dir / "leads_clean.xlsx", sep)
    leads_json = out_dir / "leads.json"
    leads_json.write_text(json.dumps([{**lead.as_row(sep), "atlas_list": industry.atlas_list} for lead in cleaned.leads], indent=1, ensure_ascii=False), encoding="utf-8")
    result.counts = {
        **cleaned.counts,
        "scraped": len(rows),
        "per_source": report.per_source,
        "crm": crm_counts,
        "crm_mode": "dry_run" if settings.crm.dry_run else "live",
    }
    summary = out_dir / "summary.json"
    summary.write_text(json.dumps({"industry": industry.key, "atlas_list": industry.atlas_list, "city": city, "counts": result.counts, "skipped_sources": result.skipped_sources}, indent=2), encoding="utf-8")
    result.files.update(clean_xlsx=str(clean_xlsx), leads_json=str(leads_json), summary=str(summary))
    hooks.stage("done", f"{cleaned.counts['ready']} new leads")
    return result
