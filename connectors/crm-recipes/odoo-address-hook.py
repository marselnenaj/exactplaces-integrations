"""Odoo res.partner address validation & deliverability hook using ExactPlaces v2.

Drop into an Odoo custom addon model extending `res.partner` and configure
the system parameter `exactplaces.api_key` with a server key (`sk_live_*`).
"""

from __future__ import annotations

import json
import re
from typing import Any
from urllib import error as urllib_error
from urllib import parse as urllib_parse
from urllib import request as urllib_request

EXACTPLACES_BASE_URL = "https://eu-api.exactplaces.com"
MAX_RESPONSE_BYTES = 16 * 1024 * 1024
_CTRL_CHAR_RE = re.compile(r"[\x00-\x1F\x7F]")


class _NoRedirectHandler(urllib_request.HTTPRedirectHandler):
    """Refuse all HTTP 3xx redirects fail-closed."""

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
    """Dedicated HTTP/HTTPS-only opener with redirects disabled (blocks file://, ftp://, data:)."""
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


def validate_base_url(base_url: str = EXACTPLACES_BASE_URL) -> str:
    """Strictly validate an HTTPS-only ExactPlaces base URL."""
    raw_input = EXACTPLACES_BASE_URL if base_url is None else str(base_url)
    if _CTRL_CHAR_RE.search(raw_input):
        raise ValueError("ExactPlaces base_url must not contain ASCII control characters.")
    raw = raw_input.strip() or EXACTPLACES_BASE_URL
    parsed = urllib_parse.urlsplit(raw)
    if parsed.scheme != "https" or not parsed.netloc or not parsed.hostname:
        raise ValueError("ExactPlaces base_url must be a valid HTTPS URL.")
    if (
        parsed.username
        or parsed.password
        or parsed.query
        or parsed.fragment
        or "?" in raw
        or "#" in raw
        or "@" in parsed.netloc
    ):
        raise ValueError("ExactPlaces base_url must not include credentials, query parameters, or fragments.")
    clean_path = parsed.path.rstrip("/")
    return f"https://{parsed.netloc}{clean_path}"


def verify_partner_address(
    api_key: str,
    *,
    street: str = "",
    zip_code: str = "",
    city: str = "",
    country_code: str = "",
    base_url: str = EXACTPLACES_BASE_URL,
    timeout: float = 8.0,
) -> dict[str, Any]:
    """Call ExactPlaces POST /v1/deliverability for an Odoo partner record."""
    raw_key = "" if api_key is None else str(api_key)
    if _CTRL_CHAR_RE.search(raw_key):
        raise ValueError("ExactPlaces API key must not contain ASCII control characters.")
    cleaned_key = raw_key.strip()
    if not cleaned_key:
        raise ValueError("ExactPlaces API key is required.")
    clean_base = validate_base_url(base_url)

    payload = {
        "street": street or None,
        "postcode": zip_code or None,
        "city": city or None,
        "countrycode": country_code.upper() if country_code else None,
    }
    body = json.dumps({k: v for k, v in payload.items() if v is not None}).encode("utf-8")

    req = urllib_request.Request(
        url=f"{clean_base}/v1/deliverability",
        data=body,
        headers={
            "Authorization": f"Bearer {cleaned_key}",
            "Content-Type": "application/json; charset=utf-8",
            "Accept": "application/json",
            "User-Agent": "exactplaces-odoo-hook/1.0.0",
        },
        method="POST",
    )

    try:
        with _SAFE_OPENER.open(req, timeout=timeout) as resp:
            raw_bytes = resp.read(MAX_RESPONSE_BYTES + 1)
            if len(raw_bytes) > MAX_RESPONSE_BYTES:
                raise RuntimeError("ExactPlaces API response exceeded 16 MiB limit.")
            return json.loads(raw_bytes.decode("utf-8"))
    except urllib_error.HTTPError as exc:
        try:
            exc.close()
        except Exception:
            pass
        if 300 <= int(exc.code) < 400:
            raise RuntimeError(f"ExactPlaces redirects are disabled (HTTP {exc.code})") from exc
        raise RuntimeError(f"ExactPlaces API error (HTTP {exc.code})") from exc
