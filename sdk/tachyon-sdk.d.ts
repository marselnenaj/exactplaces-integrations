export interface TachyonClientConfig {
  apiKey?: string;
  baseUrl?: string;
  fetch?: typeof globalThis.fetch;
  sessionId?: string;
  defaultHeaders?: Record<string, string>;
  timeoutMs?: number;
  credentials?: RequestCredentials;
}

export interface TachyonRequestOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
  headers?: Record<string, string>;
}

export interface TachyonSearchOptions extends TachyonRequestOptions {
  autoCancel?: boolean;
  useSession?: boolean;
}

export interface PhotonFeatureProperties {
  osm_id?: number;
  osm_type?: string;
  osm_key?: string;
  osm_value?: string;
  type?: string;
  name?: string;
  street?: string;
  housenumber?: string;
  postcode?: string;
  city?: string;
  district?: string;
  county?: string;
  state?: string;
  country?: string;
  countrycode?: string;
  extent?: [number, number, number, number];
  [key: string]: unknown;
}

export interface PhotonFeature {
  type: "Feature";
  geometry: {
    type: "Point";
    coordinates: [number, number];
  };
  properties: PhotonFeatureProperties;
}

export interface PhotonFeatureCollection {
  type: "FeatureCollection";
  features: PhotonFeature[];
}

export interface NormalizedAddress {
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

export interface SearchParams {
  q: string;
  lat?: number;
  lon?: number;
  zoom?: number;
  limit?: number;
  lang?: string;
  bbox?: string;
  osm_tag?: string | string[];
  layer?: string | string[];
  session?: string;
  debug?: boolean | number;
}

export interface ReverseParams {
  lat: number;
  lon: number;
  limit?: number;
  radius?: number;
  lang?: string;
  osm_tag?: string | string[];
  layer?: string | string[];
}

export interface StructuredParams {
  street?: string;
  housenumber?: string;
  postcode?: string;
  city?: string;
  district?: string;
  county?: string;
  state?: string;
  country?: string;
  countrycode?: string;
  lat?: number;
  lon?: number;
  limit?: number;
  lang?: string;
  osm_tag?: string | string[];
  layer?: string | string[];
  debug?: boolean | number;
}

export interface ValidateInput {
  address?: string;
  street?: string;
  housenumber?: string;
  postcode?: string;
  city?: string;
  countrycode?: string;
}

export type ValidationStatus = "exact" | "street_only" | "typo_corrected" | "not_found";

export interface ValidateResponse {
  ok: boolean;
  status: ValidationStatus;
  confidence: number;
  normalized: {
    street: string | null;
    housenumber: string | null;
    postcode: string | null;
    city: string | null;
    country: string | null;
    countrycode: string | null;
    lat: number | null;
    lon: number | null;
  } | null;
  permanent_storage_allowed: boolean;
  attribution: string;
}

export type BatchItem = string | ValidateInput | SearchParams;

export interface BatchPayload {
  items: BatchItem[];
  mode?: "geocode" | "validate" | "structured";
  [key: string]: unknown;
}

export interface BatchResponse {
  ok: boolean;
  count?: number;
  results: unknown[];
  [key: string]: unknown;
}

export interface GoogleAutocompleteParams {
  input: string;
  language?: string;
  components?: string;
  location?: string | { lat: number; lon: number };
  sessiontoken?: string;
  limit?: number;
}

export interface GooglePrediction {
  description: string;
  place_id: string;
  structured_formatting: {
    main_text: string;
    secondary_text: string;
  };
  types?: string[];
  [key: string]: unknown;
}

export interface GoogleAutocompleteResponse {
  status: "OK" | "ZERO_RESULTS" | string;
  predictions: GooglePrediction[];
  attribution?: string;
  [key: string]: unknown;
}

export interface OverlayRecord {
  id?: string;
  name: string;
  lat: number;
  lon: number;
  street?: string;
  housenumber?: string;
  postcode?: string;
  city?: string;
  countrycode?: string;
  kind?: "place" | "street" | "poi" | "house";
  metadata?: Record<string, unknown>;
}

export interface OverlayUpsertOptions extends TachyonRequestOptions {
  method?: "POST";
}

export interface OverlayListResponse {
  ok?: boolean;
  count?: number;
  items: OverlayRecord[];
}

export interface OverlayMutationResponse {
  ok: boolean;
  overlay?: OverlayRecord;
  id?: string;
  deleted?: boolean;
}

export declare class TachyonError extends Error {
  status: number;
  code: string;
  payload: unknown;
  retryAfter: number | null;
  constructor(
    message: string,
    info?: { status?: number; code?: string; payload?: unknown; retryAfter?: number | null }
  );
}

export interface TachyonClient {
  readonly baseUrl: string;
  search(queryOrParams: string | SearchParams, options?: TachyonSearchOptions): Promise<PhotonFeatureCollection>;
  reverse(params: ReverseParams, options?: TachyonRequestOptions): Promise<PhotonFeatureCollection>;
  structured(params: StructuredParams, options?: TachyonRequestOptions): Promise<PhotonFeatureCollection>;
  validate(input: string | ValidateInput, options?: TachyonRequestOptions): Promise<ValidateResponse>;
  batch(itemsOrPayload: BatchItem[] | BatchPayload, options?: TachyonRequestOptions): Promise<BatchResponse>;
  googleAutocomplete(
    inputOrParams: string | GoogleAutocompleteParams,
    options?: TachyonSearchOptions
  ): Promise<GoogleAutocompleteResponse>;
  overlays: {
    list(params?: Record<string, string | number | boolean>, options?: TachyonRequestOptions): Promise<OverlayListResponse>;
    upsert(overlay: OverlayRecord, options?: OverlayUpsertOptions): Promise<OverlayMutationResponse>;
    remove(id: string, options?: TachyonRequestOptions): Promise<OverlayMutationResponse>;
  };
  cancelSearch(): void;
  resetSession(): string;
  getSessionId(): string;
}

export declare function featureToAddress(feature: PhotonFeature): NormalizedAddress;
export declare function createTachyonClient(config?: TachyonClientConfig): TachyonClient;

export interface TachyonSelectEventDetail {
  feature: PhotonFeature;
  address: NormalizedAddress;
  validation: ValidateResponse | null;
}

export declare class TachyonAddressElement extends HTMLElement {
  static readonly observedAttributes: string[];
  value: string;
  connectedCallback(): void;
  disconnectedCallback(): void;
  attributeChangedCallback(name: string, oldValue: string | null, newValue: string | null): void;
}

export declare function registerTachyonAddressElement(tagName?: string): boolean;

declare global {
  interface HTMLElementTagNameMap {
    "tachyon-address": TachyonAddressElement;
  }
  interface HTMLElementEventMap {
    "tachyon:select": CustomEvent<TachyonSelectEventDetail>;
    "tachyon:error": CustomEvent<{ error: unknown }>;
  }
}
