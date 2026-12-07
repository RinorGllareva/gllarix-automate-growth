"""Queue many jobs on the running server, e.g. every night from Windows Task Scheduler.

    .venv\\Scripts\\python.exe scripts\\queue_jobs.py scripts\\cities.example.txt

Each line of the file: industry | city   (blank lines and # comments are skipped). Jobs run one at a time;
Atlas shows the finished ones under Leads > Import > Get leads > "Ready to import".
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

import httpx
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent


def main() -> int:
    if len(sys.argv) < 2:
        print(__doc__)
        return 2
    load_dotenv(ROOT / ".env")
    key = os.environ.get("LEADGEN_API_KEY", "")
    url = os.environ.get("LEADGEN_URL", "http://127.0.0.1:8787")
    if not key:
        print("No LEADGEN_API_KEY in .env: start the server once (run_server.py) to create it.")
        return 2
    lines = Path(sys.argv[1]).read_text(encoding="utf-8").splitlines()
    queued = 0
    with httpx.Client(base_url=url, headers={"X-API-Key": key}, timeout=15) as client:
        for line in lines:
            line = line.split("#", 1)[0].strip()
            if not line:
                continue
            if "|" not in line:
                print(f"skipped (needs 'industry | city'): {line}")
                continue
            industry, city = (p.strip() for p in line.split("|", 1))
            try:
                r = client.post("/jobs", json={"industry": industry, "city": city})
            except httpx.HTTPError:
                print("The server isn't running. Start run_server.py first.")
                return 1
            if r.status_code == 429:
                print("Queue full; stopping here. The rest can go in tomorrow's run.")
                break
            if r.status_code != 202:
                print(f"{industry} | {city}: refused ({r.status_code}) {r.text[:200]}")
                continue
            queued += 1
            print(f"queued {r.json()['id']}: {industry} | {city}")
    print(f"{queued} jobs queued.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
