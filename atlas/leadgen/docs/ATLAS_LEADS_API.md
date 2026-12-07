# Atlas lead API (proposed contract)

What Gllarix Lead Gen calls once Atlas runs on Supabase. Until then Atlas is browser-only, so its
"Get leads" button pulls finished leads from this service (`GET /jobs/{id}/leads`) and runs them through
Atlas's own lead import instead (same duplicate, opt-out, country-rule and scoring checks). Nothing below is
needed for that.

Base URL: `https://<project>.supabase.co/functions/v1/atlas-api` (an Edge Function).

## Authentication

`Authorization: Bearer <ATLAS_API_TOKEN>`: a long random secret stored in the Edge Function's secrets and
in this service's `.env`. The function maps it to a service user ("Gllarix Lead Gen") so audit entries show
where leads came from. No other credentials are accepted.

## POST /leads: create one lead

Request:

```json
{
  "lead": {
    "companyName": "Acme Plumbing LLC",
    "phone": "+15124721234",
    "phoneAlt": "+15125550142",
    "email": "jane@acmeplumbing.com",
    "emailAlt": "info@acmeplumbing.com",
    "website": "https://acmeplumbing.com",
    "contactName": "Jane Smith",
    "industryDetail": "Plumber",
    "address": { "street": "1200 Barton Springs Rd", "city": "Austin", "region": "TX", "postalCode": "78704", "country": "US" },
    "rating": 4.8,
    "reviewsCount": 280,
    "links": { "googleMaps": "https://www.google.com/maps/place/…", "yelp": "https://www.yelp.com/biz/…" },
    "sourceChannels": "google_maps; yelp",
    "source": "Gllarix Lead Gen",
    "sourceKind": "scraper",
    "industry": "home_services",
    "listType": "trades",
    "searchCity": "Austin, TX",
    "status": "new"
  }
}
```

| Field | Type | Required | Notes |
|---|---|---|---|
| companyName | string | yes | |
| phone | string (E.164) | phone or email | primary number |
| phoneAlt, emailAlt | string, "; "-separated | no | |
| email | string | phone or email | |
| website | string (URL) | no | the business's own site, never a listing page |
| contactName | string | no | owner, only when the website states it |
| address.* | strings | no | `country` is ISO 3166 alpha-2 |
| rating / reviewsCount | number / integer | no | |
| listType | `trades` · `law` · `dental` · `realtors` | yes | which Atlas list (scoring, script, cadence) |
| industry, searchCity, source, sourceKind | string | yes | where the lead came from |

Atlas runs the same steps as its file import: match against existing leads, opt-out list, country rules,
scoring, owner assignment (round-robin by list).

Responses:

| Status | Body | Meaning |
|---|---|---|
| 201 | `{"id": "ld-…", "status": "created"}` | new lead |
| 409 | `{"id": "ld-…", "status": "exists"}` | matched an existing lead (phone, email, domain or name + ZIP); nothing changed |
| 422 | `{"error": "…"}` | invalid payload; not retried |
| 401 | | bad or missing token |
| 429 | `Retry-After: <seconds>` | rate limited; retried |
| 5xx | | retried with backoff |

Opted-out (suppressed) numbers answer `201` with `"status": "suppressed"`: the lead is kept for audit but
never queued for calls.

## GET /leads/lookup?phone=… | email=… | domain=…

`200 {"found": true, "id": "ld-…"}` or `200 {"found": false}`. Used before each insert so leads that
reached Atlas some other way are skipped.

## Rate limit

5 requests per second per token (the connector's default).
