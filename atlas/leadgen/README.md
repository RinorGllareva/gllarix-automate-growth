# Gllarix Lead Gen

Finds local businesses on **Google Maps** and **Yelp**, visits each business's own website for emails, phones and
(best-effort) the owner's name, cleans and de-duplicates everything, and hands callable leads to **Atlas**, so the
sales team always has a fresh list.

```
Atlas "Get leads"  ──POST /jobs──▶  this service (127.0.0.1:8787, this PC)
                                       │ 1. visible Chrome: Google Maps + Yelp  → leads_raw.xlsx / .csv
                                       │ 2. each business's website (httpx)     → emails, site phone, owner
                                       │ 3. read the sheet back → map → parse → normalize → dedupe
                                       │ 4. skip businesses already imported (data/seen.sqlite3)
                                       ▼ 5. leads_clean.xlsx, leads.json, summary.json
Atlas polls GET /jobs/{id} ──▶ GET /jobs/{id}/leads ──▶ Atlas import (duplicates, opt-out, list, cadence)
                          ──▶ POST /jobs/{id}/ack  (remember them, so the next run brings new ones only)
```

## Setup (Windows, once)

```powershell
cd C:\Users\Victus\OneDrive\Desktop\Gllarix\gllarix-automate-growth\atlas\leadgen
py -3.14 -m venv .venv            # 3.10+ works; 3.14 is what was tested
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
copy .env.example .env            # optional: the server creates the API key itself
```

Google Chrome must be installed (it is used directly, `browser.channel: chrome`). No Playwright browser download
is needed. **Brave** instead: in `config.yaml` set `channel: null` and
`executable_path: "C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe"`.

The browser uses its own profile in `.browser-profile/` (not your normal Chrome profile). Cookie choices and any
captcha you solve are remembered there.

## Where it runs (and why not on Vercel)

Atlas can live on Vercel; Lead Gen cannot. It drives a real, visible Chrome window, jobs take 10–25 minutes, and
Google blocks data-centre addresses much faster than a normal office connection. Vercel functions have no
screen, stop after a few minutes and run on data-centre IPs. So Lead Gen runs on this PC, and the Atlas page
(local or on Vercel) talks to it at `http://127.0.0.1:8787` straight from your browser:

- add the Vercel address of Atlas to `server.cors_origins` in `config.yaml` (e.g. `https://atlas-xyz.vercel.app`);
- the API key is typed once into Atlas's Get leads settings and stays in that browser; nothing goes into Vercel's
  environment variables;
- Chrome allows an https page to call `127.0.0.1` (the service answers Chrome's Private Network Access check).
  Use Chrome or Edge for this; Safari and Firefox may refuse.
- `atlas/.vercelignore` keeps this folder out of Vercel deployments.

## Sources

Google Maps is the default source. Yelp is off: it hard-blocks automated browsers ("You have been blocked",
DataDome) even after a captcha is solved, and this tool does not evade bot protection. The licensed way to use
Yelp data is the Yelp Fusion API.

## Daily use: the Get leads button

**Local Atlas starts Lead Gen by itself.** When Atlas runs on this laptop (`npm run dev` in `atlas`, address
`http://atlas.localhost:8081`) and Lead Gen is off, clicking **Get leads** starts it in the background
(`atlas/leadGenPlugin.ts`), waits until it answers (a few seconds) and then searches. Only Atlas's own pages can
trigger that, and it only ever starts `run_server.py`. A deployed Atlas (Vercel) can't start programs, so there
Lead Gen must already be running (double-click `Start Lead Gen.cmd`, or put a shortcut to it in `shell:startup`).
The steps below are the manual way.

1. Start the service: double-click `run_server.py` or run `.\.venv\Scripts\python.exe run_server.py`.
   The first time, it writes a new `LEADGEN_API_KEY` into `.env` (it is never printed).
2. Atlas → **Leads → Import → Get leads → Settings**: address `http://127.0.0.1:8787`, API key = the
   `LEADGEN_API_KEY` value from `.env`. It is stored only in that browser.
3. Pick an industry and a city (`Austin, TX`, `Berlin, Germany`), press **Get leads**. A Chrome window opens and
   works on its own; leave it open. Atlas shows progress.
4. When it's done: **Review and import** → the normal import screens (duplicates against Atlas, opt-out list,
   list, owner, cadence) → Import. Atlas then tells this service which businesses it has, so running the same city
   again later finds new ones only.

Industries and the Atlas list they land in:

| Industry key | Searches | Atlas list |
|---|---|---|
| `home_services` | hvac contractor, plumber, roofing contractor, electrician, garage door repair | Trades |
| `law_firms` | personal injury lawyer, law firm, family law attorney, criminal defense attorney | Law firms |
| `dental_medspa` | dentist, dental clinic, cosmetic dentist, med spa | Dental & med spa |
| `realtors` | real estate agent, real estate broker, realtor | Realtors |
| anything else | the text itself (e.g. `roofers`) | Trades |

### Keep the lists full: overnight runs

Queue a batch of cities while nobody is calling; Atlas lists finished, not-yet-imported jobs under
**Get leads → Ready to import**.

```powershell
.\.venv\Scripts\python.exe scripts\queue_jobs.py scripts\cities.example.txt
```

Windows Task Scheduler, every night at 22:00 (the server must be running, e.g. started at logon):

```powershell
schtasks /Create /SC DAILY /ST 22:00 /TN "Gllarix Lead Gen queue" /TR "C:\Users\Victus\OneDrive\Desktop\Gllarix\gllarix-automate-growth\atlas\leadgen\.venv\Scripts\python.exe C:\Users\Victus\OneDrive\Desktop\Gllarix\gllarix-automate-growth\atlas\leadgen\scripts\queue_jobs.py C:\Users\Victus\OneDrive\Desktop\Gllarix\gllarix-automate-growth\atlas\leadgen\scripts\cities.txt"
```

Rotate cities (copy `cities.example.txt` to `cities.txt` and edit it): the same city twice in a row mostly returns
businesses Atlas already has, which are skipped.

## Command line

```powershell
.\.venv\Scripts\python.exe -m leadgen.cli run --industry law_firms --city "Dallas, TX" --max 50
.\.venv\Scripts\python.exe -m leadgen.cli run --industry dentists --city "Zurich, Switzerland" --sources google_maps
.\.venv\Scripts\python.exe -m leadgen.cli process --sheet my_list.xlsx --industry realtors --city "Phoenix, AZ"
.\.venv\Scripts\python.exe -m leadgen.cli serve              # same as run_server.py
.\.venv\Scripts\python.exe -m leadgen.cli seen               # how many businesses are remembered
.\.venv\Scripts\python.exe -m leadgen.cli seen --clear       # forget them (next runs may repeat leads)
.\.venv\Scripts\python.exe scripts\verify_live.py --city "Austin, TX" --query plumber --n 6   # selector check
```

`process` cleans any sheet (yours, a purchased list, an export): headers are matched by name
(`mapping.sheet_aliases` in `config.yaml`).

## Outputs (per job, in `jobs/<job id>/`)

| File | What |
|---|---|
| `leads_raw.xlsx` / `.csv` | Every scraped row, after the website visit. Written right after scraping too, so a crash never loses it. |
| `leads_clean.xlsx` | Sheet **Leads** (status, reason, phone E.164 + national, email + others, owner, address parts, rating, sources, links), **Duplicates merged** (what was merged with what), **Rejected** (with the reason). |
| `leads.json` | The Leads sheet as JSON (what Atlas pulls). |
| `summary.json` | Counts: scraped, unique, merged, ready, already sent, rejected, with phone, with email, per source, skipped sources. |
| `job.json` | Job status, stage, log (last 80 lines). |

Lead status: `ready` / `dry_run` (new, deliverable), `already_sent` (Atlas has it), `rejected` (no valid phone or
email), and with `--live`: `inserted`, `exists_in_crm`, `failed`.

## Configuration (`config.yaml`)

- `server`: address (keep `127.0.0.1`), allowed browser origins (Atlas), callback allowlist, queue size.
- `browser`: Chrome or Brave, headed (must stay `false` for captchas to be solvable), how long to wait for a person
  to solve a captcha (`captcha_wait_seconds`, then the source is skipped).
- `scrape`: sources, results per source (`max_results`), per query, how many listings to open for the full
  address (`max_deep_per_source`), pause range between actions.
- `enrich`: website visits: concurrency, timeout, pages per site, robots.txt, User-Agent, size cap.
- `pipeline`: fuzzy name thresholds, which source's phone wins, default country, the "already sent" database.
- `crm`: the REST connector for a future Atlas API (`docs/ATLAS_LEADS_API.md`). **Dry-run by default**; only
  `crm.dry_run: false` or `--live` sends anything. Field mapping, auth (bearer / header / basic from `.env`),
  retries with backoff, rate limit, lookup-before-insert.
- `industries`: add your own (key, label, Atlas list, search queries).

## How cleaning works

- **Phones** become E.164 (`+15125550100`) with libphonenumber, in the country of the searched city; extensions
  are dropped; type is recorded (toll-free, mobile...). Yelp phones are used last (often call-tracking numbers).
- **Emails** are lowercased, junk is removed (image names like `logo@2x.png`, sentry/wix/example addresses,
  noreply). The business's own-domain personal address ranks first, then own-domain generic (`info@`), then others.
- **Websites** lose tracking parameters; Google/Yelp redirect links are unwrapped; Facebook/Yelp/booking pages are
  kept as links but never used to find emails or to match businesses.
- **Duplicates** (union-find): same phone → same business, except toll-free numbers and numbers found on a website
  (chains share them), which also need compatible addresses; same website domain or email → only with compatible
  addresses (franchise branches stay separate); similar names (token sort ratio ≥ 92, ≥ 96 without a street number)
  only within the same ZIP / city. When rows merge, Google Maps fields win, gaps are filled from the others.
- **Owner names** come only from the site's structured data (schema.org founder/owner) or text like
  "Owner: Jane Smith", and must look like a person's name. Atlas marks them "unverified". Nothing is ever guessed.

## Live verification (1 Nov 2026, this PC, Chrome)

- Google Maps, "plumber in Austin, TX", 8 results: 8/8 with name, phone and website; the 4 opened listings with
  full address and ZIP.
- Full job "home services in Austin, TX", 25 per source: 25 scraped from Maps → 24 unique, 24 with phone,
  9 with email from their websites, 0 rejected; Yelp skipped (captcha not solved within the wait).
  Seven websites refused automated requests (Cloudflare 403); they are reported as `blocked`, not worked around.
- Atlas origin → service: CORS and Chrome's Private Network Access preflight pass; a wrong key gets 401.

## Untested / limits (honest list)

- **Yelp is effectively manual.** During verification Yelp served a DataDome captcha to the automated browser on
  every visit. The tool waits for a person to solve it in the open window and otherwise skips Yelp. Because of that
  the Yelp selectors (`leadgen/scrapers/js.py`) could **not** be checked live; parsing is unit-tested only. If Yelp
  matters, the clean route is the Yelp Fusion API (paid, licensed data).
- **Google can also show a captcha** ("unusual traffic") after many searches in a row. Same handling: solve it in
  the window or the source is skipped for that job. Keep runs to a few hundred results a day per PC.
- Google Maps markup changes every few months. `scripts\verify_live.py` shows in a minute whether selectors still
  work; all selectors are in one file (`leadgen/scrapers/js.py`).
- Sites behind bot protection (Cloudflare 403/429/503) give no email (`blocked`). The listing phone still makes
  the lead callable.
- The generic REST connector was tested against a mock server only; Atlas has no server API yet.
- Atlas's live "Get leads" click-through was tested with a component test against a fake server plus a real-browser
  CORS check, not with a real sign-in (local credentials were not used by the assistant). Try one small run
  (e.g. 10 per source) first.
- Europe: phone and address parsing is tested for DE/CH/UK/FR formats; Maps is searched in English (`hl=en`), so
  categories come back in English.
- Only one browser job runs at a time; 100 per source takes roughly 10–25 minutes.

## Security

- Listens on `127.0.0.1` only by default. Every route except `/health` needs `X-API-Key`; the server won't start
  without a key and refuses a non-loopback address unless the key is 24+ characters.
- Browser access only from the origins in `server.cors_origins` (Atlas).
- Website visits are SSRF-safe: http/https only; private, loopback, link-local, reserved and multicast addresses
  are refused, also after every redirect (followed by hand, max 5); HTML only; 1.5 MB cap; robots.txt respected.
- Spreadsheet cells starting with `= + - @` are neutralised (formula injection).
- Secrets only from `.env` (git-ignored), never logged. Callbacks only to allowlisted hosts, HMAC-SHA256 signed
  (`X-Leadgen-Signature: sha256=...` over the body, key = `LEADGEN_API_KEY`).
- **No bot-protection bypass**: no captcha solvers, no stealth or fingerprint spoofing, no proxy rotation, no
  logins. Blocked = a person solves it or the source is skipped.

## Legal and compliance (read before using the leads)

- **Terms of service.** Google Maps and Yelp terms do not allow automated collection. This tool is for internal,
  low-volume prospecting and the ToS risk was accepted knowingly. The licensed alternatives are the Google Places
  API and the Yelp Fusion API; Atlas already has a Places API connector for that.
- **Calling (US).** TCPA: no autodialers or prerecorded/AI voice calls to mobile numbers without prior consent;
  scrub against the National Do Not Call Registry and state lists (B2B numbers are not all exempt); respect state
  calling hours; honour opt-outs immediately (Atlas's opt-out list). Many states (e.g. CA, FL, WA, PA) need
  **all-party consent to record** — Atlas's scripts say "this call is recorded" in the opener.
- **Email (US).** CAN-SPAM: truthful sender and subject, a physical address, a working unsubscribe honoured within
  10 business days.
- **Europe.** GDPR applies to named people (owner names, personal emails): legitimate interest for B2B with a
  documented balancing test, tell people where you got their data (Art. 14) within a month, honour objections.
  Cold email to individuals and sole traders needs prior consent in most EU countries (ePrivacy); cold calls must
  respect national do-not-call lists (e.g. Robinson lists). Switzerland: UWG/DSG similar rules.
- Data is kept in `jobs/` and `data/` on this PC only; delete old job folders you no longer need.

## Tests

```powershell
.\.venv\Scripts\python.exe -m pytest -q
```

Covers normalisation, mapping, dedupe (incl. the chain-website-phone case seen live), the seen store, the sheet
round trip, the CRM connector (mock server: auth, retries on 429/5xx, 409 duplicates, 422, dry-run, lookup),
website enrichment (fake site: Cloudflare-protected and obfuscated emails, JSON-LD, robots.txt, redirects, PDFs,
403 bot protection, SSRF guard), scraper parsing (live-captured Maps cards), and the API + job queue end to end
with a fake scraper (auth, validation, queue limit, cancel, restart, ack → next run skips, CORS, callbacks).

## Project layout

```
leadgen/
  config.py      settings + industries          runner.py   one job end to end
  browser.py     Chrome, pauses, consent, captcha wait (no bypass)
  scrapers/      js.py (all selectors), parse.py (pure), google_maps.py, yelp.py, __init__.py (all sources)
  enrich.py      website visits (SSRF-safe) and contact extraction
  normalize.py   phones, emails, websites, names, addresses
  pipeline.py    map → parse → normalize → dedupe → clean workbook
  dedupe.py      clustering, merging, the "already sent" store
  crm.py         generic REST connector (dry-run default)
  jobs.py        queue, one job at a time, state on disk
  api.py         FastAPI for the Get leads button
  cli.py         run / process / serve / seen
scripts/         verify_live.py, queue_jobs.py, cities.example.txt
docs/            ATLAS_LEADS_API.md (future server-to-server contract)
examples/        sample_raw.csv (try: cli process --sheet examples\sample_raw.csv)
tests/
```
