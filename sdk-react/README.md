# `@exactplaces/react`

Zero-build pure ESM React 18/19 hooks and accessible components for ExactPlaces.

## Features

- `useExactPlacesAutocomplete({ apiKey, baseUrl, lang, debounceMs, limit })` — debounced geocoding autocomplete with `AbortController` cancellation and session token management.
- `useExactPlacesRoute({ apiKey, baseUrl, profile })` — route (`/v1/route`) and reachability isochrone (`/v1/isochrone`) hook with `AbortController`.
- `ExactPlacesAddressInput` — WAI-ARIA combobox address input with keyboard navigation (`ArrowDown`, `ArrowUp`, `Enter`, `Escape`) and ODbL OpenStreetMap attribution link. Zero `dangerouslySetInnerHTML`, zero inline `<script>`.
- `buildExactPlacesStaticMapUrl(...)` — safe URL builder for `/v1/staticmap`.
- **Fail-closed security:** rejects server secret keys (`sk_live_*` / `sk_*`) in all browser hooks, components, and static map URLs, and enforces HTTPS base URLs (except `localhost` / `127.0.0.1` for local dev).

## Quick Start

```jsx
import { ExactPlacesAddressInput, buildExactPlacesStaticMapUrl } from "@exactplaces/react";

export function CheckoutAddress() {
  return (
    <ExactPlacesAddressInput
      apiKey="pk_live_your_publishable_key"
      lang="de"
      placeholder="Search street and house number..."
      onSelect={(address, feature) => console.log(address, feature)}
    />
  );
}
```

## License

MIT — Copyright (c) 2026 Marsel Nenaj (ExactPlaces · nenaj.at)
