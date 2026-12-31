"""Serve SafeRoute locally and forward U.S. address lookups to the Census Bureau."""

import json
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import URLError
from urllib.parse import urlencode
from urllib.request import urlopen

CENSUS_URL = "https://geocoding.geo.census.gov/geocoder/locations/onelineaddress"
WORK_ZONES_URL = "https://wzdx.wsdot.wa.gov/api/v4/WorkZoneFeed"
PROJECT_DIR = Path(__file__).resolve().parent


class SafeRouteHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(PROJECT_DIR), **kwargs)

    def do_GET(self):
        if self.path != "/api/work-zones":
            super().do_GET()
            return
        try:
            with urlopen(WORK_ZONES_URL, timeout=15) as response:
                result = json.load(response)
            if not isinstance(result.get("features"), list) or not isinstance(result.get("feed_info"), dict):
                raise ValueError("Invalid work-zone response")
        except (URLError, TimeoutError, ValueError, TypeError, AttributeError):
            self.send_error(502, "Work-zone data unavailable")
            return
        data = json.dumps(result).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def do_POST(self):
        if self.path != "/api/census":
            self.send_error(404)
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            self.send_error(400, "Invalid content length")
            return
        if not 0 < length <= 2048:
            self.send_error(400, "Invalid request size")
            return
        try:
            body = json.loads(self.rfile.read(length))
            address = body.get("address") if isinstance(body, dict) else None
            if not isinstance(address, str) or not address.strip() or len(address) > 500:
                raise ValueError("Invalid address")
        except (ValueError, UnicodeDecodeError):
            self.send_error(400, "Invalid address request")
            return

        params = urlencode({
            "address": address,
            "benchmark": "Public_AR_Current",
            "format": "json",
        })
        try:
            with urlopen(f"{CENSUS_URL}?{params}", timeout=10) as response:
                result = json.load(response)
            matches = result["result"]["addressMatches"]
            if not isinstance(matches, list):
                raise ValueError("Invalid Census response")
        except (URLError, TimeoutError, ValueError, KeyError, TypeError):
            self.send_error(502, "Census address lookup unavailable")
            return

        data = json.dumps({"matches": matches}).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)


if __name__ == "__main__":
    print("SafeRoute is running at http://127.0.0.1:8000", flush=True)
    ThreadingHTTPServer(("127.0.0.1", 8000), SafeRouteHandler).serve_forever()
