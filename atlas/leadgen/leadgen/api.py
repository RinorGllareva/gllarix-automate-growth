"""HTTP API for the "Get leads" button. Every route except /health needs the X-API-Key header.

Atlas (or any CRM) starts a job, polls GET /jobs/{id}, then pulls GET /jobs/{id}/leads and confirms what it
imported with POST /jobs/{id}/ack, so the next job skips those businesses.
"""

from __future__ import annotations

import hashlib
import hmac
import ipaddress
import json
import os
from contextlib import asynccontextmanager
from pathlib import Path
from urllib.parse import urlparse

import httpx
from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, Field, field_validator

from . import __version__
from .config import Settings, resolve_industry
from .dedupe import SeenStore
from .jobs import Job, JobManager, QueueFull
from .models import Lead
from .runner import JobSpec, Scraper, browser_scraper
from .scrapers import SOURCES

FILE_TYPES = {
    "raw_xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "raw_csv": "text/csv",
    "clean_xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "leads_json": "application/json",
    "summary": "application/json",
}
DELIVERABLE = ("ready", "dry_run")


class JobIn(BaseModel):
    industry: str = Field(min_length=2, max_length=60)
    city: str = Field(min_length=2, max_length=100)
    max_results: int | None = Field(default=None, ge=1, le=300)
    sources: list[str] | None = None
    callback_url: str | None = Field(default=None, max_length=500)

    @field_validator("sources")
    @classmethod
    def known_sources(cls, v: list[str] | None) -> list[str] | None:
        if v is not None:
            bad = [s for s in v if s not in SOURCES]
            if bad or not v:
                raise ValueError(f"sources must be some of {sorted(SOURCES)}")
        return v

    @field_validator("city", "industry")
    @classmethod
    def plain_text(cls, v: str) -> str:
        v = " ".join(v.split())
        if any(c in v for c in "<>{}\\"):
            raise ValueError("letters, numbers, spaces and , . ' - only")
        return v


class AckIn(BaseModel):
    """Which leads (indexes into GET /jobs/{id}/leads) the CRM imported. Empty = all deliverable leads."""

    indexes: list[int] | None = None
    crm_ids: dict[str, str] = {}  # index (as text) -> id in the CRM, optional


def is_loopback(host: str) -> bool:
    if host in ("localhost",):
        return True
    try:
        return ipaddress.ip_address(host).is_loopback
    except ValueError:
        return False


def callback_allowed(url: str, allowlist: list[str]) -> bool:
    u = urlparse(url)
    host = (u.hostname or "").lower()
    if u.scheme not in ("http", "https") or not host or host not in [h.lower() for h in allowlist]:
        return False
    return u.scheme == "https" or is_loopback(host)


def sign(body: bytes, secret: str) -> str:
    return "sha256=" + hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()


def create_app(settings: Settings, api_key: str | None = None, scraper: Scraper = browser_scraper, live: bool = False, jobs_dir: Path | None = None) -> FastAPI:
    key = api_key if api_key is not None else os.environ.get("LEADGEN_API_KEY", "")
    if not key:
        raise RuntimeError("Set LEADGEN_API_KEY in .env (the server never runs without a key).")
    callbacks: dict[str, str] = {}

    def notify(job: Job) -> None:
        url = callbacks.pop(job.id, None)
        if not url:
            return
        body = json.dumps({"id": job.id, "status": job.status, "counts": job.counts}).encode()
        try:
            httpx.post(url, content=body, timeout=10, follow_redirects=False, headers={"Content-Type": "application/json", "X-Leadgen-Signature": sign(body, key)})
        except httpx.HTTPError:
            pass

    manager = JobManager(settings, jobs_dir or settings.path("jobs"), scraper=scraper, on_finish=notify, live=live)

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        yield
        manager.stop()

    app = FastAPI(title="Gllarix Lead Gen", version=__version__, lifespan=lifespan)
    app.state.manager = manager

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.server.cors_origins,
        allow_methods=["GET", "POST"],
        allow_headers=["X-API-Key", "Content-Type"],
        max_age=600,
        allow_private_network=True,  # Chrome's Private Network Access, only for the allowed origins above
    )

    def auth(x_api_key: str = Header(default="")) -> None:
        if not hmac.compare_digest(x_api_key.encode(), key.encode()):
            raise HTTPException(401, "missing or wrong X-API-Key")

    def job_or_404(job_id: str) -> Job:
        job = manager.get(job_id)
        if not job:
            raise HTTPException(404, "no such job")
        return job

    def leads_of(job: Job) -> list[dict]:
        path = job.files.get("leads_json")
        if not path or not Path(path).exists():
            return []
        return json.loads(Path(path).read_text(encoding="utf-8"))

    @app.get("/health")
    def health() -> dict:
        return {"ok": True, "version": __version__, "busy": manager.busy(), "crm_mode": "live" if live else "dry_run"}

    @app.get("/industries", dependencies=[Depends(auth)])
    def industries() -> list[dict]:
        return [{"key": i.key, "label": i.label, "atlas_list": i.atlas_list, "queries": i.queries} for i in settings.industries]

    @app.post("/jobs", status_code=202, dependencies=[Depends(auth)])
    def create_job(body: JobIn) -> dict:
        if body.callback_url and not callback_allowed(body.callback_url, settings.server.callback_allowlist):
            raise HTTPException(422, "callback_url host is not in server.callback_allowlist (https only, http for localhost)")
        ind = resolve_industry(settings, body.industry)
        try:
            job = manager.submit(JobSpec(industry=ind.key if not ind.key.startswith("custom_") else body.industry, city=body.city, max_results=body.max_results, sources=body.sources))
        except QueueFull as e:
            return JSONResponse({"detail": str(e)}, status_code=429, headers={"Retry-After": "60"})
        if body.callback_url:
            callbacks[job.id] = body.callback_url
        return job.public()

    @app.get("/jobs", dependencies=[Depends(auth)])
    def list_jobs(limit: int = 20) -> list[dict]:
        return [j.public() for j in manager.list(min(max(limit, 1), 100))]

    @app.get("/jobs/{job_id}", dependencies=[Depends(auth)])
    def get_job(job_id: str) -> dict:
        return job_or_404(job_id).public()

    @app.post("/jobs/{job_id}/cancel", dependencies=[Depends(auth)])
    def cancel_job(job_id: str) -> dict:
        job_or_404(job_id)
        return manager.cancel(job_id).public()

    @app.get("/jobs/{job_id}/leads", dependencies=[Depends(auth)])
    def job_leads(job_id: str, all: bool = False) -> dict:
        job = job_or_404(job_id)
        if job.status != "done":
            raise HTTPException(409, f"job is {job.status}")
        rows = leads_of(job)
        items = [dict(r, index=i) for i, r in enumerate(rows) if all or r.get("status") in DELIVERABLE]
        return {"id": job.id, "industry": job.industry, "atlas_list": job.atlas_list, "city": job.spec.get("city"), "count": len(items), "leads": items}

    @app.post("/jobs/{job_id}/ack", dependencies=[Depends(auth)])
    def ack(job_id: str, body: AckIn) -> dict:
        job = job_or_404(job_id)
        rows = leads_of(job)
        wanted = body.indexes if body.indexes is not None else [i for i, r in enumerate(rows) if r.get("status") in DELIVERABLE]
        seen = SeenStore(settings.path(settings.pipeline.seen_db))
        n = 0
        try:
            for i in wanted:
                if 0 <= i < len(rows):
                    seen.remember(Lead.from_row(rows[i], settings.pipeline.list_separator), body.crm_ids.get(str(i), "atlas"))
                    n += 1
        finally:
            seen.close()
        manager.mark_acked(job, n)
        return {"remembered": n}

    @app.get("/jobs/{job_id}/files/{label}", dependencies=[Depends(auth)])
    def job_file(job_id: str, label: str):
        job = job_or_404(job_id)
        if label not in FILE_TYPES or label not in job.files:
            raise HTTPException(404, "no such file")
        path = Path(job.files[label])
        jobs_root = (jobs_dir or settings.path("jobs")).resolve()
        if not path.resolve().is_relative_to(jobs_root) or not path.exists():
            raise HTTPException(404, "no such file")
        return FileResponse(path, media_type=FILE_TYPES[label], filename=f"{job.id}-{path.name}")

    return app
