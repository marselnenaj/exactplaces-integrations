import type {
  IDataObject,
  IExecuteFunctions,
  IHttpRequestOptions,
  INode,
  INodeExecutionData,
  INodeType,
  INodeTypeDescription,
} from 'n8n-workflow';
import { NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';

const DEFAULT_BASE_URL = 'https://eu-api.exactplaces.com';
const CONTROL_CHAR_RE = /[\x00-\x1F\x7F]/;

function validateBaseUrl(node: INode, raw?: unknown): string {
  const rawInput = raw === undefined || raw === null ? DEFAULT_BASE_URL : String(raw);
  if (CONTROL_CHAR_RE.test(rawInput)) {
    throw new NodeOperationError(
      node,
      'ExactPlaces baseUrl must not contain ASCII control characters.',
    );
  }
  const value = rawInput.trim() || DEFAULT_BASE_URL;
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new NodeOperationError(node, 'ExactPlaces baseUrl must be a valid HTTPS URL.');
  }
  if (parsed.protocol !== 'https:' || !parsed.hostname) {
    throw new NodeOperationError(node, 'ExactPlaces baseUrl must use HTTPS.');
  }
  if (
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash ||
    value.includes('?') ||
    value.includes('#')
  ) {
    throw new NodeOperationError(
      node,
      'ExactPlaces baseUrl must not include credentials, query strings, or fragments.',
    );
  }
  return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
}

export class ExactPlaces implements INodeType {
  description: INodeTypeDescription = {
    displayName: 'ExactPlaces',
    name: 'exactPlaces',
    icon: {
      light: 'file:exactplaces.svg',
      dark: 'file:exactplaces.dark.svg',
    },
    group: ['transform'],
    version: 1,
    usableAsTool: true,
    subtitle: '={{$parameter["resource"] + ": " + $parameter["operation"]}}',
    description:
      'EU-sovereign geocoding, address validation, deliverability, places, routing, isochrones, and geofencing',
    defaults: {
      name: 'ExactPlaces',
    },
    inputs: [NodeConnectionTypes.Main],
    outputs: [NodeConnectionTypes.Main],
    credentials: [
      {
        name: 'exactPlacesApi',
        required: true,
      },
    ],
    properties: [
      {
        displayName: 'Resource',
        name: 'resource',
        type: 'options',
        noDataExpression: true,
        options: [
          {
            name: 'Address & Place',
            value: 'address',
          },
          {
            name: 'Routing & Geo',
            value: 'routing',
          },
        ],
        default: 'address',
      },
      {
        displayName: 'Operation',
        name: 'operation',
        type: 'options',
        noDataExpression: true,
        displayOptions: {
          show: {
            resource: ['address'],
          },
        },
        options: [
          {
            name: 'Batch Geocode',
            value: 'batch',
            action: 'Geocode a batch of addresses',
          },
          {
            name: 'Deliverability Check',
            value: 'deliverability',
            action: 'Score postal deliverability',
          },
          {
            name: 'Places Search (POI)',
            value: 'placesSearch',
            action: 'Search points of interest',
          },
          {
            name: 'Search (Geocode)',
            value: 'search',
            action: 'Search addresses and places',
          },
          {
            name: 'Validate Address',
            value: 'validate',
            action: 'Validate and standardize an address',
          },
        ],
        default: 'search',
      },
      {
        displayName: 'Operation',
        name: 'operation',
        type: 'options',
        noDataExpression: true,
        displayOptions: {
          show: {
            resource: ['routing'],
          },
        },
        options: [
          {
            name: 'Calculate Route',
            value: 'route',
            action: 'Calculate a route',
          },
          {
            name: 'Geofence Check',
            value: 'geofence',
            action: 'Check geofence membership',
          },
          {
            name: 'Isochrone Contours',
            value: 'isochrone',
            action: 'Compute reachability polygons',
          },
        ],
        default: 'route',
      },
      {
        displayName: 'Query',
        name: 'query',
        type: 'string',
        required: true,
        default: '',
        displayOptions: {
          show: {
            resource: ['address'],
            operation: ['search', 'placesSearch'],
          },
        },
      },
      {
        displayName: 'Address',
        name: 'address',
        type: 'string',
        required: true,
        default: '',
        displayOptions: {
          show: {
            resource: ['address'],
            operation: ['validate', 'deliverability'],
          },
        },
      },
      {
        displayName: 'Latitude',
        name: 'lat',
        type: 'number',
        required: true,
        default: 48.2082,
        displayOptions: {
          show: {
            operation: ['isochrone', 'geofence', 'placesSearch'],
          },
        },
      },
      {
        displayName: 'Longitude',
        name: 'lon',
        type: 'number',
        required: true,
        default: 16.3738,
        displayOptions: {
          show: {
            operation: ['isochrone', 'geofence', 'placesSearch'],
          },
        },
      },
      {
        displayName: 'Profile',
        name: 'profile',
        type: 'options',
        required: true,
        options: [
          { name: 'Bicycle', value: 'bicycle' },
          { name: 'Car', value: 'car' },
          { name: 'Foot', value: 'foot' },
          { name: 'Truck', value: 'truck' },
        ],
        default: 'car',
        displayOptions: {
          show: {
            resource: ['routing'],
            operation: ['route', 'isochrone'],
          },
        },
      },
      {
        displayName: 'Contours (Minutes, Comma-Separated)',
        name: 'contoursMinutes',
        type: 'string',
        required: true,
        default: '10,20',
        displayOptions: {
          show: {
            resource: ['routing'],
            operation: ['isochrone'],
          },
        },
      },
      {
        displayName: 'JSON Payload',
        name: 'jsonPayload',
        type: 'json',
        required: true,
        default: '{}',
        description: 'JSON payload for batch items, route coordinates, or geofence polygons',
        displayOptions: {
          show: {
            operation: ['batch', 'route', 'geofence'],
          },
        },
      },
      {
        displayName: 'Additional Options',
        name: 'additionalOptions',
        type: 'collection',
        placeholder: 'Add Option',
        default: {},
        options: [
          {
            displayName: 'Country Code',
            name: 'countrycode',
            type: 'string',
            default: '',
            placeholder: 'AT',
            description: 'Optional ISO 3166-1 alpha-2 country code filter',
          },
          {
            displayName: 'Language',
            name: 'lang',
            type: 'string',
            default: 'en',
            description: 'Optional 2-letter language code for labels and instructions',
          },
        ],
      },
    ],
  };

  async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
    const items = this.getInputData();
    const node = this.getNode();
    const creds = await this.getCredentials('exactPlacesApi');
    const baseUrl = validateBaseUrl(node, creds?.baseUrl);

    const commonHeaders: IDataObject = {
      Accept: 'application/json',
      'Content-Type': 'application/json; charset=utf-8',
    };

    const sendRequest = async (options: IHttpRequestOptions): Promise<IDataObject> => {
      return (await this.helpers.httpRequestWithAuthentication.call(this, 'exactPlacesApi', {
        ...options,
        headers: commonHeaders,
        json: true,
        disableFollowRedirect: true,
      })) as IDataObject;
    };

    const returnData: INodeExecutionData[] = [];

    for (let i = 0; i < items.length; i++) {
      const operation = String(this.getNodeParameter('operation', i));
      const additionalOptions = this.getNodeParameter('additionalOptions', i, {}) as IDataObject;
      const lang = String(additionalOptions.lang || 'en');
      const countrycode = String(additionalOptions.countrycode || '') || undefined;
      let response: IDataObject;

      if (operation === 'search') {
        response = await sendRequest({
          method: 'GET',
          url: `${baseUrl}/v1/search`,
          qs: {
            q: String(this.getNodeParameter('query', i, '')),
            lang,
            countrycode,
          },
        });
      } else if (operation === 'validate' || operation === 'deliverability') {
        const endpoint = operation === 'validate' ? '/v1/validate' : '/v1/deliverability';
        response = await sendRequest({
          method: 'POST',
          url: `${baseUrl}${endpoint}`,
          body: {
            address: String(this.getNodeParameter('address', i, '')),
            countrycode,
          },
        });
      } else if (operation === 'batch') {
        const raw = this.getNodeParameter('jsonPayload', i, '{}');
        const payload = (typeof raw === 'string' ? JSON.parse(raw) : raw) as IDataObject;
        response = await sendRequest({
          method: 'POST',
          url: `${baseUrl}/v1/batch`,
          body: payload,
        });
      } else if (operation === 'route') {
        const raw = this.getNodeParameter('jsonPayload', i, '{}');
        const payload = (typeof raw === 'string' ? JSON.parse(raw) : raw) as IDataObject;
        response = await sendRequest({
          method: 'POST',
          url: `${baseUrl}/v1/route`,
          body: {
            profile: String(this.getNodeParameter('profile', i, 'car')),
            lang,
            ...payload,
          },
        });
      } else if (operation === 'isochrone') {
        const contours = String(this.getNodeParameter('contoursMinutes', i, '10,20'))
          .split(',')
          .map((v) => Number(v.trim()))
          .filter((n) => Number.isFinite(n) && n > 0);
        response = await sendRequest({
          method: 'POST',
          url: `${baseUrl}/v1/isochrone`,
          body: {
            lat: Number(this.getNodeParameter('lat', i)),
            lon: Number(this.getNodeParameter('lon', i)),
            contours_minutes: contours,
            profile: String(this.getNodeParameter('profile', i, 'car')),
          },
        });
      } else if (operation === 'placesSearch') {
        response = await sendRequest({
          method: 'GET',
          url: `${baseUrl}/v1/places`,
          qs: {
            q: String(this.getNodeParameter('query', i, '')),
            lat: Number(this.getNodeParameter('lat', i)),
            lon: Number(this.getNodeParameter('lon', i)),
            lang,
          },
        });
      } else if (operation === 'geofence') {
        const raw = this.getNodeParameter('jsonPayload', i, '{}');
        const payload = (typeof raw === 'string' ? JSON.parse(raw) : raw) as IDataObject;
        response = await sendRequest({
          method: 'POST',
          url: `${baseUrl}/v1/geofence`,
          body: {
            lat: Number(this.getNodeParameter('lat', i)),
            lon: Number(this.getNodeParameter('lon', i)),
            ...payload,
          },
        });
      } else {
        throw new NodeOperationError(node, `Unsupported ExactPlaces operation: ${operation}`, {
          itemIndex: i,
        });
      }

      returnData.push({ json: response, pairedItem: { item: i } });
    }

    return [returnData];
  }
}
