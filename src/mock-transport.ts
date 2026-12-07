import type {
  Attribution,
  Capability,
  CapabilityDeclaration,
  JsonValue,
  MockTransport,
  ProviderRequest,
  ProviderResult,
  TransportContext
} from "./contracts.js";
import { AdapterError } from "./errors.js";

export interface MockFixture {
  readonly data: JsonValue;
  readonly attribution: readonly Attribution[];
  readonly providerRequestId?: string;
}

export class OfflineMockTransport implements MockTransport {
  readonly kind = "mock" as const;
  readonly providerId = "offline-mock";
  readonly capabilities: readonly CapabilityDeclaration[];
  readonly #fixtures: ReadonlyMap<Capability, MockFixture>;

  constructor(fixtures: Partial<Record<Capability, MockFixture>>) {
    this.#fixtures = new Map(
      Object.entries(fixtures).filter((entry): entry is [Capability, MockFixture] => entry[1] !== undefined)
    );
    this.capabilities = Array.from(this.#fixtures.keys(), (id) => ({
      id,
      effect: "read-only" as const,
      description: "Offline fixture response."
    }));
  }

  async execute(request: ProviderRequest, context: TransportContext): Promise<ProviderResult> {
    if (context.signal.aborted) {
      throw new AdapterError("cancelled", { requestId: request.id });
    }
    const fixture = this.#fixtures.get(request.capability);
    if (fixture === undefined) {
      throw new AdapterError("unsupported_capability", { requestId: request.id });
    }
    return structuredClone({
      data: fixture.data,
      attribution: fixture.attribution,
      ...(fixture.providerRequestId === undefined ? {} : { providerRequestId: fixture.providerRequestId })
    });
  }
}
