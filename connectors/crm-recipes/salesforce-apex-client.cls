/**
 * Salesforce Apex Client for ExactPlaces v2 (https://eu-api.exactplaces.com).
 *
 * Setup:
 * 1. Create a Named Credential `ExactPlaces_EU` pointing to `https://eu-api.exactplaces.com`.
 * 2. Attach an External Credential sending `Authorization: Bearer <sk_live_...>`.
 */
public with sharing class ExactPlacesClient {
    private static final String NAMED_CREDENTIAL = 'callout:ExactPlaces_EU';
    private static final Integer TIMEOUT_MS = 10000;

    public class ExactPlacesException extends Exception {}

    public class DeliverabilityResult {
        @AuraEnabled public Boolean deliverable;
        @AuraEnabled public Decimal score;
        @AuraEnabled public String verdict;
        @AuraEnabled public Map<String, Object> normalized;
    }

    @AuraEnabled(cacheable=false)
    public static DeliverabilityResult checkDeliverability(
        String street,
        String postcode,
        String city,
        String countryCode
    ) {
        Map<String, Object> payload = new Map<String, Object>();
        if (String.isNotBlank(street)) payload.put('street', street.trim());
        if (String.isNotBlank(postcode)) payload.put('postcode', postcode.trim());
        if (String.isNotBlank(city)) payload.put('city', city.trim());
        if (String.isNotBlank(countryCode)) payload.put('countrycode', countryCode.trim().toUpperCase());

        HttpRequest req = new HttpRequest();
        req.setEndpoint(NAMED_CREDENTIAL + '/v1/deliverability');
        req.setMethod('POST');
        req.setTimeout(TIMEOUT_MS);
        req.setHeader('Content-Type', 'application/json; charset=utf-8');
        req.setHeader('Accept', 'application/json');
        req.setBody(JSON.serialize(payload));

        Http http = new Http();
        HttpResponse res = http.send(req);
        if (res.getStatusCode() < 200 || res.getStatusCode() >= 300) {
            throw new ExactPlacesException('ExactPlaces API returned HTTP ' + res.getStatusCode());
        }

        Map<String, Object> body = (Map<String, Object>) JSON.deserializeUntyped(res.getBody());
        DeliverabilityResult out = new DeliverabilityResult();
        out.deliverable = body.containsKey('deliverable') ? Boolean.valueOf(body.get('deliverable')) : false;
        out.score = body.containsKey('score') && body.get('score') != null
            ? Decimal.valueOf(String.valueOf(body.get('score')))
            : 0;
        out.verdict = body.containsKey('verdict') ? String.valueOf(body.get('verdict')) : 'unknown';
        out.normalized = body.containsKey('normalized')
            ? (Map<String, Object>) body.get('normalized')
            : new Map<String, Object>();
        return out;
    }
}
