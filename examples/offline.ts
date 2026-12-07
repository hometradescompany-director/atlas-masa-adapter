import {
  OfflineMockTransport,
  ProviderClient,
  type Capability,
  type ProviderRequest
} from "../dist/index.js";

const capability: Capability = "social.search.read";
const request: ProviderRequest = {
  id: "example-request-001",
  capability,
  input: { query: "example" },
  provenance: {
    initiator: "offline-example",
    purpose: "demonstrate the mock transport",
    createdAt: new Date().toISOString(),
    source: "local-user-input"
  }
};

const transport = new OfflineMockTransport({
  [capability]: {
    data: { items: [{ text: "Fixture only; no provider was contacted." }] },
    attribution: [{ provider: "local-fixture", source: "examples/offline.ts" }]
  }
});
const client = new ProviderClient(transport, {
  capabilities: [capability],
  maxRequests: 1,
  maxTimeoutMs: 1_000,
  maxRequestBytes: 4_096,
  maxResponseBytes: 4_096
});

const execution = await client.execute(request);
console.log(JSON.stringify(execution, null, 2));
