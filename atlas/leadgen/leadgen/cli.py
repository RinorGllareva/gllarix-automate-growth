"""Command line: `run` a job now, `process` any sheet, `serve` the API for the "Get leads" button, `seen` memory."""

from __future__ import annotations

import argparse
import json
import os
import secrets
import sys
from datetime import datetime
from pathlib import Path

from .config import ROOT, load_settings, resolve_industry
from .dedupe import SeenStore
from .pipeline import run_pipeline, write_clean
from .sheet import read_sheet


def cmd_process(args: argparse.Namespace) -> int:
    settings = load_settings(args.config)
    sheet = Path(args.sheet)
    industry = resolve_industry(settings, args.industry).key if args.industry else ""
    seen = None if args.no_seen else SeenStore(settings.path(settings.pipeline.seen_db))
    result = run_pipeline(read_sheet(sheet), settings, industry=industry, search_city=args.city or "", seen=seen)
    out_dir = Path(args.out) if args.out else sheet.parent
    out = write_clean(result, out_dir / "leads_clean.xlsx", settings.pipeline.list_separator)
    (out_dir / "summary.json").write_text(json.dumps(result.counts, indent=2), encoding="utf-8")
    if seen:
        seen.close()
    print(json.dumps(result.counts, indent=2))
    print(f"Wrote {out}")
    return 0


def cmd_run(args: argparse.Namespace) -> int:
    from .runner import Hooks, JobSpec, run_job

    settings = load_settings(args.config)
    if args.live:
        print("LIVE mode: leads will be inserted into the CRM.")
    out = Path(args.out) if args.out else settings.path("jobs") / datetime.now().strftime("%Y%m%d-%H%M%S-cli")
    spec = JobSpec(industry=args.industry, city=args.city, max_results=args.max, sources=args.sources, live=args.live)
    res = run_job(spec, settings, out, Hooks(log=print, stage=lambda s, d: print(f"[{s}] {d}")))
    print(json.dumps(res.counts, indent=2))
    if res.skipped_sources:
        print("Skipped sources:", json.dumps(res.skipped_sources, indent=2))
    for label, path in res.files.items():
        print(f"{label:<11} {path}")
    return 0


def ensure_api_key() -> str:
    """The server never runs without a key. If .env has none, create one there (it is never printed)."""
    key = os.environ.get("LEADGEN_API_KEY", "")
    if key:
        return key
    key = secrets.token_urlsafe(32)
    env = ROOT / ".env"
    lines = env.read_text(encoding="utf-8").splitlines() if env.exists() else []
    lines = [ln for ln in lines if not ln.startswith("LEADGEN_API_KEY=")] + [f"LEADGEN_API_KEY={key}"]
    env.write_text("\n".join(lines) + "\n", encoding="utf-8")
    os.environ["LEADGEN_API_KEY"] = key
    print(f"Created a new LEADGEN_API_KEY in {env}. Paste it into Atlas > Lead sources > Get leads.")
    return key


def cmd_serve(args: argparse.Namespace) -> int:
    import uvicorn

    from .api import create_app, is_loopback

    settings = load_settings(args.config)
    host = args.host or settings.server.host
    port = args.port or settings.server.port
    key = ensure_api_key()
    if not is_loopback(host) and len(key) < 24:
        print("Refusing to listen on a network address without a strong LEADGEN_API_KEY (24+ characters).", file=sys.stderr)
        return 2
    if args.live:
        print("LIVE mode: jobs will insert leads into the CRM.")
    app = create_app(settings, api_key=key, live=args.live)
    print(f"Gllarix Lead Gen listening on http://{host}:{port}  (CRM: {'LIVE' if args.live else 'dry-run'})")
    uvicorn.run(app, host=host, port=port, log_level="warning")
    return 0


def cmd_seen(args: argparse.Namespace) -> int:
    settings = load_settings(args.config)
    seen = SeenStore(settings.path(settings.pipeline.seen_db))
    try:
        if args.clear:
            print(f"Forgot {seen.clear()} keys. The next jobs may return businesses you already have.")
        else:
            print(f"{seen.count()} businesses remembered as already sent ({settings.pipeline.seen_db}).")
    finally:
        seen.close()
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="leadgen", description="Gllarix Lead Gen")
    parser.add_argument("--config", help="path to config.yaml")
    sub = parser.add_subparsers(dest="cmd", required=True)

    r = sub.add_parser("run", help="scrape, enrich, clean and send one industry + city now")
    r.add_argument("--industry", required=True, help="home_services, law_firms, dental_medspa, realtors, or free text like 'roofers'")
    r.add_argument("--city", required=True, help="'Austin, TX' or 'Berlin, Germany'")
    r.add_argument("--max", type=int, help="max results per source (default from config)")
    r.add_argument("--sources", nargs="+", choices=["google_maps", "yelp"])
    r.add_argument("--out", help="output folder (default: jobs/<time>-cli)")
    r.add_argument("--live", action="store_true", help="really insert into the CRM (default: dry-run)")
    r.set_defaults(func=cmd_run)

    p = sub.add_parser("process", help="map, parse, normalize and dedupe a sheet (xlsx or csv)")
    p.add_argument("--sheet", required=True)
    p.add_argument("--industry", help="fills rows that have no industry")
    p.add_argument("--city", help="fills rows that have no search city, e.g. 'Austin, TX'")
    p.add_argument("--out", help="output folder (default: next to the sheet)")
    p.add_argument("--no-seen", action="store_true", help="don't check or use the already-sent memory")
    p.set_defaults(func=cmd_process)

    s = sub.add_parser("serve", help="run the API for the CRM's Get leads button")
    s.add_argument("--host", help="default 127.0.0.1 (this PC only)")
    s.add_argument("--port", type=int)
    s.add_argument("--live", action="store_true", help="jobs really insert into the CRM (default: dry-run)")
    s.set_defaults(func=cmd_serve)

    m = sub.add_parser("seen", help="how many businesses are remembered as already sent")
    m.add_argument("--clear", action="store_true", help="forget them all")
    m.set_defaults(func=cmd_seen)

    args = parser.parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    raise SystemExit(main())
