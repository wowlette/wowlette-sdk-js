import { describe, expect, it, vi } from "vitest";
import { isWowletteError, VERSION, Wowlette, WowletteConnectionError, WowletteError } from "../src/index.js";
import pkg from "../package.json";
import { client } from "./helpers.js";

// Backoff waits (at most 10 s) run immediately; longer timers, such as the 30 s request timeout, stay real.
const realSetTimeout = globalThis.setTimeout;
vi.spyOn(globalThis, "setTimeout").mockImplementation(((fn: () => void, ms?: number) => {
  if ((ms ?? 0) <= 10_000) { fn(); return 0 as unknown as NodeJS.Timeout; }
  return realSetTimeout(fn, ms);
}) as never);

describe("client", () => {
  it("keeps VERSION in step with package.json", () => {
    expect(VERSION).toBe(pkg.version);
  });

  it("requires an API key and a fetch", () => {
    expect(() => new Wowlette({ apiKey: "" })).toThrow(/apiKey/);
    expect(() => new Wowlette({ apiKey: "wl_live_x", fetch: undefined as never })).not.toThrow();
  });

  it("sends the bearer key, JSON and an SDK user agent", async () => {
    const { wowlette, calls } = client([{ body: { data: [] } }]);
    await wowlette.sms.senderIds.list();
    const c = calls[0]!;
    expect(c.url.toString()).toBe("https://api.wowlette.com/v1/sender-ids");
    expect(c.headers.authorization).toBe("Bearer wl_test_abc");
    expect(c.headers.accept).toBe("application/json");
    expect(c.headers["user-agent"]).toMatch(/^wowlette-sdk-js\/\d+\.\d+\.\d+/);
    expect(wowlette.isTestKey).toBe(true);
  });

  it("honours baseUrl, a user agent suffix and query encoding", async () => {
    const { wowlette, calls } = client([{ body: { campaign: {}, messages: [], pagination: {} } }], { baseUrl: "https://staging.example/", userAgent: "my-pos/4.2" });
    await wowlette.sms.campaigns.get("cmp_1", { page: 2, pageSize: 10 });
    expect(calls[0]!.url.toString()).toBe("https://staging.example/v1/campaigns/cmp_1?page=2&page_size=10");
    expect(calls[0]!.headers["user-agent"]).toMatch(/ my-pos\/4\.2$/);
  });

  it("retries GETs on 429 and 5xx, honouring Retry-After", async () => {
    const { wowlette, calls } = client([
      { status: 429, body: { error: { code: "rate_limited", message: "slow down" } }, headers: { "retry-after": "1" } },
      { status: 503, body: "upstream down" },
      { body: { id: "msg_1", status: "delivered" } },
    ]);
    const m = await wowlette.sms.get("msg_1");
    expect(m.status).toBe("delivered");
    expect(calls).toHaveLength(3);
  });

  it("gives up after maxRetries and surfaces the last error", async () => {
    const { wowlette } = client([
      { status: 500, body: { error: { code: "internal_error", message: "boom", request_id: "req_1" } } },
      { status: 500, body: { error: { code: "internal_error", message: "boom", request_id: "req_2" } } },
      { status: 500, body: { error: { code: "internal_error", message: "boom", request_id: "req_3" } } },
    ], { maxRetries: 2 });
    const err = await wowlette.sms.get("msg_1").catch((e: unknown) => e);
    expect(isWowletteError(err)).toBe(true);
    expect((err as WowletteError).requestId).toBe("req_3");
    expect((err as WowletteError).isRetryable).toBe(true);
  });

  it("does not retry a POST without an idempotency key", async () => {
    const { wowlette, calls } = client([{ status: 502, body: { error: { code: "upstream_unavailable", message: "gateway" } } }]);
    const err = await wowlette.wallet.pos.recordPurchase({ phone: "+61412345678", amount: 10 }).catch((e: unknown) => e);
    expect((err as WowletteError).code).toBe("upstream_unavailable");
    expect(calls).toHaveLength(1);
  });

  it("retries a POST that carries an idempotency key", async () => {
    const { wowlette, calls } = client([
      new TypeError("fetch failed"),
      { status: 202, body: { campaign_id: "cmp_1", status: "queued" } },
    ]);
    const r = await wowlette.sms.send({ sender_id: "WOWLETTE", to: "+61412345678", message: "hi" }, { idempotencyKey: "order-1" });
    expect(r.campaign_id).toBe("cmp_1");
    expect(calls).toHaveLength(2);
    expect(calls[0]!.headers["idempotency-key"]).toBe("order-1");
    expect(calls[1]!.headers["idempotency-key"]).toBe("order-1");
  });

  it("reports a network failure as WowletteConnectionError", async () => {
    const { wowlette } = client([new TypeError("fetch failed"), new TypeError("fetch failed"), new TypeError("fetch failed")]);
    const err = await wowlette.sms.get("msg_1").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(WowletteConnectionError);
    expect((err as WowletteError).code).toBe("network_error");
    expect((err as WowletteError).status).toBe(0);
  });

  it("rejects non-JSON success bodies", async () => {
    const { wowlette } = client([{ body: "<html>login</html>" }]);
    const err = await wowlette.sms.get("msg_1").catch((e: unknown) => e);
    expect((err as WowletteError).code).toBe("unexpected_response");
  });

  it("passes an outside abort signal through", async () => {
    const ctrl = new AbortController();
    const { wowlette } = client([{ body: {} }]);
    ctrl.abort(new Error("stop"));
    await expect(wowlette.sms.get("msg_1", { signal: ctrl.signal })).rejects.toThrow();
  });
});
