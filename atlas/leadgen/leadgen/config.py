"""Load config.yaml (+ .env) into typed settings, and resolve industries."""

from __future__ import annotations

import re
from pathlib import Path

import yaml
from dotenv import load_dotenv
from pydantic import BaseModel, Field

from .crm import CrmCfg

ROOT = Path(__file__).resolve().parent.parent


class ServerCfg(BaseModel):
    host: str = "127.0.0.1"
    port: int = 8787
    cors_origins: list[str] = []
    callback_allowlist: list[str] = []
    queue_max: int = 20


class BrowserCfg(BaseModel):
    headless: bool = False
    channel: str | None = "chrome"
    executable_path: str | None = None
    profile_dir: str = ".browser-profile"
    locale: str = "en-US"
    extensions: list[str] = []
    captcha_wait_seconds: int = 180


class ScrapeCfg(BaseModel):
    sources: list[str] = ["google_maps", "yelp"]
    max_per_query: int = 20
    max_results: int = 100
    deep_details: bool = True
    max_deep_per_source: int = 60
    delay_min: float = 0.9
    delay_max: float = 2.2
    skip_sponsored: bool = False


class EnrichCfg(BaseModel):
    enabled: bool = True
    concurrency: int = 4
    timeout_seconds: float = 12
    max_pages_per_site: int = 4
    respect_robots: bool = True
    user_agent: str = "GllarixLeadGen/1.0 (+https://gllarix.com)"
    contact_paths: list[str] = ["/contact", "/contact-us", "/about"]
    allow_private_hosts: bool = False
    max_bytes: int = 1_500_000


class PipelineCfg(BaseModel):
    require_contact: bool = True
    fuzzy_threshold: int = 92
    fuzzy_threshold_no_street: int = 96
    phone_priority: list[str] = ["google_maps", "website", "yelp"]
    source_priority: list[str] = ["google_maps", "yelp", "sheet"]
    default_country: str = "US"
    seen_db: str = "data/seen.sqlite3"
    list_separator: str = "; "


class MappingCfg(BaseModel):
    sheet_aliases: dict[str, list[str]] = {}


class Industry(BaseModel):
    key: str
    label: str
    atlas_list: str = "trades"
    aliases: list[str] = []
    queries: list[str]
    keywords: list[str] = []


class Settings(BaseModel):
    server: ServerCfg = Field(default_factory=ServerCfg)
    browser: BrowserCfg = Field(default_factory=BrowserCfg)
    scrape: ScrapeCfg = Field(default_factory=ScrapeCfg)
    enrich: EnrichCfg = Field(default_factory=EnrichCfg)
    pipeline: PipelineCfg = Field(default_factory=PipelineCfg)
    mapping: MappingCfg = Field(default_factory=MappingCfg)
    crm: CrmCfg = Field(default_factory=CrmCfg)
    industries: list[Industry] = []

    def path(self, relative: str) -> Path:
        """A path from the config, relative to the project folder."""
        p = Path(relative)
        return p if p.is_absolute() else ROOT / p


def load_settings(path: str | Path | None = None) -> Settings:
    """Read config.yaml (default: next to the project) and .env."""
    load_dotenv(ROOT / ".env")
    cfg_path = Path(path) if path else ROOT / "config.yaml"
    raw = yaml.safe_load(cfg_path.read_text(encoding="utf-8")) if cfg_path.exists() else {}
    return Settings.model_validate(raw or {})


def _norm(text: str) -> str:
    return re.sub(r"[\s_\-]+", " ", text.strip().lower())


def resolve_industry(settings: Settings, text: str) -> Industry:
    """An industry by key, label or alias; free text (e.g. "roofers") becomes a one-query custom industry."""
    wanted = _norm(text)
    if not wanted:
        raise ValueError("Pick an industry.")
    for ind in settings.industries:
        if wanted in {_norm(ind.key), _norm(ind.label), *(_norm(a) for a in ind.aliases)}:
            return ind
    key = re.sub(r"[^a-z0-9]+", "_", wanted).strip("_")[:40] or "custom"
    return Industry(key=f"custom_{key}", label=text.strip(), atlas_list="trades", queries=[text.strip()])
