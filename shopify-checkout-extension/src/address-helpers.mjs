export const DEFAULT_API_BASE_URL = "https://eu-api.exactplaces.com";
export const SUPPORTED_LANGUAGES = Object.freeze(["de", "en", "fr", "es", "it", "nl"]);

export function createSessionToken() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `ep_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

const CONTROL_CHAR_RE = /[\x00-\x1F\x7F]/;

export function normalizeBaseUrl(rawUrl) {
  const input = rawUrl === undefined || rawUrl === null ? "" : String(rawUrl);
  if (CONTROL_CHAR_RE.test(input)) return DEFAULT_API_BASE_URL;
  const trimmed = input.trim();
  if (!trimmed) return DEFAULT_API_BASE_URL;
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return DEFAULT_API_BASE_URL;
  }
  if (
    parsed.protocol !== "https:" ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash ||
    trimmed.includes("?") ||
    trimmed.includes("#")
  ) {
    return DEFAULT_API_BASE_URL;
  }
  return `${parsed.origin}${parsed.pathname.replace(/\/+$/, "")}`;
}

export function sanitizePublishableKey(rawKey) {
  const input = rawKey === undefined || rawKey === null ? "" : String(rawKey);
  if (CONTROL_CHAR_RE.test(input)) {
    return "";
  }
  const raw = input.trim();
  if (/^(?:sk|tch)_/i.test(raw)) {
    return "";
  }
  return raw;
}

export function resolvePreferredLanguage(customLang, checkoutIso) {
  const custom = String(customLang || "").trim().toLowerCase().slice(0, 2);
  if (SUPPORTED_LANGUAGES.includes(custom)) return custom;
  const iso = String(checkoutIso || "").trim().toLowerCase().slice(0, 2);
  return SUPPORTED_LANGUAGES.includes(iso) ? iso : "";
}

export function formatPrimaryLine(properties = {}) {
  const street = String(properties.street || "").trim();
  const housenumber = String(properties.housenumber || "").trim();
  if (street && housenumber) return `${street} ${housenumber}`;
  if (street) return street;
  return String(properties.name || "").trim();
}

export function formatSecondaryLine(properties = {}) {
  return [properties.postcode, properties.city || properties.state, properties.country || properties.countrycode]
    .map((part) => String(part || "").trim())
    .filter(Boolean)
    .join(" ");
}

export function splitStreetAndHouseNumber(line) {
  const trimmed = String(line || "").trim().slice(0, 256).trim();
  const trailing = trimmed.match(/^(.+\S)\s+(\d+[a-zA-Z]?(?:[-/]\d+[a-zA-Z]?)?)$/);
  if (trailing) {
    return { street: trailing[1].trim(), housenumber: trailing[2].trim() };
  }
  const leading = trimmed.match(/^(\d+[a-zA-Z]?)\s+(.+)$/);
  if (leading) {
    return { street: leading[2].trim(), housenumber: leading[1].trim() };
  }
  return { street: trimmed, housenumber: "" };
}

export function extractNormalizedAddress(validationResponse) {
  const candidate =
    validationResponse?.normalized ||
    validationResponse?.normalizedAddress ||
    validationResponse?.address ||
    validationResponse?.suggestion ||
    null;
  if (!candidate || typeof candidate !== "object") return null;

  const street = String(candidate.street || "").trim();
  const housenumber = String(candidate.housenumber || "").trim();
  const address1 = String(
    candidate.address1 || (street && housenumber ? `${street} ${housenumber}` : street || candidate.name || "")
  ).trim();
  const zip = String(candidate.postcode || candidate.zip || "").trim();
  const city = String(candidate.city || "").trim();
  const countryCode = String(candidate.countrycode || candidate.countryCode || "")
    .trim()
    .toUpperCase();

  if (!address1 && !city) return null;
  return { address1, zip, city, countryCode };
}

export function getBadgeConfig(status) {
  switch (status) {
    case "exact":
      return {
        tone: "success",
        label: "Address verified",
        detail: "Exact street and house number confirmed."
      };
    case "typo_corrected":
      return {
        tone: "warning",
        label: "Minor spelling correction",
        detail: "A normalized delivery address is available."
      };
    case "street_only":
      return {
        tone: "warning",
        label: "House number unconfirmed",
        detail: "Street found, please double-check the house number."
      };
    case "not_found":
      return {
        tone: "critical",
        label: "Address unverified",
        detail: "Could not verify this address. Please check street, postal code, and city."
      };
    default:
      return null;
  }
}
