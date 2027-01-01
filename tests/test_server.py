import json
import threading
import tempfile
from pathlib import Path
import unittest
from http.server import ThreadingHTTPServer
from unittest.mock import patch
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from server import SafeRouteHandler


class CensusEndpointTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), SafeRouteHandler)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.url = f"http://127.0.0.1:{cls.server.server_port}/api/census"

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join()

    def test_key_storage(self):
        url = self.url.replace("/census", "/map-key")
        origin = url.split("/api")[0]

        def call(action, source=origin):
            headers = {"Content-Type": "application/json", "Origin": source}
            data = json.dumps({"action": action, "key": "test-key"}).encode()
            with urlopen(Request(url, data=data, headers=headers), timeout=5) as response:
                self.assertEqual(response.headers["Cache-Control"], "no-store")
                return json.load(response)["key"]

        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "config" / "maps-key"
            with patch("server.KEY_FILE", path):
                self.assertEqual(call("read"), "")
                call("save")
                self.assertEqual(path.stat().st_mode & 0o777, 0o600)
                self.assertEqual(call("read"), "test-key")
                with self.assertRaises(HTTPError) as error:
                    call("remove", "https://example.com")
                self.assertEqual(error.exception.code, 403)
                call("remove")
                self.assertFalse(path.exists())

    def request(self, body):
        request = Request(self.url, data=json.dumps(body).encode(), headers={"Content-Type": "application/json"})
        return urlopen(request, timeout=5)

    @patch("server.urlopen")
    def test_returns_census_matches(self, census):
        response = census.return_value.__enter__.return_value
        response.read.return_value = b'{"result":{"addressMatches":[{"matchedAddress":"100 MAIN ST"}]}}'
        with self.request({"address": "100 Main St, Example, GA 30000"}) as result:
            self.assertEqual(json.load(result)["matches"][0]["matchedAddress"], "100 MAIN ST")

    def test_rejects_invalid_address(self):
        with self.assertRaises(HTTPError) as error:
            self.request({"address": ""})
        self.assertEqual(error.exception.code, 400)

    @patch("server.urlopen", side_effect=URLError("unavailable"))
    def test_reports_census_outage(self, census):
        with self.assertRaises(HTTPError) as error:
            self.request({"address": "100 Main St, Example, GA 30000"})
        self.assertEqual(error.exception.code, 502)

    @patch("server.urlopen")
    def test_returns_work_zone_feed(self, work_zones):
        response = work_zones.return_value.__enter__.return_value
        response.read.return_value = b'{"feed_info":{"update_date":"2026-01-01"},"features":[]}'
        with urlopen(self.url.replace("/api/census", "/api/work-zones"), timeout=5) as result:
            self.assertEqual(json.load(result)["features"], [])

    @patch("server.urlopen")
    def test_rejects_invalid_work_zone_feed(self, work_zones):
        response = work_zones.return_value.__enter__.return_value
        response.read.return_value = b'{"features":"invalid"}'
        with self.assertRaises(HTTPError) as error:
            urlopen(self.url.replace("/api/census", "/api/work-zones"), timeout=5)
        self.assertEqual(error.exception.code, 502)


if __name__ == "__main__":
    unittest.main()
