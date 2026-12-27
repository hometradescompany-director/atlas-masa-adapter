export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };

export type Capability =
  | "health.read"
  | "social.followers.read"
  | "social.profile.read"
  | "social.search.read"
  | "web.fetch.read";

export const CAPABILITIES: readonly Capability[] = Object.freeze([
  "health.read",
  "social.followers.read",
  "social.profile.read",
  "social.search.read",
  "web.fetch.read"
] as const);

export interface CapabilityDeclaration {
  readonly id: Capability;
  readonly effect: "read-only";
  readonly description: string;
}

export interface RequestProvenance {
  readonly initiator: string;
  readonly purpose: string;
  readonly createdAt: string;
  readonly source?: string;
}

export interface TransmissionConsent {
  readonly granted: true;
  readonly approvedBy: string;
  readonly approvedAt: string;
  readonly purpose: string;
  readonly destination: string;
}

export interface ProviderRequest {
  readonly id: string;
  readonly capability: Capability;
  readonly input: JsonValue;
  readonly provenance: RequestProvenance;
  readonly transmissionConsent?: TransmissionConsent;
}

export interface Attribution {
  readonly provider: string;
  readonly source: string;
  readonly license?: string;
  readonly reference?: string;
}

export interface ProviderResult {
  readonly data: JsonValue;
  readonly attribution: readonly Attribution[];
  readonly providerRequestId?: string;
}

export interface TransportContext {
  readonly signal: AbortSignal;
  readonly maxResponseBytes: number;
}

interface ProviderTransportBase {
  readonly providerId: string;
  readonly capabilities: readonly CapabilityDeclaration[];
  execute(request: ProviderRequest, context: TransportContext): Promise<ProviderResult>;
}

export interface MockTransport extends ProviderTransportBase {
  readonly kind: "mock";
}

export interface LiveTransport extends ProviderTransportBase {
  readonly kind: "live";
}

export type ProviderTransport = MockTransport | LiveTransport;

export interface Authority {
  readonly capabilities: readonly Capability[];
  readonly maxRequests: number;
  readonly maxTimeoutMs: number;
  readonly maxRequestBytes: number;
  readonly maxResponseBytes: number;
  readonly allowLive?: boolean;
  readonly allowedDestinations?: readonly string[];
}

export interface ExecutionReceipt {
  readonly version: 1;
  readonly requestId: string;
  readonly capability: Capability;
  readonly providerId: string;
  readonly transport: "mock" | "live";
  readonly requestHash: string;
  readonly resultHash: string;
  readonly providerRequestId?: string;
  readonly provenance: RequestProvenance;
  readonly attribution: readonly Attribution[];
  readonly executedAt: string;
  readonly receiptHash: string;
}

export interface Execution {
  readonly result: ProviderResult;
  readonly receipt: ExecutionReceipt;
}
