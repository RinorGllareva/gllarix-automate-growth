import asyncio

import pytest

from leadgen.config import EnrichCfg
from leadgen.enrich import BlockedHost, check_url, decode_cfemail, enrich_rows, extract_contacts, plausible_person
from tests.fake_site import HOME, cf_encode, FakeSite


def test_extract_from_home_page():
    html = HOME.replace("%CF%", cf_encode("hello@acmeplumbing.com"))
    got = extract_contacts(html, "https://acmeplumbing.com/", "US")
    assert "hello@acmeplumbing.com" in got.emails  # Cloudflare-protected
    assert "sales@acmeplumbing.com" in got.emails  # "sales [at] acmeplumbing [dot] com"
    assert not any(e.endswith("sentry.io") or "2x" in e for e in got.emails)  # junk filtered
    assert got.phones == ["+15124721234"]  # tel:, JSON-LD and text are the same number
    assert got.owner == "Jane Smith"  # JSON-LD founder
    assert "https://acmeplumbing.com/contact-us" in got.links and not any("facebook" in u for u in got.links)


def test_owner_from_text_and_mailto():
    got = extract_contacts('<p>Owner: John Carter</p><a href="mailto:a@b.com,c@d.com">x</a>', "https://x.com", "US")
    assert got.owner == "John Carter" and got.emails == ["a@b.com", "c@d.com"]


def test_owner_names_must_look_like_people():
    assert plausible_person("Jane Smith") and plausible_person("Dr. Ana de la Cruz") and plausible_person("Johnny Zeze")
    for bad in ["The Coolest", "Brad", "Acme Plumbing LLC", "Contact Us", "Team 512", "Our Team"]:
        assert not plausible_person(bad), bad
    got = extract_contacts('<script type="application/ld+json">{"@type":"LocalBusiness","founder":{"@type":"Person","name":"The Coolest"}}</script>', "https://x.com", "US")
    assert got.owner == ""


def test_bot_protection_is_reported_not_bypassed():
    with FakeSite() as site:
        rows = [{"name": "Shielded Co", "website": site.url + "/cf"}]
        enrich_rows(rows, EnrichCfg(allow_private_hosts=True, timeout_seconds=3))
        assert rows[0]["enrich_status"] == "blocked"
        assert site.hits.count("/cf") == 1  # asked once, no retries


def test_decode_cfemail():
    assert decode_cfemail(cf_encode("x@y.com", 0x13)) == "x@y.com"
    assert decode_cfemail("zz") == ""


def test_ssrf_guard():
    async def blocked(url):
        with pytest.raises(BlockedHost):
            await check_url(url, allow_private=False)

    for url in ["http://localhost:8080", "http://127.0.0.1/", "http://10.1.2.3/", "http://169.254.169.254/latest/meta-data", "http://[::1]/", "ftp://example.com/", "http://192.168.1.1", "http://0.0.0.0", "http://printer.local/"]:
        asyncio.run(blocked(url))
    asyncio.run(check_url("http://93.184.215.14/", allow_private=False))  # a public address passes


def test_crawl_fake_site_respects_robots_and_ranks():
    with FakeSite() as site:
        cfg = EnrichCfg(allow_private_hosts=True, timeout_seconds=5, max_pages_per_site=4)
        rows = [
            {"name": "Acme Plumbing", "website": site.url + "/old"},  # redirect to the homepage
            {"name": "Acme Plumbing (Yelp)", "website": site.url},  # same domain: crawled once
            {"name": "No Site Co", "website": ""},
            {"name": "FB Only", "website": "https://facebook.com/fbonly"},
        ]
        enrich_rows(rows, cfg)
        a, b, c, d = rows
        assert a["enrich_status"] == "ok" and b["enrich_status"] == "ok"
        emails = a["email"].split("; ")
        assert emails[0] == "hello@acmeplumbing.com" or emails[0].endswith("@acmeplumbing.com")
        assert "office@acmeplumbing.com" in emails  # from /contact-us (mailto, lowercased, query dropped)
        assert "secret@acmeplumbing.com" not in emails  # /private is disallowed by robots.txt
        assert "/private" not in site.hits  # robots.txt forbids it, so it is never fetched
        assert a["phone_site"] == "+15124721234" and a["owner_name"] == "Jane Smith" and a["email_source"] == "website"
        assert c["enrich_status"] == "no_website" and d["enrich_status"] == "skipped"
        assert site.hits.count("/") <= 2  # one crawl per domain (the redirect lands on / once)


def test_private_hosts_blocked_by_default():
    with FakeSite() as site:
        rows = [{"name": "Acme", "website": site.url}]
        enrich_rows(rows, EnrichCfg(timeout_seconds=3))
        assert rows[0]["enrich_status"] == "skipped" and site.hits == []


def test_non_html_is_ignored_and_failures_dont_stop_the_batch():
    with FakeSite() as site:
        cfg = EnrichCfg(allow_private_hosts=True, timeout_seconds=2)
        rows = [
            {"name": "PDF", "website": site.url + "/brochure.pdf"},
            {"name": "Dead", "website": "http://127.0.0.1:9/"},  # nothing listens on port 9
            {"name": "Acme", "website": site.url},
        ]
        enrich_rows(rows, cfg)
        assert rows[0]["enrich_status"] in ("ok", "unreachable")  # same domain as Acme: crawled from its homepage URL
        assert rows[1]["enrich_status"] == "unreachable"
        assert rows[2]["enrich_status"] == "ok"
