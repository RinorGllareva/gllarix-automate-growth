from pathlib import Path

import pytest

from leadgen.crm import CrmConnector, get_path, send_leads
from leadgen.dedupe import SeenStore
from leadgen.pipeline import run_pipeline
from tests.mock_crm import MockCrm


def leads(settings, names=("Acme Plumbing", "Bright Spark Electric")):
    rows = [
        {"source": "google_maps", "name": n, "phone": f"512-472-{1000 + i}", "website": f"{n.split()[0].lower()}.com", "address": f"{i + 1} Main St, Austin, TX 78701", "industry": "home_services", "search_city": "Austin, TX"}
        for i, n in enumerate(names)
    ]
    return run_pipeline(rows, settings).leads


@pytest.fixture
def crm_cfg(settings, monkeypatch):
    monkeypatch.setenv("ATLAS_API_TOKEN", "secret-token")
    cfg = settings.crm.model_copy(deep=True)
    cfg.dry_run = False
    cfg.backoff_seconds = 0
    cfg.rate_limit_per_second = 0
    return cfg


def connector(cfg, url):
    cfg.base_url = url
    return CrmConnector(cfg, sleep=lambda s: None)


def test_payload_mapping_nesting_lists_and_templates(settings):
    lead = leads(settings)[0]
    lead.phone_alt = ["+15125550100", "+15125550101"]
    body = CrmConnector(settings.crm).build_payload(lead, {"atlas_list": "trades"})
    assert set(body) == {"lead"}
    b = body["lead"]
    assert b["companyName"] == "Acme Plumbing" and b["phone"] == "+15124721000"
    assert b["address"] == {"street": "1 Main St", "city": "Austin", "region": "TX", "postalCode": "78701", "country": "US"}
    assert b["phoneAlt"] == "+15125550100; +15125550101"
    assert b["source"] == "Gllarix Lead Gen" and b["listType"] == "trades" and b["industry"] == "home_services" and b["searchCity"] == "Austin, TX"
    assert "email" not in b  # empty fields are left out


def test_dry_run_sends_nothing(settings):
    with MockCrm() as crm:
        cfg = settings.crm.model_copy(deep=True)
        cfg.base_url = crm.url
        conn = CrmConnector(cfg)
        counts = send_leads(leads(settings), conn)
        assert counts["dry_run"] == 2 and crm.requests == []


def test_insert_with_bearer_auth_and_seen_store(settings, crm_cfg, tmp_path: Path):
    seen = SeenStore(tmp_path / "seen.sqlite3")
    with MockCrm() as crm:
        conn = connector(crm_cfg, crm.url)
        first = leads(settings)
        counts = send_leads(first, conn, seen, {"atlas_list": "trades"})
        assert counts["inserted"] == 2 and [lead.crm_id for lead in first] == ["L-1", "L-2"]
        assert crm.created[0]["companyName"] == "Acme Plumbing" and crm.created[0]["listType"] == "trades"
        # second click: the pipeline marks them already sent, nothing is posted again
        again = run_pipeline([{"source": "google_maps", "name": "Acme Plumbing", "phone": "512-472-1000", "search_city": "Austin, TX"}], settings, seen=seen)
        assert again.leads[0].status == "already_sent"
        send_leads(again.leads, conn, seen)
        assert len(crm.created) == 2
    seen.close()


def test_wrong_token_is_a_permanent_failure(settings, crm_cfg, monkeypatch):
    monkeypatch.setenv("ATLAS_API_TOKEN", "wrong")
    with MockCrm() as crm:
        res = connector(crm_cfg, crm.url).send(leads(settings)[0])
        assert res.status == "failed" and "401" in res.error and res.attempts == 1


def test_retries_500_and_429_then_succeeds(settings, crm_cfg):
    with MockCrm() as crm:
        crm.fail_next_500 = 2
        crm.fail_next_429 = 1
        res = connector(crm_cfg, crm.url).send(leads(settings)[0])
        assert res.status == "inserted" and res.attempts == 4


def test_gives_up_after_retries(settings, crm_cfg):
    crm_cfg.retries = 2
    with MockCrm() as crm:
        crm.fail_next_500 = 10
        res = connector(crm_cfg, crm.url).send(leads(settings)[0])
        assert res.status == "failed" and res.attempts == 3 and "HTTP 500" in res.error


def test_422_is_permanent_and_does_not_stop_the_batch(settings, crm_cfg):
    with MockCrm() as crm:
        crm.reject_names = {"Acme Plumbing"}
        batch = leads(settings)
        counts = send_leads(batch, connector(crm_cfg, crm.url))
        assert counts == {"inserted": 1, "dry_run": 0, "failed": 1, "exists_in_crm": 0}
        failed = next(lead for lead in batch if lead.status == "failed")
        assert "422" in failed.reason and "companyName is invalid" in failed.reason


def test_lookup_skips_leads_already_in_the_crm(settings, crm_cfg, tmp_path: Path):
    seen = SeenStore(tmp_path / "seen.sqlite3")
    with MockCrm() as crm:
        crm.existing_phones = {"+15124721000": "L-77"}
        batch = leads(settings)
        counts = send_leads(batch, connector(crm_cfg, crm.url), seen)
        assert counts["exists_in_crm"] == 1 and counts["inserted"] == 1
        assert batch[0].status == "exists_in_crm" and batch[0].crm_id == "L-77"
        assert len(crm.created) == 1
        assert seen.match(batch[0])  # remembered, so it isn't looked up again next time
    seen.close()


def test_no_connector_leaves_leads_ready(settings):
    batch = leads(settings)
    send_leads(batch, None)
    assert all(lead.status == "ready" for lead in batch)


def test_get_path():
    assert get_path({"data": {"items": [{"id": 5}]}}, "data.items.0.id") == 5
    assert get_path({"a": 1}, "b.c") is None
