"""API + job queue + runner end to end, with a fake scraper (no browser) and enrichment off."""

import time

import pytest
from fastapi.testclient import TestClient

from leadgen.api import callback_allowed, create_app, sign
from leadgen.browser import Cancelled
from leadgen.scrapers import ScrapeReport

KEY = "test-key-0123456789-abcdefghij"
H = {"X-API-Key": KEY}

ROWS = [
    {"source": "google_maps", "name": "Acme Plumbing", "address": "100 Main St, Austin, TX 78701", "phone": "+1 512-555-0100", "website": "https://acme.example.com/", "rating": 4.8, "reviews": 120, "source_url": "https://www.google.com/maps/place/a"},
    {"source": "yelp", "name": "ACME PLUMBING", "address": "100 Main St, Austin, TX 78701", "phone": "(512) 555-0100", "source_url": "https://www.yelp.com/biz/acme"},
    {"source": "google_maps", "name": "Bolt Electric", "address": "5 Oak Ave, Austin, TX 78702", "phone": "+1 512-555-0199"},
    {"source": "google_maps", "name": "Ghost Co", "address": "9 Elm St, Austin, TX 78703"},  # no phone or email -> rejected
]


def fake_scraper(industry, city, settings, log, cancelled):
    log(f"fake scrape {industry.key} {city}")
    return ScrapeReport(rows=[dict(r) for r in ROWS], per_source={"google_maps": 3, "yelp": 1}, skipped={})


def slow_scraper(industry, city, settings, log, cancelled):
    for _ in range(200):
        if cancelled():
            raise Cancelled()
        time.sleep(0.02)
    return ScrapeReport()


@pytest.fixture
def make(settings, tmp_path):
    def _make(scraper=fake_scraper, **server):
        s = settings.model_copy(deep=True)
        s.enrich.enabled = False
        s.pipeline.seen_db = str(tmp_path / "seen.sqlite3")
        s.server.cors_origins = ["http://atlas.localhost:8081"]
        for k, v in server.items():
            setattr(s.server, k, v)
        app = create_app(s, api_key=KEY, scraper=scraper, jobs_dir=tmp_path / "jobs")
        return TestClient(app), app.state.manager

    return _make


def wait(client, job_id, timeout=20):
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        job = client.get(f"/jobs/{job_id}", headers=H).json()
        if job["status"] not in ("queued", "running"):
            return job
        time.sleep(0.05)
    raise AssertionError("job did not finish")


def test_auth_and_health(make):
    client, _ = make()
    assert client.get("/health").json()["crm_mode"] == "dry_run"
    assert client.get("/jobs").status_code == 401
    assert client.get("/jobs", headers={"X-API-Key": "wrong"}).status_code == 401
    assert client.get("/industries", headers=H).status_code == 200


def test_create_job_validation(make):
    client, _ = make()
    assert client.post("/jobs", json={"industry": "law", "city": ""}, headers=H).status_code == 422
    assert client.post("/jobs", json={"industry": "law", "city": "Austin <script>"}, headers=H).status_code == 422
    assert client.post("/jobs", json={"industry": "law", "city": "Austin, TX", "sources": ["bing"]}, headers=H).status_code == 422
    assert client.post("/jobs", json={"industry": "law", "city": "Austin, TX", "max_results": 5000}, headers=H).status_code == 422
    assert client.post("/jobs", json={"industry": "law", "city": "Austin, TX", "callback_url": "https://evil.example.com/x"}, headers=H).status_code == 422


def test_full_job_then_leads_then_ack_then_rerun_skips(make):
    client, _ = make()
    r = client.post("/jobs", json={"industry": "trades", "city": "Austin, TX"}, headers=H)
    assert r.status_code == 202
    job = wait(client, r.json()["id"])
    assert job["status"] == "done", job
    assert job["atlas_list"] == "trades" and job["counts"]["ready"] == 2 and job["counts"]["rejected"] == 1
    assert job["counts"]["crm_mode"] == "dry_run" and job["counts"]["crm"]["dry_run"] == 2
    assert set(job["files"]) >= {"raw_xlsx", "raw_csv", "clean_xlsx", "leads_json", "summary"}
    assert not any("\\" in f or "/" in f for f in job["files"])  # labels only, no local paths

    leads = client.get(f"/jobs/{job['id']}/leads", headers=H).json()
    assert leads["count"] == 2 and leads["atlas_list"] == "trades"
    acme = next(lead for lead in leads["leads"] if lead["name"].lower().startswith("acme"))
    assert acme["phone"] == "+15125550100" and "yelp" in acme["sources"] and acme["merged_from"] == 2

    f = client.get(f"/jobs/{job['id']}/files/clean_xlsx", headers=H)
    assert f.status_code == 200 and f.content[:2] == b"PK"
    assert client.get(f"/jobs/{job['id']}/files/../../config", headers=H).status_code == 404

    assert client.post(f"/jobs/{job['id']}/ack", json={}, headers=H).json()["remembered"] == 2

    job2 = wait(client, client.post("/jobs", json={"industry": "trades", "city": "Austin, TX"}, headers=H).json()["id"])
    assert job2["counts"]["ready"] == 0 and job2["counts"]["already_sent"] == 2
    assert client.get(f"/jobs/{job2['id']}/leads", headers=H).json()["count"] == 0


def test_cancel_and_queue_limit(make):
    client, manager = make(scraper=slow_scraper, queue_max=2)
    a = client.post("/jobs", json={"industry": "law", "city": "Austin, TX"}, headers=H).json()
    b = client.post("/jobs", json={"industry": "law", "city": "Dallas, TX"}, headers=H).json()
    full = client.post("/jobs", json={"industry": "law", "city": "Houston, TX"}, headers=H)
    assert full.status_code == 429 and full.headers["Retry-After"] == "60"
    assert client.post(f"/jobs/{b['id']}/cancel", headers=H).json()["status"] == "cancelled"
    time.sleep(0.2)
    client.post(f"/jobs/{a['id']}/cancel", headers=H)
    assert wait(client, a["id"])["status"] == "cancelled"
    assert client.get(f"/jobs/{a['id']}/leads", headers=H).status_code == 409


def test_restart_marks_unfinished_jobs_failed(make, settings, tmp_path):
    client, manager = make(scraper=slow_scraper)
    job = client.post("/jobs", json={"industry": "law", "city": "Austin, TX"}, headers=H).json()
    manager.stop()
    time.sleep(0.3)
    # Simulate a crash: the file still says queued/running.
    import json as _json

    p = tmp_path / "jobs" / job["id"] / "job.json"
    d = _json.loads(p.read_text(encoding="utf-8"))
    d["status"] = "running"
    p.write_text(_json.dumps(d), encoding="utf-8")
    client2, _ = make()
    again = client2.get(f"/jobs/{job['id']}", headers=H).json()
    assert again["status"] == "failed" and "restarted" in again["error"]


def test_cors_and_private_network(make):
    client, _ = make()
    pre = client.options("/jobs", headers={"Origin": "http://atlas.localhost:8081", "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "x-api-key,content-type", "Access-Control-Request-Private-Network": "true"})
    assert pre.status_code == 200 and pre.headers["access-control-allow-origin"] == "http://atlas.localhost:8081"
    assert pre.headers.get("access-control-allow-private-network") == "true"
    bad = client.options("/jobs", headers={"Origin": "https://evil.example.com", "Access-Control-Request-Method": "POST", "Access-Control-Request-Private-Network": "true"})
    assert bad.status_code == 400 and "access-control-allow-origin" not in bad.headers  # the browser blocks it


def test_callback_rules_and_signature():
    allow = ["crm.example.com", "localhost"]
    assert callback_allowed("https://crm.example.com/hook", allow)
    assert callback_allowed("http://localhost:9000/hook", allow)
    assert not callback_allowed("http://crm.example.com/hook", allow)  # https only off-box
    assert not callback_allowed("https://evil.example.com/hook", allow)
    assert sign(b"{}", "k").startswith("sha256=") and sign(b"{}", "k") != sign(b"{}", "k2")


def test_server_needs_a_key(settings, tmp_path, monkeypatch):
    monkeypatch.delenv("LEADGEN_API_KEY", raising=False)
    with pytest.raises(RuntimeError):
        create_app(settings, api_key="", jobs_dir=tmp_path / "jobs")
