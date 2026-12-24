import assert from "node:assert/strict";
import http from "node:http";
import { after, before, describe, it } from "node:test";
import {
  TachyonAddressElement,
  TachyonError,
  createTachyonClient,
  featureToAddress,
  registerTachyonAddressElement
} from "./tachyon-sdk.mjs";

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      const text = Buffer.concat(chunks).toString("utf8");
      resolve(text ? JSON.parse(text) : null);
    });
    req.on("error", reject);
  });
}

describe("@tachyon-cloud/sdk", () => {
  let server;
  let baseUrl;
  const recordedRequests = [];
  const overlayStore = new Map();

  before(async () => {
    server = http.createServer(async (req, res) => {
      const url = new URL(req.url || "/", "http://127.0.0.1");
      const method = req.method || "GET";
      const body = method === "POST" || method === "PUT" ? await readJsonBody(req) : null;

      recordedRequests.push({
        method,
        pathname: url.pathname,
        query: Object.fromEntries(url.searchParams.entries()),
        auth: req.headers.authorization || null,
        body
      });

      const send = (status, payload, extraHeaders = {}) => {
        const text = JSON.stringify(payload);
        res.writeHead(status, {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Length": Buffer.byteLength(text),
          ...extraHeaders
        });
        res.end(text);
      };

      if (req.headers.authorization === "Bearer pk_live_rate_limited") {
        send(429, { ok: false, error: "rate_limit_exceeded", message: "Too many requests" }, { "Retry-After": "3" });
        return;
      }

      if (method === "GET" && url.pathname === "/v1/api") {
        if (url.searchParams.get("q") === "slow-query") {
          await new Promise((resolve) => setTimeout(resolve, 250));
          if (res.writableEnded) return;
        }
        send(200, {
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              geometry: { type: "Point", coordinates: [16.3725, 48.2085] },
              properties: {
                street: "Stephansplatz",
                housenumber: "1",
                postcode: "1010",
                city: "Wien",
                country: "Austria",
                countrycode: "AT"
              }
            }
          ]
        });
        return;
      }

      if (method === "GET" && url.pathname === "/v1/reverse") {
        send(200, {
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              geometry: { type: "Point", coordinates: [16.3725, 48.2085] },
              properties: { name: "Stephansplatz", city: "Wien", countrycode: "AT" }
            }
          ]
        });
        return;
      }

      if (method === "GET" && url.pathname === "/v1/structured") {
        send(200, {
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              geometry: { type: "Point", coordinates: [16.3511, 48.1982] },
              properties: {
                street: url.searchParams.get("street") || "",
                housenumber: url.searchParams.get("housenumber") || "",
                postcode: url.searchParams.get("postcode") || "",
                city: url.searchParams.get("city") || "",
                countrycode: "AT"
              }
            }
          ]
        });
        return;
      }

      if (method === "POST" && url.pathname === "/v1/validate") {
        send(200, {
          ok: true,
          status: "exact",
          confidence: 0.99,
          normalized: {
            street: body?.street || "Mariahilfer Strasse",
            housenumber: body?.housenumber || "120",
            postcode: body?.postcode || "1070",
            city: body?.city || "Wien",
            country: "Austria",
            countrycode: "AT",
            lat: 48.1971,
            lon: 16.3422
          },
          permanent_storage_allowed: true,
          attribution: "OpenStreetMap contributors (ODbL 1.0); BEV Austria (CC BY 4.0)"
        });
        return;
      }

      if (method === "POST" && url.pathname === "/v1/batch") {
        const items = Array.isArray(body?.items) ? body.items : [];
        send(200, {
          ok: true,
          count: items.length,
          results: items.map((item, idx) => ({
            index: idx,
            input: item,
            status: "exact"
          }))
        });
        return;
      }

      if (method === "GET" && url.pathname === "/v1/google/autocomplete") {
        send(200, {
          status: "OK",
          predictions: [
            {
              description: "Stephansplatz 1, 1010 Wien, Austria",
              place_id: "tachyon:at:stephansplatz-1",
              structured_formatting: {
                main_text: "Stephansplatz 1",
                secondary_text: "1010 Wien, Austria"
              }
            }
          ]
        });
        return;
      }

      if (method === "GET" && url.pathname === "/v1/overlays") {
        send(200, { ok: true, overlays: [...overlayStore.values()], total: overlayStore.size });
        return;
      }

      if (method === "POST" && url.pathname === "/v1/overlays") {
        const id = body?.id || `ov_${overlayStore.size + 1}`;
        const saved = { ...body, id };
        overlayStore.set(id, saved);
        send(201, { ok: true, overlay: saved });
        return;
      }

      if (method === "DELETE" && url.pathname.startsWith("/v1/overlays/")) {
        const id = decodeURIComponent(url.pathname.slice("/v1/overlays/".length));
        const deleted = overlayStore.delete(id);
        send(200, { ok: true, id, deleted });
        return;
      }

      send(404, { ok: false, error: "not_found" });
    });

    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it("forwards Authorization header and consistent session= token on search()", async () => {
    const client = createTachyonClient({ apiKey: "pk_live_test_123", baseUrl });
    const sessionBefore = client.getSessionId();
    assert.ok(sessionBefore.length > 8);

    const data = await client.search({ q: "Stephansplatz", limit: 3, lang: "de" });
    assert.equal(data.type, "FeatureCollection");
    assert.equal(data.features.length, 1);

    const last = recordedRequests.at(-1);
    assert.equal(last.pathname, "/v1/api");
    assert.equal(last.auth, "Bearer pk_live_test_123");
    assert.equal(last.query.q, "Stephansplatz");
    assert.equal(last.query.limit, "3");
    assert.equal(last.query.lang, "de");
    assert.equal(last.query.session, sessionBefore);

    const rotated = client.resetSession();
    assert.notEqual(rotated, sessionBefore);
    await client.search("Stephansplatz 1");
    assert.equal(recordedRequests.at(-1).query.session, rotated);
  });

  it("automatically aborts superseded in-flight search() requests", async () => {
    const client = createTachyonClient({ apiKey: "pk_live_cancel", baseUrl });
    const firstPromise = client.search("slow-query");
    const secondPromise = client.search("Stephansplatz");

    await assert.rejects(firstPromise, (err) => err && err.name === "AbortError");
    const secondResult = await secondPromise;
    assert.equal(secondResult.features[0].properties.city, "Wien");
  });

  it("supports reverse() and structured() geocoding", async () => {
    const client = createTachyonClient({ apiKey: "pk_live_geo", baseUrl });

    const rev = await client.reverse({ lat: 48.2085, lon: 16.3725, radius: 0.5, limit: 2 });
    assert.equal(rev.features[0].properties.name, "Stephansplatz");
    assert.equal(recordedRequests.at(-1).query.lat, "48.2085");
    assert.equal(recordedRequests.at(-1).query.lon, "16.3725");

    const struct = await client.structured({
      street: "Mariahilfer Strasse",
      housenumber: "120",
      postcode: "1070",
      city: "Wien"
    });
    assert.equal(struct.features[0].properties.housenumber, "120");
    assert.equal(recordedRequests.at(-1).pathname, "/v1/structured");
  });

  it("calls POST /v1/validate with both string and structured payloads", async () => {
    const client = createTachyonClient({ apiKey: "sk_live_val", baseUrl });

    const r1 = await client.validate("Mariahilfer Strasse 120, 1070 Wien");
    assert.equal(r1.status, "exact");
    assert.deepEqual(recordedRequests.at(-1).body, { address: "Mariahilfer Strasse 120, 1070 Wien" });

    const r2 = await client.validate({
      street: "Mariahilfer Strasse",
      housenumber: "120",
      postcode: "1070",
      city: "Wien",
      countrycode: "AT"
    });
    assert.equal(r2.confidence, 0.99);
    assert.equal(recordedRequests.at(-1).body.countrycode, "AT");
  });

  it("calls POST /v1/batch with array and payload object", async () => {
    const client = createTachyonClient({ apiKey: "sk_live_batch", baseUrl });

    const res = await client.batch([
      { street: "Stephansplatz", housenumber: "1", city: "Wien" },
      "Bahnhofstrasse 1, 8001 Zurich"
    ]);
    assert.equal(res.ok, true);
    assert.equal(res.count, 2);
    assert.equal(res.results.length, 2);
    assert.equal(recordedRequests.at(-1).pathname, "/v1/batch");
    assert.equal(recordedRequests.at(-1).body.items.length, 2);
  });

  it("calls GET /v1/google/autocomplete with sessiontoken forwarding", async () => {
    const client = createTachyonClient({ apiKey: "pk_live_google", baseUrl });
    const res = await client.googleAutocomplete({
      input: "Stephansp",
      language: "de",
      components: "country:at|country:de",
      location: { lat: 48.2085, lon: 16.3725 },
      limit: 4
    });

    assert.equal(res.status, "OK");
    assert.equal(res.predictions.length, 1);
    const req = recordedRequests.at(-1);
    assert.equal(req.pathname, "/v1/google/autocomplete");
    assert.equal(req.query.input, "Stephansp");
    assert.equal(req.query.components, "country:at|country:de");
    assert.equal(req.query.location, "48.2085,16.3725");
    assert.equal(req.query.sessiontoken, client.getSessionId());
  });

  it("supports overlays.upsert(), overlays.list(), and overlays.remove()", async () => {
    const client = createTachyonClient({ apiKey: "sk_live_ov", baseUrl });

    const created = await client.overlays.upsert({
      id: "hub/vienna-1",
      name: "Vienna Pickup Locker 1",
      lat: 48.2082,
      lon: 16.3738,
      postcode: "1010",
      city: "Wien",
      countrycode: "AT"
    });
    assert.equal(created.ok, true);
    assert.equal(created.overlay.id, "hub/vienna-1");

    const listed = await client.overlays.list();
    assert.equal(listed.total, 1);
    assert.equal(listed.overlays[0].name, "Vienna Pickup Locker 1");

    const removed = await client.overlays.remove("hub/vienna-1");
    assert.equal(removed.ok, true);
    assert.equal(removed.deleted, true);
    assert.equal(recordedRequests.at(-1).pathname, "/v1/overlays/hub%2Fvienna-1");

    const listedAfter = await client.overlays.list();
    assert.equal(listedAfter.total, 0);
  });

  it("throws structured TachyonError with retryAfter on HTTP 429", async () => {
    const client = createTachyonClient({ apiKey: "pk_live_rate_limited", baseUrl });
    await assert.rejects(
      client.search("Wien"),
      (err) =>
        err instanceof TachyonError &&
        err.status === 429 &&
        err.code === "rate_limit_exceeded" &&
        err.retryAfter === 3
    );
  });

  it("exports featureToAddress and safe Web Component symbols in Node.js", () => {
    const addr = featureToAddress({
      type: "Feature",
      geometry: { type: "Point", coordinates: [16.3725, 48.2085] },
      properties: {
        street: "Stephansplatz",
        housenumber: "1",
        postcode: "1010",
        city: "Wien",
        country: "Austria",
        countrycode: "at"
      }
    });
    assert.equal(addr.addressLine, "Stephansplatz 1");
    assert.equal(addr.countrycode, "AT");
    assert.equal(addr.lat, 48.2085);
    assert.equal(typeof TachyonAddressElement, "function");
    assert.equal(registerTachyonAddressElement(), false);
  });

  it("rejects dot-segment traversal IDs ('.' and '..') in overlays.remove()", async () => {
    const client = createTachyonClient({ apiKey: "sk_live_ov", baseUrl });
    const countBefore = recordedRequests.length;
    for (const badId of [".", "..", " .. ", " . "]) {
      await assert.rejects(
        client.overlays.remove(badId),
        (err) => err instanceof TachyonError && err.status === 400 && err.code === "bad_request"
      );
    }
    assert.equal(recordedRequests.length, countBefore, "must reject traversal IDs without issuing HTTP requests");
  });

  it("falls back to defaultTimeoutMs when per-request timeoutMs is NaN or invalid", async () => {
    const client = createTachyonClient({ apiKey: "pk_live_timeout", baseUrl, timeoutMs: 40 });
    await assert.rejects(
      client.search("slow-query", { timeoutMs: Number.NaN }),
      (err) => err && (err.name === "TimeoutError" || err.name === "AbortError")
    );
    await assert.rejects(
      client.search("slow-query", { timeoutMs: "not-a-number" }),
      (err) => err && (err.name === "TimeoutError" || err.name === "AbortError")
    );
    await assert.rejects(
      client.search("slow-query", { timeoutMs: -10 }),
      (err) => err && (err.name === "TimeoutError" || err.name === "AbortError")
    );
  });

  it("fails closed in TachyonAddressElement._syncClient() on invalid or insecure base-url", () => {
    const errors = [];
    const origError = console.error;
    console.error = (...args) => errors.push(args.join(" "));
    try {
      const el = new TachyonAddressElement();
      el.getAttribute = (name) => {
        if (name === "api-key") return "pk_live_valid_123";
        if (name === "base-url") return "http://insecure.example.com";
        return null;
      };
      assert.doesNotThrow(() => el._syncClient());
      assert.equal(el._client, null);
      assert.ok(errors.some((m) => /tachyon-address/i.test(m)));

      errors.length = 0;
      el.getAttribute = (name) => {
        if (name === "api-key") return "pk_live_valid_123";
        if (name === "base-url") return "not-a-valid-url";
        return null;
      };
      assert.doesNotThrow(() => el._syncClient());
      assert.equal(el._client, null);
      assert.ok(errors.some((m) => /tachyon-address/i.test(m)));

      // Reject legacy tch_* secret key and control chars in Web Component
      for (const badKey of ["tch_live_secret_123", "TCH_legacy_key", "pk_live_abc\r\nX-Evil: 1"]) {
        errors.length = 0;
        el.getAttribute = (name) => {
          if (name === "api-key") return badKey;
          if (name === "base-url") return "https://eu-api.exactplaces.com";
          return null;
        };
        assert.doesNotThrow(() => el._syncClient());
        assert.equal(el._client, null);
        assert.equal(el._secretKeyBlocked, true);
        assert.ok(errors.some((m) => /tachyon-address/i.test(m)));
      }
    } finally {
      console.error = origError;
    }
  });

  it("rejects sk_* and tch_* secret keys in browser, ASCII control chars, HTTP redirects, and >16 MiB responses", async () => {
    const prevWindow = globalThis.window;
    const prevDocument = globalThis.document;
    globalThis.window = {};
    globalThis.document = {};
    try {
      for (const secretKey of ["sk_live_abc", "SK_test_123", "tch_live_legacy", "TCH_secret_456"]) {
        assert.throws(
          () => createTachyonClient({ apiKey: secretKey, baseUrl }),
          (err) => err instanceof TachyonError && err.code === "secret_key_in_browser"
        );
      }
    } finally {
      if (prevWindow === undefined) delete globalThis.window;
      else globalThis.window = prevWindow;
      if (prevDocument === undefined) delete globalThis.document;
      else globalThis.document = prevDocument;
    }

    for (const bad of ["pk_live_a\r\nX-Inject: 1", "pk_live_a\n", "pk_live_a\x00", "pk_live_a\x7f"]) {
      assert.throws(
        () => createTachyonClient({ apiKey: bad, baseUrl }),
        (err) => err instanceof TachyonError && err.code === "invalid_api_key"
      );
      assert.throws(
        () => createTachyonClient({ apiKey: "pk_live_ok", baseUrl: `${baseUrl}/${bad}` }),
        (err) => err instanceof TachyonError && err.code === "invalid_base_url"
      );
    }

    // Verify redirect: "error" option is passed and 3xx / opaqueredirect responses are rejected
    let capturedInit = null;
    const redirectClient = createTachyonClient({
      apiKey: "pk_live_redir",
      baseUrl: "https://eu-api.exactplaces.com",
      fetch: async (_url, init) => {
        capturedInit = init;
        return {
          status: 302,
          type: "default",
          ok: false,
          headers: new Headers({ location: "https://evil.example/leak" }),
          async text() {
            return "";
          }
        };
      }
    });
    await assert.rejects(
      redirectClient.search("Wien"),
      (err) => err instanceof TachyonError && err.code === "redirect_not_allowed" && err.status === 302
    );
    assert.equal(capturedInit?.redirect, "error");

    // Verify >16 MiB Content-Length and streamed responses are rejected fail-closed
    const overClClient = createTachyonClient({
      apiKey: "pk_live_big_cl",
      baseUrl: "https://eu-api.exactplaces.com",
      fetch: async () => ({
        status: 200,
        type: "default",
        ok: true,
        headers: new Headers({
          "content-type": "application/json",
          "content-length": String(16 * 1024 * 1024 + 1)
        }),
        async text() {
          return "{}";
        }
      })
    });
    await assert.rejects(
      overClClient.search("Wien"),
      (err) => err instanceof TachyonError && err.code === "response_too_large"
    );

    const overStreamClient = createTachyonClient({
      apiKey: "pk_live_big_stream",
      baseUrl: "https://eu-api.exactplaces.com",
      fetch: async () => {
        const chunk = new Uint8Array(1024 * 1024);
        let emitted = 0;
        return {
          status: 200,
          type: "default",
          ok: true,
          headers: new Headers({ "content-type": "application/json" }),
          body: new ReadableStream({
            pull(controller) {
              if (emitted >= 17) {
                controller.close();
                return;
              }
              emitted += 1;
              controller.enqueue(chunk);
            }
          })
        };
      }
    });
    await assert.rejects(
      overStreamClient.search("Wien"),
      (err) => err instanceof TachyonError && err.code === "response_too_large"
    );
  });
});
