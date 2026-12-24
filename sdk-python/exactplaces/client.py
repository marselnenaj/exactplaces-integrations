"""Zero-dependency stdlib client for ExactPlaces v2 APIs."""

from __future__ import annotations

from dataclasses import dataclass
import json
import math
import re
from typing import Any, Mapping, Sequence
from urllib import error as urllib_error
from urllib import parse as urllib_parse
from urllib import request as urllib_request

DEFAULT_BASE_URL = "https://eu-api.exactplaces.com"
DEFAULT_TIMEOUT = 10.0
MAX_RESPONSE_BYTES = 16 * 1024 * 1024
_LOOPBACK_HOSTS = frozenset({"localhost", "127.0.0.1", "::1"})
_SECRET_KEY_RE = re.compile(r"^(?:sk|tch)_", re.IGNORECASE)
_CTRL_CHAR_RE = re.compile(r"[\x00-\x1F\x7F]")


class _NoRedirectHandler(urllib_request.HTTPRedirectHandler):
    """Refuse all HTTP 3xx redirects fail-closed to prevent credential/SSRF leakage."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):  # type: ignore[override]
        raise urllib_error.HTTPError(
            req.full_url,
            code,
            f"Redirects are disabled (HTTP {code})",
            headers,
            fp,
        )

    def http_error_302(self, req, fp, code, msg, headers):  # type: ignore[override]
        raise urllib_error.HTTPError(
            req.full_url,
            code,
            f"Redirects are disabled (HTTP {code})",
            headers,
            fp,
        )

    http_error_301 = http_error_303 = http_error_307 = http_error_308 = http_error_302


def _build_safe_opener() -> urllib_request.OpenerDirector:
    """Create a dedicated HTTP/HTTPS-only opener with redirects disabled (no File/FTP/Data handlers)."""
    opener = urllib_request.OpenerDirector()
    for handler in (
        urllib_request.UnknownHandler(),
        urllib_request.HTTPDefaultErrorHandler(),
        urllib_request.HTTPSHandler(),
        urllib_request.HTTPHandler(),
        _NoRedirectHandler(),
        urllib_request.HTTPErrorProcessor(),
    ):
        opener.add_handler(handler)
    return opener


_SAFE_OPENER = _build_safe_opener()


def _assert_no_control_chars(value: str, code: str, label: str) -> None:
    if _CTRL_CHAR_RE.search(value):
        raise ExactPlacesError(
            status=0,
            code=code,
            message=f"{label} must not contain ASCII control characters.",
        )


class ExactPlacesError(Exception):
    """Structured exception raised on ExactPlaces API or configuration errors."""

    def __init__(
        self,
        status: int,
        code: str,
        message: str,
        retry_after: float | None = None,
        payload: Any = None,
    ) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
        self.retry_after = retry_after
        self.payload = payload

    def __repr__(self) -> str:
        return (
            f"ExactPlacesError(status={self.status!r}, code={self.code!r}, "
            f"message={self.message!r}, retry_after={self.retry_after!r})"
        )


@dataclass(frozen=True)
class StaticMapMarker:
    """Marker definition for `/v1/staticmap` URLs."""

    lat: float
    lon: float
    color: str | None = None
    label: str | None = None


def normalize_base_url(base_url: str | None = DEFAULT_BASE_URL) -> str:
    """Validate and normalize an ExactPlaces base URL (HTTPS required except loopback)."""
    raw_input = DEFAULT_BASE_URL if base_url is None else str(base_url)
    _assert_no_control_chars(raw_input, "invalid_base_url", "Invalid base_url")
    raw = raw_input.strip() or DEFAULT_BASE_URL
    parsed = urllib_parse.urlsplit(raw)
    if parsed.scheme not in ("https", "http") or not parsed.netloc:
        raise ExactPlacesError(
            status=0,
            code="invalid_base_url",
            message="Invalid base_url: must be a valid HTTPS URL.",
        )

    hostname = (parsed.hostname or "").lower()
    is_loopback = hostname in _LOOPBACK_HOSTS
    if parsed.scheme != "https" and not (parsed.scheme == "http" and is_loopback):
        raise ExactPlacesError(
            status=0,
            code="insecure_base_url",
            message=(
                "Insecure base_url: HTTPS is required "
                "(except http://localhost or http://127.0.0.1 for local development)."
            ),
        )

    if (
        parsed.username
        or parsed.password
        or parsed.query
        or parsed.fragment
        or "?" in raw
        or "#" in raw
        or "@" in parsed.netloc
    ):
        raise ExactPlacesError(
            status=0,
            code="invalid_base_url",
            message="Invalid base_url: credentials, query parameters, and fragments are not allowed.",
        )

    clean_path = parsed.path.rstrip("/")
    return f"{parsed.scheme}://{parsed.netloc}{clean_path}"


def _encode_query(params: Mapping[str, Any] | None) -> str:
    if not params:
        return ""
    pairs: list[tuple[str, str]] = []
    for key, value in params.items():
        if value is None or value == "":
            continue
        if isinstance(value, bool):
            pairs.append((key, "1" if value else "0"))
        elif isinstance(value, (list, tuple)):
            for item in value:
                if item is not None and item != "":
                    pairs.append((key, str(item)))
        else:
            pairs.append((key, str(value)))
    return urllib_parse.urlencode(pairs, doseq=True)


def _strip_none(data: Mapping[str, Any]) -> dict[str, Any]:
    return {k: v for k, v in data.items() if v is not None}


class ExactPlacesClient:
    """Typed, zero-dependency Python client for ExactPlaces v2."""

    def __init__(
        self,
        api_key: str,
        base_url: str = DEFAULT_BASE_URL,
        timeout: float = DEFAULT_TIMEOUT,
        user_agent: str = "exactplaces-python/1.0.0",
    ) -> None:
        raw_key = "" if api_key is None else str(api_key)
        _assert_no_control_chars(raw_key, "invalid_api_key", "api_key")
        cleaned_key = raw_key.strip()
        if not cleaned_key:
            raise ExactPlacesError(
                status=0,
                code="missing_api_key",
                message="api_key must be a non-empty string.",
            )
        raw_ua = "" if user_agent is None else str(user_agent)
        _assert_no_control_chars(raw_ua, "invalid_user_agent", "user_agent")
        if not isinstance(timeout, (int, float)) or not math.isfinite(timeout) or timeout <= 0:
            raise ExactPlacesError(
                status=0,
                code="invalid_timeout",
                message="timeout must be a positive finite number of seconds.",
            )

        self._api_key = cleaned_key
        self.base_url = normalize_base_url(base_url)
        self.timeout = float(timeout)
        self.user_agent = raw_ua

    def _request(
        self,
        method: str,
        path: str,
        *,
        params: Mapping[str, Any] | None = None,
        body: Mapping[str, Any] | None = None,
        timeout: float | None = None,
        extra_headers: Mapping[str, str] | None = None,
    ) -> Any:
        url = f"{self.base_url}{path}"
        query = _encode_query(params)
        if query:
            url = f"{url}?{query}"

        headers: dict[str, str] = {
            "Accept": "application/json",
            "Authorization": f"Bearer {self._api_key}",
            "User-Agent": self.user_agent,
        }
        if extra_headers:
            for hdr_name, hdr_val in extra_headers.items():
                name_str = str(hdr_name)
                val_str = str(hdr_val)
                if not name_str.strip() or ":" in name_str:
                    raise ExactPlacesError(
                        status=0,
                        code="invalid_header",
                        message="Custom header name must be non-empty and must not contain ':'.",
                    )
                _assert_no_control_chars(name_str, "invalid_header", "Custom header name")
                _assert_no_control_chars(val_str, "invalid_header", "Custom header value")
                headers[name_str] = val_str

        data_bytes: bytes | None = None
        if body is not None:
            headers["Content-Type"] = "application/json; charset=utf-8"
            data_bytes = json.dumps(body).encode("utf-8")

        req = urllib_request.Request(
            url=url,
            data=data_bytes,
            headers=headers,
            method=method.upper(),
        )
        effective_timeout = self.timeout if timeout is None else float(timeout)

        try:
            with _SAFE_OPENER.open(req, timeout=effective_timeout) as resp:
                raw_bytes = resp.read(MAX_RESPONSE_BYTES + 1)
                if len(raw_bytes) > MAX_RESPONSE_BYTES:
                    raise ExactPlacesError(
                        status=int(getattr(resp, "status", 200)),
                        code="response_too_large",
                        message="ExactPlaces response exceeded maximum allowed size of 16 MiB.",
                    )
                raw = raw_bytes.decode("utf-8")
                if not raw:
                    return None
                try:
                    return json.loads(raw)
                except json.JSONDecodeError:
                    return {"raw": raw}
        except urllib_error.HTTPError as exc:
            raw_err = ""
            try:
                raw_err = exc.read(MAX_RESPONSE_BYTES).decode("utf-8", errors="replace")
            except Exception:
                raw_err = ""
            finally:
                try:
                    exc.close()
                except Exception:
                    pass
            payload: Any = None
            if raw_err:
                try:
                    payload = json.loads(raw_err)
                except json.JSONDecodeError:
                    payload = {"raw": raw_err}

            retry_after_val: float | None = None
            retry_header = exc.headers.get("Retry-After") if exc.headers else None
            if retry_header is not None:
                try:
                    retry_after_val = float(retry_header)
                except ValueError:
                    retry_after_val = None

            status_code = int(exc.code)
            if 300 <= status_code < 400:
                code = "redirect_not_allowed"
                message = f"ExactPlaces redirects are disabled (HTTP {status_code})"
            else:
                code = f"http_{status_code}"
                message = f"ExactPlaces API error (HTTP {status_code})"
                if isinstance(payload, dict):
                    if isinstance(payload.get("error"), str) and payload["error"]:
                        code = payload["error"]
                    if isinstance(payload.get("message"), str) and payload["message"]:
                        message = payload["message"]
                    elif isinstance(payload.get("error"), str) and payload["error"]:
                        message = payload["error"]

            raise ExactPlacesError(
                status=status_code,
                code=code,
                message=message,
                retry_after=retry_after_val,
                payload=payload,
            ) from exc
        except urllib_error.URLError as exc:
            raise ExactPlacesError(
                status=0,
                code="network_error",
                message=f"ExactPlaces network error: {exc.reason}",
            ) from exc
        except TimeoutError as exc:
            raise ExactPlacesError(
                status=0,
                code="timeout",
                message=f"ExactPlaces request timed out after {effective_timeout}s",
            ) from exc

    # --- Geocoding & Autocomplete ---

    def search(
        self,
        q: str,
        *,
        limit: int | None = None,
        lang: str | None = None,
        lat: float | None = None,
        lon: float | None = None,
        countrycode: str | None = None,
        bbox: str | None = None,
        session_token: str | None = None,
    ) -> dict[str, Any]:
        return self._request(
            "GET",
            "/v1/search",
            params={
                "q": q,
                "limit": limit,
                "lang": lang,
                "lat": lat,
                "lon": lon,
                "countrycode": countrycode,
                "bbox": bbox,
                "session_token": session_token,
            },
        )

    def reverse(
        self,
        lat: float,
        lon: float,
        *,
        limit: int | None = None,
        lang: str | None = None,
        radius: float | None = None,
    ) -> dict[str, Any]:
        return self._request(
            "GET",
            "/v1/reverse",
            params={"lat": lat, "lon": lon, "limit": limit, "lang": lang, "radius": radius},
        )

    def structured(
        self,
        *,
        street: str | None = None,
        housenumber: str | None = None,
        postcode: str | None = None,
        city: str | None = None,
        state: str | None = None,
        countrycode: str | None = None,
        lang: str | None = None,
        limit: int | None = None,
    ) -> dict[str, Any]:
        return self._request(
            "GET",
            "/v1/structured",
            params={
                "street": street,
                "housenumber": housenumber,
                "postcode": postcode,
                "city": city,
                "state": state,
                "countrycode": countrycode,
                "lang": lang,
                "limit": limit,
            },
        )

    # --- Address Validation, Deliverability & Checkout ---

    def validate(
        self,
        *,
        address: str | None = None,
        street: str | None = None,
        housenumber: str | None = None,
        postcode: str | None = None,
        city: str | None = None,
        countrycode: str | None = None,
        enrich: bool | None = None,
    ) -> dict[str, Any]:
        body = _strip_none(
            {
                "address": address,
                "street": street,
                "housenumber": housenumber,
                "postcode": postcode,
                "city": city,
                "countrycode": countrycode,
                "enrich": enrich,
            }
        )
        return self._request("POST", "/v1/validate", body=body)

    def deliverability(
        self,
        *,
        address: str | None = None,
        street: str | None = None,
        housenumber: str | None = None,
        postcode: str | None = None,
        city: str | None = None,
        countrycode: str | None = None,
        carrier: str | None = None,
    ) -> dict[str, Any]:
        body = _strip_none(
            {
                "address": address,
                "street": street,
                "housenumber": housenumber,
                "postcode": postcode,
                "city": city,
                "countrycode": countrycode,
                "carrier": carrier,
            }
        )
        return self._request("POST", "/v1/deliverability", body=body)

    def checkout_verify(
        self,
        *,
        address: str | None = None,
        street: str | None = None,
        housenumber: str | None = None,
        postcode: str | None = None,
        city: str | None = None,
        countrycode: str | None = None,
        recipient: str | None = None,
        email: str | None = None,
        order_value_eur: float | None = None,
    ) -> dict[str, Any]:
        body = _strip_none(
            {
                "address": address,
                "street": street,
                "housenumber": housenumber,
                "postcode": postcode,
                "city": city,
                "countrycode": countrycode,
                "recipient": recipient,
                "email": email,
                "order_value_eur": order_value_eur,
            }
        )
        return self._request("POST", "/v1/checkout/verify", body=body)

    def batch(
        self,
        items: Sequence[Mapping[str, Any]],
        *,
        enrich: bool = False,
    ) -> dict[str, Any]:
        return self._request(
            "POST",
            "/v1/batch",
            body={"items": [dict(item) for item in items], "enrich": bool(enrich)},
        )

    # --- Places & POI ---

    def places_search(
        self,
        *,
        q: str | None = None,
        lat: float | None = None,
        lon: float | None = None,
        radius_m: int | None = None,
        category: str | None = None,
        limit: int | None = None,
        lang: str | None = None,
    ) -> dict[str, Any]:
        return self._request(
            "GET",
            "/v1/places",
            params={
                "q": q,
                "lat": lat,
                "lon": lon,
                "radius_m": radius_m,
                "category": category,
                "limit": limit,
                "lang": lang,
            },
        )

    def place_details(self, place_id: str, *, lang: str | None = None) -> dict[str, Any]:
        raw_id = "" if place_id is None else str(place_id)
        if _CTRL_CHAR_RE.search(raw_id):
            raise ExactPlacesError(
                status=0,
                code="invalid_place_id",
                message="place_id must not contain ASCII control characters.",
            )
        cleaned = raw_id.strip()
        if (
            not cleaned
            or cleaned in (".", "..")
            or ".." in cleaned
            or any(ch in cleaned for ch in ("/", "\\", "?", "#", "%"))
        ):
            raise ExactPlacesError(
                status=0,
                code="invalid_place_id",
                message="place_id must be a non-empty identifier without path separators or reserved characters.",
            )
        encoded = urllib_parse.quote(cleaned, safe="")
        return self._request("GET", f"/v1/places/{encoded}", params={"lang": lang})

    # --- Routing, TSP, Matrix, Isochrones & Logistics ---

    def route(
        self,
        coordinates: Sequence[Sequence[float]],
        *,
        profile: str = "car",
        steps: bool = False,
        alternatives: int = 0,
        avoid: str | None = None,
        lang: str | None = None,
        geometries: str = "polyline6",
    ) -> dict[str, Any]:
        body = _strip_none(
            {
                "coordinates": [list(c) for c in coordinates],
                "profile": profile,
                "steps": bool(steps),
                "alternatives": alternatives,
                "avoid": avoid,
                "lang": lang,
                "geometries": geometries,
            }
        )
        return self._request("POST", "/v1/route", body=body)

    def trip(
        self,
        coordinates: Sequence[Sequence[float]],
        *,
        profile: str = "car",
        roundtrip: bool = True,
        source: str = "first",
        destination: str = "last",
        steps: bool = False,
        lang: str | None = None,
    ) -> dict[str, Any]:
        body = _strip_none(
            {
                "coordinates": [list(c) for c in coordinates],
                "profile": profile,
                "roundtrip": bool(roundtrip),
                "source": source,
                "destination": destination,
                "steps": bool(steps),
                "lang": lang,
            }
        )
        return self._request("POST", "/v1/trip", body=body)

    def nearest(
        self,
        lat: float,
        lon: float,
        *,
        profile: str = "car",
        radius_m: float | None = None,
    ) -> dict[str, Any]:
        return self._request(
            "GET",
            "/v1/nearest",
            params={"lat": lat, "lon": lon, "profile": profile, "radius_m": radius_m},
        )

    def matrix(
        self,
        sources: Sequence[Sequence[float]],
        destinations: Sequence[Sequence[float]] | None = None,
        *,
        profile: str = "car",
    ) -> dict[str, Any]:
        body: dict[str, Any] = {
            "sources": [list(c) for c in sources],
            "profile": profile,
        }
        if destinations is not None:
            body["destinations"] = [list(c) for c in destinations]
        return self._request("POST", "/v1/matrix", body=body)

    def isochrone(
        self,
        lat: float,
        lon: float,
        contours_minutes: Sequence[int],
        *,
        profile: str = "car",
    ) -> dict[str, Any]:
        return self._request(
            "POST",
            "/v1/isochrone",
            body={
                "lat": lat,
                "lon": lon,
                "contours_minutes": [int(m) for m in contours_minutes],
                "profile": profile,
            },
        )

    def geofence(
        self,
        lat: float,
        lon: float,
        polygons: Sequence[Mapping[str, Any]],
        *,
        include_distance: bool = False,
    ) -> dict[str, Any]:
        return self._request(
            "POST",
            "/v1/geofence",
            body={
                "lat": lat,
                "lon": lon,
                "polygons": [dict(p) for p in polygons],
                "include_distance": bool(include_distance),
            },
        )

    def delivery_zones(
        self,
        lat: float,
        lon: float,
        zones: Sequence[Mapping[str, Any]],
        *,
        profile: str = "car",
    ) -> dict[str, Any]:
        return self._request(
            "POST",
            "/v1/delivery-zones",
            body={
                "lat": lat,
                "lon": lon,
                "zones": [dict(z) for z in zones],
                "profile": profile,
            },
        )

    def vrp(
        self,
        vehicles: Sequence[Mapping[str, Any]],
        jobs: Sequence[Mapping[str, Any]],
        *,
        profile: str = "car",
    ) -> dict[str, Any]:
        return self._request(
            "POST",
            "/v1/vrp",
            body={
                "vehicles": [dict(v) for v in vehicles],
                "jobs": [dict(j) for j in jobs],
                "profile": profile,
            },
        )

    def elevation(
        self,
        locations: Sequence[Sequence[float]],
        *,
        interpolate: bool = False,
    ) -> dict[str, Any]:
        return self._request(
            "POST",
            "/v1/elevation",
            body={
                "locations": [list(loc) for loc in locations],
                "interpolate": bool(interpolate),
            },
        )

    def traffic_incidents(
        self,
        *,
        bbox: str | None = None,
        lat: float | None = None,
        lon: float | None = None,
        radius_m: int | None = None,
    ) -> dict[str, Any]:
        return self._request(
            "GET",
            "/v1/traffic/incidents",
            params={"bbox": bbox, "lat": lat, "lon": lon, "radius_m": radius_m},
        )

    # --- Static Maps ---

    def static_map_url(
        self,
        *,
        style: str = "exact-light",
        lat: float | None = None,
        lon: float | None = None,
        zoom: float | None = None,
        bbox: Sequence[float] | None = None,
        width: int = 800,
        height: int = 500,
        scale: int = 1,
        format: str = "png",
        lang: str | None = None,
        markers: Sequence[StaticMapMarker | Mapping[str, Any]] | None = None,
        public_api_key: str | None = None,
    ) -> str:
        """Build a safe `/v1/staticmap` URL. Never embeds `sk_*` or legacy `tch_*` keys into URL query params."""
        key_for_url = public_api_key if public_api_key is not None else self._api_key
        if key_for_url is not None:
            _assert_no_control_chars(str(key_for_url), "invalid_api_key", "public_api_key")
        if key_for_url and _SECRET_KEY_RE.match(key_for_url.strip()):
            raise ExactPlacesError(
                status=0,
                code="secret_key_in_url",
                message=(
                    "Refusing to embed a secret API key (sk_* / tch_*) into a static map URL query string. "
                    "Pass a publishable key (pk_live_*) or ephemeral token (ep_tok_*) via public_api_key."
                ),
            )

        pairs: list[tuple[str, str]] = [("style", style)]
        if lat is not None and lon is not None:
            pairs.append(("center", f"{lon},{lat}"))
        if zoom is not None:
            pairs.append(("zoom", str(zoom)))
        if bbox is not None:
            pairs.append(("bbox", ",".join(str(x) for x in bbox)))
        pairs.append(("width", str(int(width))))
        pairs.append(("height", str(int(height))))
        pairs.append(("scale", str(int(scale))))
        pairs.append(("format", format))
        if lang:
            pairs.append(("lang", lang))

        if markers:
            for marker in markers:
                if isinstance(marker, StaticMapMarker):
                    m_lat, m_lon, color, label = marker.lat, marker.lon, marker.color, marker.label
                else:
                    m_lat = float(marker["lat"])
                    m_lon = float(marker["lon"])
                    color = marker.get("color")
                    label = marker.get("label")
                parts = [f"{m_lon},{m_lat}"]
                if color or label:
                    parts.append(str(color or "").replace("|", ""))
                if label:
                    parts.append(str(label).replace("|", ""))
                pairs.append(("marker", "|".join(parts)))

        if key_for_url:
            pairs.append(("key", key_for_url.strip()))

        return f"{self.base_url}/v1/staticmap?{urllib_parse.urlencode(pairs)}"
