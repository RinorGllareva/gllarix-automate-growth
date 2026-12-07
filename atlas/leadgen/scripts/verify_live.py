"""Live selector check: a tiny scrape (one query, a few results) per source, printed as a table.

    .venv\\Scripts\\python.exe scripts\\verify_live.py --city "Austin, TX" --query plumber --n 6 --sources google_maps yelp
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from leadgen.browser import Browser  # noqa: E402
from leadgen.config import Industry, load_settings  # noqa: E402
from leadgen.scrapers import scrape_all  # noqa: E402


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--city", default="Austin, TX")
    ap.add_argument("--query", default="plumber")
    ap.add_argument("--n", type=int, default=6)
    ap.add_argument("--deep", type=int, default=3)
    ap.add_argument("--sources", nargs="+", default=["google_maps", "yelp"])
    ap.add_argument("--captcha-wait", type=int, default=None)
    a = ap.parse_args()

    s = load_settings()
    s.scrape.sources, s.scrape.max_per_query, s.scrape.max_results, s.scrape.max_deep_per_source = a.sources, a.n, a.n, a.deep
    if a.captcha_wait is not None:
        s.browser.captcha_wait_seconds = a.captcha_wait
    ind = Industry(key="verify", label=a.query, queries=[a.query])
    with Browser(s.browser, s.scrape, ROOT) as b:
        rep = scrape_all(b, ind, a.city, s.scrape)
    print()
    for r in rep.rows:
        print(f"{r['source']:<12} {r['name'][:32]:<32} | {r.get('category','')[:14]:<14} | {r.get('phone','')[:16]:<16} | {r.get('website','')[:34]:<34} | {r.get('address','')[:48]:<48} | {r.get('rating','')} ({r.get('reviews','')})")
    print("\nper source:", rep.per_source, "skipped:", rep.skipped or "none")
    ok = {src: sum(1 for r in rep.rows if r["source"] == src and r["name"] and (r.get("phone") or r.get("website"))) for src in rep.per_source}
    print("rows with a name and a phone or website:", ok)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
