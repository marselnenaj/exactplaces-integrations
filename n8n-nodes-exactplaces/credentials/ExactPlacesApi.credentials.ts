import type {
  IAuthenticateGeneric,
  ICredentialTestRequest,
  ICredentialType,
  Icon,
  INodeProperties,
} from 'n8n-workflow';

export class ExactPlacesApi implements ICredentialType {
  name = 'exactPlacesApi';

  displayName = 'ExactPlaces API';

  icon: Icon = {
    light: 'file:../nodes/ExactPlaces/exactplaces.svg',
    dark: 'file:../nodes/ExactPlaces/exactplaces.dark.svg',
  };

  documentationUrl = 'https://exactplaces.com/docs';

  properties: INodeProperties[] = [
    {
      displayName: 'API Key',
      name: 'apiKey',
      type: 'string',
      typeOptions: { password: true },
      default: '',
      required: true,
      description: 'ExactPlaces server-side secret key (sk_live_...)',
    },
    {
      displayName: 'Base URL',
      name: 'baseUrl',
      type: 'string',
      default: 'https://eu-api.exactplaces.com',
      required: false,
      description: 'Optional HTTPS API base URL (default: https://eu-api.exactplaces.com)',
    },
  ];

  authenticate: IAuthenticateGeneric = {
    type: 'generic',
    properties: {
      headers: {
        Authorization: '=Bearer {{$credentials?.apiKey}}',
      },
    },
  };

  test: ICredentialTestRequest = {
    request: {
      baseURL: '={{$credentials?.baseUrl || "https://eu-api.exactplaces.com"}}',
      url: '/v1/search',
      method: 'GET',
      qs: {
        q: 'Wien',
        limit: 1,
      },
    },
  };
}
