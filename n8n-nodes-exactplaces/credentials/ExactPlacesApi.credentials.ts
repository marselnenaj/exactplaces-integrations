export class ExactPlacesApi {
  name = "exactPlacesApi";
  displayName = "ExactPlaces API";
  documentationUrl = "https://exactplaces.com/docs";
  properties = [
    {
      displayName: "API Key",
      name: "apiKey",
      type: "string",
      typeOptions: { password: true },
      default: "",
      required: true,
      description: "ExactPlaces server-side secret key (sk_live_...)"
    },
    {
      displayName: "Base URL",
      name: "baseUrl",
      type: "string",
      default: "https://eu-api.exactplaces.com",
      required: false,
      description: "Optional HTTPS API base URL (default: https://eu-api.exactplaces.com)"
    }
  ];
}
