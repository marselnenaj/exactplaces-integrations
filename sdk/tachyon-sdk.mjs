/**
 * ExactPlaces (Powered by Tachyon MIT) Zero-Dependency JavaScript SDK & <tachyon-address> Web Component.
 * Works in modern browsers and Node.js 20+ with native fetch and AbortController.
 */

const DEFAULT_BASE_URL = "https://eu-api.exactplaces.com";
const DEFAULT_TIMEOUT_MS = 10_000;
const MAX_RESPONSE_BYTES = 16 * 1024 * 1024;
const CONTROL_CHAR_RE = /[\x00-\x1F\x7F]/;
const SECRET_KEY_RE = /^(?:sk|tch)_/i;

function generateSessionId() {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  return `tch_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

export class TachyonError extends Error {
  constructor(message, { status = 0, code = "request_failed", payload = null, retryAfter = null } = {}) {
    super(message);
    this.name = "TachyonError";
    this.status = status;
    this.code = code;
    this.payload = payload;
    this.retryAfter = retryAfter;
  }
}

function normalizeBaseUrl(baseUrl) {
  const rawInput = baseUrl === undefined || baseUrl === null ? DEFAULT_BASE_URL : String(baseUrl);
  if (CONTROL_CHAR_RE.test(rawInput)) {
    throw new TachyonError("Invalid baseUrl: ASCII control characters are not allowed.", {
      status: 0,
      code: "invalid_base_url"
    });
  }
  const raw = rawInput.trim() || DEFAULT_BASE_URL;
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw new TachyonError("Invalid baseUrl: must be a valid HTTPS URL.", {
      status: 0,
      code: "invalid_base_url"
    });
  }
  const hostname = parsed.hostname.toLowerCase();
  const isLocalDev = hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]" || hostname === "::1";
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && isLocalDev)) {
    throw new TachyonError(
      "Insecure baseUrl: HTTPS is required (except http://localhost or http://127.0.0.1 for local development).",
      {
        status: 0,
        code: "insecure_base_url"
      }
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
    throw new TachyonError(
      "Invalid baseUrl: credentials, query parameters, and fragments are not allowed.",
      {
        status: 0,
        code: "invalid_base_url"
      }
    );
  }
  return `${parsed.origin}${parsed.pathname.replace(/\/+$/, "")}`;
}

async function readBoundedText(response, maxBytes = MAX_RESPONSE_BYTES) {
  const clHeader = response.headers?.get?.("content-length");
  const cl = clHeader !== null && clHeader !== undefined && clHeader !== "" ? Number(clHeader) : 0;
  if (Number.isFinite(cl) && cl > maxBytes) {
    try { await response.body?.cancel?.(); } catch {}
    throw new TachyonError(`Tachyon API response exceeded ${maxBytes} bytes.`, {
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
        throw new TachyonError(`Tachyon API response exceeded ${maxBytes} bytes.`, {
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
  if (
    text.length > maxBytes ||
    (typeof TextEncoder !== "undefined" && new TextEncoder().encode(text).byteLength > maxBytes)
  ) {
    throw new TachyonError(`Tachyon API response exceeded ${maxBytes} bytes.`, {
      status: response.status || 0,
      code: "response_too_large"
    });
  }
  return text;
}

function appendParams(searchParams, record) {
  if (!record || typeof record !== "object") return;
  for (const [key, value] of Object.entries(record)) {
    if (value === undefined || value === null || value === "") continue;
    if (Array.isArray(value)) {
      for (const item of value) {
        if (item !== undefined && item !== null && item !== "") {
          searchParams.append(key, String(item));
        }
      }
    } else if (typeof value === "boolean") {
      searchParams.set(key, value ? "1" : "0");
    } else {
      searchParams.set(key, String(value));
    }
  }
}

function linkSignals(externalSignal, internalController) {
  if (!externalSignal) return () => {};
  if (externalSignal.aborted) {
    internalController.abort(externalSignal.reason);
    return () => {};
  }
  const onAbort = () => internalController.abort(externalSignal.reason);
  externalSignal.addEventListener("abort", onAbort, { once: true });
  return () => externalSignal.removeEventListener("abort", onAbort);
}

/**
 * Extracts a normalized address object from a Photon GeoJSON Feature.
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

export function createTachyonClient(config = {}) {
  const rawApiKey = config.apiKey === undefined || config.apiKey === null ? "" : String(config.apiKey);
  if (CONTROL_CHAR_RE.test(rawApiKey)) {
    throw new TachyonError("Invalid apiKey: ASCII control characters are not allowed.", {
      status: 0,
      code: "invalid_api_key"
    });
  }
  const apiKey = rawApiKey.trim();
  if (
    typeof window !== "undefined" &&
    typeof document !== "undefined" &&
    SECRET_KEY_RE.test(apiKey) &&
    !config.dangerouslyAllowBrowser
  ) {
    throw new TachyonError(
      "Refusing to use a secret API key (sk_* / tch_*) in a browser environment. Use a publishable key (pk_live_*) or ephemeral token (ep_tok_*).",
      {
        status: 0,
        code: "secret_key_in_browser"
      }
    );
  }
  const baseUrl = normalizeBaseUrl(config.baseUrl);
  const fetchImpl = config.fetch || globalThis.fetch;
  if (typeof fetchImpl !== "function") {
    throw new Error("Tachyon SDK requires a global fetch implementation or config.fetch.");
  }
  const defaultHeaders = { ...(config.defaultHeaders || {}) };
  const parsedConfigTimeout =
    config.timeoutMs === undefined || config.timeoutMs === null || config.timeoutMs === ""
      ? DEFAULT_TIMEOUT_MS
      : Number(config.timeoutMs);
  const defaultTimeoutMs =
    Number.isFinite(parsedConfigTimeout) && parsedConfigTimeout >= 0
      ? parsedConfigTimeout
      : DEFAULT_TIMEOUT_MS;
  const credentials = config.credentials || "omit";

  let sessionId = String(config.sessionId || "").trim() || generateSessionId();
  let activeSearchController = null;
  let activeGoogleController = null;

  async function request(method, pathname, { query, body, signal, timeoutMs, headers, controller } = {}) {
    const url = new URL(`${baseUrl}${pathname}`);
    if (query) {
      appendParams(url.searchParams, query);
    }

    const reqController = controller || new AbortController();
    const unlinkExternal = linkSignals(signal, reqController);

    const parsedTimeout =
      timeoutMs !== undefined && timeoutMs !== null && timeoutMs !== ""
        ? Number(timeoutMs)
        : NaN;
    const effectiveTimeout =
      Number.isFinite(parsedTimeout) && parsedTimeout >= 0
        ? parsedTimeout
        : defaultTimeoutMs;
    let timeoutHandle = null;
    if (effectiveTimeout > 0) {
      timeoutHandle = setTimeout(() => {
        const timeoutErr = new Error(`Tachyon request timed out after ${effectiveTimeout} ms`);
        timeoutErr.name = "TimeoutError";
        reqController.abort(timeoutErr);
      }, effectiveTimeout);
    }

    const mergedHeaders = {
      Accept: "application/json",
      ...defaultHeaders,
      ...(headers || {})
    };
    if (apiKey && !mergedHeaders.Authorization && !mergedHeaders["X-API-Key"]) {
      mergedHeaders.Authorization = `Bearer ${apiKey}`;
    }

    let serializedBody;
    if (body !== undefined) {
      mergedHeaders["Content-Type"] = "application/json; charset=utf-8";
      serializedBody = JSON.stringify(body);
    }

    try {
      const response = await fetchImpl(url.toString(), {
        method,
        headers: mergedHeaders,
        body: serializedBody,
        credentials,
        redirect: "error",
        signal: reqController.signal
      });

      if (response.type === "opaqueredirect" || (response.status >= 300 && response.status < 400)) {
        try { await response.body?.cancel?.(); } catch {}
        throw new TachyonError(`HTTP redirect (${response.status}) is not allowed.`, {
          status: response.status || 0,
          code: "redirect_not_allowed"
        });
      }

      const contentType = response.headers.get("content-type") || "";
      const isJson = contentType.includes("application/json") || contentType.includes("+json");
      const rawText = await readBoundedText(response, MAX_RESPONSE_BYTES);
      let payload = null;
      if (rawText) {
        if (isJson) {
          try {
            payload = JSON.parse(rawText);
          } catch {
            payload = { raw: rawText };
          }
        } else {
          try {
            payload = JSON.parse(rawText);
          } catch {
            payload = rawText;
          }
        }
      }

      if (!response.ok) {
        const retryAfterHeader = response.headers.get("retry-after");
        const retryAfter = retryAfterHeader !== null ? Number(retryAfterHeader) : null;
        const message =
          (payload && typeof payload === "object" && (payload.message || payload.error)) ||
          `Tachyon API error (HTTP ${response.status})`;
        const code =
          (payload && typeof payload === "object" && typeof payload.error === "string" && payload.error) ||
          `http_${response.status}`;
        throw new TachyonError(String(message), {
          status: response.status,
          code,
          payload,
          retryAfter: Number.isFinite(retryAfter) ? retryAfter : null
        });
      }

      return payload;
    } finally {
      unlinkExternal();
      if (timeoutHandle !== null) {
        clearTimeout(timeoutHandle);
      }
    }
  }

  function cancelSearch() {
    if (activeSearchController) {
      activeSearchController.abort();
      activeSearchController = null;
    }
    if (activeGoogleController) {
      activeGoogleController.abort();
      activeGoogleController = null;
    }
  }

  function resetSession() {
    sessionId = generateSessionId();
    return sessionId;
  }

  function getSessionId() {
    return sessionId;
  }

  async function search(queryOrParams, options = {}) {
    const params =
      typeof queryOrParams === "string" ? { q: queryOrParams } : { ...(queryOrParams || {}) };
    if (!params.q || !String(params.q).trim()) {
      throw new TachyonError("Search parameter 'q' is required.", {
        status: 400,
        code: "bad_request"
      });
    }

    const useSession = options.useSession !== false;
    if (useSession && !params.session) {
      params.session = sessionId;
    }

    const autoCancel = options.autoCancel !== false;
    let controller;
    if (autoCancel) {
      if (activeSearchController) {
        activeSearchController.abort();
      }
      controller = new AbortController();
      activeSearchController = controller;
    }

    try {
      return await request("GET", "/v1/api", {
        query: params,
        signal: options.signal,
        timeoutMs: options.timeoutMs,
        headers: options.headers,
        controller
      });
    } finally {
      if (controller && activeSearchController === controller) {
        activeSearchController = null;
      }
    }
  }

  async function reverse(params, options = {}) {
    if (!params || typeof params !== "object" || params.lat === undefined || params.lon === undefined) {
      throw new TachyonError("Reverse geocoding requires numeric 'lat' and 'lon'.", {
        status: 400,
        code: "bad_request"
      });
    }
    const lat = Number(params.lat);
    const lon = Number(params.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
      throw new TachyonError("Invalid 'lat' or 'lon' coordinates.", {
        status: 400,
        code: "bad_request"
      });
    }

    return request("GET", "/v1/reverse", {
      query: { ...params, lat, lon },
      signal: options.signal,
      timeoutMs: options.timeoutMs,
      headers: options.headers
    });
  }

  async function structured(params, options = {}) {
    if (!params || typeof params !== "object") {
      throw new TachyonError("Structured geocoding requires at least one address field.", {
        status: 400,
        code: "bad_request"
      });
    }
    return request("GET", "/v1/structured", {
      query: params,
      signal: options.signal,
      timeoutMs: options.timeoutMs,
      headers: options.headers
    });
  }

  async function validate(input, options = {}) {
    const body =
      typeof input === "string"
        ? { address: input }
        : input && typeof input === "object"
          ? { ...input }
          : null;
    if (!body) {
      throw new TachyonError("Validate requires an address string or structured address object.", {
        status: 400,
        code: "bad_request"
      });
    }
    return request("POST", "/v1/validate", {
      body,
      signal: options.signal,
      timeoutMs: options.timeoutMs,
      headers: options.headers
    });
  }

  async function batch(itemsOrPayload, options = {}) {
    let body;
    if (Array.isArray(itemsOrPayload)) {
      body = { items: itemsOrPayload };
    } else if (itemsOrPayload && typeof itemsOrPayload === "object") {
      body = { ...itemsOrPayload };
    } else {
      throw new TachyonError("Batch requires an array of items or a payload object.", {
        status: 400,
        code: "bad_request"
      });
    }

    return request("POST", "/v1/batch", {
      body,
      signal: options.signal,
      timeoutMs: options.timeoutMs,
      headers: options.headers
    });
  }

  async function googleAutocomplete(inputOrParams, options = {}) {
    const params =
      typeof inputOrParams === "string" ? { input: inputOrParams } : { ...(inputOrParams || {}) };
    if (!params.input || !String(params.input).trim()) {
      throw new TachyonError("Google autocomplete parameter 'input' is required.", {
        status: 400,
        code: "bad_request"
      });
    }

    const useSession = options.useSession !== false;
    if (useSession && !params.sessiontoken) {
      params.sessiontoken = sessionId;
    }

    if (params.location && typeof params.location === "object") {
      params.location = `${params.location.lat},${params.location.lon}`;
    }

    const autoCancel = options.autoCancel !== false;
    let controller;
    if (autoCancel) {
      if (activeGoogleController) {
        activeGoogleController.abort();
      }
      controller = new AbortController();
      activeGoogleController = controller;
    }

    try {
      return await request("GET", "/v1/google/autocomplete", {
        query: params,
        signal: options.signal,
        timeoutMs: options.timeoutMs,
        headers: options.headers,
        controller
      });
    } finally {
      if (controller && activeGoogleController === controller) {
        activeGoogleController = null;
      }
    }
  }

  const overlays = {
    async list(params = {}, options = {}) {
      return request("GET", "/v1/overlays", {
        query: params,
        signal: options.signal,
        timeoutMs: options.timeoutMs,
        headers: options.headers
      });
    },

    async upsert(overlay, options = {}) {
      if (!overlay || typeof overlay !== "object") {
        throw new TachyonError("Overlay upsert requires an overlay object.", {
          status: 400,
          code: "bad_request"
        });
      }
      return request("POST", "/v1/overlays", {
        body: overlay,
        signal: options.signal,
        timeoutMs: options.timeoutMs,
        headers: options.headers
      });
    },

    async remove(id, options = {}) {
      const normalizedId = String(id || "").trim();
      if (!normalizedId || normalizedId === "." || normalizedId === "..") {
        throw new TachyonError("Overlay remove requires a valid overlay 'id'.", {
          status: 400,
          code: "bad_request"
        });
      }
      return request("DELETE", `/v1/overlays/${encodeURIComponent(normalizedId)}`, {
        signal: options.signal,
        timeoutMs: options.timeoutMs,
        headers: options.headers
      });
    }
  };

  return {
    baseUrl,
    search,
    reverse,
    structured,
    validate,
    batch,
    googleAutocomplete,
    overlays,
    cancelSearch,
    resetSession,
    getSessionId
  };
}

const BaseHTMLElement = typeof globalThis.HTMLElement === "function" ? globalThis.HTMLElement : class {};

const COMPONENT_STYLES = `
:host {
  display: block;
  position: relative;
  font-family: var(--tachyon-font, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif);
  color: var(--tachyon-text, #111827);
  box-sizing: border-box;
}
*, *::before, *::after {
  box-sizing: border-box;
}
.wrap {
  position: relative;
  width: 100%;
}
.input {
  width: 100%;
  padding: 10px 12px;
  font: inherit;
  font-size: 14px;
  line-height: 1.4;
  color: inherit;
  background: var(--tachyon-bg, #ffffff);
  border: 1px solid var(--tachyon-border, #d1d5db);
  border-radius: var(--tachyon-radius, 8px);
  outline: none;
  transition: border-color 120ms ease, box-shadow 120ms ease;
}
.input:focus {
  border-color: var(--tachyon-accent, #2563eb);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--tachyon-accent, #2563eb) 18%, transparent);
}
.input:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
.listbox {
  position: absolute;
  left: 0;
  right: 0;
  top: calc(100% + 4px);
  z-index: 9999;
  margin: 0;
  padding: 0;
  list-style: none;
  background: var(--tachyon-bg, #ffffff);
  border: 1px solid var(--tachyon-border, #d1d5db);
  border-radius: var(--tachyon-radius, 8px);
  box-shadow: 0 10px 25px rgba(15, 23, 42, 0.12);
  max-height: 300px;
  overflow-y: auto;
}
.listbox[hidden] {
  display: none;
}
.option {
  padding: 9px 12px;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 2px;
  border-bottom: 1px solid color-mix(in srgb, var(--tachyon-border, #d1d5db) 55%, transparent);
}
.option[aria-selected="true"],
.option:hover {
  background: color-mix(in srgb, var(--tachyon-accent, #2563eb) 10%, var(--tachyon-bg, #ffffff));
}
.primary {
  font-size: 14px;
  font-weight: 600;
  color: var(--tachyon-text, #111827);
}
.secondary {
  font-size: 12px;
  color: var(--tachyon-muted, #6b7280);
}
.footer {
  padding: 6px 12px;
  font-size: 11px;
  color: var(--tachyon-muted, #6b7280);
  text-align: right;
  background: color-mix(in srgb, var(--tachyon-border, #d1d5db) 20%, var(--tachyon-bg, #ffffff));
}
.status {
  margin-top: 6px;
  font-size: 12px;
  color: var(--tachyon-muted, #6b7280);
}
.status[data-tone="exact"] { color: #15803d; }
.status[data-tone="typo_corrected"],
.status[data-tone="street_only"] { color: #b45309; }
.status[data-tone="not_found"] { color: #b91c1c; }
`;

let elementIdCounter = 0;

export class TachyonAddressElement extends BaseHTMLElement {
  static get observedAttributes() {
    return ["api-key", "base-url", "placeholder", "lang", "limit", "debounce", "min-length", "value", "disabled", "validate"];
  }

  constructor() {
    super();
    this._idPrefix = `tachyon-addr-${++elementIdCounter}`;
    this._features = [];
    this._activeIndex = -1;
    this._debounceTimer = null;
    this._client = null;
    this._secretKeyBlocked = false;
    this._initialized = false;

    if (typeof this.attachShadow === "function") {
      this._shadow = this.attachShadow({ mode: "open" });
      this._renderShadow();
    }
  }

  get value() {
    return this._input ? this._input.value : this.getAttribute("value") || "";
  }

  set value(next) {
    const str = String(next ?? "");
    if (this._input) {
      this._input.value = str;
    }
    this.setAttribute("value", str);
  }

  connectedCallback() {
    this._syncClient();
    this._syncAttributes();
    if (!this._initialized && this._input) {
      this._initialized = true;
      this._onInputBound = this._handleInput.bind(this);
      this._onKeyDownBound = this._handleKeyDown.bind(this);
      this._onDocumentClickBound = this._handleDocumentClick.bind(this);

      this._input.addEventListener("input", this._onInputBound);
      this._input.addEventListener("keydown", this._onKeyDownBound);
      if (typeof document !== "undefined") {
        document.addEventListener("click", this._onDocumentClickBound);
      }
    }
  }

  disconnectedCallback() {
    if (this._debounceTimer) {
      clearTimeout(this._debounceTimer);
      this._debounceTimer = null;
    }
    if (this._client) {
      this._client.cancelSearch();
    }
    if (this._initialized && this._input) {
      this._input.removeEventListener("input", this._onInputBound);
      this._input.removeEventListener("keydown", this._onKeyDownBound);
      if (typeof document !== "undefined") {
        document.removeEventListener("click", this._onDocumentClickBound);
      }
      this._initialized = false;
    }
  }

  attributeChangedCallback(name) {
    if (name === "api-key" || name === "base-url") {
      this._syncClient();
    }
    this._syncAttributes();
  }

  _renderShadow() {
    let adopted = false;
    if (
      this._shadow &&
      "adoptedStyleSheets" in this._shadow &&
      this._shadow.adoptedStyleSheets != null &&
      typeof globalThis.CSSStyleSheet === "function"
    ) {
      try {
        const sheet = new globalThis.CSSStyleSheet();
        if (typeof sheet.replaceSync === "function") {
          sheet.replaceSync(COMPONENT_STYLES);
          this._shadow.adoptedStyleSheets = [...this._shadow.adoptedStyleSheets, sheet];
          adopted = true;
        }
      } catch {
        adopted = false;
      }
    }

    const wrap = document.createElement("div");
    wrap.className = "wrap";

    const input = document.createElement("input");
    input.type = "text";
    input.className = "input";
    input.setAttribute("role", "combobox");
    input.setAttribute("aria-autocomplete", "list");
    input.setAttribute("aria-expanded", "false");
    input.setAttribute("aria-controls", `${this._idPrefix}-listbox`);
    input.setAttribute("autocomplete", "off");

    const listbox = document.createElement("ul");
    listbox.id = `${this._idPrefix}-listbox`;
    listbox.className = "listbox";
    listbox.setAttribute("role", "listbox");
    listbox.hidden = true;

    const status = document.createElement("div");
    status.className = "status";
    status.setAttribute("aria-live", "polite");
    status.hidden = true;

    wrap.append(input, listbox, status);
    if (adopted) {
      this._shadow.append(wrap);
    } else {
      const style = document.createElement("style");
      style.textContent = COMPONENT_STYLES;
      this._shadow.append(style, wrap);
    }

    this._input = input;
    this._listbox = listbox;
    this._status = status;
  }

  _syncClient() {
    if (this._client) {
      this._client.cancelSearch();
    }
    const rawApiKey = String(this.getAttribute("api-key") || "");
    if (CONTROL_CHAR_RE.test(rawApiKey)) {
      this._secretKeyBlocked = true;
      this._client = null;
      if (typeof console !== "undefined" && typeof console.error === "function") {
        console.error(
          "[tachyon-address] Invalid api-key: ASCII control characters are not allowed."
        );
      }
      return;
    }
    const apiKey = rawApiKey.trim();
    if (SECRET_KEY_RE.test(apiKey)) {
      this._secretKeyBlocked = true;
      this._client = null;
      if (typeof console !== "undefined" && typeof console.error === "function") {
        console.error(
          "[tachyon-address] Refusing to use a secret API key (sk_* / tch_*) in the browser Web Component. Use a publishable key (pk_live_*) or ephemeral token (ep_tok_*) instead."
        );
      }
      return;
    }
    this._secretKeyBlocked = false;
    try {
      this._client = createTachyonClient({
        apiKey,
        baseUrl: this.getAttribute("base-url") || DEFAULT_BASE_URL
      });
    } catch (err) {
      this._client = null;
      if (typeof console !== "undefined" && typeof console.error === "function") {
        console.error(
          `[tachyon-address] Failed to initialize client: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }
  }

  _syncAttributes() {
    if (!this._input) return;
    this._input.placeholder = this.getAttribute("placeholder") || "Start typing an address...";
    this._input.disabled = this.hasAttribute("disabled");
    const attrVal = this.getAttribute("value");
    if (attrVal !== null && this._input.value !== attrVal) {
      this._input.value = attrVal;
    }
  }

  _getLimit() {
    const n = Number.parseInt(this.getAttribute("limit") || "5", 10);
    return Number.isFinite(n) ? Math.max(1, Math.min(10, n)) : 5;
  }

  _getDebounceMs() {
    const n = Number.parseInt(this.getAttribute("debounce") || "120", 10);
    return Number.isFinite(n) ? Math.max(30, Math.min(1000, n)) : 120;
  }

  _getMinLength() {
    const n = Number.parseInt(this.getAttribute("min-length") || "2", 10);
    return Number.isFinite(n) ? Math.max(1, n) : 2;
  }

  _closeListbox() {
    if (!this._listbox || !this._input) return;
    this._listbox.hidden = true;
    this._listbox.textContent = "";
    this._features = [];
    this._activeIndex = -1;
    this._input.setAttribute("aria-expanded", "false");
    this._input.removeAttribute("aria-activedescendant");
  }

  _highlight(index) {
    if (!this._listbox || !this._input) return;
    this._activeIndex = index;
    const options = this._listbox.querySelectorAll('[role="option"]');
    options.forEach((node, idx) => {
      const selected = idx === index;
      node.setAttribute("aria-selected", selected ? "true" : "false");
      if (selected) {
        this._input.setAttribute("aria-activedescendant", node.id);
        if (typeof node.scrollIntoView === "function") {
          node.scrollIntoView({ block: "nearest" });
        }
      }
    });
  }

  _renderOptions(features) {
    if (!this._listbox || !this._input) return;
    this._listbox.textContent = "";
    this._features = features;
    this._activeIndex = -1;
    if (!features.length) {
      this._closeListbox();
      return;
    }

    features.forEach((feature, idx) => {
      const address = featureToAddress(feature);
      const li = document.createElement("li");
      li.id = `${this._idPrefix}-opt-${idx}`;
      li.className = "option";
      li.setAttribute("role", "option");
      li.setAttribute("aria-selected", "false");

      const primary = document.createElement("span");
      primary.className = "primary";
      const secondaryText = [address.postcode, address.city, address.country].filter(Boolean).join(" ");
      primary.textContent = address.addressLine || secondaryText;
      li.append(primary);

      if (secondaryText && secondaryText !== primary.textContent) {
        const secondary = document.createElement("span");
        secondary.className = "secondary";
        secondary.textContent = secondaryText;
        li.append(secondary);
      }

      li.addEventListener("mousedown", (event) => {
        event.preventDefault();
        this._selectFeature(feature);
      });
      li.addEventListener("mouseenter", () => {
        this._highlight(idx);
      });

      this._listbox.append(li);
    });

    const footer = document.createElement("li");
    footer.className = "footer";
    footer.setAttribute("role", "presentation");
    footer.textContent = "OpenStreetMap contributors";
    this._listbox.append(footer);

    this._listbox.hidden = false;
    this._input.setAttribute("aria-expanded", "true");
  }

  async _selectFeature(feature) {
    const address = featureToAddress(feature);
    const displayLine = [address.addressLine, [address.postcode, address.city].filter(Boolean).join(" ")]
      .filter(Boolean)
      .join(", ");

    if (this._input) {
      this._input.value = displayLine;
    }
    this._closeListbox();
    if (this._client) {
      this._client.resetSession();
    }

    let validation = null;
    if (this.hasAttribute("validate") && this._client && !this._secretKeyBlocked) {
      try {
        validation = await this._client.validate({
          street: address.street || address.addressLine || "",
          housenumber: address.housenumber || "",
          postcode: address.postcode || "",
          city: address.city || "",
          countrycode: address.countrycode || ""
        });
        this._renderValidationStatus(validation);
      } catch {
        // Keep selection smooth even if validation fails.
      }
    }

    this.dispatchEvent(
      new CustomEvent("tachyon:select", {
        bubbles: true,
        composed: true,
        detail: {
          feature,
          address,
          validation
        }
      })
    );
  }

  _renderValidationStatus(validation) {
    if (!this._status) return;
    const status = String(validation?.status || "");
    if (!status) {
      this._status.hidden = true;
      return;
    }
    const labels = {
      exact: "Address verified",
      typo_corrected: "Normalized spelling available",
      street_only: "Street verified (house number unconfirmed)",
      not_found: "Address could not be verified"
    };
    this._status.dataset.tone = status;
    this._status.textContent = Object.hasOwn(labels, status) ? labels[status] : status;
    this._status.hidden = false;
  }

  _handleInput() {
    if (this._debounceTimer) {
      clearTimeout(this._debounceTimer);
      this._debounceTimer = null;
    }
    if (this._status) {
      this._status.hidden = true;
    }
    if (this._secretKeyBlocked || !this._client) {
      this._closeListbox();
      return;
    }
    const q = this._input.value.trim();
    if (q.length < this._getMinLength()) {
      this._client.cancelSearch();
      this._closeListbox();
      return;
    }

    this._debounceTimer = setTimeout(async () => {
      if (!this._client || this._secretKeyBlocked) return;
      try {
        const res = await this._client.search({
          q,
          limit: this._getLimit(),
          lang: this.getAttribute("lang") || undefined
        });
        const features = Array.isArray(res?.features) ? res.features : [];
        this._renderOptions(features);
      } catch (err) {
        if (err && err.name === "AbortError") return;
        if (err instanceof TachyonError && err.status === 429) return;
        this._closeListbox();
        this.dispatchEvent(
          new CustomEvent("tachyon:error", {
            bubbles: true,
            composed: true,
            detail: { error: err }
          })
        );
      }
    }, this._getDebounceMs());
  }

  _handleKeyDown(event) {
    if (!this._listbox || this._listbox.hidden || !this._features.length) {
      return;
    }
    const count = this._features.length;
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        this._highlight((this._activeIndex + 1 + count) % count);
        break;
      case "ArrowUp":
        event.preventDefault();
        this._highlight((this._activeIndex - 1 + count) % count);
        break;
      case "Home":
        event.preventDefault();
        this._highlight(0);
        break;
      case "End":
        event.preventDefault();
        this._highlight(count - 1);
        break;
      case "Enter":
        if (this._activeIndex >= 0 && this._features[this._activeIndex]) {
          event.preventDefault();
          this._selectFeature(this._features[this._activeIndex]);
        }
        break;
      case "Escape":
        event.preventDefault();
        this._closeListbox();
        break;
      default:
        break;
    }
  }

  _handleDocumentClick(event) {
    const path = typeof event.composedPath === "function" ? event.composedPath() : [];
    if (!path.includes(this)) {
      this._closeListbox();
    }
  }
}

export function registerTachyonAddressElement(tagName = "tachyon-address") {
  if (typeof globalThis.customElements !== "undefined" && typeof globalThis.HTMLElement === "function") {
    if (!globalThis.customElements.get(tagName)) {
      globalThis.customElements.define(tagName, TachyonAddressElement);
    }
    return true;
  }
  return false;
}

registerTachyonAddressElement();
