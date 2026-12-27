import type { ExecutionReceipt, JsonValue, ProviderRequest, ProviderResult } from "./contracts.js";

export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortJson(value));
}

export function serializedJsonByteLength(value: unknown, limit: number): number {
  if (!Number.isSafeInteger(limit) || limit < 0) {
    throw new TypeError("limit must be a non-negative safe integer");
  }

  const seen = new WeakSet<object>();
  let bytes = 0;
  const add = (count: number): boolean => {
    bytes += count;
    if (bytes > limit) {
      bytes = limit + 1;
      return false;
    }
    return true;
  };
  const addString = (text: string): boolean => {
    if (!add(1)) {
      return false;
    }
    for (let index = 0; index < text.length; index += 1) {
      const code = text.charCodeAt(index);
      if (code === 0x22 || code === 0x5c || code === 0x08 || code === 0x0c || code === 0x0a || code === 0x0d || code === 0x09) {
        if (!add(2)) return false;
      } else if (code < 0x20) {
        if (!add(6)) return false;
      } else if (code >= 0xd800 && code <= 0xdbff) {
        const next = text.charCodeAt(index + 1);
        if (next >= 0xdc00 && next <= 0xdfff) {
          index += 1;
          if (!add(4)) return false;
        } else if (!add(6)) {
          return false;
        }
      } else if (code >= 0xdc00 && code <= 0xdfff) {
        if (!add(6)) return false;
      } else if (code <= 0x7f) {
        if (!add(1)) return false;
      } else if (code <= 0x7ff) {
        if (!add(2)) return false;
      } else if (!add(3)) {
        return false;
      }
    }
    return add(1);
  };
  const visit = (item: unknown): boolean => {
    if (item === null) return add(4);
    if (typeof item === "string") return addString(item);
    if (typeof item === "boolean") return add(item ? 4 : 5);
    if (typeof item === "number" && Number.isFinite(item)) {
      return add(JSON.stringify(item).length);
    }
    if (typeof item !== "object") {
      throw new TypeError("value is not JSON serializable");
    }
    if (seen.has(item)) {
      throw new TypeError("cyclic value is not JSON serializable");
    }

    seen.add(item);
    try {
      if (Array.isArray(item)) {
        if (!add(1)) return false;
        for (let index = 0; index < item.length; index += 1) {
          if (index > 0 && !add(1)) return false;
          if (Object.hasOwn(item, index)) {
            if (!visit(item[index])) return false;
          } else if (!add(4)) {
            return false;
          }
        }
        if (!add(1)) return false;
        for (const key in item) {
          if (!Object.hasOwn(item, key)) continue;
          const index = Number(key);
          if (!Number.isInteger(index) || index < 0 || index >= item.length || String(index) !== key) {
            throw new TypeError("array properties are not valid JSON");
          }
        }
        return true;
      }
      if (Object.getPrototypeOf(item) !== Object.prototype) {
        throw new TypeError("value is not JSON serializable");
      }
      if (!add(1)) return false;
      let first = true;
      for (const key in item) {
        if (!Object.hasOwn(item, key)) continue;
        if ((!first && !add(1)) || !addString(key) || !add(1)) return false;
        first = false;
        const child = (item as Record<string, unknown>)[key];
        if (child === undefined) {
          throw new TypeError("undefined is not valid JSON");
        }
        if (!visit(child)) return false;
      }
      return add(1);
    } finally {
      seen.delete(item);
    }
  };

  visit(value);
  return bytes;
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
      receipt.resultHash === (await hashJson(result)) &&
      receipt.providerRequestId === result.providerRequestId &&
      (await hashJson(receipt.provenance)) === (await hashJson(request.provenance)) &&
      (await hashJson(receipt.attribution)) === (await hashJson(result.attribution))
    );
  } catch {
    return false;
  }
}
