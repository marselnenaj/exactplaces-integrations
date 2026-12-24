export declare const DEFAULT_BASE_URL: string;
export declare const ODBL_ATTRIBUTION_URL: string;
export declare const ATTRIBUTIONS_URL: string;

export interface ExactPlacesAddress {
  name: string | null;
  street: string | null;
  housenumber: string | null;
  addressLine: string;
  postcode: string | null;
  city: string | null;
  district: string | null;
  state: string | null;
  country: string | null;
  countrycode: string | null;
  lon: number | null;
  lat: number | null;
}

export interface GeoJsonFeature {
  type: "Feature";
  geometry: {
    type: string;
    coordinates: [number, number] | number[];
  };
  properties: Record<string, unknown>;
}

export class ExactPlacesReactError extends Error {
  status: number;
  code: string;
  payload: unknown;
  retryAfter: number | null;
  constructor(
    message: string,
    options?: {
      status?: number;
      code?: string;
      payload?: unknown;
      retryAfter?: number | null;
    }
  );
}

export declare function setReactRuntime(runtime: unknown): void;
export declare function assertBrowserSafeApiKey(apiKey: string | undefined): string;
export declare function normalizeBaseUrl(baseUrl?: string): string;
export declare function featureToAddress(feature: GeoJsonFeature): ExactPlacesAddress;

export interface StaticMapMarker {
  lat: number;
  lon: number;
  color?: string;
  label?: string;
}

export interface BuildStaticMapUrlOptions {
  baseUrl?: string;
  style?:
    | "exact-light"
    | "exact-dark"
    | "exact-minimal"
    | "exact-outdoor"
    | "exact-vintage"
    | "exact-cyber"
    | "exact-atlas"
    | "exact-play"
    | "exact-pixel";
  lat?: number;
  lon?: number;
  zoom?: number;
  bbox?: [number, number, number, number];
  width?: number;
  height?: number;
  scale?: 1 | 2;
  format?: "png" | "webp";
  lang?: string;
  markers?: StaticMapMarker[];
  paths?: string[];
  apiKey?: string;
}

export declare function buildExactPlacesStaticMapUrl(options?: BuildStaticMapUrlOptions): string;

export interface UseExactPlacesAutocompleteOptions {
  apiKey: string;
  baseUrl?: string;
  lang?: string;
  debounceMs?: number;
  limit?: number;
  minChars?: number;
  countrycode?: string;
  lat?: number;
  lon?: number;
  fetch?: typeof globalThis.fetch;
  react?: unknown;
}

export interface UseExactPlacesAutocompleteResult {
  query: string;
  setQuery: (value: string) => void;
  results: GeoJsonFeature[];
  loading: boolean;
  error: Error | null;
  sessionToken: string;
  resetSession: () => string;
  cancel: () => void;
  clear: () => void;
}

export declare function useExactPlacesAutocomplete(
  options?: UseExactPlacesAutocompleteOptions
): UseExactPlacesAutocompleteResult;

export interface UseExactPlacesRouteOptions {
  apiKey: string;
  baseUrl?: string;
  profile?: "car" | "bicycle" | "foot" | "truck";
  fetch?: typeof globalThis.fetch;
  react?: unknown;
}

export interface UseExactPlacesRouteResult {
  route: Record<string, unknown> | null;
  isochrone: Record<string, unknown> | null;
  loading: boolean;
  error: Error | null;
  calculateRoute: (params: {
    coordinates: Array<[number, number]> | string;
    profile?: "car" | "bicycle" | "foot" | "truck";
    steps?: boolean;
    alternatives?: number;
    avoid?: string;
    lang?: string;
    geometries?: "polyline6" | "geojson";
  }) => Promise<Record<string, unknown> | null>;
  calculateIsochrone: (params: {
    lat: number;
    lon: number;
    contoursMinutes: number[] | string;
    profile?: "car" | "bicycle" | "foot" | "truck";
  }) => Promise<Record<string, unknown> | null>;
  cancel: () => void;
  reset: () => void;
}

export declare function useExactPlacesRoute(
  options?: UseExactPlacesRouteOptions
): UseExactPlacesRouteResult;

export interface ExactPlacesAddressInputProps {
  apiKey: string;
  baseUrl?: string;
  lang?: string;
  debounceMs?: number;
  limit?: number;
  countrycode?: string;
  lat?: number;
  lon?: number;
  placeholder?: string;
  label?: string;
  id?: string;
  className?: string;
  disabled?: boolean;
  onSelect?: (address: ExactPlacesAddress, feature: GeoJsonFeature) => void;
  fetch?: typeof globalThis.fetch;
  react?: unknown;
}

export declare function ExactPlacesAddressInput(props: ExactPlacesAddressInputProps): unknown;
