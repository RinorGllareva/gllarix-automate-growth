"""A fake business website on localhost for enrichment tests."""

from __future__ import annotations

import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


def cf_encode(email: str, key: int = 0x42) -> str:
    return f"{key:02x}" + "".join(f"{ord(c) ^ key:02x}" for c in email)


HOME = """<!doctype html><html><head><title>Acme Plumbing</title>
<script type="application/ld+json">{"@context":"https://schema.org","@type":"Plumber","name":"Acme Plumbing",
"telephone":"+1 512-472-1234","founder":{"@type":"Person","name":"Jane Smith"}}</script></head>
<body><img src="/logo@2x.png"><p>Call us: <a href="tel:+15124721234">(512) 472-1234</a></p>
<p>Write to <span class="__cf_email__" data-cfemail="%CF%">[email protected]</span></p>
<p>Sales: sales [at] acmeplumbing [dot] com</p>
<p>Bug reports go to errors@sentry.io and logo@2x.png</p>
<a href="/contact-us">Contact us</a> <a href="/private">Private</a> <a href="/about">About</a>
<a href="https://www.facebook.com/acme">Facebook</a> <a href="/brochure.pdf">Brochure contact pdf</a></body></html>"""

CONTACT = """<!doctype html><html><body><h1>Contact</h1>
<a href="mailto:Office@AcmePlumbing.com?subject=Hi">Email the office</a>
<p>Emergency line: 512.472.9999</p></body></html>"""

ABOUT = """<html><body><p>Owner: John Carter, licensed since 1998.</p></body></html>"""

PRIVATE = """<html><body><a href="mailto:secret@acmeplumbing.com">secret</a></body></html>"""


class FakeSite:
    def __init__(self) -> None:
        self.hits: list[str] = []
        site = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def _send(self, code: int, body: str, ctype: str = "text/html; charset=utf-8", headers: dict | None = None) -> None:
                raw = body.encode()
                self.send_response(code)
                self.send_header("Content-Type", ctype)
                for k, v in (headers or {}).items():
                    self.send_header(k, v)
                self.send_header("Content-Length", str(len(raw)))
                self.end_headers()
                self.wfile.write(raw)

            def do_GET(self):  # noqa: N802
                site.hits.append(self.path)
                if self.path == "/robots.txt":
                    return self._send(200, "User-agent: *\nDisallow: /private\n", "text/plain")
                if self.path == "/":
                    return self._send(200, HOME.replace("%CF%", cf_encode("hello@acmeplumbing.com")))
                if self.path == "/contact-us":
                    return self._send(200, CONTACT)
                if self.path == "/about":
                    return self._send(200, ABOUT)
                if self.path == "/private":
                    return self._send(200, PRIVATE)
                if self.path == "/brochure.pdf":
                    return self._send(200, "%PDF-1.4 contact@acmeplumbing.com", "application/pdf")
                if self.path == "/cf":
                    return self._send(403, "Attention Required! | Cloudflare")
                if self.path == "/old":
                    return self._send(301, "", headers={"Location": "/"})
                self._send(404, "not found")

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}"
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)

    def __enter__(self) -> "FakeSite":
        self.thread.start()
        return self

    def __exit__(self, *exc) -> None:
        self.server.shutdown()
        self.server.server_close()
