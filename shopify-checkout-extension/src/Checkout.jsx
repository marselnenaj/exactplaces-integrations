import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Badge,
  Banner,
  BlockStack,
  Button,
  Divider,
  InlineStack,
  Pressable,
  Spinner,
  Text,
  TextField,
  View,
  reactExtension,
  useApplyShippingAddressChange,
  useLanguage,
  useSettings,
  useShippingAddress
} from "@shopify/ui-extensions-react/checkout";

import {
  createSessionToken,
  extractNormalizedAddress,
  formatPrimaryLine,
  formatSecondaryLine,
  getBadgeConfig,
  normalizeBaseUrl,
  resolvePreferredLanguage,
  sanitizePublishableKey,
  splitStreetAndHouseNumber
} from "./address-helpers.mjs";

const DEBOUNCE_MS = 140;
const RESULT_LIMIT = 5;
const REQUEST_TIMEOUT_MS = 10_000;

function withRequestTimeout(controllerSignal, timeoutMs = REQUEST_TIMEOUT_MS) {
  if (
    typeof AbortSignal !== "undefined" &&
    typeof AbortSignal.timeout === "function" &&
    typeof AbortSignal.any === "function"
  ) {
    return {
      signal: AbortSignal.any([controllerSignal, AbortSignal.timeout(timeoutMs)]),
      cleanup: () => {}
    };
  }

  const abortController = new AbortController();
  let timerId = null;

  const cleanup = () => {
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
    if (controllerSignal) {
      controllerSignal.removeEventListener("abort", onParentAbort);
    }
  };

  const onParentAbort = () => {
    cleanup();
    if (!abortController.signal.aborted) {
      abortController.abort(controllerSignal.reason);
    }
  };

  if (controllerSignal?.aborted) {
    abortController.abort(controllerSignal.reason);
    return { signal: abortController.signal, cleanup: () => {} };
  }

  if (controllerSignal) {
    controllerSignal.addEventListener("abort", onParentAbort, { once: true });
  }
  timerId = setTimeout(() => {
    cleanup();
    if (!abortController.signal.aborted) {
      abortController.abort();
    }
  }, timeoutMs);

  return { signal: abortController.signal, cleanup };
}

export default reactExtension("purchase.checkout.delivery-address.render-before", () => (
  <ExactPlacesDeliveryAutocomplete />
));

function ExactPlacesDeliveryAutocomplete() {
  const settings = useSettings();
  const language = useLanguage();
  const shippingAddress = useShippingAddress();
  const applyShippingAddressChange = useApplyShippingAddressChange();

  const apiBaseUrl = useMemo(() => normalizeBaseUrl(settings.api_base_url), [settings.api_base_url]);
  const publishableKey = useMemo(() => {
    const rawInput = settings.publishable_key === undefined || settings.publishable_key === null
      ? ""
      : String(settings.publishable_key);
    const raw = rawInput.trim();
    if (/^(?:sk|tch)_/i.test(raw)) {
      if (typeof console !== "undefined" && typeof console.error === "function") {
        console.error(
          "[ExactPlacesCheckout] Refusing to use a secret API key (sk_* / tch_*) in Shopify Checkout UI Extension. Use a publishable key (pk_live_...) instead."
        );
      }
      return "";
    }
    return sanitizePublishableKey(rawInput);
  }, [settings.publishable_key]);
  const enableValidation = settings.enable_validation !== false;
  const preferredLang = useMemo(
    () => resolvePreferredLanguage(settings.language, language?.isoCode),
    [settings.language, language]
  );

  const sessionTokenRef = useRef(createSessionToken());
  const lastSelectedQueryRef = useRef("");
  const searchAbortRef = useRef(null);
  const validateAbortRef = useRef(null);
  const debounceTimerRef = useRef(null);

  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState([]);
  const [searching, setSearching] = useState(false);
  const [validating, setValidating] = useState(false);
  const [validationState, setValidationState] = useState(null);
  const [applyError, setApplyError] = useState("");

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      if (searchAbortRef.current) searchAbortRef.current.abort();
      if (validateAbortRef.current) validateAbortRef.current.abort();
    };
  }, []);

  const runValidation = useCallback(
    async (addressInput) => {
      if (!enableValidation || !publishableKey) return;
      const address1 = String(addressInput.address1 || "").trim();
      const city = String(addressInput.city || "").trim();
      if (!address1 && !city) return;

      if (validateAbortRef.current) {
        validateAbortRef.current.abort();
      }
      const controller = new AbortController();
      validateAbortRef.current = controller;

      const { street, housenumber } = splitStreetAndHouseNumber(address1);
      const payload = {
        street,
        housenumber: housenumber || undefined,
        postcode: String(addressInput.zip || "").trim() || undefined,
        city: city || undefined,
        countrycode: String(addressInput.countryCode || "")
          .trim()
          .toUpperCase() || undefined
      };

      const { signal, cleanup } = withRequestTimeout(controller.signal, REQUEST_TIMEOUT_MS);
      setValidating(true);
      try {
        const res = await fetch(`${apiBaseUrl}/v1/validate`, {
          method: "POST",
          credentials: "omit",
          redirect: "error",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
            Authorization: `Bearer ${publishableKey}`
          },
          body: JSON.stringify(payload),
          signal
        });

        if (!res.ok) {
          setValidationState(null);
          return;
        }
        const data = await res.json();
        const status = String(data?.status || data?.verdict || "").trim();
        if (!status) {
          setValidationState(null);
          return;
        }
        setValidationState({
          status,
          normalized: extractNormalizedAddress(data)
        });
      } catch (err) {
        if (err && err.name === "AbortError") return;
        setValidationState(null);
      } finally {
        cleanup();
        if (validateAbortRef.current === controller) {
          setValidating(false);
        }
      }
    },
    [apiBaseUrl, enableValidation, publishableKey]
  );

  const runSearch = useCallback(
    async (text) => {
      if (!publishableKey) return;
      const trimmed = text.trim();
      if (trimmed.length < 2) {
        setSuggestions([]);
        setSearching(false);
        return;
      }

      if (searchAbortRef.current) {
        searchAbortRef.current.abort();
      }
      const controller = new AbortController();
      searchAbortRef.current = controller;

      const params = new URLSearchParams({
        q: trimmed,
        limit: String(RESULT_LIMIT),
        session: sessionTokenRef.current
      });
      if (preferredLang) {
        params.set("lang", preferredLang);
      }

      const { signal, cleanup } = withRequestTimeout(controller.signal, REQUEST_TIMEOUT_MS);
      setSearching(true);
      try {
        const res = await fetch(`${apiBaseUrl}/v1/api?${params.toString()}`, {
          method: "GET",
          credentials: "omit",
          redirect: "error",
          headers: {
            Accept: "application/json",
            Authorization: `Bearer ${publishableKey}`
          },
          signal
        });

        // 429 on an active session token can occur when Tachyon supersedes an older keystroke.
        if (res.status === 429) {
          return;
        }
        if (!res.ok) {
          setSuggestions([]);
          return;
        }
        const data = await res.json();
        const features = Array.isArray(data?.features) ? data.features : [];
        setSuggestions(features.slice(0, RESULT_LIMIT));
      } catch (err) {
        if (err && err.name === "AbortError") return;
        setSuggestions([]);
      } finally {
        cleanup();
        if (searchAbortRef.current === controller) {
          setSearching(false);
        }
      }
    },
    [apiBaseUrl, preferredLang, publishableKey]
  );

  const handleQueryChange = useCallback(
    (nextValue) => {
      setQuery(nextValue);
      setApplyError("");
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
      const trimmed = String(nextValue || "").trim();
      if (trimmed && trimmed === lastSelectedQueryRef.current) {
        return;
      }
      lastSelectedQueryRef.current = "";
      if (trimmed.length < 2) {
        if (searchAbortRef.current) searchAbortRef.current.abort();
        setSuggestions([]);
        setSearching(false);
        return;
      }
      debounceTimerRef.current = setTimeout(() => {
        runSearch(trimmed);
      }, DEBOUNCE_MS);
    },
    [runSearch]
  );

  const applyAddressFields = useCallback(
    async (addressFields, shouldValidate) => {
      setApplyError("");
      const updatePayload = {};
      if (addressFields.address1) updatePayload.address1 = addressFields.address1;
      if (addressFields.zip) updatePayload.zip = addressFields.zip;
      if (addressFields.city) updatePayload.city = addressFields.city;
      if (addressFields.countryCode) updatePayload.countryCode = addressFields.countryCode.toUpperCase();

      const result = await applyShippingAddressChange({
        type: "updateShippingAddress",
        address: updatePayload
      });

      if (result && result.type === "error") {
        setApplyError(result.message || "Could not update shipping address.");
        return false;
      }

      if (shouldValidate) {
        await runValidation({
          address1: updatePayload.address1 || shippingAddress?.address1 || "",
          zip: updatePayload.zip || shippingAddress?.zip || "",
          city: updatePayload.city || shippingAddress?.city || "",
          countryCode: updatePayload.countryCode || shippingAddress?.countryCode || ""
        });
      }
      return true;
    },
    [applyShippingAddressChange, runValidation, shippingAddress]
  );

  const handleSelectFeature = useCallback(
    async (feature) => {
      const p = feature?.properties || {};
      const address1 = formatPrimaryLine(p);
      const zip = String(p.postcode || "").trim();
      const city = String(p.city || p.state || "").trim();
      const countryCode = String(p.countrycode || "")
        .trim()
        .toUpperCase();

      const formattedSelection = [address1, [zip, city].filter(Boolean).join(" ")].filter(Boolean).join(", ");
      lastSelectedQueryRef.current = formattedSelection;
      setSuggestions([]);
      setQuery(formattedSelection);
      // Start a fresh session token after selection so subsequent edits are tracked cleanly.
      sessionTokenRef.current = createSessionToken();

      await applyAddressFields({ address1, zip, city, countryCode }, true);
    },
    [applyAddressFields]
  );

  const handleApplyNormalized = useCallback(async () => {
    if (!validationState?.normalized) return;
    const ok = await applyAddressFields(validationState.normalized, false);
    if (ok) {
      setValidationState({
        status: "exact",
        normalized: validationState.normalized
      });
    }
  }, [applyAddressFields, validationState]);

  const handleVerifyCurrentAddress = useCallback(() => {
    if (!shippingAddress) return;
    runValidation({
      address1: shippingAddress.address1 || "",
      zip: shippingAddress.zip || "",
      city: shippingAddress.city || "",
      countryCode: shippingAddress.countryCode || ""
    });
  }, [runValidation, shippingAddress]);

  if (!publishableKey) {
    return null;
  }

  const badge = validationState ? getBadgeConfig(validationState.status) : null;

  return (
    <BlockStack spacing="tight">
      <TextField
        label="Quick address search"
        value={query}
        onInput={handleQueryChange}
        onChange={handleQueryChange}
        autocomplete={false}
      />

      {searching && (
        <InlineStack spacing="tight" blockAlignment="center">
          <Spinner size="small" />
          <Text size="small" appearance="subdued">
            Searching addresses...
          </Text>
        </InlineStack>
      )}

      {suggestions.length > 0 && (
        <View border="base" cornerRadius="base" padding="tight">
          <BlockStack spacing="extraTight">
            {suggestions.map((feature, index) => {
              const p = feature?.properties || {};
              const primary = formatPrimaryLine(p);
              const secondary = formatSecondaryLine(p);
              const coords = Array.isArray(feature?.geometry?.coordinates)
                ? feature.geometry.coordinates.join(",")
                : String(index);
              const itemKey = `${p.osm_id || coords}-${primary}-${index}`;

              return (
                <React.Fragment key={itemKey}>
                  {index > 0 && <Divider />}
                  <Pressable padding="extraTight" onPress={() => handleSelectFeature(feature)}>
                    <BlockStack spacing="none">
                      <Text emphasis="bold">{primary || secondary}</Text>
                      {secondary && secondary !== primary && (
                        <Text size="small" appearance="subdued">
                          {secondary}
                        </Text>
                      )}
                    </BlockStack>
                  </Pressable>
                </React.Fragment>
              );
            })}
            <Divider />
            <InlineStack inlineAlignment="end">
              <Text size="extraSmall" appearance="subdued">
                Data: OpenStreetMap &amp; official registers (exactplaces.com/attributions)
              </Text>
            </InlineStack>
          </BlockStack>
        </View>
      )}

      {enableValidation && (
        <InlineStack spacing="tight" blockAlignment="center">
          {validating && (
            <>
              <Spinner size="small" />
              <Text size="small" appearance="subdued">
                Verifying delivery address...
              </Text>
            </>
          )}
          {!validating && badge && (
            <>
              <Badge tone={badge.tone}>{badge.label}</Badge>
              <Text size="small" appearance="subdued">
                {badge.detail}
              </Text>
            </>
          )}
          {!validating && !badge && shippingAddress?.address1 && shippingAddress?.city && (
            <Button kind="plain" onPress={handleVerifyCurrentAddress}>
              Verify entered address
            </Button>
          )}
        </InlineStack>
      )}

      {!validating && validationState?.status === "typo_corrected" && validationState?.normalized && (
        <InlineStack spacing="tight" blockAlignment="center">
          <Text size="small">
            Suggested: {validationState.normalized.address1}, {validationState.normalized.zip}{" "}
            {validationState.normalized.city}
          </Text>
          <Button kind="secondary" onPress={handleApplyNormalized}>
            Apply suggestion
          </Button>
        </InlineStack>
      )}

      {applyError && <Banner status="warning">{applyError}</Banner>}
    </BlockStack>
  );
}
