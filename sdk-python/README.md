# `exactplaces` Python SDK

Zero-dependency typed Python 3.10+ SDK for the ExactPlaces v2 Geocoding, Address Validation, Deliverability, Places, Routing, Matrix, Isochrone, Geofencing, VRP, Elevation, Traffic, and Static Maps API.

## Quick Start

```python
from exactplaces import ExactPlacesClient

client = ExactPlacesClient(api_key="sk_live_your_key")

results = client.search("Stephansplatz 1, Wien", lang="de", limit=5)
verdict = client.deliverability(
    street="Stephansplatz",
    housenumber="1",
    postcode="1010",
    city="Wien",
    countrycode="AT",
)
route = client.route([[16.3738, 48.2082], [11.5820, 48.1351]], profile="car")
```

## Security Guarantees

- Enforces HTTPS for all non-loopback endpoints (only `http://localhost`, `http://127.0.0.1`, and `http://[::1]` are permitted for local dev/testing).
- Sends credentials exclusively via the `Authorization: Bearer` header (never leaks `sk_live_*` keys into URL query strings).
- `static_map_url()` rejects secret keys (`sk_*`) fail-closed; only publishable keys (`pk_live_*`) or ephemeral browser tokens (`ep_tok_*`) may be embedded in image URLs.

## Running Tests

```bash
python3 -m unittest discover -s integrations/sdk-python/tests
```

## License

MIT — Copyright (c) 2026 Marsel Nenaj (ExactPlaces · nenaj.at)
