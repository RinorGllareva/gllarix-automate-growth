"""Parsing of scraped cards. Inputs are copied from a live Google Maps run (Nov 2026)."""

from leadgen.scrapers import google_maps, yelp
from leadgen.scrapers.parse import maps_card, maps_details, phone_from_item_id, place_id, stars, yelp_card, yelp_details

LIVE_CARD = {
    "name": "Reliant Plumbing - Austin",
    "url": "https://www.google.com/maps/place/Reliant+Plumbing+-+Austin/data=!4m7!3m6!1s0x8644cbf98cf77c3b:0xd9fd1d041b132575!8m2!3d30.14!4d-97.83?authuser=0&hl=en",
    "website": "https://reliantplumbing.com/plumbing-projects-austin/?utm_source=google&utm_medium=website",
    "text": "Reliant Plumbing - Austin\nReliant Plumbing - Austin\n4.7(1,731)\nPlumber · 12111 Menchaca Rd\nOpen 24 hours · +1 512-675-4220\n\nWebsite\n\nDirections\n \n\nBook online",
    "stars": ["4.7 stars 1,731 Reviews"],
    "sponsored": False,
}


def test_maps_card_from_live_text():
    row = maps_card(LIVE_CARD)
    assert row["name"] == "Reliant Plumbing - Austin"
    assert row["category"] == "Plumber" and row["address"] == "12111 Menchaca Rd"
    assert row["phone"] == "+1 512-675-4220"
    assert row["website"].startswith("https://reliantplumbing.com/")
    assert (row["rating"], row["reviews"]) == (4.7, 1731)
    assert row["sponsored"] == ""


def test_maps_card_without_street_or_phone():
    row = maps_card({"name": "Plumb Masters, Inc.", "url": "u", "text": "Plumb Masters, Inc.\n4.8(442)\nPlumber\nClosed · Opens 8 AM Mon\nWebsite", "stars": []})
    assert row["category"] == "Plumber" and row["address"] == "" and row["phone"] == ""
    assert row["rating"] == "" and row["website"] == ""  # nothing invented


def test_maps_details_override_card():
    row = maps_card(LIVE_CARD)
    maps_details(row, {"address": "Address: 12111 Menchaca Rd, Austin, TX 78748, United States ", "phone": "+15126754220", "website": "", "category": "Plumber"})
    assert row["address"] == "12111 Menchaca Rd, Austin, TX 78748, United States"
    assert row["phone"] == "+15126754220" and row["website"].startswith("https://reliantplumbing.com/")


def test_ids_and_stars():
    assert place_id(LIVE_CARD["url"]) == "0x8644cbf98cf77c3b:0xd9fd1d041b132575"
    assert phone_from_item_id("phone:tel:+15126754220") == "+15126754220"
    assert stars("4.5 stars 1.2K Reviews") == (4.5, 1200)
    assert stars("") == (None, None)


def test_urls():
    assert google_maps.search_url("plumber", "Austin, TX") == "https://www.google.com/maps/search/plumber%20in%20Austin%2C%20TX?hl=en"
    assert yelp.search_url("plumber", "Austin, TX", 20) == "https://www.yelp.com/search?find_desc=plumber&find_loc=Austin%2C+TX&start=20"


def test_yelp_card_and_details():
    row = yelp_card({"name": "3. Joe's Plumbing", "url": "https://www.yelp.com/biz/joes-plumbing-austin?osq=plumber", "text": "Joe's Plumbing\n4.9 (212 reviews)\n(512) 555-0100", "stars": ["4.9 star rating"]})
    assert row["name"] == "Joe's Plumbing" and row["source_url"] == "https://www.yelp.com/biz/joes-plumbing-austin"
    assert row["rating"] == 4.9 and row["reviews"] == 212 and row["phone"] == "(512) 555-0100"
    yelp_details(row, {
        "phone": "(512) 555-0101",
        "website": "https://www.yelp.com/biz_redir?url=https%3A%2F%2Fjoesplumbing.example.com%2F&website_link_type=website",
        "ld_address": {"streetAddress": "100 Main St", "addressLocality": "Austin", "addressRegion": "TX", "postalCode": "78701", "addressCountry": "US"},
    })
    assert row["phone"] == "(512) 555-0101"
    assert row["website"] == "https://joesplumbing.example.com/"
    assert row["address"] == "100 Main St, Austin, TX 78701, US"
