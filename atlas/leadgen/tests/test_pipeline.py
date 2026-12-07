from pathlib import Path

from leadgen.dedupe import SeenStore
from leadgen.pipeline import map_row, parse_row, run_pipeline, write_clean
from leadgen.sheet import read_sheet, write_raw


def row(**kw):
    base = {"source": "google_maps", "industry": "home_services", "search_city": "Austin, TX"}
    base.update(kw)
    return base


# ---- map / parse

def test_map_aliases_ignore_case_spaces_dashes(settings):
    mapped = map_row({"Business Name": "Acme", "Phone-Number": "512 472 1234", "WEB_SITE": "acme.com", "Zodiac": "x"}, settings.mapping.sheet_aliases, "home_services", "Austin, TX")
    assert mapped["name"] == "Acme" and mapped["phone"] == "512 472 1234" and mapped["industry"] == "home_services"
    assert "Zodiac" not in mapped and "zodiac" not in mapped
    # "WEB_SITE" -> "website" via the canonical name itself
    assert mapped.get("website") == "acme.com"


def test_parse_tags_phone_sources_and_numbers():
    p = parse_row(1, {"source": "yelp", "phone": "(512) 472-1234", "phone_site": "512-555-0100", "rating": "4.5", "reviews": "1.2K", "email": "a@acme.com; b@acme.com", "address": "1 Main St, Austin, TX 78701", "search_city": "Austin, TX"})
    assert p.phones_raw == [("(512) 472-1234", "yelp"), ("512-555-0100", "website")]
    assert p.rating == 4.5 and p.reviews == 1200 and p.address.postal_code == "78701" and p.country == "US"


# ---- dedupe

def test_same_phone_merges_and_yelp_phone_is_never_primary(settings):
    res = run_pipeline(
        [
            row(source="yelp", name="Acme Plumbing", phone="(512) 555-0199", address="100 Main St, Austin, TX 78701", rating="5.0", reviews="12", source_url="https://www.yelp.com/biz/acme"),
            row(name="ACME PLUMBING LLC", phone="(512) 472-1234; (512) 555-0199", address="100 Main St", rating="4.7", reviews="280", website="acmeplumbing.com", source_url="https://maps.google.com/x"),
        ],
        settings,
    )
    assert len(res.leads) == 1
    lead = res.leads[0]
    assert lead.merged_from == 2 and lead.sources == ["google_maps", "yelp"]
    assert lead.phone == "+15124721234" and lead.phone_source == "google_maps" and lead.phone_alt == ["+15125550199"]
    assert lead.reviews == 280 and lead.rating == 4.7  # from the record with the most reviews
    assert lead.name == "Acme Plumbing LLC" and lead.maps_url and lead.yelp_url
    assert res.duplicates[0]["records"] == 2


def test_same_domain_merges_only_with_compatible_addresses(settings):
    franchise = run_pipeline(
        [
            row(name="Mr. Rooter Plumbing of North Austin", phone="512-472-1111", website="https://www.mrrooter.com/north-austin", address="9 Oak St, Austin, TX 78758"),
            row(name="Mr. Rooter Plumbing of South Austin", phone="512-472-2222", website="https://www.mrrooter.com/south-austin", address="44 Elm St, Austin, TX 78745"),
        ],
        settings,
    )
    assert len(franchise.leads) == 2  # one domain, two branches
    same = run_pipeline(
        [
            row(name="Lone Star HVAC", phone="512-472-3333", website="lonestarhvac.com", address="5 Pine St, Austin, TX 78701"),
            row(source="yelp", name="Lonestar Heating and Air", phone="512-472-4444", website="https://lonestarhvac.com/?utm_source=yelp", address="5 Pine St, Austin, TX 78701"),
        ],
        settings,
    )
    assert len(same.leads) == 1


def test_toll_free_needs_compatible_addresses(settings):
    res = run_pipeline(
        [
            row(name="Roto Express Dallas", phone="1-800-275-2273", address="1 A St, Dallas, TX 75201"),
            row(name="Roto Express Houston", phone="1-800-275-2273", address="2 B St, Houston, TX 77002"),
        ],
        settings,
    )
    assert len(res.leads) == 2


def test_chain_website_phone_does_not_merge_branches(settings):
    # Seen live: two Reliant Plumbing branches, the chain site lists the HQ number, which is branch B's own number.
    res = run_pipeline(
        [
            row(name="Reliant Plumbing - Austin", phone="+15126754220", phone_site="+15122226029", address="12111 Menchaca Rd, Austin, TX 78748"),
            row(name="Reliant Plumbing", phone="+15122226029", phone_site="+15122226029", address="3705 San Antonio St, Austin, TX 78734"),
        ],
        settings,
    )
    assert len(res.leads) == 2


def test_fuzzy_name_merge_but_not_supply_store(settings):
    res = run_pipeline(
        [
            row(name="Austin Plumbing", phone="512-472-5555", address="10 Lamar Blvd, Austin, TX 78701"),
            row(source="yelp", name="Austin Plumbing Co.", email="office@austinplumbing.com", address="10 Lamar Blvd, Austin, TX 78701"),
            row(name="Austin Plumbing Supply", phone="512-472-6666", address="10 Lamar Blvd, Austin, TX 78701"),
        ],
        settings,
    )
    names = sorted(lead.name for lead in res.leads)
    assert names == ["Austin Plumbing", "Austin Plumbing Supply"]
    merged = next(lead for lead in res.leads if lead.name == "Austin Plumbing")
    assert merged.phone == "+15124725555" and merged.email == "office@austinplumbing.com"


def test_listing_site_is_never_a_dedupe_key(settings):
    res = run_pipeline(
        [
            row(name="Joe's Roofing", phone="512-472-7777", website="facebook.com/joesroofing", address="1 X St, Austin, TX 78701"),
            row(name="Bluebonnet Garage Doors", phone="512-472-8888", website="https://facebook.com/bluebonnet", address="2 Y St, Austin, TX 78702"),
        ],
        settings,
    )
    assert len(res.leads) == 2 and all(lead.website == "" for lead in res.leads)


# ---- contact check and seen store

def test_lead_without_phone_or_email_is_rejected(settings):
    res = run_pipeline([row(name="Ghost HVAC", phone="123", address="1 Z St, Austin, TX 78701"), row(name="")], settings)
    assert res.leads == []
    reasons = sorted(r["reason"] for r in res.rejected)
    assert reasons == ["no business name", "no valid phone or email"]


def test_seen_store_marks_already_sent(settings, tmp_path: Path):
    seen = SeenStore(tmp_path / "seen.sqlite3")
    rows = [row(name="Acme Plumbing", phone="(512) 472-1234", website="acmeplumbing.com", address="100 Main St, Austin, TX 78701")]
    first = run_pipeline(rows, settings, seen=seen)
    assert first.leads[0].status == "ready"
    seen.remember(first.leads[0], crm_id="L-1")
    again = run_pipeline([row(name="Acme Plumbing Inc", phone="512-472-1234")], settings, seen=seen)
    assert again.leads[0].status == "already_sent" and "phone +15124721234" in again.leads[0].reason
    other_zip = run_pipeline([row(name="Acme Plumbing", phone="512-472-9999", address="1 Far Rd, Austin, TX 78759")], settings, seen=seen)
    assert other_zip.leads[0].status == "ready"  # same name, different ZIP: a different branch
    assert seen.forget(first.leads[0]) >= 1
    assert run_pipeline(rows, settings, seen=seen).leads[0].status == "ready"
    seen.close()


def test_european_leads(settings):
    res = run_pipeline(
        [{"source": "google_maps", "name": "Zahnarztpraxis Muster", "phone": "044 668 18 00", "address": "Bahnhofstrasse 1, 8001 Zürich", "search_city": "Zurich, Switzerland", "industry": "dental_medspa"}],
        settings,
    )
    lead = res.leads[0]
    assert lead.phone == "+41446681800" and lead.country == "CH" and lead.postal_code == "8001" and lead.city == "Zürich"


# ---- sheet round trip

def test_sheet_round_trip_and_clean_workbook(settings, tmp_path: Path):
    rows = [row(name="=HYPERLINK(\"x\")", phone="512-472-1234", email="a@acme.com", query="plumber", rating=4.5, reviews=12)]
    xlsx, csv = write_raw(rows, tmp_path / "leads_raw.xlsx")
    for path in (xlsx, csv):
        back = read_sheet(path)
        assert back[0]["name"] == "=HYPERLINK(\"x\")" and back[0]["phone"] == "512-472-1234"
    res = run_pipeline(read_sheet(xlsx), settings)
    out = write_clean(res, tmp_path / "leads_clean.xlsx")
    from openpyxl import load_workbook

    wb = load_workbook(out)
    assert wb.sheetnames == ["Leads", "Duplicates merged", "Rejected"]
    assert wb["Leads"]["A2"].value == "ready"
