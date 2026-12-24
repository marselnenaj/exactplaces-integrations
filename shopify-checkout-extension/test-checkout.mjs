import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import {
  DEFAULT_API_BASE_URL,
  createSessionToken,
  extractNormalizedAddress,
  formatPrimaryLine,
  formatSecondaryLine,
  getBadgeConfig,
  normalizeBaseUrl,
  resolvePreferredLanguage,
  sanitizePublishableKey,
  splitStreetAndHouseNumber
} from "./src/address-helpers.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..", "..");

describe("Shopify Checkout UI Extension & WooCommerce Inline JS", () => {
  it("normalizes HTTPS base URLs fail-closed and rejects secret sk_ keys", () => {
    assert.equal(normalizeBaseUrl(""), DEFAULT_API_BASE_URL);
    assert.equal(normalizeBaseUrl("https://eu-api.exactplaces.com/"), "https://eu-api.exactplaces.com");
    assert.equal(normalizeBaseUrl("http://evil.example"), DEFAULT_API_BASE_URL);
    assert.equal(normalizeBaseUrl("https://user:pass@eu-api.exactplaces.com"), DEFAULT_API_BASE_URL);
    assert.equal(normalizeBaseUrl("https://eu-api.exactplaces.com?foo=bar"), DEFAULT_API_BASE_URL);
    assert.equal(normalizeBaseUrl("javascript:alert(1)"), DEFAULT_API_BASE_URL);

    assert.equal(sanitizePublishableKey("sk_live_secret_123"), "");
    assert.equal(sanitizePublishableKey("SK_TEST_secret"), "");
    assert.equal(sanitizePublishableKey("tch_live_legacy_secret"), "");
    assert.equal(sanitizePublishableKey("TCH_secret_456"), "");
    assert.equal(sanitizePublishableKey("pk_live_bad\r\nX-Inject: 1"), "");
    assert.equal(sanitizePublishableKey("pk_live_bad\x00"), "");
    assert.equal(sanitizePublishableKey("pk_live_shop_123"), "pk_live_shop_123");
    assert.equal(normalizeBaseUrl("https://eu-api.exactplaces.com\r\nX-Bad: 1"), DEFAULT_API_BASE_URL);
    assert.ok(createSessionToken().length >= 10);
  });

  it("formats addresses, splits EU/US house numbers, resolves all 6 EU locales, and parses validation badges", () => {
    assert.equal(resolvePreferredLanguage("es", "de-DE"), "es");
    assert.equal(resolvePreferredLanguage("nl", "en-US"), "nl");
    assert.equal(resolvePreferredLanguage("", "fr-FR"), "fr");
    assert.equal(resolvePreferredLanguage("", "ja-JP"), "");

    assert.equal(formatPrimaryLine({ street: "Mariahilfer Straße", housenumber: "120" }), "Mariahilfer Straße 120");
    assert.equal(formatPrimaryLine({ name: "Stephansdom" }), "Stephansdom");
    assert.equal(
      formatSecondaryLine({ postcode: "1070", city: "Wien", country: "Österreich" }),
      "1070 Wien Österreich"
    );

    assert.deepEqual(splitStreetAndHouseNumber("Mariahilfer Straße 120a"), {
      street: "Mariahilfer Straße",
      housenumber: "120a"
    });
    assert.deepEqual(splitStreetAndHouseNumber("Seitenstettengasse 5/37"), {
      street: "Seitenstettengasse",
      housenumber: "5/37"
    });
    assert.deepEqual(splitStreetAndHouseNumber("350 N State St"), {
      street: "N State St",
      housenumber: "350"
    });

    assert.deepEqual(
      extractNormalizedAddress({
        status: "typo_corrected",
        normalized: {
          street: "Kärntner Straße",
          housenumber: "1",
          postcode: "1010",
          city: "Wien",
          countrycode: "at"
        }
      }),
      { address1: "Kärntner Straße 1", zip: "1010", city: "Wien", countryCode: "AT" }
    );
    assert.equal(extractNormalizedAddress({}), null);

    assert.equal(getBadgeConfig("exact")?.tone, "success");
    assert.equal(getBadgeConfig("typo_corrected")?.tone, "warning");
    assert.equal(getBadgeConfig("street_only")?.tone, "warning");
    assert.equal(getBadgeConfig("not_found")?.tone, "critical");
    assert.equal(getBadgeConfig("unknown"), null);
  });

  it("verifies Checkout.jsx structural invariants & zero stale branding", () => {
    const jsx = fs.readFileSync(path.join(__dirname, "src/Checkout.jsx"), "utf8");
    const toml = fs.readFileSync(path.join(__dirname, "shopify.extension.toml"), "utf8");
    assert.ok(jsx.includes('reactExtension("purchase.checkout.delivery-address.render-before"'));
    assert.ok(jsx.includes("exactplaces.com/attributions"));
    assert.ok(jsx.includes("lastSelectedQueryRef"));
    assert.ok(jsx.includes("/^(?:sk|tch)_/i"), "Checkout.jsx must reject both sk_* and tch_* secret keys");
    const redirectMatches = jsx.match(/redirect:\s*["']error["']/g) || [];
    assert.ok(redirectMatches.length >= 2, "Checkout.jsx must set redirect: 'error' on both fetch() calls");
    assert.equal(/api\.tachyon\.nenaj\.at|Tachyon Cloud/.test(jsx), false);
    assert.equal(/api\.tachyon\.nenaj\.at|Tachyon Cloud/.test(toml), false);
    assert.ok(toml.includes("https://eu-api.exactplaces.com"));
  });

  it("executes the WooCommerce inline bootstrap JS cleanly against both Classic and Block Checkout DOMs", () => {
    const php = fs.readFileSync(path.join(ROOT, "integrations/woocommerce-tachyon-checkout/tachyon-checkout.php"), "utf8");
    const match = php.match(/return <<<JS\n([\s\S]*?)\nJS;/);
    assert.ok(match, "Could not locate JS heredoc in tachyon-checkout.php");

    const cfgJson = JSON.stringify({
      endpoint: "https://eu-api.exactplaces.com",
      apiKey: "pk_live_test_123",
      enableBilling: true,
      enableShipping: true,
      limit: 5,
      debounceMs: 120,
      lang: "de"
    });
    const renderedJs = match[1].replace("{$json_config}", cfgJson);

    // Must parse as valid JS with zero syntax errors
    const runner = new Function("window", "document", "Event", renderedJs);

    // Simulate both Classic (#billing_address_1) & Block Checkout (#shipping-address_1) inputs
    const makeEl = (tag, opts = null) => {
      const events = [];
      return {
        tagName: tag,
        value: "",
        options: opts,
        events,
        dispatchEvent(ev) {
          events.push(ev.type);
        }
      };
    };
    const elements = {
      "#billing_address_1": makeEl("INPUT"),
      "#billing_postcode": makeEl("INPUT"),
      "#billing_city": makeEl("INPUT"),
      "#billing_country": makeEl("SELECT", [{ value: "AT" }, { value: "DE" }]),
      "#shipping-address_1": makeEl("INPUT"),
      "#shipping-postcode": makeEl("INPUT"),
      "#shipping-city": makeEl("INPUT"),
      "#shipping-country": makeEl("SELECT", [{ value: "AT" }, { value: "CH" }])
    };

    const attached = [];
    const mockWindow = {
      ExactPlacesAutocomplete: {
        attach(opts) {
          attached.push(opts);
          return { close() {}, destroy() {} };
        }
      },
      HTMLInputElement: { prototype: {} },
      HTMLSelectElement: { prototype: {} },
      jQuery: null
    };
    const mockDocument = {
      readyState: "complete",
      body: {},
      querySelector(sel) {
        return elements[sel] || null;
      }
    };
    class MockEvent {
      constructor(type) {
        this.type = type;
      }
    }

    runner(mockWindow, mockDocument, MockEvent);

    assert.equal(attached.length, 2, "Must attach to both Classic billing and Block shipping inputs");
    assert.equal(attached[0].input, elements["#billing_address_1"]);
    assert.equal(attached[1].input, elements["#shipping-address_1"]);

    // Trigger onSelect for Block Checkout and verify React-safe field updates + events
    attached[1].onSelect(
      {},
      { street: "Bahnhofstrasse", housenumber: "1", postcode: "8001", city: "Zürich", countrycode: "CH" }
    );
    assert.equal(elements["#shipping-address_1"].value, "Bahnhofstrasse 1");
    assert.equal(elements["#shipping-postcode"].value, "8001");
    assert.equal(elements["#shipping-city"].value, "Zürich");
    assert.equal(elements["#shipping-country"].value, "CH");
    assert.ok(elements["#shipping-postcode"].events.includes("input"));
    assert.ok(elements["#shipping-country"].events.includes("change"));
  });
});
