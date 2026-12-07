"""A small fake CRM for tests: bearer auth, POST /leads (201 with id), GET /leads/lookup, injected failures."""

from __future__ import annotations

import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit


class MockCrm:
    def __init__(self, token: str = "secret-token") -> None:
        self.token = token
        self.created: list[dict] = []
        self.requests: list[tuple[str, str, dict | None]] = []
        self.fail_next_500 = 0  # the next N creates answer 500
        self.fail_next_429 = 0  # the next N creates answer 429 with Retry-After: 0
        self.reject_names: set[str] = set()  # creates with these names answer 422
        self.existing_phones: dict[str, str] = {}  # lookup hits
        mock = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args):  # quiet
                pass

            def _send(self, code: int, body: dict, headers: dict | None = None) -> None:
                raw = json.dumps(body).encode()
                self.send_response(code)
                self.send_header("Content-Type", "application/json")
                for k, v in (headers or {}).items():
                    self.send_header(k, v)
                self.send_header("Content-Length", str(len(raw)))
                self.end_headers()
                self.wfile.write(raw)

            def _authed(self) -> bool:
                if self.headers.get("Authorization") != f"Bearer {mock.token}":
                    self._send(401, {"error": "unauthorized"})
                    return False
                return True

            def do_GET(self):  # noqa: N802
                url = urlsplit(self.path)
                mock.requests.append(("GET", self.path, None))
                if not self._authed():
                    return
                if url.path == "/leads/lookup":
                    q = parse_qs(url.query)
                    phone = (q.get("phone") or [""])[0]
                    if phone in mock.existing_phones:
                        return self._send(200, {"found": True, "id": mock.existing_phones[phone]})
                    return self._send(200, {"found": False})
                self._send(404, {"error": "not found"})

            def do_POST(self):  # noqa: N802
                length = int(self.headers.get("Content-Length") or 0)
                body = json.loads(self.rfile.read(length) or b"{}")
                mock.requests.append(("POST", self.path, body))
                if not self._authed():
                    return
                if self.path != "/leads":
                    return self._send(404, {"error": "not found"})
                if mock.fail_next_429 > 0:
                    mock.fail_next_429 -= 1
                    return self._send(429, {"error": "slow down"}, {"Retry-After": "0"})
                if mock.fail_next_500 > 0:
                    mock.fail_next_500 -= 1
                    return self._send(500, {"error": "boom"})
                lead = body.get("lead") or {}
                if lead.get("companyName") in mock.reject_names:
                    return self._send(422, {"error": "companyName is invalid"})
                mock.created.append(lead)
                self._send(201, {"id": f"L-{len(mock.created)}", "status": "created"})

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}"
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)

    def __enter__(self) -> "MockCrm":
        self.thread.start()
        return self

    def __exit__(self, *exc) -> None:
        self.server.shutdown()
        self.server.server_close()
