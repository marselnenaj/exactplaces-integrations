# `@exactplaces/migrate`

Zero-dependency CLI to scan a repository for Google Maps Places/Geocoding/Directions/Distance Matrix, Mapbox Geocoding, and HERE Geocode/Autosuggest endpoints and preview or apply drop-in ExactPlaces URL rewrites.

## Usage

```bash
# Dry-run scan with unified diff preview (default, modifies nothing)
npx @exactplaces/migrate scan .

# Machine-readable JSON report
npx @exactplaces/migrate scan ./src --json

# Apply rewrites in place (explicit opt-in)
npx @exactplaces/migrate apply .
```

## Supported Endpoints

| Provider | Legacy Endpoint | ExactPlaces Replacement |
| --- | --- | --- |
| Google Maps | `maps.googleapis.com/maps/api/place/autocomplete(/json)` | `eu-api.exactplaces.com/v1/google/autocomplete` |
| Google Maps | `maps.googleapis.com/maps/api/place/details(/json)` | `eu-api.exactplaces.com/v1/google/details` |
| Google Maps | `maps.googleapis.com/maps/api/geocode(/json)` | `eu-api.exactplaces.com/v1/google/geocode` |
| Google Maps | `maps.googleapis.com/maps/api/directions(/json)` | `eu-api.exactplaces.com/v1/route` |
| Google Maps | `maps.googleapis.com/maps/api/distancematrix(/json)` | `eu-api.exactplaces.com/v1/matrix` |
| Google Places (New) | `places.googleapis.com/v1/places:autocomplete` | `eu-api.exactplaces.com/v1/places:autocomplete` |
| Google Places (New) | `places.googleapis.com/v1/places(:searchText\|:searchNearby\|...)` | `eu-api.exactplaces.com/v1/places` |
| Mapbox | `api.mapbox.com/geocoding/v5/mapbox.places` | `eu-api.exactplaces.com/v1/mapbox/geocoding/v5/mapbox.places` |
| Mapbox | `api.mapbox.com/search/geocode/v6` | `eu-api.exactplaces.com/v1/mapbox/search/geocode/v6` |
| HERE | `geocode.search.hereapi.com/v1/geocode` | `eu-api.exactplaces.com/v1/here/geocode` |
| HERE | `autosuggest.search.hereapi.com/v1/autosuggest` | `eu-api.exactplaces.com/v1/here/autosuggest` |

## Safety Guardrails

- Dry-run by default; files are only modified when `apply` or `--apply` is explicitly passed.
- Rejects `..` path traversal and refuses symlinks escaping the scan root.
- Skips `.git`, `node_modules`, `dist`, `build`, `.next`, `vendor`, binary files, and files larger than 512 KB.
- Zero external runtime dependencies.

## License

MIT — Copyright (c) 2026 Marsel Nenaj (ExactPlaces · nenaj.at)
