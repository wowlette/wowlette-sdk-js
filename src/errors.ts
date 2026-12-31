// Every failure the SDK reports is a WowletteError. The three Wowlette APIs
// return errors in slightly different shapes; this file folds them into one:
// an HTTP status, a stable machine-readable `code`, a readable `message`, the
// `field` at fault for validation errors, and the `requestId` to quote to support.

/** Codes the SDK assigns itself when the API gave none, or when no response arrived. */
export type SdkErrorCode =
  | "network_error"
  | "timeout"
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "payload_too_large"
  | "validation_failed"
  | "rate_limited"
  | "server_error"
  | "bad_request"
  | "unexpected_response";

export interface WowletteErrorInit {
  status: number;
  code: string;
  message: string;
  field?: string;
  requestId?: string;
  details?: unknown;
  retryAfterMs?: number;
  cause?: unknown;
}

export class WowletteError extends Error {
  /** HTTP status; 0 when no response was received (network error or timeout). */
  readonly status: number;
  /**
   * Stable code to branch on: the API's own code when it sends one
   * (`invalid_api_key`, `sender_id_not_approved`, `insufficient_balance`, …),
   * otherwise one derived from the status (`validation_failed`, `not_found`, …).
   */
  readonly code: string;
  /** The input field at fault, for validation errors. */
  readonly field?: string;
  /** Quote this when contacting support. */
  readonly requestId?: string;
  /** The response body as the API sent it. */
  readonly details: unknown;
  /** How long the API asked you to wait, for `rate_limited`. */
  readonly retryAfterMs?: number;

  constructor(init: WowletteErrorInit) {
    super(init.message, init.cause === undefined ? undefined : { cause: init.cause });
    this.name = "WowletteError";
    this.status = init.status;
    this.code = init.code;
    this.field = init.field;
    this.requestId = init.requestId;
    this.details = init.details;
    this.retryAfterMs = init.retryAfterMs;
  }

  /** True for failures that are safe to retry when the request is idempotent. */
  get isRetryable(): boolean {
    return this.status === 0 || this.status === 429 || this.status >= 500;
  }

  /** Thrown by the `validation_failed` family: the request needs fixing, not retrying. */
  get isValidation(): boolean {
    return this.status === 422 || this.code === "validation_failed";
  }
}

/** Nothing came back from the API: DNS, connection, TLS or an aborted/timed-out request. */
export class WowletteConnectionError extends WowletteError {
  constructor(message: string, code: "network_error" | "timeout", cause?: unknown) {
    super({ status: 0, code, message, cause });
    this.name = "WowletteConnectionError";
  }
}

export function isWowletteError(e: unknown): e is WowletteError {
  return e instanceof WowletteError;
}

function codeForStatus(status: number): SdkErrorCode {
  if (status === 400) return "bad_request";
  if (status === 401) return "unauthorized";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  if (status === 409) return "conflict";
  if (status === 413) return "payload_too_large";
  if (status === 422) return "validation_failed";
  if (status === 429) return "rate_limited";
  if (status >= 500) return "server_error";
  return "unexpected_response";
}

type Loose = Record<string, unknown>;
const isObj = (v: unknown): v is Loose => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === "string" && v.length ? v : undefined);

/**
 * Builds a WowletteError from an HTTP error response. Understands:
 *  - SMS API and gateway: `{ error: { code, message, field?, request_id } }`
 *  - Loyalty API: `{ status: "error", errors: { field: [msg] } }`, `{ status, error_code, message }`, `{ detail }`
 *  - Wallet API: `{ error: "message" }`, `{ error, issues: [{ path, message }] }`
 */
export function errorFromResponse(status: number, body: unknown, headers?: Headers): WowletteError {
  const requestId = headers?.get("x-request-id") ?? undefined;
  const retryAfter = headers?.get("retry-after");
  const retryAfterMs = retryAfter && /^\d+$/.test(retryAfter) ? Number(retryAfter) * 1000 : undefined;
  const base = { status, details: body, retryAfterMs };
  const fallbackCode = codeForStatus(status);

  if (isObj(body)) {
    const err = body.error;
    // SMS API / gateway
    if (isObj(err) && str(err.code)) {
      return new WowletteError({
        ...base,
        code: err.code as string,
        message: str(err.message) ?? `HTTP ${status}`,
        field: str(err.field),
        requestId: str(err.request_id) ?? requestId,
      });
    }
    // Wallet API validation
    if (Array.isArray(body.issues) && body.issues.length) {
      const first = body.issues[0];
      const path = isObj(first) && Array.isArray(first.path) ? first.path.join(".") : undefined;
      const msg = isObj(first) ? str(first.message) : undefined;
      return new WowletteError({
        ...base,
        code: "validation_failed",
        message: str(err) ?? str(body.message) ?? (path && msg ? `${path}: ${msg}` : msg ?? "Validation failed"),
        field: path,
        requestId,
      });
    }
    // Wallet API
    if (str(err)) return new WowletteError({ ...base, code: fallbackCode, message: err as string, requestId });
    // Loyalty API: coded business errors
    if (str(body.error_code)) {
      return new WowletteError({ ...base, code: body.error_code as string, message: str(body.message) ?? `HTTP ${status}`, requestId });
    }
    // Loyalty API: field validation
    if (isObj(body.errors)) {
      const [field, msgs] = Object.entries(body.errors)[0] ?? [];
      const first = Array.isArray(msgs) ? str(msgs[0]) : str(msgs);
      return new WowletteError({
        ...base,
        code: "validation_failed",
        message: field && first ? `${field}: ${first}` : (first ?? "Validation failed"),
        field,
        requestId,
      });
    }
    // Loyalty API: auth errors
    if (str(body.detail)) return new WowletteError({ ...base, code: fallbackCode, message: body.detail as string, requestId });
    if (str(body.message)) return new WowletteError({ ...base, code: fallbackCode, message: body.message as string, requestId });
  }
  if (str(body)) return new WowletteError({ ...base, code: fallbackCode, message: (body as string).slice(0, 300), requestId });
  return new WowletteError({ ...base, code: fallbackCode, message: `HTTP ${status}`, requestId });
}
