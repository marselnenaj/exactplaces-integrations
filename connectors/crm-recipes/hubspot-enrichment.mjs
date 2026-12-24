/**
 * HubSpot Custom Code Workflow Action — ExactPlaces Address Validation & Deliverability Enrichment.
 * Configure secret `EXACTPLACES_API_KEY` (sk_live_*) in HubSpot Operations Hub secrets.
 */

const DEFAULT_BASE_URL = "https://eu-api.exactplaces.com";
const CONTROL_CHAR_RE = /[\x00-\x1F\x7F]/;
const MAX_RESPONSE_BYTES = 16 * 1024 * 1024;

export function validateBaseUrl(raw = DEFAULT_BASE_URL) {
  const rawInput = raw === undefined || raw === null ? DEFAULT_BASE_URL : String(raw);
  if (CONTROL_CHAR_RE.test(rawInput)) {
    throw new Error("EXACTPLACES_BASE_URL must not contain ASCII control characters.");
  }
  const value = rawInput.trim() || DEFAULT_BASE_URL;
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error("EXACTPLACES_BASE_URL must be a valid HTTPS URL.");
  }
  if (parsed.protocol !== "https:" || !parsed.hostname) {
    throw new Error("EXACTPLACES_BASE_URL must use HTTPS.");
  }
  if (
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash ||
    value.includes("?") ||
    value.includes("#")
  ) {
    throw new Error("EXACTPLACES_BASE_URL must not include credentials, query strings, or fragments.");
  }
  return `${parsed.origin}${parsed.pathname.replace(/\/+$/, "")}`;
}

async function readBoundedJson(response) {
  const contentLength = Number(response.headers?.get?.("content-length"));
  if (Number.isFinite(contentLength) && contentLength > MAX_RESPONSE_BYTES) {
    throw new Error("ExactPlaces response exceeded maximum allowed size of 16 MiB.");
  }
  if (response.body && typeof response.body.getReader === "function") {
    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_RESPONSE_BYTES) {
          await reader.cancel();
          throw new Error("ExactPlaces response exceeded maximum allowed size of 16 MiB.");
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock?.();
    }
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return JSON.parse(new TextDecoder().decode(merged));
  }
  return response.json();
}

export async function main(event, callback) {
  const rawApiKey = process.env.EXACTPLACES_API_KEY === undefined ? "" : String(process.env.EXACTPLACES_API_KEY);
  if (CONTROL_CHAR_RE.test(rawApiKey)) {
    throw new Error("EXACTPLACES_API_KEY must not contain ASCII control characters.");
  }
  const apiKey = rawApiKey.trim();
  if (!apiKey) {
    throw new Error("Missing EXACTPLACES_API_KEY secret in HubSpot workflow environment.");
  }

  const baseUrl = validateBaseUrl(process.env.EXACTPLACES_BASE_URL);

  const fields = event?.inputFields || {};
  const payload = {
    street: fields.address || undefined,
    postcode: fields.zip || undefined,
    city: fields.city || undefined,
    countrycode: fields.country_code || undefined
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);

  try {
    const response = await fetch(`${baseUrl}/v1/deliverability`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json; charset=utf-8",
        Accept: "application/json"
      },
      body: JSON.stringify(payload),
      redirect: "error",
      signal: controller.signal
    });

    if (!response.ok) {
      throw new Error(`ExactPlaces deliverability failed (HTTP ${response.status})`);
    }

    const data = await readBoundedJson(response);
    const normalized = data?.normalized || {};
    const outputFields = {
      ep_deliverable: Boolean(data?.deliverable),
      ep_deliverability_score: Number(data?.score ?? 0),
      ep_verdict: String(data?.verdict || "unknown"),
      ep_normalized_street: normalized.street || fields.address || "",
      ep_normalized_postcode: normalized.postcode || fields.zip || "",
      ep_normalized_city: normalized.city || fields.city || "",
      ep_normalized_country: normalized.countrycode || fields.country_code || "",
      ep_lat: normalized.lat ?? null,
      ep_lon: normalized.lon ?? null
    };

    if (typeof callback === "function") {
      callback({ outputFields });
    }
    return { outputFields };
  } finally {
    clearTimeout(timer);
  }
}
