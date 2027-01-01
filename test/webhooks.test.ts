import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { verifyWebhook, WebhookSignatureError } from "../src/index.js";
import { client } from "./helpers.js";

const sign = (secret: string, t: number, body: string) => `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${body}`).digest("hex")}`;

describe("webhooks", () => {
  it("manages endpoints", async () => {
    const hook = { id: "whe_1", url: "https://example.com/h", description: "", events: ["*"], status: "enabled", created_via: "api", created_at: "2027-01-01T00:00:00Z", updated_at: "2027-01-01T00:00:00Z" };
    const { wowlette, calls } = client([
      { status: 201, body: { ...hook, secret: "whsec_abc" } },
      { body: { webhooks: [hook] } },
      { body: { ...hook, events: ["sms.delivered"] } },
      { status: 202, body: { id: "whd_1", event_type: "ping", status: "pending" } },
      { body: { deliveries: [{ id: "whd_1", status: "succeeded" }] } },
      { status: 202 },
      { status: 204 },
      { body: { events: [{ type: "sms.delivered", product: "sms", description: "x" }] } },
    ]);
    const created = await wowlette.webhooks.create({ url: "https://example.com/h", events: ["*"] });
    expect(created.secret).toBe("whsec_abc");
    expect(calls[0]!.method).toBe("POST");
    expect(calls[0]!.url.pathname).toBe("/v1/webhooks");
    expect((await wowlette.webhooks.list())[0]!.id).toBe("whe_1");
    expect((await wowlette.webhooks.update("whe_1", { events: ["sms.delivered"] })).events).toEqual(["sms.delivered"]);
    expect(calls[2]!.method).toBe("PATCH");
    expect((await wowlette.webhooks.test("whe_1")).event_type).toBe("ping");
    expect((await wowlette.webhooks.deliveries("whe_1", 10))[0]!.status).toBe("succeeded");
    expect(calls[4]!.url.search).toBe("?limit=10");
    await wowlette.webhooks.redeliver("whe_1", "whd_1");
    expect(calls[5]!.url.pathname).toBe("/v1/webhooks/whe_1/deliveries/whd_1/redeliver");
    await wowlette.webhooks.delete("whe_1");
    expect(calls[6]!.method).toBe("DELETE");
    expect((await wowlette.webhooks.eventTypes())[0]!.type).toBe("sms.delivered");
  });

  it("verifies signatures", async () => {
    const body = JSON.stringify({ id: "evt_1", type: "loyalty.points.earned", org_id: "org_1", occurred_at: "2027-01-01T00:00:00Z", created_at: "2027-01-01T00:00:00Z", attempt: 1, data: { points: 5 } });
    const now = new Date("2027-01-01T00:01:00Z");
    const t = Math.floor(now.getTime() / 1000) - 30;
    const header = sign("whsec_s", t, body);
    const ev = await verifyWebhook<{ points: number }>(body, header, "whsec_s", 300, now);
    expect(ev.type).toBe("loyalty.points.earned");
    expect(ev.data.points).toBe(5);
    // Bytes work too, and two v1 values are accepted if one matches (secret rotation).
    await verifyWebhook(new TextEncoder().encode(body), `t=${t},v1=deadbeef,v1=${header.split("v1=")[1]}`, "whsec_s", 300, now);
    await expect(verifyWebhook(body, header, "whsec_other", 300, now)).rejects.toBeInstanceOf(WebhookSignatureError);
    await expect(verifyWebhook(body + " ", header, "whsec_s", 300, now)).rejects.toThrow(/does not match/);
    await expect(verifyWebhook(body, header, "whsec_s", 300, new Date("2027-01-01T02:00:00Z"))).rejects.toThrow(/tolerance/);
    await verifyWebhook(body, header, "whsec_s", 0, new Date("2027-01-01T02:00:00Z")); // tolerance 0: age not checked
    await expect(verifyWebhook(body, undefined, "whsec_s")).rejects.toThrow(/Missing/);
    await expect(verifyWebhook(body, "v1=abc", "whsec_s")).rejects.toThrow(/Malformed/);
    // Through the client as well.
    const { wowlette } = client([]);
    expect((await wowlette.webhooks.verify(body, header, "whsec_s", 0)).id).toBe("evt_1");
  });
});
