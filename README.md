# ExactPlaces SDKs, Plugins & Connectors

Official MIT-licensed SDKs, checkout plugins, CLI migration tool, and automation connectors for **[ExactPlaces](https://exactplaces.com)** (EU-hosted geocoding, 7 official EU address registers, 198.5M vector tiles, 182.4M POIs, CCH routing, isochrones & static maps; `permanent_storage_allowed: true`).

## Official Repositories & Packages

| Integration | Location / Package | Notes |
| --- | --- | --- |
| **Remote MCP Server (15 Tools)** | [marselnenaj/exactplaces-mcp](https://github.com/marselnenaj/exactplaces-mcp) · Official MCP Registry `com.exactplaces/mcp` | `https://exactplaces.com/mcp` |
| **Go SDK** | [marselnenaj/exactplaces-go](https://github.com/marselnenaj/exactplaces-go) · `go get github.com/marselnenaj/exactplaces-go@v1.0.0` | Zero-dependency, `pkg.go.dev` indexed |
| **PHP SDK (8.1+)** | [marselnenaj/exactplaces-php](https://github.com/marselnenaj/exactplaces-php) (`exactplaces/php-sdk`) | Zero-dependency strict PHP |
| **Shopware 6 Plugin** | [marselnenaj/exactplaces-shopware6](https://github.com/marselnenaj/exactplaces-shopware6) (`exactplaces/shopware6-checkout`) | Shopware 6.5 / 6.6 + ZIP Release |
| **WooCommerce Plugin** | [marselnenaj/exactplaces-woocommerce](https://github.com/marselnenaj/exactplaces-woocommerce) | Classic + Block Checkout + ZIP Release |
| **JavaScript / TypeScript SDK** | `./sdk` (`@tachyon-cloud/sdk`) | Zero-dep ESM + `<tachyon-address>` Web Component |
| **React 18/19 Hooks & Combobox** | `./sdk-react` (`@exactplaces/react`) | WAI-ARIA accessible autocomplete, routing & static maps |
| **Python 3.10+ SDK** | `./sdk-python` (`exactplaces`) | Zero-dependency typed Python client |
| **Migration Scanner CLI** | `./cli-migrate` (`@exactplaces/migrate`) | Scans Google Maps, Mapbox & HERE URLs in codebases |
| **n8n Community Node** | `./n8n-nodes-exactplaces` (`n8n-nodes-exactplaces`) | 8 geo, routing, isochrone & geofence operations |
| **Shopify Checkout Extension** | `./shopify-checkout-extension` | Shopify Checkout UI Extension (2025.1) |
| **Magento 2, Make, Zapier & CRM** | `./connectors/` | Magento 2, Make, Zapier, HubSpot, Odoo, Salesforce Apex |

## Security Guarantees (All Integrations)

- HTTPS strictly enforced on all non-loopback endpoints
- HTTP redirects disabled (`redirect: "error"` / `CURLOPT_FOLLOWLOCATION => false` / `disableFollowRedirect: true`)
- Bearer / header authentication only (never API keys in URL query strings)
- Secret keys (`sk_live_*`) rejected in browser-side SDKs and static map URLs
- ASCII control-character / CRLF & path-traversal rejection verified by unit tests

Documentation: [https://exactplaces.com/docs](https://exactplaces.com/docs) · Agency Partner Program (20-30% recurring): [https://exactplaces.com/partners](https://exactplaces.com/partners)
