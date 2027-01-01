// Outbound webhooks: register HTTPS endpoints that Wowlette calls when
// something happens (a customer enrols, points are earned, an SMS is
// delivered...), and verify the signature of what arrives.
// Field names follow the API (snake_case).

import type { HttpClient, RequestOptions } from "./http.js";

/** Every event type an endpoint can subscribe to. `"*"` subscribes to all of them. */
export type WebhookEventType =
  | "loyalty.member.enrolled"
  | "loyalty.member.deleted"
  | "loyalty.points.earned"
  | "loyalty.points.adjusted"
  | "loyalty.stamps.earned"
  | "loyalty.card.completed"
  | "loyalty.reward.redeemed"
  | "loyalty.reward.reversed"
  | "loyalty.transaction.refunded"
  | "sms.delivered"
  | "sms.failed"
  | "sms.received"
  | "sms.campaign.completed";

export interface WebhookEndpoint {
  id: string;
  url: string;
  description: string;
  events: (WebhookEventType | "*")[];
  status: "enabled" | "disabled";
  /** Set when Wowlette turned the endpoint off itself (three days of failures). */
  disabled_reason?: string;
  /** Start of the current run of failed deliveries, if any. */
  failing_since?: string;
  created_via: "dashboard" | "api";
  created_at: string;
  updated_at: string;
  /** The signing secret (`whsec_…`). Returned by `create` and `rotateSecret` only; store it. */
  secret?: string;
}

export interface WebhookCreateRequest {
  /** Public HTTPS URL. Private and local addresses are refused. */
  url: string;
  /** Event types to receive, or `["*"]` for all. A key can only subscribe to events of products it can read. */
  events: (WebhookEventType | "*")[];
  /** Shown in the dashboard. Up to 200 characters. */
  description?: string;
}

export interface WebhookUpdateRequest {
  url?: string;
  events?: (WebhookEventType | "*")[];
  description?: string;
  status?: "enabled" | "disabled";
}

export interface WebhookDelivery {
  id: string;
  event_id: string;
  event_type: WebhookEventType | "ping";
  status: "pending" | "succeeded" | "failed";
  attempts: number;
  last_status: number | null;
  last_error?: string;
  last_attempt_at: string | null;
  next_attempt_at: string | null;
  delivered_at: string | null;
  created_at: string;
}

export interface WebhookEventTypeInfo {
  type: WebhookEventType;
  product: "loyalty" | "sms";
  description: string;
}

/** The body of every webhook delivery. */
export interface WebhookEvent<T = Record<string, unknown>> {
  /** `evt_…`; the same for every retry of the same event. */
  id: string;
  type: WebhookEventType | "ping";
  org_id: string;
  /** When it happened. */
  occurred_at: string;
  /** When Wowlette recorded it. */
  created_at: string;
  /** 1 for the first delivery attempt, then 2, 3, ... */
  attempt: number;
  data: T;
}

/** The header Wowlette signs each delivery with. */
export const SIGNATURE_HEADER = "wowlette-signature";
/** Default tolerance for a signature's timestamp, in seconds. */
export const DEFAULT_TOLERANCE_SECONDS = 300;

export class WebhookSignatureError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WebhookSignatureError";
  }
}

export class WebhooksResource {
  constructor(private readonly http: HttpClient) {}

  /** Your endpoints. */
  async list(opts: RequestOptions = {}): Promise<WebhookEndpoint[]> {
    const r = await this.http.request<{ webhooks: WebhookEndpoint[] }>({ method: "GET", path: "/v1/webhooks", ...opts });
    return r.webhooks;
  }

  /**
   * Registers an endpoint. The response carries the signing `secret` once;
   * keep it to verify deliveries with {@link verify}.
   *
   * ```ts
   * const hook = await wowlette.webhooks.create({
   *   url: "https://example.com/wowlette/webhook",
   *   events: ["loyalty.points.earned", "sms.delivered"],
   * });
   * saveSecret(hook.secret!);
   * ```
   */
  create(req: WebhookCreateRequest, opts: RequestOptions = {}): Promise<WebhookEndpoint> {
    return this.http.request<WebhookEndpoint>({ method: "POST", path: "/v1/webhooks", body: req, ...opts });
  }

  get(id: string, opts: RequestOptions = {}): Promise<WebhookEndpoint> {
    return this.http.request<WebhookEndpoint>({ method: "GET", path: `/v1/webhooks/${encodeURIComponent(id)}`, ...opts });
  }

  /** Changes the URL, events, description or status. Fields left out stay as they are. */
  update(id: string, req: WebhookUpdateRequest, opts: RequestOptions = {}): Promise<WebhookEndpoint> {
    return this.http.request<WebhookEndpoint>({ method: "PATCH", path: `/v1/webhooks/${encodeURIComponent(id)}`, body: req, ...opts });
  }

  /** Removes the endpoint and its delivery history. */
  delete(id: string, opts: RequestOptions = {}): Promise<void> {
    return this.http.request<void>({ method: "DELETE", path: `/v1/webhooks/${encodeURIComponent(id)}`, accept: "none", ...opts });
  }

  /** Replaces the signing secret; the response carries the new one. Deliveries already queued are signed with the new secret. */
  rotateSecret(id: string, opts: RequestOptions = {}): Promise<WebhookEndpoint> {
    return this.http.request<WebhookEndpoint>({ method: "POST", path: `/v1/webhooks/${encodeURIComponent(id)}/rotate-secret`, ...opts });
  }

  /** Queues a `ping` event to the endpoint, whatever it subscribes to. */
  test(id: string, opts: RequestOptions = {}): Promise<WebhookDelivery> {
    return this.http.request<WebhookDelivery>({ method: "POST", path: `/v1/webhooks/${encodeURIComponent(id)}/test`, retryable: true, ...opts });
  }

  /** The endpoint's latest deliveries (up to 100), newest first. */
  async deliveries(id: string, limit?: number, opts: RequestOptions = {}): Promise<WebhookDelivery[]> {
    const r = await this.http.request<{ deliveries: WebhookDelivery[] }>({ method: "GET", path: `/v1/webhooks/${encodeURIComponent(id)}/deliveries`, query: { limit }, ...opts });
    return r.deliveries;
  }

  /** Queues a finished delivery again, now. */
  redeliver(id: string, deliveryId: string, opts: RequestOptions = {}): Promise<void> {
    return this.http.request<void>({
      method: "POST",
      path: `/v1/webhooks/${encodeURIComponent(id)}/deliveries/${encodeURIComponent(deliveryId)}/redeliver`,
      accept: "none",
      retryable: true,
      ...opts,
    });
  }

  /** The catalogue of event types, with a description of each. */
  async eventTypes(opts: RequestOptions = {}): Promise<WebhookEventTypeInfo[]> {
    const r = await this.http.request<{ events: WebhookEventTypeInfo[] }>({ method: "GET", path: "/v1/webhooks/events", ...opts });
    return r.events;
  }

  /**
   * Checks a delivery's signature and returns the parsed event. Pass the raw
   * request body exactly as received (a string or bytes, not re-serialised
   * JSON), the `Wowlette-Signature` header and the endpoint's secret.
   *
   * ```ts
   * app.post("/wowlette/webhook", express.raw({ type: "application/json" }), async (req, res) => {
   *   let event;
   *   try {
   *     event = await wowlette.webhooks.verify(req.body, req.header("Wowlette-Signature"), process.env.WOWLETTE_WEBHOOK_SECRET!);
   *   } catch {
   *     return res.status(400).send("bad signature");
   *   }
   *   if (event.type === "loyalty.points.earned") { ... }
   *   res.sendStatus(204);
   * });
   * ```
   */
  verify<T = Record<string, unknown>>(body: string | Uint8Array, signatureHeader: string | null | undefined, secret: string, toleranceSeconds = DEFAULT_TOLERANCE_SECONDS): Promise<WebhookEvent<T>> {
    return verifyWebhook<T>(body, signatureHeader, secret, toleranceSeconds);
  }
}

/** Verifies a delivery without a client; the same check as `wowlette.webhooks.verify`. */
export async function verifyWebhook<T = Record<string, unknown>>(
  body: string | Uint8Array,
  signatureHeader: string | null | undefined,
  secret: string,
  toleranceSeconds = DEFAULT_TOLERANCE_SECONDS,
  now: Date = new Date(),
): Promise<WebhookEvent<T>> {
  if (!signatureHeader) throw new WebhookSignatureError("Missing Wowlette-Signature header.");
  let ts = "";
  const sigs: string[] = [];
  for (const part of signatureHeader.split(",")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (k === "t") ts = v;
    else if (k === "v1") sigs.push(v);
  }
  if (!ts || sigs.length === 0) throw new WebhookSignatureError("Malformed Wowlette-Signature header.");
  const at = Number(ts);
  if (!Number.isFinite(at)) throw new WebhookSignatureError("Malformed timestamp in Wowlette-Signature.");
  if (toleranceSeconds > 0 && Math.abs(now.getTime() / 1000 - at) > toleranceSeconds) {
    throw new WebhookSignatureError("Wowlette-Signature timestamp is outside the tolerance; check the server clock or replay.");
  }
  const raw = typeof body === "string" ? new TextEncoder().encode(body) : body;
  const expected = await hmacHex(secret, concat(new TextEncoder().encode(ts + "."), raw));
  if (!sigs.some((s) => timingSafeEqualHex(s, expected))) throw new WebhookSignatureError("Wowlette-Signature does not match the body.");
  const text = typeof body === "string" ? body : new TextDecoder().decode(body);
  try {
    return JSON.parse(text) as WebhookEvent<T>;
  } catch {
    throw new WebhookSignatureError("The body is not valid JSON.");
  }
}

function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

async function hmacHex(secret: string, data: Uint8Array): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (subtle) {
    const key = await subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const sig = await subtle.sign("HMAC", key, data as BufferSource);
    return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
  }
  // Node 18 without a global WebCrypto.
  const { createHmac } = await import("node:crypto");
  return createHmac("sha256", secret).update(data).digest("hex");
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
