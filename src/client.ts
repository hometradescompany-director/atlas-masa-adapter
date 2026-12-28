import { CAPABILITIES } from "./contracts.js";
import type {
  Authority,
  Capability,
  Execution,
  ExecutionReceipt,
  LiveTransport,
  ProviderRequest,
  ProviderResult,
  ProviderTransport
} from "./contracts.js";
import { AdapterError } from "./errors.js";
import {
  canonicalJson,
  hashJson,
  immutableClone,
  serializedJsonByteLength
} from "./receipt.js";

const MAX_TIMEOUT_MS = 60_000;
const MAX_REQUEST_BYTES = 1_048_576;
const MAX_REQUESTS = 10_000;

export class ProviderClient {
  readonly #transport: ProviderTransport;
  readonly #authority: Authority;
  #requests = 0;

  constructor(transport: ProviderTransport, authority: Authority) {
    try {
      authority = immutableClone(authority);
      transport = {
        kind: transport.kind,
        providerId: transport.providerId,
        capabilities: immutableClone(transport.capabilities),
        execute: transport.execute.bind(transport)
      };
    } catch {
      throw new AdapterError("authority_denied");
    }
    if (
      authority === undefined ||
      authority === null ||
      typeof authority !== "object" ||
      !Array.isArray(authority.capabilities) ||
      authority.capabilities.length === 0 ||
      authority.capabilities.some((capability) => !CAPABILITIES.includes(capability)) ||
      !Number.isInteger(authority.maxRequests) ||
      authority.maxRequests < 1 ||
      authority.maxRequests > MAX_REQUESTS ||
      !Number.isInteger(authority.maxTimeoutMs) ||
      authority.maxTimeoutMs < 1 ||
      authority.maxTimeoutMs > MAX_TIMEOUT_MS ||
      !Number.isInteger(authority.maxRequestBytes) ||
      authority.maxRequestBytes < 1 ||
      authority.maxRequestBytes > MAX_REQUEST_BYTES ||
      !Number.isInteger(authority.maxResponseBytes) ||
      authority.maxResponseBytes < 1 ||
      authority.maxResponseBytes > MAX_REQUEST_BYTES ||
      (authority.allowLive !== undefined && typeof authority.allowLive !== "boolean") ||
      (authority.allowedDestinations !== undefined &&
        (!Array.isArray(authority.allowedDestinations) ||
          authority.allowedDestinations.some((destination) => typeof destination !== "string")))
    ) {
      throw new AdapterError("authority_denied");
    }
    if (
      transport === undefined ||
      transport === null ||
      typeof transport !== "object" ||
      (transport.kind !== "mock" && transport.kind !== "live") ||
      typeof transport.providerId !== "string" ||
      transport.providerId.trim() === "" ||
      typeof transport.execute !== "function" ||
      !Array.isArray(transport.capabilities) ||
      transport.capabilities.some(
        (item) =>
          item === null ||
          typeof item !== "object" ||
          !CAPABILITIES.includes(item.id) ||
          item.effect !== "read-only"
      )
    ) {
      throw new AdapterError("authority_denied");
    }
    try {
      const execute = transport.execute.bind(transport);
      this.#transport = Object.freeze({
        kind: transport.kind,
        providerId: transport.providerId,
        capabilities: immutableClone(transport.capabilities),
        execute
      });
      this.#authority = immutableClone(authority);
    } catch {
      throw new AdapterError("authority_denied");
    }
  }

  async execute(
    request: ProviderRequest,
    options: { readonly signal?: AbortSignal; readonly timeoutMs?: number } = {}
  ): Promise<Execution> {
    if (
      options === null ||
      typeof options !== "object" ||
      (options.signal !== undefined &&
        (options.signal === null ||
          typeof options.signal.aborted !== "boolean" ||
          typeof options.signal.addEventListener !== "function" ||
          typeof options.signal.removeEventListener !== "function"))
    ) {
      throw new AdapterError("invalid_request");
    }
    const timeoutMs = options.timeoutMs ?? this.#authority.maxTimeoutMs;
    this.#validateRequest(request, timeoutMs);
    let safeRequest: ProviderRequest;
    try {
      safeRequest = immutableClone(request);
    } catch {
      throw new AdapterError("invalid_request");
    }
    this.#validateRequest(safeRequest, timeoutMs);
    request = safeRequest;
    if (options.signal?.aborted) {
      throw new AdapterError("cancelled", { requestId: safeRequest.id });
    }
    if (this.#requests >= this.#authority.maxRequests) {
      throw new AdapterError("request_limit_exceeded", { requestId: safeRequest.id });
    }
    this.#requests += 1;

    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let removeAbortListener: (() => void) | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new AdapterError("timeout", { requestId: request.id, retryable: true }));
        controller.abort();
      }, timeoutMs);
    });
    const cancellation = new Promise<never>((_, reject) => {
      if (options.signal === undefined) {
        return;
      }
      const abort = (): void => {
        reject(new AdapterError("cancelled", { requestId: request.id }));
        controller.abort();
      };
      const signal = options.signal;
      signal.addEventListener("abort", abort, { once: true });
      removeAbortListener = () => signal.removeEventListener("abort", abort);
    });

    try {
      const execution = this.#transport
        .execute(safeRequest, {
          signal: controller.signal,
          maxResponseBytes: this.#authority.maxResponseBytes
        })
        .then((result) => {
          if (controller.signal.aborted) {
            throw new AdapterError("cancelled", { requestId: safeRequest.id });
          }
          return this.#createExecution(safeRequest, result);
        });
      return await Promise.race([
        execution,
        timeout,
        cancellation
      ]);
    } catch (error) {
      if (error instanceof AdapterError) {
        throw error;
      }
      throw new AdapterError("transport_error", { requestId: request.id, retryable: true });
    } finally {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
      removeAbortListener?.();
    }
  }

  #validateRequest(request: ProviderRequest, timeoutMs: number | undefined): void {
    if (
      request === null ||
      typeof request !== "object" ||
      typeof request.id !== "string" ||
      request.id.trim() === "" ||
      request.input === undefined ||
      typeof request.provenance?.initiator !== "string" ||
      request.provenance.initiator.trim() === "" ||
      typeof request.provenance?.purpose !== "string" ||
      request.provenance.purpose.trim() === "" ||
      typeof request.provenance?.createdAt !== "string" ||
      !Number.isFinite(Date.parse(request.provenance.createdAt))
    ) {
      throw new AdapterError("invalid_request");
    }

    if (!this.#authority.capabilities.includes(request.capability)) {
      throw new AdapterError("authority_denied", { requestId: request.id });
    }
    const declared = this.#transport.capabilities.some((item) => item.id === request.capability);
    if (!declared) {
      throw new AdapterError("unsupported_capability", { requestId: request.id });
    }
    if (timeoutMs !== undefined && (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > this.#authority.maxTimeoutMs)) {
      throw new AdapterError("authority_denied", { requestId: request.id });
    }

    let requestBytes: number;
    try {
      requestBytes = serializedJsonByteLength(request, this.#authority.maxRequestBytes);
    } catch {
      throw new AdapterError("invalid_request", { requestId: request.id });
    }
    if (requestBytes > this.#authority.maxRequestBytes) {
      throw new AdapterError("authority_denied", { requestId: request.id });
    }

    const transport = this.#transport;
    if (transport.kind === "live") {
      this.#validateLiveRequest(request, transport);
    }
  }

  #validateLiveRequest(request: ProviderRequest, transport: LiveTransport): void {
    if (this.#authority.allowLive !== true) {
      throw new AdapterError("live_disabled", { requestId: request.id });
    }
    const consent = request.transmissionConsent;
    if (
      consent?.granted !== true ||
      typeof consent.approvedBy !== "string" ||
      consent.approvedBy.trim() === "" ||
      typeof consent.purpose !== "string" ||
      consent.purpose.trim() === "" ||
      consent.purpose !== request.provenance.purpose ||
      typeof consent.destination !== "string" ||
      consent.destination.trim() === "" ||
      typeof consent.approvedAt !== "string" ||
      !Number.isFinite(Date.parse(consent.approvedAt))
    ) {
      throw new AdapterError("consent_required", { requestId: request.id });
    }
    if (
      this.#authority.allowedDestinations === undefined ||
      !this.#authority.allowedDestinations.includes(consent.destination)
    ) {
      throw new AdapterError("authority_denied", { requestId: request.id });
    }
    if (!transport.providerId.trim()) {
      throw new AdapterError("invalid_request", { requestId: request.id });
    }
  }

  async #createExecution(request: ProviderRequest, result: ProviderResult): Promise<Execution> {
    if (
      result === null ||
      typeof result !== "object" ||
      result.data === undefined ||
      (result.providerRequestId !== undefined && typeof result.providerRequestId !== "string") ||
      !Array.isArray(result.attribution) ||
      result.attribution.some(
        (item) =>
          item === null ||
          typeof item !== "object" ||
          typeof item.provider !== "string" ||
          item.provider.trim() === "" ||
          typeof item.source !== "string" ||
          item.source.trim() === ""
      )
    ) {
      throw new AdapterError("transport_error", { requestId: request.id });
    }
    let responseBytes: number;
    try {
      responseBytes = serializedJsonByteLength(result, this.#authority.maxResponseBytes);
    } catch {
      throw new AdapterError("transport_error", { requestId: request.id });
    }
    if (responseBytes > this.#authority.maxResponseBytes) {
      throw new AdapterError("transport_error", { requestId: request.id });
    }
    let safeResult: ProviderResult;
    try {
      safeResult = immutableClone(result);
      responseBytes = serializedJsonByteLength(safeResult, this.#authority.maxResponseBytes);
    } catch {
      throw new AdapterError("transport_error", { requestId: request.id });
    }
    if (responseBytes > this.#authority.maxResponseBytes) {
      throw new AdapterError("transport_error", { requestId: request.id });
    }
    const requestHash = await hashJson(request);
    const resultHash = await hashJson(safeResult);
    const receiptPayload = {
      version: 1 as const,
      requestId: request.id,
      capability: request.capability as Capability,
      providerId: this.#transport.providerId,
      transport: this.#transport.kind,
      requestHash,
      resultHash,
      ...(safeResult.providerRequestId === undefined ? {} : { providerRequestId: safeResult.providerRequestId }),
      provenance: request.provenance,
      attribution: safeResult.attribution,
      executedAt: new Date().toISOString()
    };
    const receipt: ExecutionReceipt = immutableClone({
      ...receiptPayload,
      receiptHash: await hashJson(receiptPayload)
    });
    return { result: safeResult, receipt };
  }
}
