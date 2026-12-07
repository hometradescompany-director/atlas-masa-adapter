export type AdapterErrorCode =
  | "authority_denied"
  | "cancelled"
  | "consent_required"
  | "invalid_request"
  | "live_disabled"
  | "request_limit_exceeded"
  | "timeout"
  | "transport_error"
  | "unsupported_capability";

const errorMessages: Record<AdapterErrorCode, string> = {
  authority_denied: "The request is outside the granted authority.",
  cancelled: "The request was cancelled.",
  consent_required: "Explicit transmission consent is required.",
  invalid_request: "The request is invalid.",
  live_disabled: "Live execution is disabled.",
  request_limit_exceeded: "The authority request limit has been reached.",
  timeout: "The request timed out.",
  transport_error: "The provider transport failed.",
  unsupported_capability: "The requested capability is not supported."
};

export class AdapterError extends Error {
  readonly code: AdapterErrorCode;
  readonly retryable: boolean;
  readonly requestId: string | undefined;

  constructor(code: AdapterErrorCode, options: { requestId?: string; retryable?: boolean } = {}) {
    super(errorMessages[code]);
    this.name = "AdapterError";
    this.code = code;
    this.retryable = options.retryable ?? false;
    this.requestId = options.requestId;
  }

  toJSON(): {
    name: string;
    code: AdapterErrorCode;
    message: string;
    retryable: boolean;
    requestId?: string;
  } {
    return {
      name: this.name,
      code: this.code,
      message: this.message,
      retryable: this.retryable,
      ...(this.requestId === undefined ? {} : { requestId: this.requestId })
    };
  }
}
