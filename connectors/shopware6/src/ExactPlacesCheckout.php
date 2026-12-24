<?php
declare(strict_types=1);

namespace ExactPlaces\Shopware6;

use ExactPlaces\Client;
use ExactPlaces\ExactPlacesException;

/**
 * Starter Shopware 6 plugin entry & checkout verification service for ExactPlaces v2.
 *
 * In a full Shopware 6 store, extend Shopware\Core\Framework\Plugin and wire
 * verifyCheckoutAddress() inside a Cart/OrderAddress subscriber.
 */
final class ExactPlacesCheckout
{
    /**
     * Hardened cURL transport defaults enforced for Shopware 6 checkout calls.
     *
     * @var array<int, bool|int>
     */
    public const CURL_SECURITY_OPTIONS = [
        CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_PROTOCOLS => CURLPROTO_HTTPS,
        CURLOPT_SSL_VERIFYPEER => true,
        CURLOPT_SSL_VERIFYHOST => 2,
    ];

    private readonly Client $client;

    public function __construct(
        string $secretApiKey,
        string $baseUrl = Client::DEFAULT_BASE_URL,
        float $timeoutSeconds = 6.0
    ) {
        if (self::hasControlChars($secretApiKey)) {
            throw new ExactPlacesException(0, 'invalid_api_key', 'secretApiKey must not contain ASCII control characters.');
        }
        $trimmedKey = trim($secretApiKey);
        if ($trimmedKey === '') {
            throw new ExactPlacesException(0, 'missing_api_key', 'secretApiKey must be a non-empty string.');
        }

        $safeBaseUrl = self::validateBaseUrl($baseUrl);
        $this->client = new Client($trimmedKey, $safeBaseUrl, $timeoutSeconds, 'exactplaces-shopware6/1.0.0');
    }

    private static function hasControlChars(string $value): bool
    {
        return preg_match('/[\x00-\x1F\x7F]/', $value) === 1;
    }

    /**
     * Strictly validate an HTTPS-only ExactPlaces base URL (rejects userinfo, query, fragment, and control chars).
     */
    public static function validateBaseUrl(string $baseUrl): string
    {
        if (self::hasControlChars($baseUrl)) {
            throw new ExactPlacesException(0, 'invalid_base_url', 'Invalid baseUrl: ASCII control characters are not allowed.');
        }
        $raw = trim($baseUrl);
        if ($raw === '') {
            $raw = Client::DEFAULT_BASE_URL;
        }
        $parts = parse_url($raw);
        if (!is_array($parts) || !isset($parts['scheme'], $parts['host']) || trim((string) $parts['host']) === '') {
            throw new ExactPlacesException(0, 'invalid_base_url', 'Invalid baseUrl: must be a valid HTTPS URL.');
        }

        $scheme = strtolower((string) $parts['scheme']);
        if ($scheme !== 'https') {
            throw new ExactPlacesException(0, 'insecure_base_url', 'Insecure baseUrl: HTTPS is strictly required for Shopware 6.');
        }

        if (
            isset($parts['user']) ||
            isset($parts['pass']) ||
            isset($parts['query']) ||
            isset($parts['fragment']) ||
            str_contains($raw, '?') ||
            str_contains($raw, '#') ||
            str_contains($raw, '@')
        ) {
            throw new ExactPlacesException(
                0,
                'invalid_base_url',
                'Invalid baseUrl: credentials, query parameters, and fragments are not allowed.'
            );
        }

        $port = isset($parts['port']) ? ':' . (int) $parts['port'] : '';
        $path = isset($parts['path']) ? rtrim((string) $parts['path'], '/') : '';
        return sprintf('https://%s%s%s', $parts['host'], $port, $path);
    }

    /**
     * Validate and score deliverability for a Shopware shipping address before order placement.
     *
     * @param array{street?: string, housenumber?: string, postcode?: string, city?: string, countrycode?: string} $address
     * @return array{ok: bool, deliverable: bool, verdict: string, normalized: array<string, mixed>, error?: string}
     */
    public function verifyCheckoutAddress(array $address): array
    {
        try {
            $result = $this->client->checkoutVerify([
                'street' => $address['street'] ?? null,
                'housenumber' => $address['housenumber'] ?? null,
                'postcode' => $address['postcode'] ?? null,
                'city' => $address['city'] ?? null,
                'countrycode' => isset($address['countrycode']) ? strtoupper((string) $address['countrycode']) : null,
            ]);

            return [
                'ok' => true,
                'deliverable' => (bool) ($result['deliverable'] ?? $result['valid'] ?? false),
                'verdict' => (string) ($result['verdict'] ?? 'verified'),
                'normalized' => is_array($result['normalized'] ?? null) ? $result['normalized'] : [],
            ];
        } catch (ExactPlacesException $e) {
            return [
                'ok' => false,
                'deliverable' => false,
                'verdict' => 'verification_unavailable',
                'normalized' => [],
                'error' => $e->errorCode,
            ];
        }
    }
}
