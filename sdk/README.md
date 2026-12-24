# `@exactplaces/sdk`

Zero-dependency JavaScript/TypeScript SDK and `<tachyon-address>` Web Component for [ExactPlaces](https://exactplaces.com) (`https://eu-api.exactplaces.com`), the EU-sovereign geocoding, address validation, places, and routing API.

## Installation

```bash
npm install @exactplaces/sdk
```

## Quick Start (Node.js / Browser ESM)

```js
import { createTachyonClient, featureToAddress } from "@exactplaces/sdk";

const client = createTachyonClient({
  apiKey: process.env.EXACTPLACES_API_KEY, // sk_live_... on server, pk_live_... in browser
});

const res = await client.search({ q: "Stephansplatz 1, Wien", lang: "de", limit: 5 });
const first = res.features[0] ? featureToAddress(res.features[0]) : null;
console.log(first);

const validation = await client.validate({
  address: "Stephansplatz 1, 1010 Wien",
  countrycode: "AT",
});
console.log(validation);
```

## Web Component (`<tachyon-address>`)

```html
<tachyon-address
  api-key="pk_live_your_publishable_key"
  lang="de"
  placeholder="Search street and house number..."
></tachyon-address>

<script type="module">
  import { registerTachyonAddressElement } from "@exactplaces/sdk";
  registerTachyonAddressElement();

  document.querySelector("tachyon-address").addEventListener("tachyon:select", (event) => {
    console.log(event.detail.address, event.detail.validation);
  });
</script>
```

## Security Guarantees

- Enforces HTTPS base URLs (except `localhost` / `127.0.0.1` for local dev).
- Blocks server secret keys (`sk_*` / `tch_*`) in the browser Web Component.
- Rejects control characters, URL credentials, redirects, dot-segment path traversal, and oversized (`>16 MiB`) responses.

## Documentation & License

- Docs: https://exactplaces.com/docs
- Source: https://github.com/marselnenaj/exactplaces-integrations
- License: MIT
