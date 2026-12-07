from leadgen.normalize import (
    addresses_compatible,
    country_for_city,
    email_rank,
    is_generic_email,
    name_key,
    normalize_email,
    normalize_name,
    normalize_phone,
    normalize_website,
    parse_address,
    parse_count,
    parse_rating,
    split_emails,
)


# ---- phones

def test_us_phone_e164_and_type():
    p = normalize_phone("(512) 472-1234", "US", "google_maps")
    assert p and p.e164 == "+15124721234" and p.national == "(512) 472-1234" and p.source == "google_maps"


def test_phone_with_extension_and_tel_prefix():
    assert normalize_phone("tel:+1-512-472-1234 ext. 12").e164 == "+15124721234"
    assert normalize_phone("512.472.1234 x5").e164 == "+15124721234"


def test_toll_free_detected():
    assert normalize_phone("1-800-275-2273").type == "toll_free"


def test_invalid_phones_are_rejected():
    assert normalize_phone("123") is None
    assert normalize_phone("not a phone") is None
    assert normalize_phone("") is None


def test_european_phones_use_the_country():
    ch = normalize_phone("044 668 18 00", "CH")
    assert ch and ch.e164 == "+41446681800"
    assert normalize_phone("+49 30 901820").e164 == "+4930901820"


# ---- emails

def test_email_cleanup_and_junk():
    assert normalize_email("MAILTO:Info@Acme.com?subject=Hi") == "info@acme.com"
    assert normalize_email("logo@2x.png") is None
    assert normalize_email("noreply@acme.com") is None
    assert normalize_email("abc@sentry.io") is None
    assert normalize_email("your@acme.com") is None
    assert normalize_email("bad@") is None


def test_split_and_rank_emails():
    assert split_emails("a@acme.com; info@acme.com, a@acme.com") == ["a@acme.com", "info@acme.com"]
    assert is_generic_email("info@acme.com") and not is_generic_email("jane@acme.com")
    ranked = sorted(["info@gmail.com", "info@acme.com", "jane@acme.com", "bob@gmail.com"], key=lambda e: email_rank(e, "acme.com"))
    assert ranked == ["jane@acme.com", "info@acme.com", "bob@gmail.com", "info@gmail.com"]


# ---- websites

def test_website_https_tracking_and_domain():
    w = normalize_website("www.AcmePlumbing.com/?utm_source=gmb&gclid=x&page=2")
    assert w.url == "https://www.acmeplumbing.com?page=2" and w.domain == "acmeplumbing.com" and not w.is_listing


def test_google_redirect_unwrapped():
    w = normalize_website("https://www.google.com/aclk?sa=l&adurl=https://acme-hvac.com/landing%3Futm_campaign%3Dx")
    assert w.domain == "acme-hvac.com"
    assert normalize_website("https://www.google.com/url?q=https://acme.com/&sa=U").domain == "acme.com"


def test_listing_sites_flagged_and_ports_kept():
    assert normalize_website("https://www.facebook.com/acmeplumbing").is_listing
    assert normalize_website("https://acme.housecallpro.com/book").is_listing
    assert normalize_website("http://acme.com:8080/x").url == "http://acme.com:8080/x"
    assert normalize_website("https://shop.acme.co.uk").domain == "acme.co.uk"
    assert normalize_website("javascript:alert(1)") is None


# ---- names

def test_names():
    assert normalize_name("ACME HVAC & PLUMBING LLC - Yelp") == "Acme HVAC & Plumbing LLC"
    assert normalize_name("Smile DDS") == "Smile DDS"
    assert name_key("Acme Plumbing, LLC") == "acme plumbing"
    assert name_key("The Zürich Dental AG") == "zurich dental"


# ---- addresses

def test_us_address_full_and_street_only():
    a = parse_address("1200 Barton Springs Rd, Austin, TX 78704, United States")
    assert (a.street, a.city, a.state, a.postal_code, a.country) == ("1200 Barton Springs Rd", "Austin", "TX", "78704", "US")
    b = parse_address("1200 Barton Springs Rd, Austin, Texas")
    assert (b.city, b.state, b.postal_code) == ("Austin", "TX", "")
    c = parse_address("1200 Barton Springs Rd")  # Google street-only: no city is guessed
    assert (c.street, c.city) == ("1200 Barton Springs Rd", "")


def test_european_addresses():
    a = parse_address("Bahnhofstrasse 1, 8001 Zürich, Switzerland")
    assert (a.street, a.postal_code, a.city, a.country) == ("Bahnhofstrasse 1", "8001", "Zürich", "CH")
    b = parse_address("10 Downing St, London SW1A 2AA, UK")
    assert (b.postal_code, b.city, b.country) == ("SW1A 2AA", "London", "GB")


def test_address_compatibility():
    a = parse_address("100 Main St, Austin, TX 78701")
    assert addresses_compatible(a, parse_address("100 Main Street, Austin, TX"))
    assert not addresses_compatible(a, parse_address("100 Main St, Austin, TX 78702"))
    assert not addresses_compatible(a, parse_address("250 Main St, Austin, TX 78701"))


def test_country_for_city():
    assert country_for_city("Austin, TX") == "US"
    assert country_for_city("Zurich, Switzerland") == "CH"
    assert country_for_city("Berlin, Germany") == "DE"
    # Two letters that are also a US state mean the state ("Dover, DE" is Delaware): write the country out.
    assert country_for_city("Dover, DE") == "US"
    assert country_for_city("Vienna, AT") == "AT"
    assert country_for_city("Switzerland") == "CH"
    assert country_for_city("Miami") == "US"


# ---- counts

def test_counts_and_ratings():
    assert parse_count("3,914") == 3914
    assert parse_count("1.2K") == 1200
    assert parse_count("(94 reviews)") == 94
    assert parse_count("") is None
    assert parse_rating("4.8 stars 280 Reviews") == 4.8
    assert parse_rating("4,5") == 4.5
    assert parse_rating("9") is None
