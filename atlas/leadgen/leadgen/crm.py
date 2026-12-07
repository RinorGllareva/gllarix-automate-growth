"""Generic, config-driven REST connector that creates leads in the CRM (Atlas), with dry-run, retries and lookup."""

from __future__ import annotations

import base64
import os
import random
import time
from dataclasses import dataclass, field
from typing import Any, Callable
from urllib.parse import quote

import httpx
from pydantic import BaseModel, Field

from .models import Lead


class AuthCfg(BaseModel):
    type: str = "bearer"  # bearer, header, basic, none
    token_env: str = "ATLAS_API_TOKEN"
    header_name: str = "X-API-Key"
    username_env: str = ""
    password_env: str = ""


class LookupCfg(BaseModel):
    enabled: bool = False
    # Tried in order; {phone} {email} {domain} are filled in (URL-encoded). A template whose value is empty is skipped.
    url_templates: list[str] = []
    # Dotted path in the JSON response that is truthy when the lead exists ("found", "data.0.id"…).
    found_path: str = "found"
    id_path: str = "id"


class CrmCfg(BaseModel):
    enabled: bool = True
    dry_run: bool = True
    base_url: str = ""
    create_endpoint: str = "/leads"
    method: str = "POST"
    payload_key: str | None = "lead"
    id_path: str = "id"
    auth: AuthCfg = Field(default_factory=AuthCfg)
    timeout_seconds: float = 15
    rate_limit_per_second: float = 5
    retries: int = 4
    backoff_seconds: float = 1.0
    max_backoff_seconds: float = 30
    list_separator: str = "; "
    # Canonical lead field -> CRM field ("address.city" creates nested objects).
    field_map: dict[str, str] = {}
    # Fixed fields; "{industry}", "{search_city}", "{atlas_list}" are filled in.
    static_fields: dict[str, Any] = {}
    # A 409 (or this status) means "already in the CRM": the response id is kept.
    duplicate_status: int = 409
    lookup: LookupCfg = Field(default_factory=LookupCfg)


@dataclass
class SendResult:
    status: str  # inserted, dry_run, failed, exists_in_crm
    crm_id: str = ""
    error: str = ""
    attempts: int = 0
    payload: dict = field(default_factory=dict)


def get_path(data: Any, path: str) -> Any:
    """ "data.lead.id" / "items.0.id" from parsed JSON, or None."""
    cur = data
    for part in [p for p in path.split(".") if p]:
        if isinstance(cur, dict):
            cur = cur.get(part)
        elif isinstance(cur, list) and part.isdigit() and int(part) < len(cur):
            cur = cur[int(part)]
        else:
            return None
    return cur


def _set_path(target: dict, path: str, value: Any) -> None:
    parts = path.split(".")
    for p in parts[:-1]:
        target = target.setdefault(p, {})
    target[parts[-1]] = value


class CrmConnector:
    """Creates leads one by one. One lead's failure never stops the batch."""

    def __init__(self, cfg: CrmCfg, client: httpx.Client | None = None, sleep: Callable[[float], None] = time.sleep) -> None:
        self.cfg = cfg
        self._sleep = sleep
        self._last = 0.0
        self._client = client or httpx.Client(timeout=cfg.timeout_seconds, follow_redirects=False)
        self._owns_client = client is None

    # ------------------------------------------------------------ payload

    def build_payload(self, lead: Lead, context: dict[str, str] | None = None) -> dict:
        """Map canonical fields to CRM fields, add static fields, wrap in payload_key."""
        ctx = {"industry": lead.industry, "search_city": lead.search_city, **(context or {})}
        body: dict = {}
        for canon, target in self.cfg.field_map.items():
            value = getattr(lead, canon, None)
            if isinstance(value, list):
                value = self.cfg.list_separator.join(str(v) for v in value) if value else None
            if value in (None, ""):
                continue
            _set_path(body, target, value)
        for target, value in self.cfg.static_fields.items():
            if isinstance(value, str):
                try:
                    value = value.format(**ctx)
                except (KeyError, IndexError, ValueError):
                    pass
            _set_path(body, target, value)
        return {self.cfg.payload_key: body} if self.cfg.payload_key else body

    # ------------------------------------------------------------ http

    def _headers(self) -> dict[str, str]:
        a = self.cfg.auth
        h = {"Accept": "application/json", "Content-Type": "application/json"}
        if a.type == "bearer":
            token = os.getenv(a.token_env, "")
            if token:
                h["Authorization"] = f"Bearer {token}"
        elif a.type == "header":
            token = os.getenv(a.token_env, "")
            if token:
                h[a.header_name] = token
        elif a.type == "basic":
            raw = f"{os.getenv(a.username_env, '')}:{os.getenv(a.password_env, '')}".encode()
            h["Authorization"] = "Basic " + base64.b64encode(raw).decode()
        return h

    def _throttle(self) -> None:
        if self.cfg.rate_limit_per_second <= 0:
            return
        gap = 1.0 / self.cfg.rate_limit_per_second
        wait = self._last + gap - time.monotonic()
        if wait > 0:
            self._sleep(wait)
        self._last = time.monotonic()

    def _request(self, method: str, url: str, json: dict | None = None) -> tuple[httpx.Response | None, str, int]:
        """Send with retries on network errors, 429 (honours Retry-After) and 5xx. Returns (response, error, attempts)."""
        attempts = 0
        error = ""
        for attempt in range(self.cfg.retries + 1):
            attempts += 1
            self._throttle()
            try:
                resp = self._client.request(method, url, json=json, headers=self._headers())
            except httpx.HTTPError as e:
                error = f"network: {type(e).__name__}"
                resp = None
            if resp is not None and resp.status_code != 429 and resp.status_code < 500:
                return resp, "", attempts
            if resp is not None:
                error = f"HTTP {resp.status_code}: {resp.text[:300]}"
            if attempt == self.cfg.retries:
                break
            delay = min(self.cfg.max_backoff_seconds, self.cfg.backoff_seconds * (2**attempt)) * (0.75 + random.random() / 2)
            if resp is not None and resp.status_code == 429:
                ra = resp.headers.get("Retry-After", "")
                if ra.isdigit():
                    delay = min(self.cfg.max_backoff_seconds, float(ra))
            self._sleep(delay)
        return None, error, attempts

    def _url(self, path: str) -> str:
        return self.cfg.base_url.rstrip("/") + "/" + path.lstrip("/")

    # ------------------------------------------------------------ operations

    def lookup(self, lead: Lead) -> str | None:
        """The CRM id when the lead already exists there (phone, email or domain), else None."""
        if not self.cfg.lookup.enabled:
            return None
        values = {"phone": lead.phone, "email": lead.email, "domain": lead.domain}
        for tpl in self.cfg.lookup.url_templates:
            keys = [k for k in values if "{" + k + "}" in tpl]
            if not keys or any(not values[k] for k in keys):
                continue
            url = self._url(tpl.format(**{k: quote(v or "", safe="") for k, v in values.items()}))
            resp, _err, _n = self._request("GET", url)
            if resp is None or resp.status_code >= 400:
                continue
            try:
                data = resp.json()
            except ValueError:
                continue
            if get_path(data, self.cfg.lookup.found_path):
                found_id = get_path(data, self.cfg.lookup.id_path)
                return str(found_id) if found_id not in (None, "") else "exists"
        return None

    def send(self, lead: Lead, context: dict[str, str] | None = None) -> SendResult:
        """Create one lead. Dry-run builds the payload and sends nothing."""
        payload = self.build_payload(lead, context)
        if self.cfg.dry_run:
            return SendResult("dry_run", payload=payload)
        existing = self.lookup(lead)
        if existing:
            return SendResult("exists_in_crm", crm_id=existing, payload=payload)
        resp, error, attempts = self._request(self.cfg.method.upper(), self._url(self.cfg.create_endpoint), json=payload)
        if resp is None:
            return SendResult("failed", error=error, attempts=attempts, payload=payload)
        data: Any = None
        try:
            data = resp.json()
        except ValueError:
            data = None
        if resp.status_code == self.cfg.duplicate_status:
            dup_id = get_path(data, self.cfg.id_path) if data is not None else None
            return SendResult("exists_in_crm", crm_id=str(dup_id or ""), attempts=attempts, payload=payload)
        if resp.status_code >= 400:
            return SendResult("failed", error=f"HTTP {resp.status_code}: {resp.text[:300]}", attempts=attempts, payload=payload)
        new_id = get_path(data, self.cfg.id_path) if data is not None else None
        return SendResult("inserted", crm_id=str(new_id or ""), attempts=attempts, payload=payload)

    def close(self) -> None:
        if self._owns_client:
            self._client.close()


def send_leads(leads: list[Lead], connector: CrmConnector | None, seen=None, context: dict[str, str] | None = None, on_progress: Callable[[int, int], None] | None = None) -> dict[str, int]:
    """Send every ready lead; set each lead's status, crm_id and reason. Inserted / existing leads go to the seen store.

    With no connector (insert disabled) ready leads stay "ready".
    """
    counts = {"inserted": 0, "dry_run": 0, "failed": 0, "exists_in_crm": 0}
    todo = [lead for lead in leads if lead.status == "ready"]
    for i, lead in enumerate(todo, start=1):
        if connector is None:
            continue
        res = connector.send(lead, context)
        lead.status, lead.crm_id = res.status, res.crm_id
        lead.reason = res.error or ("already in the CRM" if res.status == "exists_in_crm" else "")
        counts[res.status] = counts.get(res.status, 0) + 1
        if seen is not None and res.status in ("inserted", "exists_in_crm"):
            seen.remember(lead, res.crm_id)
        if on_progress:
            on_progress(i, len(todo))
    return counts
