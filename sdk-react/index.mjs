/**
 * @exactplaces/react — Pure ESM React 18/19 hooks & accessible components for ExactPlaces.
 * Uses React.createElement directly (no JSX compilation required).
 */

export const DEFAULT_BASE_URL = "https://eu-api.exactplaces.com";
export const ODBL_ATTRIBUTION_URL = "https://www.openstreetmap.org/copyright";
export const ATTRIBUTIONS_URL = "https://exactplaces.com/attributions";
const CONTROL_CHAR_RE = /[\x00-\x1F\x7F]/;
const ALLOWED_STATIC_STYLES = new Set([
  "exact-light",
  "exact-dark",
  "exact-minimal",
  "exact-outdoor",
  "exact-vintage",
  "exact-cyber",
  "exact-atlas",
  "exact-play",
  "exact-pixel"
]);
const ALLOWED_PROFILES = new Set(["car", "bicycle", "foot", "truck"]);

let reactRuntime = null;
try {
  const imported = await import("react");
  reactRuntime = imported?.default || imported || null;
} catch {
  reactRuntime = globalThis.React || null;
}

/**
 * Optionally inject a React runtime (e.g., in headless tests or custom bundlers).
 * @param {object|null} runtime
 */
export function setReactRuntime(runtime) {
  reactRuntime = runtime || null;
}

function getReact(explicitReact) {
  const r = explicitReact || reactRuntime || globalThis.React;
  if (!r || typeof r.createElement !== "function") {
    throw new ExactPlacesReactError(
      "React 18+ runtime not found. Install 'react' as a peer dependency or pass a React runtime via setReactRuntime().",
      { code: "react_missing" }
    );
  }
  return r;
}

export class ExactPlacesReactError extends Error {
  constructor(message, { status = 0, code = "request_failed", payload = null, retryAfter = null } = {}) {
    super(message);
    this.name = "ExactPlacesReactError";
    this.status = status;
    this.code = code;
    this.payload = payload;
    this.retryAfter = retryAfter;
  }
}

function generateSessionToken() {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  return `ep_sess_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

/**
 * Fail-closed guard preventing server secret keys (sk_* / tch_*) and control characters
 * in browser hooks, components, or client-side URLs.
 * @param {string} apiKey
 */
export function assertBrowserSafeApiKey(apiKey) {
  const raw = apiKey === undefined || apiKey === null ? "" : String(apiKey);
  if (CONTROL_CHAR_RE.test(raw)) {
    throw new ExactPlacesReactError(
      "Invalid apiKey: ASCII control characters are not allowed.",
      { status: 0, code: "invalid_api_key" }
    );
  }
  const trimmed = raw.trim();
  if (/^(?:sk|tch)_/i.test(trimmed)) {
    throw new ExactPlacesReactError(
      "Refusing to use a secret API key (sk_* / tch_*) in a browser component or URL. Use a publishable key (pk_live_*) or short-lived browser token (ep_tok_*).",
      { status: 0, code: "secret_key_in_browser" }
    );
  }
  return trimmed;
}

/**
 * Validates and normalizes an ExactPlaces API base URL.
 * Requires HTTPS except for loopback (localhost / 127.0.0.1 / [::1]).
 * @param {string} [baseUrl]
 */
export function normalizeBaseUrl(baseUrl = DEFAULT_BASE_URL) {
  const rawInput = baseUrl === undefined || baseUrl === null ? DEFAULT_BASE_URL : String(baseUrl);
  if (CONTROL_CHAR_RE.test(rawInput)) {
    throw new ExactPlacesReactError("Invalid baseUrl: ASCII control characters are not allowed.", {
      status: 0,
      code: "invalid_base_url"
    });
  }
  const raw = rawInput.trim() || DEFAULT_BASE_URL;
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw new ExactPlacesReactError("Invalid baseUrl: must be a valid HTTPS URL.", {
      status: 0,
      code: "invalid_base_url"
    });
  }
  const hostname = parsed.hostname.toLowerCase();
  const isLoopback =
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "[::1]" ||
    hostname === "::1";
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && isLoopback)) {
    throw new ExactPlacesReactError(
      "Insecure baseUrl: HTTPS is required (except http://localhost or http://127.0.0.1 for local development).",
      { status: 0, code: "insecure_base_url" }
    );
  }
  if (
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash ||
    raw.includes("?") ||
    raw.includes("#")
  ) {
    throw new ExactPlacesReactError(
      "Invalid baseUrl: credentials, query parameters, and fragments are not allowed.",
      { status: 0, code: "invalid_base_url" }
    );
  }
  return `${parsed.origin}${parsed.pathname.replace(/\/+$/, "")}`;
}

/**
 * Normalizes a GeoJSON Feature returned by ExactPlaces /v1/search into an address object.
 * @param {object} feature
 */
export function featureToAddress(feature) {
  const props = feature?.properties || {};
  const coords = Array.isArray(feature?.geometry?.coordinates) ? feature.geometry.coordinates : [];
  const street = String(props.street || "").trim();
  const housenumber = String(props.housenumber || "").trim();
  const name = String(props.name || "").trim();
  const addressLine = street ? (housenumber ? `${street} ${housenumber}` : street) : name;
  return {
    name: name || null,
    street: street || null,
    housenumber: housenumber || null,
    addressLine,
    postcode: props.postcode ? String(props.postcode) : null,
    city: props.city || props.state || null,
    district: props.district || null,
    state: props.state || null,
    country: props.country || null,
    countrycode: props.countrycode ? String(props.countrycode).toUpperCase() : null,
    lon: Number.isFinite(Number(coords[0])) ? Number(coords[0]) : null,
    lat: Number.isFinite(Number(coords[1])) ? Number(coords[1]) : null
  };
}

function formatSuggestionLabel(feature) {
  const addr = featureToAddress(feature);
  const parts = [
    addr.addressLine,
    [addr.postcode, addr.city].filter(Boolean).join(" "),
    addr.country
  ].filter(Boolean);
  return parts.join(", ") || addr.name || "Unknown location";
}

const MAX_RESPONSE_BYTES = 16 * 1024 * 1024;

async function readBoundedText(response, maxBytes = MAX_RESPONSE_BYTES) {
  const cl = Number(response.headers?.get?.("content-length") || 0);
  if (Number.isFinite(cl) && cl > maxBytes) {
    try { await response.body?.cancel?.(); } catch {}
    throw new ExactPlacesReactError(`ExactPlaces API response exceeded ${maxBytes} bytes.`, {
      status: response.status || 0,
      code: "response_too_large"
    });
  }
  if (response.body && typeof response.body.getReader === "function") {
    const reader = response.body.getReader();
    const decoder = new TextDecoder("utf-8");
    let total = 0;
    let out = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        try { await reader.cancel(); } catch {}
        throw new ExactPlacesReactError(`ExactPlaces API response exceeded ${maxBytes} bytes.`, {
          status: response.status || 0,
          code: "response_too_large"
        });
      }
      out += decoder.decode(value, { stream: true });
    }
    out += decoder.decode();
    return out;
  }
  const text = await response.text();
  if (text.length > maxBytes) {
    throw new ExactPlacesReactError(`ExactPlaces API response exceeded ${maxBytes} bytes.`, {
      status: response.status || 0,
      code: "response_too_large"
    });
  }
  return text;
}

async function fetchJson(url, { method = "GET", apiKey, body, signal, fetchImpl }) {
  const fn = fetchImpl || globalThis.fetch;
  if (typeof fn !== "function") {
    throw new ExactPlacesReactError("Global fetch implementation is required.", {
      status: 0,
      code: "fetch_missing"
    });
  }
  const headers = { Accept: "application/json" };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }
  let serialized;
  if (body !== undefined) {
    headers["Content-Type"] = "application/json; charset=utf-8";
    serialized = JSON.stringify(body);
  }
  const response = await fn(url, {
    method,
    headers,
    body: serialized,
    credentials: "omit",
    redirect: "error",
    signal
  });
  if (response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400)) {
    throw new ExactPlacesReactError(`HTTP redirect (${response.status}) is not allowed.`, {
      status: response.status || 0,
      code: "redirect_not_allowed"
    });
  }
  const text = await readBoundedText(response, MAX_RESPONSE_BYTES);
  let payload = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = { raw: text };
    }
  }
  if (!response.ok) {
    const retryAfterHeader = response.headers?.get?.("retry-after");
    const retryAfter = retryAfterHeader !== null && retryAfterHeader !== undefined ? Number(retryAfterHeader) : null;
    const message =
      (payload && typeof payload === "object" && (payload.message || payload.error)) ||
      `ExactPlaces API error (HTTP ${response.status})`;
    const code =
      (payload && typeof payload === "object" && typeof payload.error === "string" && payload.error) ||
      `http_${response.status}`;
    throw new ExactPlacesReactError(String(message), {
      status: response.status,
      code,
      payload,
      retryAfter: Number.isFinite(retryAfter) ? retryAfter : null
    });
  }
  return payload;
}

/**
 * Safe Static Map URL builder for ExactPlaces `/v1/staticmap`.
 * Rejects secret keys (`sk_*`) fail-closed to prevent credential leakage in image URLs.
 */
export function buildExactPlacesStaticMapUrl({
  baseUrl = DEFAULT_BASE_URL,
  style = "exact-light",
  lat,
  lon,
  zoom,
  bbox,
  width = 800,
  height = 500,
  scale = 1,
  format = "png",
  lang,
  markers = [],
  paths = [],
  apiKey
} = {}) {
  const safeKey = assertBrowserSafeApiKey(apiKey);
  const normalizedBase = normalizeBaseUrl(baseUrl);
  const url = new URL(`${normalizedBase}/v1/staticmap`);

  if (style !== undefined && style !== null && style !== "") {
    const styleStr = String(style).trim();
    if (!ALLOWED_STATIC_STYLES.has(styleStr)) {
      throw new ExactPlacesReactError(`Unsupported static map style: '${styleStr}'.`, {
        code: "invalid_style"
      });
    }
    url.searchParams.set("style", styleStr);
  }

  if (lat !== undefined && lon !== undefined) {
    const nLat = Number(lat);
    const nLon = Number(lon);
    if (!Number.isFinite(nLat) || nLat < -90 || nLat > 90 || !Number.isFinite(nLon) || nLon < -180 || nLon > 180) {
      throw new ExactPlacesReactError("Invalid lat/lon coordinates for static map.", {
        code: "invalid_coordinates"
      });
    }
    url.searchParams.set("center", `${nLon},${nLat}`);
  }

  if (zoom !== undefined && zoom !== null && zoom !== "") {
    const nZoom = Number(zoom);
    if (!Number.isFinite(nZoom) || nZoom < 0 || nZoom > 18) {
      throw new ExactPlacesReactError("Invalid zoom: must be between 0 and 18.", {
        code: "invalid_zoom"
      });
    }
    url.searchParams.set("zoom", String(nZoom));
  }

  if (Array.isArray(bbox) && bbox.length === 4) {
    const nums = bbox.map(Number);
    if (nums.some((n) => !Number.isFinite(n))) {
      throw new ExactPlacesReactError("Invalid bbox: must contain 4 finite numbers.", {
        code: "invalid_bbox"
      });
    }
    url.searchParams.set("bbox", nums.join(","));
  }

  const nWidth = Number(width);
  const nHeight = Number(height);
  if (!Number.isInteger(nWidth) || nWidth < 64 || nWidth > 2048 || !Number.isInteger(nHeight) || nHeight < 64 || nHeight > 2048) {
    throw new ExactPlacesReactError("Invalid width/height: integers between 64 and 2048 required.", {
      code: "invalid_dimensions"
    });
  }
  url.searchParams.set("width", String(nWidth));
  url.searchParams.set("height", String(nHeight));

  const nScale = Number(scale);
  if (nScale !== 1 && nScale !== 2) {
    throw new ExactPlacesReactError("Invalid scale: must be 1 or 2.", { code: "invalid_scale" });
  }
  url.searchParams.set("scale", String(nScale));

  if (format) {
    const fmt = String(format).toLowerCase();
    if (fmt !== "png" && fmt !== "webp") {
      throw new ExactPlacesReactError("Invalid format: must be 'png' or 'webp'.", { code: "invalid_format" });
    }
    url.searchParams.set("format", fmt);
  }

  if (lang) {
    url.searchParams.set("lang", String(lang).trim());
  }

  if (Array.isArray(markers)) {
    for (const marker of markers.slice(0, 50)) {
      if (!marker || typeof marker !== "object") continue;
      const mLat = Number(marker.lat);
      const mLon = Number(marker.lon);
      if (!Number.isFinite(mLat) || !Number.isFinite(mLon)) {
        throw new ExactPlacesReactError("Invalid marker coordinates.", { code: "invalid_marker" });
      }
      const parts = [`${mLon},${mLat}`];
      if (marker.color || marker.label) {
        parts.push(String(marker.color || "").replace(/[|\r\n]/g, ""));
      }
      if (marker.label) {
        parts.push(String(marker.label).replace(/[|\r\n]/g, ""));
      }
      url.searchParams.append("marker", parts.join("|"));
    }
  }

  if (Array.isArray(paths)) {
    for (const p of paths.slice(0, 20)) {
      if (typeof p === "string" && p.trim()) {
        url.searchParams.append("path", p.trim());
      }
    }
  }

  if (safeKey) {
    url.searchParams.set("key", safeKey);
  }

  return url.toString();
}

/**
 * React hook for debounced ExactPlaces address autocomplete with AbortController
 * cancellation and session token tracking.
 */
export function useExactPlacesAutocomplete({
  apiKey,
  baseUrl = DEFAULT_BASE_URL,
  lang,
  debounceMs = 200,
  limit = 6,
  minChars = 2,
  countrycode,
  lat,
  lon,
  fetch: fetchImpl,
  react: explicitReact
} = {}) {
  const safeKey = assertBrowserSafeApiKey(apiKey);
  const normalizedBase = normalizeBaseUrl(baseUrl);
  const React = getReact(explicitReact);

  const [query, setQuery] = React.useState("");
  const [results, setResults] = React.useState([]);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState(null);
  const [sessionToken, setSessionToken] = React.useState(() => generateSessionToken());

  const controllerRef = React.useRef(null);
  const timerRef = React.useRef(null);

  const cancel = React.useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (controllerRef.current) {
      controllerRef.current.abort();
      controllerRef.current = null;
    }
  }, []);

  const resetSession = React.useCallback(() => {
    const next = generateSessionToken();
    setSessionToken(next);
    return next;
  }, []);

  const clear = React.useCallback(() => {
    cancel();
    setQuery("");
    setResults([]);
    setError(null);
    setLoading(false);
  }, [cancel]);

  React.useEffect(() => {
    const trimmed = String(query || "").trim();
    cancel();

    if (trimmed.length < minChars) {
      setResults([]);
      setLoading(false);
      setError(null);
      return undefined;
    }

    const waitMs = Number.isFinite(Number(debounceMs)) && Number(debounceMs) >= 0 ? Number(debounceMs) : 200;
    timerRef.current = setTimeout(async () => {
      const controller = new AbortController();
      controllerRef.current = controller;
      setLoading(true);
      setError(null);

      try {
        const url = new URL(`${normalizedBase}/v1/search`);
        url.searchParams.set("q", trimmed);
        if (limit) url.searchParams.set("limit", String(limit));
        if (lang) url.searchParams.set("lang", String(lang));
        if (countrycode) url.searchParams.set("countrycode", String(countrycode));
        if (lat !== undefined && lon !== undefined) {
          url.searchParams.set("lat", String(lat));
          url.searchParams.set("lon", String(lon));
        }
        if (sessionToken) {
          url.searchParams.set("session_token", sessionToken);
        }

        const payload = await fetchJson(url.toString(), {
          method: "GET",
          apiKey: safeKey,
          signal: controller.signal,
          fetchImpl
        });
        if (!controller.signal.aborted) {
          setResults(Array.isArray(payload?.features) ? payload.features : []);
          setLoading(false);
        }
      } catch (err) {
        if (controller.signal.aborted || err?.name === "AbortError") {
          return;
        }
        setError(err);
        setResults([]);
        setLoading(false);
      }
    }, waitMs);

    return () => {
      cancel();
    };
  }, [query, safeKey, normalizedBase, lang, debounceMs, limit, minChars, countrycode, lat, lon, sessionToken, fetchImpl, cancel]);

  return {
    query,
    setQuery,
    results,
    loading,
    error,
    sessionToken,
    resetSession,
    cancel,
    clear
  };
}

/**
 * React hook for ExactPlaces routing (`/v1/route`) and travel-time isochrones (`/v1/isochrone`)
 * with AbortController cancellation.
 */
export function useExactPlacesRoute({
  apiKey,
  baseUrl = DEFAULT_BASE_URL,
  profile = "car",
  fetch: fetchImpl,
  react: explicitReact
} = {}) {
  const safeKey = assertBrowserSafeApiKey(apiKey);
  const normalizedBase = normalizeBaseUrl(baseUrl);
  const defaultProfile = ALLOWED_PROFILES.has(String(profile)) ? String(profile) : "car";
  const React = getReact(explicitReact);

  const [route, setRoute] = React.useState(null);
  const [isochrone, setIsochrone] = React.useState(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState(null);
  const controllerRef = React.useRef(null);

  const cancel = React.useCallback(() => {
    if (controllerRef.current) {
      controllerRef.current.abort();
      controllerRef.current = null;
    }
  }, []);

  React.useEffect(() => () => cancel(), [cancel]);

  const calculateRoute = React.useCallback(
    async ({ coordinates, profile: reqProfile = defaultProfile, steps = false, alternatives = 0, avoid, lang, geometries = "geojson" } = {}) => {
      cancel();
      const controller = new AbortController();
      controllerRef.current = controller;
      setLoading(true);
      setError(null);
      try {
        const payload = await fetchJson(`${normalizedBase}/v1/route`, {
          method: "POST",
          apiKey: safeKey,
          body: {
            coordinates,
            profile: reqProfile,
            steps: Boolean(steps),
            alternatives,
            ...(avoid ? { avoid } : {}),
            ...(lang ? { lang } : {}),
            geometries
          },
          signal: controller.signal,
          fetchImpl
        });
        if (!controller.signal.aborted) {
          setRoute(payload);
          setLoading(false);
        }
        return payload;
      } catch (err) {
        if (controller.signal.aborted || err?.name === "AbortError") {
          return null;
        }
        setError(err);
        setLoading(false);
        throw err;
      }
    },
    [cancel, normalizedBase, safeKey, defaultProfile, fetchImpl]
  );

  const calculateIsochrone = React.useCallback(
    async ({ lat, lon, contoursMinutes, profile: reqProfile = defaultProfile } = {}) => {
      cancel();
      const controller = new AbortController();
      controllerRef.current = controller;
      setLoading(true);
      setError(null);
      try {
        const payload = await fetchJson(`${normalizedBase}/v1/isochrone`, {
          method: "POST",
          apiKey: safeKey,
          body: {
            lat: Number(lat),
            lon: Number(lon),
            contours_minutes: contoursMinutes,
            profile: reqProfile
          },
          signal: controller.signal,
          fetchImpl
        });
        if (!controller.signal.aborted) {
          setIsochrone(payload);
          setLoading(false);
        }
        return payload;
      } catch (err) {
        if (controller.signal.aborted || err?.name === "AbortError") {
          return null;
        }
        setError(err);
        setLoading(false);
        throw err;
      }
    },
    [cancel, normalizedBase, safeKey, defaultProfile, fetchImpl]
  );

  const reset = React.useCallback(() => {
    cancel();
    setRoute(null);
    setIsochrone(null);
    setError(null);
    setLoading(false);
  }, [cancel]);

  return {
    route,
    isochrone,
    loading,
    error,
    calculateRoute,
    calculateIsochrone,
    cancel,
    reset
  };
}

/**
 * Accessible WAI-ARIA combobox address input with keyboard navigation and ODbL attribution.
 * Renders pure React text/element nodes via React.createElement (no raw HTML injection).
 */
export function ExactPlacesAddressInput({
  apiKey,
  baseUrl = DEFAULT_BASE_URL,
  lang,
  debounceMs = 200,
  limit = 6,
  countrycode,
  lat,
  lon,
  placeholder = "Search address...",
  label = "Address",
  id = "exactplaces-address-input",
  className = "",
  disabled = false,
  onSelect,
  fetch: fetchImpl,
  react: explicitReact
} = {}) {
  const safeKey = assertBrowserSafeApiKey(apiKey);
  const React = getReact(explicitReact);
  const h = React.createElement;

  const {
    query,
    setQuery,
    results,
    loading,
    error,
    resetSession
  } = useExactPlacesAutocomplete({
    apiKey: safeKey,
    baseUrl,
    lang,
    debounceMs,
    limit,
    countrycode,
    lat,
    lon,
    fetch: fetchImpl,
    react: React
  });

  const [isOpen, setIsOpen] = React.useState(false);
  const [activeIndex, setActiveIndex] = React.useState(-1);

  const listboxId = `${id}-listbox`;
  const hasOptions = isOpen && results.length > 0;
  const activeOptionId =
    hasOptions && activeIndex >= 0 && activeIndex < results.length
      ? `${id}-option-${activeIndex}`
      : undefined;

  const selectFeature = (feature) => {
    const address = featureToAddress(feature);
    setQuery(formatSuggestionLabel(feature));
    setIsOpen(false);
    setActiveIndex(-1);
    resetSession();
    if (typeof onSelect === "function") {
      onSelect(address, feature);
    }
  };

  const handleKeyDown = (event) => {
    if (!hasOptions) {
      if (event.key === "ArrowDown" && results.length > 0) {
        setIsOpen(true);
        setActiveIndex(0);
        event.preventDefault?.();
      }
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault?.();
      setActiveIndex((prev) => (prev + 1) % results.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault?.();
      setActiveIndex((prev) => (prev <= 0 ? results.length - 1 : prev - 1));
    } else if (event.key === "Enter" && activeIndex >= 0 && activeIndex < results.length) {
      event.preventDefault?.();
      selectFeature(results[activeIndex]);
    } else if (event.key === "Escape") {
      event.preventDefault?.();
      setIsOpen(false);
      setActiveIndex(-1);
    }
  };

  const optionNodes = hasOptions
    ? results.map((feature, idx) =>
        h(
          "li",
          {
            key: `${id}-opt-${idx}`,
            id: `${id}-option-${idx}`,
            role: "option",
            "aria-selected": idx === activeIndex ? "true" : "false",
            onMouseDown: (e) => {
              e.preventDefault?.();
              selectFeature(feature);
            },
            onMouseEnter: () => setActiveIndex(idx),
            style: {
              cursor: "pointer",
              padding: "8px 12px",
              backgroundColor: idx === activeIndex ? "#f1f5f9" : "transparent"
            }
          },
          formatSuggestionLabel(feature)
        )
      )
    : [];

  return h(
    "div",
    {
      className: `exactplaces-address-combobox ${className}`.trim(),
      style: { position: "relative" }
    },
    h("label", { htmlFor: id }, label),
    h("input", {
      id,
      type: "text",
      role: "combobox",
      autoComplete: "off",
      disabled,
      value: query,
      placeholder,
      "aria-autocomplete": "list",
      "aria-expanded": hasOptions ? "true" : "false",
      "aria-controls": listboxId,
      "aria-activedescendant": activeOptionId,
      "aria-busy": loading ? "true" : "false",
      onChange: (e) => {
        setQuery(e?.target?.value ?? "");
        setIsOpen(true);
        setActiveIndex(-1);
      },
      onFocus: () => {
        if (results.length > 0) setIsOpen(true);
      },
      onBlur: () => {
        setIsOpen(false);
      },
      onKeyDown: handleKeyDown
    }),
    error
      ? h(
          "div",
          { role: "alert", className: "exactplaces-address-error" },
          String(error?.message || "Address lookup failed")
        )
      : null,
    hasOptions
      ? h(
          "ul",
          {
            id: listboxId,
            role: "listbox",
            "aria-label": `${label} suggestions`,
            style: {
              listStyle: "none",
              margin: 0,
              padding: 0,
              border: "1px solid #cbd5e1",
              backgroundColor: "#ffffff"
            }
          },
          ...optionNodes
        )
      : null,
    h(
      "div",
      {
        className: "exactplaces-attribution",
        style: { fontSize: "12px", marginTop: "4px" }
      },
      "Powered by ExactPlaces · ",
      h(
        "a",
        {
          href: ODBL_ATTRIBUTION_URL,
          target: "_blank",
          rel: "noopener noreferrer"
        },
        "© OpenStreetMap contributors (ODbL 1.0) & official registers"
      ),
      " · ",
      h(
        "a",
        {
          href: ATTRIBUTIONS_URL,
          target: "_blank",
          rel: "noopener noreferrer"
        },
        "Data Attributions"
      )
    )
  );
}
