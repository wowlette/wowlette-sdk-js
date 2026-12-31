// The HTTP layer every resource uses: bearer auth, JSON, timeouts, retries
// with backoff, Idempotency-Key handling and error normalisation. Built on the
// global fetch (Node 18+, Deno, Bun, Cloudflare Workers); pass your own `fetch`
// to use a proxy, an agent or a mock in tests.

import { errorFromResponse, WowletteConnectionError, WowletteError } from "./errors.js";
import { VERSION } from "./version.js";

export const DEFAULT_BASE_URL = "https://api.wowlette.com";

export interface WowletteOptions {
  /** A Wowlette API key: `wl_live_…` or, for the SMS API only, `wl_test_…`. */
  apiKey: string;
  /** API origin. Defaults to https://api.wowlette.com. */
  baseUrl?: string;
  /** Per-request timeout in milliseconds. Default 30000. */
  timeoutMs?: number;
  /**
   * How many times a failed request is retried (after the first attempt) on a
   * network error, timeout, 429 or 5xx. Default 2. Only GET requests and
   * requests carrying an Idempotency-Key are retried, so an SMS is never sent
   * twice and points are never awarded twice.
   */
  maxRetries?: number;
  /** A fetch implementation; defaults to the global one. */
  fetch?: typeof globalThis.fetch;
  /** Appended to the User-Agent so your integration can be told apart, e.g. "my-pos/4.2". */
  userAgent?: string;
}

/** Options every request accepts. */
export interface RequestOptions {
  /** Makes a POST safe to retry: same key + same body within 24 hours returns the first response. SMS sends generate one automatically. */
  idempotencyKey?: string;
  /** Abort the request from outside. */
  signal?: AbortSignal;
  /** Overrides the client's timeout for this request. */
  timeoutMs?: number;
  /** Extra headers, if you ever need them. */
  headers?: Record<string, string>;
}

export type Query = Record<string, string | number | boolean | undefined | null>;

export interface Call extends RequestOptions {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  query?: Query;
  body?: unknown;
  /** Response handling: parsed JSON (default), raw bytes, or nothing. */
  accept?: "json" | "bytes" | "none";
  /** Force the request to be treated as safe to retry (for reads done with POST). */
  retryable?: boolean;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** A random Idempotency-Key (a UUID v4). */
export function idempotencyKey(): string {
  const c = globalThis.crypto as Crypto | undefined;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  // Node 18 has no global crypto: build a v4 UUID from whatever randomness is available.
  const bytes = new Uint8Array(16);
  if (c && typeof c.getRandomValues === "function") c.getRandomValues(bytes);
  else for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const h = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function userAgent(suffix?: string): string {
  // The SMS API attributes requests whose User-Agent starts with "wowlette-sdk" to the SDK.
  let ua = `wowlette-sdk-js/${VERSION}`;
  const node = (globalThis as { process?: { versions?: { node?: string } } }).process?.versions?.node;
  if (node) ua += ` node/${node}`;
  if (suffix) ua += ` ${suffix}`;
  return ua;
}

export class HttpClient {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly fetchImpl: typeof globalThis.fetch;
  private readonly ua: string;

  constructor(opts: WowletteOptions) {
    if (!opts || typeof opts.apiKey !== "string" || !opts.apiKey.trim()) {
      throw new TypeError("Wowlette: apiKey is required (create one in the Wowlette app → Settings → API keys).");
    }
    this.apiKey = opts.apiKey.trim();
    this.baseUrl = (opts.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.timeoutMs = opts.timeoutMs ?? 30_000;
    this.maxRetries = Math.max(0, opts.maxRetries ?? 2);
    const f = opts.fetch ?? globalThis.fetch;
    if (typeof f !== "function") {
      throw new TypeError("Wowlette: no fetch available. Use Node 18+ or pass { fetch } in the options.");
    }
    this.fetchImpl = f;
    this.ua = userAgent(opts.userAgent);
  }

  /** True when the key is a test key (SMS API only; messages are never delivered). */
  get isTestKey(): boolean {
    return this.apiKey.startsWith("wl_test_");
  }

  async request<T>(call: Call): Promise<T> {
    const url = this.url(call.path, call.query);
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.apiKey}`,
      Accept: call.accept === "bytes" ? "*/*" : "application/json",
      "User-Agent": this.ua,
      ...call.headers,
    };
    let body: string | undefined;
    if (call.body !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(call.body);
    }
    if (call.idempotencyKey) headers["Idempotency-Key"] = call.idempotencyKey;

    const canRetry = call.method === "GET" || Boolean(call.idempotencyKey) || Boolean(call.retryable);
    const timeoutMs = call.timeoutMs ?? this.timeoutMs;

    for (let attempt = 0; ; attempt++) {
      const last = attempt >= this.maxRetries || !canRetry;
      let res: Response;
      try {
        res = await this.send(url, { method: call.method, headers, body }, timeoutMs, call.signal);
      } catch (e) {
        if (call.signal?.aborted) throw e;
        const err = toConnectionError(e);
        if (last) throw err;
        await sleep(backoff(attempt));
        continue;
      }

      if (res.ok) return (await this.parse(res, call.accept ?? "json")) as T;

      const errBody = await readBody(res);
      const err = errorFromResponse(res.status, errBody, res.headers);
      if (!err.isRetryable || last) throw err;
      await sleep(err.retryAfterMs ?? backoff(attempt));
    }
  }

  private url(path: string, query?: Query): string {
    const u = new URL(this.baseUrl + path);
    if (query) {
      for (const [k, v] of Object.entries(query)) {
        if (v === undefined || v === null) continue;
        u.searchParams.set(k, String(v));
      }
    }
    return u.toString();
  }

  private async send(url: string, init: RequestInit, timeoutMs: number, outer?: AbortSignal): Promise<Response> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(new TimeoutError(timeoutMs)), timeoutMs);
    const onOuter = () => ctrl.abort(outer?.reason);
    if (outer) {
      if (outer.aborted) onOuter();
      else outer.addEventListener("abort", onOuter, { once: true });
    }
    try {
      if (ctrl.signal.aborted) throw ctrl.signal.reason ?? new Error("The request was aborted");
      return await this.fetchImpl(url, { ...init, signal: ctrl.signal });
    } finally {
      clearTimeout(timer);
      outer?.removeEventListener("abort", onOuter);
    }
  }

  private async parse(res: Response, accept: "json" | "bytes" | "none"): Promise<unknown> {
    if (accept === "bytes") return new Uint8Array(await res.arrayBuffer());
    if (accept === "none") return undefined;
    if (res.status === 204) return undefined;
    const text = await res.text();
    if (!text) return undefined;
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new WowletteError({
        status: res.status,
        code: "unexpected_response",
        message: `Expected JSON from ${res.url}, got: ${text.slice(0, 120)}`,
        details: text,
      });
    }
  }
}

class TimeoutError extends Error {
  constructor(ms: number) {
    super(`Request timed out after ${ms} ms`);
    this.name = "TimeoutError";
  }
}

function toConnectionError(e: unknown): WowletteConnectionError {
  if (e instanceof TimeoutError) return new WowletteConnectionError(e.message, "timeout", e);
  const cause = (e as { cause?: unknown })?.cause;
  if (cause instanceof TimeoutError) return new WowletteConnectionError(cause.message, "timeout", e);
  const msg = e instanceof Error ? e.message : String(e);
  return new WowletteConnectionError(`Could not reach the Wowlette API: ${msg}`, "network_error", e);
}

async function readBody(res: Response): Promise<unknown> {
  const text = await res.text().catch(() => "");
  if (!text) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

/** 500 ms, 1 s, 2 s, 4 s … with jitter, capped at 10 s. */
function backoff(attempt: number): number {
  const base = Math.min(10_000, 500 * 2 ** attempt);
  return Math.round(base * (0.75 + Math.random() * 0.5));
}
