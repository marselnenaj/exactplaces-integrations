# ExactPlaces No-Code, CRM & E-Commerce Connectors

Ready-to-deploy ecosystem integrations for ExactPlaces v2 (`https://eu-api.exactplaces.com`).

## Included Packs

- **`n8n/`** — Community Node (`ExactPlaces.node.json` + `ExactPlaces.node.ts`) supporting Search, Validate, Deliverability, Batch, Route, Isochrone, Places Search, and Geofence.
- **`zapier/`** — Zapier Platform CLI app definition (`app-definition.json`) with Search, Validate, Deliverability, and Isochrone actions.
- **`make/`** — Make.com Custom App module descriptors (`exactplaces-custom-app.json`).
- **`crm-recipes/`** — Production-ready copy-pasteable enrichment recipes for HubSpot (`hubspot-enrichment.mjs`), Odoo (`odoo-address-hook.py`), and Salesforce Apex (`salesforce-apex-client.cls`).
- **`shopware6/`** — Starter Shopware 6 plugin (`composer.json` + `src/ExactPlacesCheckout.php`) for server-side checkout address validation & deliverability verification.
- **`magento2/`** — Starter Magento 2 / Adobe Commerce module registration (`composer.json` + `registration.php`).

## Security Defaults

- All server-side connectors use HTTPS (`https://eu-api.exactplaces.com`) and authenticate via `Authorization: Bearer <sk_live_...>` headers (never query parameters).
- No hardcoded secrets; every connector reads credentials from platform-managed secrets or environment variables.

## License

MIT — Copyright (c) 2026 Marsel Nenaj (ExactPlaces · nenaj.at)
