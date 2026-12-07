import type { ExecutionReceipt, JsonValue, ProviderRequest, ProviderResult } from "./contracts.js";

export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortJson(value));
}

export function immutableClone<T>(value: T): T {
  const copy = structuredClone(value);
  freezeRecursively(copy);
  return copy;
}

function freezeRecursively(value: unknown): void {
  if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) {
      freezeRecursively(child);
    }
  }
}

function sortJson(value: unknown): JsonValue {
  if (value === null || typeof value === "string" || typeof value === "boolean") {
    return value;
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map(sortJson);
  }
  if (typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    const sorted = Object.create(null) as Record<string, JsonValue>;
    for (const key of Object.keys(value).sort()) {
      const item = (value as Record<string, unknown>)[key];
      if (item === undefined) {
        throw new TypeError("undefined is not valid JSON");
      }
      sorted[key] = sortJson(item);
    }
    return sorted;
  }
  throw new TypeError("value is not JSON serializable");
}

export async function hashJson(value: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(canonicalJson(value));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return `sha256:${Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

export async function verifyReceipt(receipt: ExecutionReceipt): Promise<boolean> {
  try {
    const { receiptHash, ...payload } = receipt;
    return receiptHash === (await hashJson(payload));
  } catch {
    return false;
  }
}

export async function verifyExecutionReceipt(
  receipt: ExecutionReceipt,
  request: ProviderRequest,
  result: ProviderResult
): Promise<boolean> {
  try {
    if (!(await verifyReceipt(receipt))) {
      return false;
    }
    return (
      receipt.requestId === request.id &&
      receipt.capability === request.capability &&
      receipt.requestHash === (await hashJson(request)) &&
      receipt.resultHash === (await hashJson(result))
    );
  } catch {
    return false;
  }
}
