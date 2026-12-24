"""Unit tests for the zero-dependency ExactPlaces Python SDK."""

from __future__ import annotations

from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import sys
import threading
import unittest
from urllib import parse as urllib_parse

SDK_ROOT = Path(__file__).resolve().parent.parent
if str(SDK_ROOT) not in sys.path:
    sys.path.insert(0, str(SDK_ROOT))

from exactplaces import ExactPlacesClient, ExactPlacesError, StaticMapMarker
from exactplaces.client import MAX_RESPONSE_BYTES, _SAFE_OPENER


class _MockAPIHandler(BaseHTTPRequestHandler):
    recorded: list[dict] = []

    def log_message(self, format: str, *args) -> None:  # noqa: A002
        return

    def _handle(self, method: str) -> None:
        parsed = urllib_parse.urlsplit(self.path)
        length = int(self.headers.get("Content-Length", "0"))
        raw_body = self.rfile.read(length).decode("utf-8") if length > 0 else ""
        parsed_body = json.loads(raw_body) if raw_body else None

        self.recorded.append(
            {
                "method": method,
                "path": parsed.path,
                "query": urllib_parse.parse_qs(parsed.query),
                "auth": self.headers.get("Authorization"),
                "body": parsed_body,
            }
        )

        if parsed.path == "/v1/rate-limit-test":
            self.send_response(429)
            self.send_header("Content-Type", "application/json")
            self.send_header("Retry-After", "42")
            self.end_headers()
            self.wfile.write(
                json.dumps({"error": "rate_limited", "message": "Too many requests"}).encode("utf-8")
            )
            return

        if parsed.path == "/v1/redirect-test":
            self.send_response(302)
            self.send_header("Location", "/v1/redirect-target")
            self.end_headers()
            return

        if parsed.path == "/v1/oversized-test":
            chunk = b"a" * (1024 * 1024)
            total = MAX_RESPONSE_BYTES + 1024
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(total))
            self.end_headers()
            written = 0
            try:
                while written < total:
                    piece = chunk[: min(len(chunk), total - written)]
                    self.wfile.write(piece)
                    written += len(piece)
            except (BrokenPipeError, ConnectionResetError):
                pass
            return

        response_payload = {
            "ok": True,
            "method": method,
            "path": parsed.path,
            "query": urllib_parse.parse_qs(parsed.query),
            "body": parsed_body,
        }
        encoded = json.dumps(response_payload).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(encoded)))
        self.end_headers()
        self.wfile.write(encoded)

    def do_GET(self) -> None:  # noqa: N802
        self._handle("GET")

    def do_POST(self) -> None:  # noqa: N802
        self._handle("POST")


class ExactPlacesClientTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), _MockAPIHandler)
        cls.port = cls.server.server_address[1]
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join(timeout=2)

    def setUp(self) -> None:
        _MockAPIHandler.recorded.clear()
        self.client = ExactPlacesClient(
            api_key="sk_live_test_secret_123",
            base_url=f"http://127.0.0.1:{self.port}",
            timeout=5.0,
        )

    def test_enforces_https_for_non_loopback(self) -> None:
        with self.assertRaises(ExactPlacesError) as ctx:
            ExactPlacesClient(api_key="sk_live_test", base_url="http://eu-api.exactplaces.com")
        self.assertEqual(ctx.exception.code, "insecure_base_url")

    def test_rejects_credentials_in_base_url(self) -> None:
        with self.assertRaises(ExactPlacesError) as ctx:
            ExactPlacesClient(api_key="sk_live_test", base_url="https://user:pass@eu-api.exactplaces.com")
        self.assertEqual(ctx.exception.code, "invalid_base_url")

    def test_sends_bearer_auth_never_query_param(self) -> None:
        res = self.client.search("Stephansplatz 1", lang="de", limit=5)
        self.assertTrue(res["ok"])
        last = _MockAPIHandler.recorded[-1]
        self.assertEqual(last["auth"], "Bearer sk_live_test_secret_123")
        self.assertNotIn("key", last["query"])
        self.assertEqual(last["path"], "/v1/search")
        self.assertEqual(last["query"]["q"], ["Stephansplatz 1"])

    def test_all_v2_endpoints(self) -> None:
        self.assertEqual(self.client.reverse(48.2082, 16.3738)["path"], "/v1/reverse")
        self.assertEqual(
            self.client.structured(street="Stephansplatz", postcode="1010", city="Wien")["path"],
            "/v1/structured",
        )
        self.assertEqual(
            self.client.validate(address="Stephansplatz 1, 1010 Wien", countrycode="AT")["path"],
            "/v1/validate",
        )
        self.assertEqual(
            self.client.deliverability(street="Stephansplatz", housenumber="1", countrycode="AT")["path"],
            "/v1/deliverability",
        )
        self.assertEqual(
            self.client.checkout_verify(address="Stephansplatz 1", order_value_eur=149.9)["path"],
            "/v1/checkout/verify",
        )
        self.assertEqual(
            self.client.batch([{"address": "Stephansplatz 1, Wien"}], enrich=True)["path"],
            "/v1/batch",
        )
        self.assertEqual(
            self.client.places_search(q="coffee", lat=48.2082, lon=16.3738)["path"],
            "/v1/places",
        )
        self.assertEqual(self.client.place_details("plc_vienna_01")["path"], "/v1/places/plc_vienna_01")
        self.assertEqual(
            self.client.route([[16.3738, 48.2082], [11.5820, 48.1351]], profile="car")["path"],
            "/v1/route",
        )
        self.assertEqual(
            self.client.trip([[16.3738, 48.2082], [16.38, 48.21], [16.36, 48.20]])["path"],
            "/v1/trip",
        )
        self.assertEqual(self.client.nearest(48.2082, 16.3738)["path"], "/v1/nearest")
        self.assertEqual(
            self.client.matrix([[16.3738, 48.2082]], [[11.5820, 48.1351]])["path"],
            "/v1/matrix",
        )
        self.assertEqual(
            self.client.isochrone(48.2082, 16.3738, [10, 20], profile="bicycle")["path"],
            "/v1/isochrone",
        )
        self.assertEqual(
            self.client.geofence(48.2082, 16.3738, [{"id": "z1", "coordinates": []}])["path"],
            "/v1/geofence",
        )
        self.assertEqual(
            self.client.delivery_zones(48.2082, 16.3738, [{"id": "d1", "max_minutes": 15}])["path"],
            "/v1/delivery-zones",
        )
        self.assertEqual(
            self.client.vrp([{"id": "v1"}], [{"id": "j1"}])["path"],
            "/v1/vrp",
        )
        self.assertEqual(
            self.client.elevation([[16.3738, 48.2082]])["path"],
            "/v1/elevation",
        )
        self.assertEqual(
            self.client.traffic_incidents(lat=48.2082, lon=16.3738, radius_m=5000)["path"],
            "/v1/traffic/incidents",
        )

    def test_static_map_url_rejects_secret_key(self) -> None:
        with self.assertRaises(ExactPlacesError) as ctx:
            self.client.static_map_url(lat=48.2082, lon=16.3738, zoom=13)
        self.assertEqual(ctx.exception.code, "secret_key_in_url")

        with self.assertRaises(ExactPlacesError) as ctx_tch:
            self.client.static_map_url(
                lat=48.2082,
                lon=16.3738,
                zoom=13,
                public_api_key="tch_live_legacy_secret_123",
            )
        self.assertEqual(ctx_tch.exception.code, "secret_key_in_url")

        url = self.client.static_map_url(
            lat=48.2082,
            lon=16.3738,
            zoom=13,
            markers=[StaticMapMarker(lat=48.2082, lon=16.3738, color="00E5FF", label="A")],
            public_api_key="pk_live_public_ok",
        )
        self.assertIn("/v1/staticmap?", url)
        self.assertIn("key=pk_live_public_ok", url)
        self.assertNotIn("sk_live_", url)

    def test_place_details_rejects_traversal_and_control_chars(self) -> None:
        bad_ids = [
            "",
            "   ",
            ".",
            "..",
            "../admin",
            "a/b",
            "a\\b",
            "plc?x=1",
            "plc#frag",
            "plc%2fb",
            "plc\r\nX-Evil: 1",
            "plc\x001",
            "plc\x7f1",
        ]
        for bad_id in bad_ids:
            with self.assertRaises(ExactPlacesError, msg=f"expected rejection for {bad_id!r}") as ctx:
                self.client.place_details(bad_id)
            self.assertEqual(ctx.exception.code, "invalid_place_id")

    def test_rejects_crlf_and_control_chars_in_credentials_headers_and_base_url(self) -> None:
        for bad in ("sk_live_a\r\nX-Inject: 1", "sk_live_a\n", "sk_live_a\x00", "sk_live_a\x7f"):
            with self.assertRaises(ExactPlacesError) as ctx:
                ExactPlacesClient(api_key=bad)
            self.assertEqual(ctx.exception.code, "invalid_api_key")

            with self.assertRaises(ExactPlacesError) as ctx_ua:
                ExactPlacesClient(api_key="sk_live_ok", user_agent=f"ua-{bad}")
            self.assertEqual(ctx_ua.exception.code, "invalid_user_agent")

            with self.assertRaises(ExactPlacesError) as ctx_url:
                ExactPlacesClient(api_key="sk_live_ok", base_url=f"https://eu-api.exactplaces.com/{bad}")
            self.assertEqual(ctx_url.exception.code, "invalid_base_url")

        with self.assertRaises(ExactPlacesError) as ctx_hdr_val:
            self.client._request("GET", "/v1/search", extra_headers={"X-Custom": "val\r\nInjected: 1"})
        self.assertEqual(ctx_hdr_val.exception.code, "invalid_header")

        with self.assertRaises(ExactPlacesError) as ctx_hdr_name:
            self.client._request("GET", "/v1/search", extra_headers={"X-Bad\nName": "val"})
        self.assertEqual(ctx_hdr_name.exception.code, "invalid_header")

    def test_blocks_redirects_and_file_scheme(self) -> None:
        with self.assertRaises(ExactPlacesError) as ctx:
            self.client._request("GET", "/v1/redirect-test")
        self.assertEqual(ctx.exception.status, 302)
        self.assertEqual(ctx.exception.code, "redirect_not_allowed")
        paths = [r["path"] for r in _MockAPIHandler.recorded]
        self.assertNotIn("/v1/redirect-target", paths)

        from urllib import error as urllib_error

        with self.assertRaises(urllib_error.URLError):
            _SAFE_OPENER.open("file:///etc/hosts")

    def test_rejects_oversized_response_over_16mb(self) -> None:
        with self.assertRaises(ExactPlacesError) as ctx:
            self.client._request("GET", "/v1/oversized-test")
        self.assertEqual(ctx.exception.code, "response_too_large")

    def test_structured_error_with_retry_after(self) -> None:
        with self.assertRaises(ExactPlacesError) as ctx:
            self.client._request("GET", "/v1/rate-limit-test")
        self.assertEqual(ctx.exception.status, 429)
        self.assertEqual(ctx.exception.code, "rate_limited")
        self.assertEqual(ctx.exception.retry_after, 42.0)


if __name__ == "__main__":
    unittest.main()
