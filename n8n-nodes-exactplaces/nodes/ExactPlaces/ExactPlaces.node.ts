/**
 * n8n Community Node for ExactPlaces v2 (https://eu-api.exactplaces.com).
 * Supports: Search, Validate, Deliverability, Batch, Route, Isochrone, Places Search, Geofence.
 */

export interface ExactPlacesNodeExecutionData {
  json: Record<string, unknown>;
}

export interface ExactPlacesExecuteFunctions {
  getInputData(): ExactPlacesNodeExecutionData[];
  getNodeParameter(name: string, itemIndex: number, fallback?: unknown): unknown;
  getCredentials(name: string): Promise<{ apiKey: string; baseUrl?: string }>;
  helpers: {
    httpRequest(options: {
      method: "GET" | "POST";
      url: string;
      headers: Record<string, string>;
      qs?: Record<string, unknown>;
      body?: Record<string, unknown>;
      json?: boolean;
      disableFollowRedirect?: boolean;
    }): Promise<Record<string, unknown>>;
  };
}

const DEFAULT_BASE_URL = "https://eu-api.exactplaces.com";
const CONTROL_CHAR_RE = /[\x00-\x1F\x7F]/;

function validateBaseUrl(raw?: string): string {
  const rawInput = raw === undefined || raw === null ? DEFAULT_BASE_URL : String(raw);
  if (CONTROL_CHAR_RE.test(rawInput)) {
    throw new Error("ExactPlaces baseUrl must not contain ASCII control characters.");
  }
  const value = rawInput.trim() || DEFAULT_BASE_URL;
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error("ExactPlaces baseUrl must be a valid HTTPS URL.");
  }
  if (parsed.protocol !== "https:" || !parsed.hostname) {
    throw new Error("ExactPlaces baseUrl must use HTTPS.");
  }
  if (
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash ||
    value.includes("?") ||
    value.includes("#")
  ) {
    throw new Error("ExactPlaces baseUrl must not include credentials, query strings, or fragments.");
  }
  return `${parsed.origin}${parsed.pathname.replace(/\/+$/, "")}`;
}

export class ExactPlaces {
  description = {
    displayName: "ExactPlaces",
    name: "exactPlaces",
    icon: "file:exactplaces.svg",
    group: ["transform"],
    version: 1,
    subtitle: '={{$parameter["operation"]}}',
    description: "EU-sovereign geocoding, address validation, deliverability, places, routing, isochrones, and geofencing",
    defaults: {
      name: "ExactPlaces"
    },
    inputs: ["main"],
    outputs: ["main"],
    credentials: [
      {
        name: "exactPlacesApi",
        required: true
      }
    ],
    properties: [
      {
        displayName: "Operation",
        name: "operation",
        type: "options",
        noDataExpression: true,
        options: [
          { name: "Search (Geocode)", value: "search", action: "Search addresses and places" },
          { name: "Validate Address", value: "validate", action: "Validate and standardize an address" },
          { name: "Deliverability Check", value: "deliverability", action: "Score postal deliverability" },
          { name: "Batch Geocode", value: "batch", action: "Geocode a batch of addresses" },
          { name: "Calculate Route", value: "route", action: "Calculate driving, cycling, walking, or truck route" },
          { name: "Isochrone Contours", value: "isochrone", action: "Compute travel-time reachability polygons" },
          { name: "Places Search (POI)", value: "placesSearch", action: "Search points of interest" },
          { name: "Geofence Check", value: "geofence", action: "Check point-in-polygon geofence membership" }
        ],
        default: "search"
      },
      {
        displayName: "Query",
        name: "query",
        type: "string",
        default: "",
        displayOptions: { show: { operation: ["search", "placesSearch"] } }
      },
      {
        displayName: "Address",
        name: "address",
        type: "string",
        default: "",
        displayOptions: { show: { operation: ["validate", "deliverability"] } }
      },
      {
        displayName: "Country Code",
        name: "countrycode",
        type: "string",
        default: "",
        placeholder: "AT",
        displayOptions: { show: { operation: ["search", "validate", "deliverability"] } }
      },
      {
        displayName: "Language",
        name: "lang",
        type: "string",
        default: "en",
        displayOptions: { show: { operation: ["search", "placesSearch", "route"] } }
      },
      {
        displayName: "Latitude",
        name: "lat",
        type: "number",
        default: 48.2082,
        displayOptions: { show: { operation: ["isochrone", "geofence", "placesSearch"] } }
      },
      {
        displayName: "Longitude",
        name: "lon",
        type: "number",
        default: 16.3738,
        displayOptions: { show: { operation: ["isochrone", "geofence", "placesSearch"] } }
      },
      {
        displayName: "Profile",
        name: "profile",
        type: "options",
        options: [
          { name: "Car", value: "car" },
          { name: "Bicycle", value: "bicycle" },
          { name: "Foot", value: "foot" },
          { name: "Truck", value: "truck" }
        ],
        default: "car",
        displayOptions: { show: { operation: ["route", "isochrone"] } }
      },
      {
        displayName: "Contours (Minutes, comma-separated)",
        name: "contoursMinutes",
        type: "string",
        default: "10,20",
        displayOptions: { show: { operation: ["isochrone"] } }
      },
      {
        displayName: "JSON Payload",
        name: "jsonPayload",
        type: "json",
        default: "{}",
        description: "JSON payload for batch items, route coordinates, or geofence polygons.",
        displayOptions: { show: { operation: ["batch", "route", "geofence"] } }
      }
    ]
  };

  async execute(this: ExactPlacesExecuteFunctions): Promise<ExactPlacesNodeExecutionData[][]> {
    const items = this.getInputData();
    const creds = await this.getCredentials("exactPlacesApi");
    const rawApiKey = creds?.apiKey === undefined || creds?.apiKey === null ? "" : String(creds.apiKey);
    if (CONTROL_CHAR_RE.test(rawApiKey)) {
      throw new Error("ExactPlaces API key must not contain ASCII control characters.");
    }
    const apiKey = rawApiKey.trim();
    if (!apiKey) {
      throw new Error("Missing ExactPlaces API key in credentials.");
    }
    const baseUrl = validateBaseUrl(creds?.baseUrl);
    const headers = {
      Authorization: `Bearer ${apiKey}`,
      Accept: "application/json",
      "Content-Type": "application/json; charset=utf-8"
    };

    const returnData: ExactPlacesNodeExecutionData[] = [];

    for (let i = 0; i < items.length; i++) {
      const operation = String(this.getNodeParameter("operation", i));
      let response: Record<string, unknown>;

      if (operation === "search") {
        response = await this.helpers.httpRequest({
          method: "GET",
          url: `${baseUrl}/v1/search`,
          headers,
          qs: {
            q: String(this.getNodeParameter("query", i, "")),
            lang: String(this.getNodeParameter("lang", i, "en")),
            countrycode: String(this.getNodeParameter("countrycode", i, "")) || undefined
          },
          json: true,
          disableFollowRedirect: true
        });
      } else if (operation === "validate" || operation === "deliverability") {
        const endpoint = operation === "validate" ? "/v1/validate" : "/v1/deliverability";
        response = await this.helpers.httpRequest({
          method: "POST",
          url: `${baseUrl}${endpoint}`,
          headers,
          body: {
            address: String(this.getNodeParameter("address", i, "")),
            countrycode: String(this.getNodeParameter("countrycode", i, "")) || undefined
          },
          json: true,
          disableFollowRedirect: true
        });
      } else if (operation === "batch") {
        const raw = this.getNodeParameter("jsonPayload", i, "{}");
        const payload = typeof raw === "string" ? JSON.parse(raw) : raw;
        response = await this.helpers.httpRequest({
          method: "POST",
          url: `${baseUrl}/v1/batch`,
          headers,
          body: payload as Record<string, unknown>,
          json: true,
          disableFollowRedirect: true
        });
      } else if (operation === "route") {
        const raw = this.getNodeParameter("jsonPayload", i, "{}");
        const payload = (typeof raw === "string" ? JSON.parse(raw) : raw) as Record<string, unknown>;
        response = await this.helpers.httpRequest({
          method: "POST",
          url: `${baseUrl}/v1/route`,
          headers,
          body: {
            profile: String(this.getNodeParameter("profile", i, "car")),
            lang: String(this.getNodeParameter("lang", i, "en")),
            ...payload
          },
          json: true,
          disableFollowRedirect: true
        });
      } else if (operation === "isochrone") {
        const contours = String(this.getNodeParameter("contoursMinutes", i, "10,20"))
          .split(",")
          .map((v) => Number(v.trim()))
          .filter((n) => Number.isFinite(n) && n > 0);
        response = await this.helpers.httpRequest({
          method: "POST",
          url: `${baseUrl}/v1/isochrone`,
          headers,
          body: {
            lat: Number(this.getNodeParameter("lat", i)),
            lon: Number(this.getNodeParameter("lon", i)),
            contours_minutes: contours,
            profile: String(this.getNodeParameter("profile", i, "car"))
          },
          json: true,
          disableFollowRedirect: true
        });
      } else if (operation === "placesSearch") {
        response = await this.helpers.httpRequest({
          method: "GET",
          url: `${baseUrl}/v1/places`,
          headers,
          qs: {
            q: String(this.getNodeParameter("query", i, "")),
            lat: Number(this.getNodeParameter("lat", i)),
            lon: Number(this.getNodeParameter("lon", i)),
            lang: String(this.getNodeParameter("lang", i, "en"))
          },
          json: true,
          disableFollowRedirect: true
        });
      } else if (operation === "geofence") {
        const raw = this.getNodeParameter("jsonPayload", i, "{}");
        const payload = (typeof raw === "string" ? JSON.parse(raw) : raw) as Record<string, unknown>;
        response = await this.helpers.httpRequest({
          method: "POST",
          url: `${baseUrl}/v1/geofence`,
          headers,
          body: {
            lat: Number(this.getNodeParameter("lat", i)),
            lon: Number(this.getNodeParameter("lon", i)),
            ...payload
          },
          json: true,
          disableFollowRedirect: true
        });
      } else {
        throw new Error(`Unsupported ExactPlaces operation: ${operation}`);
      }

      returnData.push({ json: response });
    }

    return [returnData];
  }
}
