# ExactPlaces Integrations (Powered by Tachyon)

Official open-source checkout plugins and zero-dependency TypeScript/JavaScript SDK for [ExactPlaces](https://exactplaces.com) (built on the MIT-licensed [Tachyon](https://github.com/marselnenaj/tachyon) Rust geocoding engine).

- **220 countries · 274M+ house numbers** (OpenStreetMap Planet + official open-data registers for AT BEV, CH swisstopo/GWR, DE 8 open-data states, FR BAN)
- **0.69 ms p50 engine latency**, 100% EU-hosted in Germany (IONOS SE), **0 bytes of query or IP logs**
- **Permanent CRM/ERP storage allowed** (`permanent_storage_allowed: true`)
- **Zero cookies, zero tracking**, works with your ExactPlaces account or any self-hosted Tachyon gateway

## Packages

| Directory | Description | Install / Download |
| --- | --- | --- |
| [`woocommerce/`](./woocommerce) | WooCommerce Checkout Address Autocomplete & optional `POST /v1/validate` (Classic & Block Checkout, HPOS compatible, clean `uninstall.php`) | [Download ZIP](https://exactplaces.com/downloads/exactplaces-woocommerce-checkout.zip?v=1.1) or GitHub Releases |
| [`shopify/`](./shopify) | Shopify Checkout UI Extension (`purchase.checkout.delivery-address.render-before`) with inline address validation badges | [Download ZIP](https://exactplaces.com/downloads/exactplaces-shopify-checkout-extension.zip?v=1.1) or copy `shopify/` into your Shopify app |
| [`sdk/`](./sdk) | Zero-dependency ESM JavaScript / TypeScript SDK & `<tachyon-address>` Web Component | [Download ZIP](https://exactplaces.com/downloads/exactplaces-sdk.zip?v=1.1) or direct [`exactplaces-sdk.mjs`](https://exactplaces.com/downloads/exactplaces-sdk.mjs?v=1.1) |

Looking for a single-line HTML drop-in without installing a plugin? Use the `< 4 KB` zero-cookie browser widget directly:

```html
<script
  src="https://eu-api.exactplaces.com/autocomplete.js"
  data-api-key="pk_live_YOUR_PUBLISHABLE_KEY"
  data-input="#street"
  data-zip="#zip"
  data-city="#city"
  data-country="#country"
  async></script>
```

## Quick Start

### 1. WooCommerce (`woocommerce/`)
1. Download `exactplaces-woocommerce-checkout.zip` from [Releases](https://github.com/marselnenaj/exactplaces-integrations/releases) (or run `python3 scripts/build-zips.py`).
2. In WordPress Admin go to **Plugins > Add New > Upload Plugin**, upload the ZIP, and activate it.
3. Open **WooCommerce > Settings > ExactPlaces Address**.
4. Enter your domain-restricted Publishable API Key (`pk_live_...` from the [ExactPlaces Dashboard](https://exactplaces.com/dashboard)) and ensure your shop origin is listed in **Allowed Origins**.
5. Works with both **Classic Checkout** (`#billing_address_1` / `#shipping_address_1`) and **WooCommerce 8.3+ Block Checkout** (`#billing-address_1` / `#shipping-address_1`).

### 2. Shopify Checkout UI Extension (`shopify/`)
1. Copy `shopify/` into your Shopify app's `extensions/` directory.
2. Configure `publishable_key` (`pk_live_...`) and optional `api_base_url` (defaults to `https://eu-api.exactplaces.com`) in the Shopify Checkout Editor.
3. Supports autocomplete suggestions, `applyShippingAddressChange`, and inline `POST /v1/validate` confirmation badges.

### 3. TypeScript / JavaScript SDK (`sdk/`)
```js
import { createTachyonClient } from "./sdk/tachyon-sdk.mjs";

const client = createTachyonClient({
  apiKey: process.env.EXACTPLACES_API_KEY,
  baseUrl: "https://eu-api.exactplaces.com"
});

const hits = await client.search({ q: "Stephansplatz Wien", limit: 3, enrich: true });
const check = await client.validate({
  street: "Seitenstettengasse",
  housenumber: "5",
  postcode: "1010",
  city: "Wien",
  countrycode: "AT"
});
```

## Running Tests

```bash
# JavaScript / TypeScript SDK + Shopify helpers + WooCommerce inline JS DOM tests (Node.js 20+)
node --test sdk/test-sdk.mjs shopify/test-checkout.mjs

# WooCommerce PHP 8.x syntax & unit tests
php -l woocommerce/tachyon-checkout.php
php -l woocommerce/uninstall.php
php woocommerce/test-plugin.php

# Build reproducible release archives in dist/
python3 scripts/build-zips.py
```

## Contributing & Security

Pull requests and issues (for example WooCommerce themes, Germanized / German Market compatibility, Shopware or Magento integrations) are very welcome.

- **Security:** Never commit or embed `sk_live_` secret keys in browser plugins or storefront code. Always use domain-restricted `pk_live_` keys or short-lived `ep_tok_` browser tokens (`POST /v1/tokens`).
- **Docs & Live Playground:** https://exactplaces.com/docs · https://exactplaces.com/playground
- **Engine (MIT):** https://github.com/marselnenaj/tachyon

## License

MIT License. See [LICENSE](./LICENSE).
