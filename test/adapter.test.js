import assert from "node:assert/strict";
import { test } from "node:test";
import {
  AdapterError,
  canonicalJson,
  hashJson,
  OfflineMockTransport,
  ProviderClient,
  serializedJsonByteLength,
  verifyExecutionReceipt,
  verifyReceipt
} from "../dist/index.js";

const capability = "social.search.read";
const attribution = [{ provider: "fixture-provider", source: "fixture://search", license: "CC0-1.0" }];
const fixture = {
  data: { items: ["offline result"] },
  attribution,
  providerRequestId: "fixture-request-7"
};

function request(overrides = {}) {
  return {
    id: "request-1",
    capability,
    input: { query: "offline" },
    provenance: {
      initiator: "local-example",
      purpose: "offline test",
      createdAt: "2026-01-02T03:04:05.000Z",
      source: "user"
    },
    ...overrides
  };
}

function authority(overrides = {}) {
  return {
    capabilities: [capability],
    maxRequests: 2,
    maxTimeoutMs: 100,
    maxRequestBytes: 1024,
    maxResponseBytes: 1024,
    ...overrides
  };
}

function liveTransport(execute = async () => fixture) {
  return {
    kind: "live",
    providerId: "injected-live-transport",
    capabilities: [{ id: capability, effect: "read-only", description: "Test-only transport." }],
    execute
  };
}

test("offline execution preserves provenance and attribution in a verifiable receipt", async () => {
  const client = new ProviderClient(new OfflineMockTransport({ [capability]: fixture }), authority());
  const input = request();
  const { result, receipt } = await client.execute(input);

  assert.deepEqual(result.data, fixture.data);
  assert.deepEqual(result.attribution, attribution);
  assert.deepEqual(receipt.provenance, input.provenance);
  assert.deepEqual(receipt.attribution, attribution);
  assert.equal(receipt.providerRequestId, fixture.providerRequestId);
  assert.equal(await verifyReceipt(receipt), true);
  assert.equal(await verifyExecutionReceipt(receipt, input, result), true);
  assert.equal(await verifyExecutionReceipt(receipt, input, { ...result, data: null }), false);
});

test("missing or ambiguous authority fails closed", () => {
  const transport = new OfflineMockTransport({ [capability]: fixture });
  assert.throws(() => new ProviderClient(transport, undefined), AdapterError);
  assert.throws(
    () => new ProviderClient(transport, authority({ capabilities: [] })),
    (error) => error instanceof AdapterError && error.code === "authority_denied"
  );
});

test("authority and transport declarations are immutable snapshots", async () => {
  let calls = 0;
  const transport = liveTransport(async () => {
    calls += 1;
    return fixture;
  });
  const policy = authority();
  const client = new ProviderClient(transport, policy);
  policy.allowLive = true;
  policy.allowedDestinations = ["https://node.example"];
  transport.kind = "mock";
  transport.capabilities = [];
  transport.execute = async () => {
    calls += 100;
    return fixture;
  };

  await assert.rejects(
    client.execute(request()),
    (error) => error instanceof AdapterError && error.code === "live_disabled"
  );
  assert.equal(calls, 0);
});

test("unsupported capabilities are rejected before transport execution", async () => {
  let called = false;
  const transport = liveTransport(async () => {
    called = true;
    return fixture;
  });
  const client = new ProviderClient(transport, authority());

  await assert.rejects(
    client.execute(request({ capability: "web.fetch.read" })),
    (error) => error instanceof AdapterError && error.code === "authority_denied"
  );
  assert.equal(called, false);

  const noCapability = new ProviderClient(
    new OfflineMockTransport({}),
    authority({ capabilities: [capability] })
  );
  await assert.rejects(
    noCapability.execute(request()),
    (error) => error instanceof AdapterError && error.code === "unsupported_capability"
  );
});

test("live execution is disabled by default and requires exact consent and destination authority", async () => {
  let calls = 0;
  const transport = liveTransport(async () => {
    calls += 1;
    return fixture;
  });
  const disabled = new ProviderClient(transport, authority());

  await assert.rejects(
    disabled.execute(request()),
    (error) => error instanceof AdapterError && error.code === "live_disabled"
  );
  assert.equal(calls, 0);

  const enabled = new ProviderClient(
    transport,
    authority({ allowLive: true, allowedDestinations: ["https://node.example"] })
  );
  const consent = {
    granted: true,
    approvedBy: "operator",
    approvedAt: "2026-01-02T03:04:05.000Z",
    purpose: "offline test",
    destination: "https://node.example"
  };
  await enabled.execute(request({ transmissionConsent: consent }));
  assert.equal(calls, 1);
  await assert.rejects(
    enabled.execute(request({
      id: "request-2",
      transmissionConsent: { ...consent, purpose: "different purpose" }
    })),
    (error) => error instanceof AdapterError && error.code === "consent_required"
  );
  await assert.rejects(
    enabled.execute(request({
      id: "request-3",
      transmissionConsent: { ...consent, destination: "https://other.example" }
    })),
    (error) => error instanceof AdapterError && error.code === "authority_denied"
  );
});

test("timeout and caller cancellation abort the transport with structured errors", async () => {
  const waitingTransport = liveTransport(
    (_request, { signal }) =>
      new Promise((resolve, reject) => {
        const timer = setTimeout(() => resolve(fixture), 1_000);
        signal.addEventListener("abort", () => {
          clearTimeout(timer);
          reject(new Error("transport aborted"));
        }, { once: true });
      })
  );
  const consent = {
    granted: true,
    approvedBy: "operator",
    approvedAt: "2026-01-02T03:04:05.000Z",
    purpose: "offline test",
    destination: "https://node.example"
  };
  const client = new ProviderClient(
    waitingTransport,
    authority({ allowLive: true, allowedDestinations: ["https://node.example"] })
  );
  const requestWithConsent = request({ transmissionConsent: consent });

  await assert.rejects(
    client.execute(requestWithConsent, { timeoutMs: 10 }),
    (error) => error instanceof AdapterError && error.code === "timeout"
  );

  const controller = new AbortController();
  const pending = client.execute(request({ id: "request-2", transmissionConsent: consent }), {
    signal: controller.signal
  });
  controller.abort();
  await assert.rejects(
    pending,
    (error) => error instanceof AdapterError && error.code === "cancelled"
  );

  let called = false;
  const invalidSignalClient = new ProviderClient(
    liveTransport(async () => {
      called = true;
      return fixture;
    }),
    authority({ allowLive: true, allowedDestinations: ["https://node.example"] })
  );
  await assert.rejects(
    invalidSignalClient.execute(request({ transmissionConsent: consent }), { signal: {} }),
    (error) => error instanceof AdapterError && error.code === "invalid_request"
  );
  assert.equal(called, false);
});

test("request count and payload size are bounded", async () => {
  const client = new ProviderClient(
    new OfflineMockTransport({ [capability]: fixture }),
    authority({ maxRequests: 1 })
  );
  await client.execute(request());
  await assert.rejects(
    client.execute(request({ id: "request-2" })),
    (error) => error instanceof AdapterError && error.code === "request_limit_exceeded"
  );

  const smallLimitClient = new ProviderClient(
    new OfflineMockTransport({ [capability]: fixture }),
    authority({ maxRequestBytes: 64 })
  );
  await assert.rejects(
    smallLimitClient.execute(request()),
    (error) => error instanceof AdapterError && error.code === "authority_denied"
  );

  const smallResponseClient = new ProviderClient(
    new OfflineMockTransport({ [capability]: fixture }),
    authority({ maxResponseBytes: 8 })
  );
  await assert.rejects(
    smallResponseClient.execute(request()),
    (error) => error instanceof AdapterError && error.code === "transport_error"
  );
});

test("transport errors are structured and do not expose raw details", async () => {
  const transport = liveTransport(async () => {
    throw new Error("api_token=do-not-disclose");
  });
  const client = new ProviderClient(
    transport,
    authority({ allowLive: true, allowedDestinations: ["https://node.example"] })
  );
  const consent = {
    granted: true,
    approvedBy: "operator",
    approvedAt: "2026-01-02T03:04:05.000Z",
    purpose: "offline test",
    destination: "https://node.example"
  };
  try {
    await client.execute(request({ transmissionConsent: consent }));
    assert.fail("expected transport error");
  } catch (error) {
    assert.ok(error instanceof AdapterError);
    assert.equal(error.code, "transport_error");
    assert.equal(JSON.stringify(error), JSON.stringify(error.toJSON()));
    assert.equal(JSON.stringify(error).includes("do-not-disclose"), false);
  }
});

test("tampering with a receipt is detected", async () => {
  const client = new ProviderClient(new OfflineMockTransport({ [capability]: fixture }), authority());
  const input = request();
  const { receipt, result } = await client.execute(input);
  const tampered = { ...receipt, attribution: [] };
  assert.equal(await verifyReceipt(tampered), false);

  for (const changes of [
    { provenance: { ...receipt.provenance, purpose: "forged provenance" } },
    { attribution: [] }
  ]) {
    const unsigned = { ...receipt, ...changes };
    const { receiptHash: _oldHash, ...payload } = unsigned;
    const forged = { ...payload, receiptHash: await hashJson(payload) };
    assert.equal(await verifyReceipt(forged), true);
    assert.equal(await verifyExecutionReceipt(forged, input, result), false);
  }
});

test("the request is snapshotted before asynchronous transport execution", async () => {
  let received;
  const transport = liveTransport(async (transportRequest) => {
    received = transportRequest;
    return fixture;
  });
  const consent = {
    granted: true,
    approvedBy: "operator",
    approvedAt: "2026-01-02T03:04:05.000Z",
    purpose: "offline test",
    destination: "https://node.example"
  };
  const client = new ProviderClient(
    transport,
    authority({ allowLive: true, allowedDestinations: ["https://node.example"] })
  );
  const original = request({ transmissionConsent: consent });
  const expected = structuredClone(original);
  const pending = client.execute(original);
  original.input.query = "mutated after submit";
  const { receipt, result } = await pending;

  assert.equal(received.input.query, "offline");
  assert.equal(Object.isFrozen(received.input), true);
  assert.equal(await verifyExecutionReceipt(receipt, expected, result), true);
});

test("canonical hashing includes special object keys", async () => {
  const withProtoKey = JSON.parse('{"__proto__":"retained"}');
  assert.notEqual(await hashJson(withProtoKey), await hashJson({}));
});

test("bounded JSON sizing matches canonical encoding and stops at its limit", () => {
  const values = [
    null,
    true,
    false,
    12.5,
    "quotes: \" slash: \\ unicode: 🌍",
    ["array", null, 2],
    JSON.parse('{"__proto__":"retained","key":"value"}')
  ];
  for (const value of values) {
    assert.equal(
      serializedJsonByteLength(value, 10_000),
      new TextEncoder().encode(canonicalJson(value)).byteLength
    );
  }
  assert.equal(serializedJsonByteLength({ payload: "x".repeat(1_000_000) }, 8), 9);
});
