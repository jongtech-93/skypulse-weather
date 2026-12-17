"""Vercel Python Serverless entrypoint for SkyPulse API routes."""

from __future__ import annotations

import json
import os
import sys
import urllib.parse
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler
from pathlib import Path

os.environ.setdefault("VERCEL", "1")

ROOT_DIR = str(Path(__file__).resolve().parent.parent)
if ROOT_DIR not in sys.path:
    sys.path.insert(0, ROOT_DIR)

import server  # noqa: E402


class handler(BaseHTTPRequestHandler):
    def _send_json(self, status: int, data: dict | list) -> None:
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        server.init_db()
        parsed = urllib.parse.urlparse(self.path)
        qs = urllib.parse.parse_qs(parsed.query)
        resp = server.dispatch_api_get(parsed.path, qs)
        if resp is None:
            self._send_json(HTTPStatus.NOT_FOUND, {"error": "Unknown API endpoint"})
            return
        status, payload = resp
        self._send_json(status, payload)

    def do_POST(self) -> None:
        server.init_db()
        parsed = urllib.parse.urlparse(self.path)
        status, payload = server.dispatch_api_post(parsed.path)
        self._send_json(status, payload)
