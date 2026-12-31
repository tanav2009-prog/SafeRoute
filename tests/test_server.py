import json
import threading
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


if __name__ == "__main__":
    unittest.main()
