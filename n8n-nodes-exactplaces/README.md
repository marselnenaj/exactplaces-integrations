# n8n-nodes-exactplaces

Community node for [n8n](https://n8n.io) integrating **[ExactPlaces](https://exactplaces.com)** (EU-hosted Rust geocoding, 7 official EU address registers, 182M POIs, CCH routing, isochrones, and geofencing).

- **Operations:** Search (Geocode), Validate Address, Deliverability Check, Batch Geocode, Calculate Route, Isochrone Contours, Places Search (POI), Geofence Check
- **Security:** HTTPS enforced, redirects disabled (`disableFollowRedirect: true`), Bearer header auth, zero query-param keys
- **Permanent storage allowed:** `permanent_storage_allowed: true`

Docs: [https://exactplaces.com/docs](https://exactplaces.com/docs)
