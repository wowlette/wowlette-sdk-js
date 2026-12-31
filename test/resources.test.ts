import { describe, expect, it } from "vitest";
import { client } from "./helpers.js";

describe("sms", () => {
  it("send() generates an Idempotency-Key and posts the body as given", async () => {
    const { wowlette, calls } = client([{ status: 202, body: { campaign_id: "cmp_1", status: "queued", messages: [{ id: "msg_1" }] } }]);
    const r = await wowlette.sms.send({ sender_id: "WOWLETTE", to: ["+61412345678", "+393123456789"], message: "Sale on", schedule_at: "2026-12-01T09:00:00+11:00" });
    expect(r.messages?.[0]?.id).toBe("msg_1");
    const c = calls[0]!;
    expect(c.method).toBe("POST");
    expect(c.url.pathname).toBe("/v1/sms/send");
    expect(c.headers["content-type"]).toBe("application/json");
    expect(c.headers["idempotency-key"]).toMatch(/^[0-9a-f-]{36}$/);
    expect(c.body).toEqual({ sender_id: "WOWLETTE", to: ["+61412345678", "+393123456789"], message: "Sale on", schedule_at: "2026-12-01T09:00:00+11:00" });
  });

  it("sendBulk() posts recipients and campaigns.cancel() posts", async () => {
    const { wowlette, calls } = client([{ status: 202, body: { campaign_id: "cmp_2" } }, { body: { id: "cmp_2", status: "cancelled" } }]);
    await wowlette.sms.sendBulk({ sender_id: "WOWLETTE", message: "Hi {{name}}", recipients: [{ to: "+61412345678", vars: { name: "Olivia" } }] });
    const c = await wowlette.sms.campaigns.cancel("cmp_2");
    expect(c.status).toBe("cancelled");
    expect(calls[0]!.url.pathname).toBe("/v1/sms/bulk");
    expect(calls[1]!.url.pathname).toBe("/v1/campaigns/cmp_2/cancel");
  });

  it("senderIds.list() unwraps data", async () => {
    const { wowlette } = client([{ body: { data: [{ id: "sid_1", mask: "WOWLETTE", status: "approved", trial: true }] } }]);
    const ids = await wowlette.sms.senderIds.list();
    expect(ids[0]!.mask).toBe("WOWLETTE");
  });
});

describe("loyalty", () => {
  it("builds query-string endpoints", async () => {
    const { wowlette, calls } = client([
      { body: { status: "success", exists: true, has_offer: false, offer_details: {} } },
      { body: { status: "success", data: {} } },
      { body: { status: "success", message: "ok", data: {} } },
      { body: { status: "success", message: "deleted", data: {} } },
    ]);
    await wowlette.loyalty.customers.lookup("+61 412 345 678");
    await wowlette.loyalty.transactions.get("6c0f");
    await wowlette.loyalty.transactions.update("6c0f", { amount: 12.5 });
    await wowlette.loyalty.customers.delete({ phone: "+61412345678" });
    expect(calls[0]!.url.toString()).toBe("https://api.wowlette.com/v1/loyalty/pos/customers/lookup?phone=%2B61+412+345+678");
    expect(calls[1]!.url.search).toBe("?transaction_uuid=6c0f");
    expect(calls[2]!.method).toBe("PATCH");
    expect(calls[2]!.body).toEqual({ amount: 12.5 });
    expect(calls[3]!.method).toBe("DELETE");
    expect(calls[3]!.url.search).toBe("?phone=%2B61412345678");
  });

  it("covers enrol, purchase, redemption flow, branches and config", async () => {
    const { wowlette, calls } = client([
      { status: 201, body: { status: "success", message: "ok", data: { id: "c1" }, created: true } },
      { status: 201, body: { status: "success", data: { points_awarded: 25 } } },
      { body: { status: "success", data: { redemption_id: "r1", expires_in: 300 } } },
      { body: { status: "success", data: { redemption_id: "r1" } } },
      { body: { status: "success", data: {} } },
      { body: { status: "success", data: {} } },
      { body: [{ id: 1, branch_code: "MAIN" }] },
      { status: 201, body: { id: 2, branch_code: "B2" } },
      { body: { id: 2, branch_code: "B2", is_active: false } },
      { body: { status: "success", data: { points_earned: 1, spend_amount: 1 } } },
      { body: { status: "success", message: "ok", data: { points_earned: 2, spend_amount: 1 } } },
      { body: { status: "success", data: { company_name: "Bean There" } } },
    ]);
    await wowlette.loyalty.customers.enroll({ phone: "+61412345678", first_name: "Olivia", deliver: "sms" });
    await wowlette.loyalty.transactions.record({ phone: "+61412345678", amount: 25, invoice_id: "INV-1" });
    const init = await wowlette.loyalty.redemptions.initiate({ phone: "+61412345678", points_to_redeem: 200 });
    await wowlette.loyalty.redemptions.confirm({ redemption_id: init.data.redemption_id, pin: "4821" });
    await wowlette.loyalty.redemptions.resendPin("r1");
    await wowlette.loyalty.redemptions.cancel({ redemption_id: "r1", reason: "customer changed mind" });
    await wowlette.loyalty.branches.list();
    await wowlette.loyalty.branches.create({ branch_code: "B2", branch_name: "Second" });
    await wowlette.loyalty.branches.update(2, { is_active: false });
    await wowlette.loyalty.config.get();
    await wowlette.loyalty.config.update({ points_earned: 2 });
    await wowlette.loyalty.verifyKey();
    expect(calls.map((c) => `${c.method} ${c.url.pathname}`)).toEqual([
      "POST /v1/loyalty/pos/customers/quick-enroll",
      "POST /v1/loyalty/pos/transactions",
      "POST /v1/loyalty/pos/redemptions/initiate",
      "POST /v1/loyalty/pos/redemptions/confirm",
      "POST /v1/loyalty/pos/redemptions/resend-pin",
      "POST /v1/loyalty/pos/redemptions/cancel",
      "GET /v1/loyalty/branches",
      "POST /v1/loyalty/branches",
      "PATCH /v1/loyalty/branches/2",
      "GET /v1/loyalty/companies/loyalty-config",
      "PATCH /v1/loyalty/companies/loyalty-config",
      "GET /v1/loyalty/companies/verify-token",
    ]);
    expect(calls[4]!.body).toEqual({ redemption_id: "r1" });
  });
});

describe("wallet", () => {
  it("covers the POS flow and passes", async () => {
    const pk = new Uint8Array([0x50, 0x4b, 0x03, 0x04]);
    const { wowlette, calls } = client([
      { body: { exists: true, hasLocalPass: true, member: { id: "m1" }, pass: { id: "p1", pointsBalance: 250 } } },
      { status: 201, body: { member: { id: "m1" }, pass: { id: "p1" }, publicInstallUrl: "https://wallet.wowlette.com/c/p1" } },
      { status: 201, body: { transaction_uuid: "t1", points_awarded: 25, pass: { id: "p1" } } },
      { body: { redemption_id: "r1", expires_in: 300 } },
      { body: { redemption_id: "r1", points_redeemed: 200, discount_applied_amount: 2, pass: { id: "p1" } } },
      { status: 200, body: "" },
      { status: 200, body: "" },
      { body: { id: "p1", status: "ACTIVE" } },
      { bytes: pk },
      { body: { saveUrl: "https://pay.google.com/gp/v/save/abc" } },
      { body: { id: "p1", pointsBalance: 300 } },
      { body: { id: "p1", status: "VOIDED" } },
    ]);
    const r = await wowlette.wallet.pos.resolve({ barcodeValue: "100245" });
    expect(r.pass?.pointsBalance).toBe(250);
    const e = await wowlette.wallet.pos.enroll({ phone: "+61412345678", firstName: "Olivia", cardTemplateId: "tpl", deliver: "none" });
    expect(e.publicInstallUrl).toContain("/c/p1");
    await wowlette.wallet.pos.recordPurchase({ phone: "+61412345678", amount: 25, invoiceId: "INV-1" });
    const init = await wowlette.wallet.pos.redemptions.initiate({ phone: "+61412345678", pointsToRedeem: 200 });
    const done = await wowlette.wallet.pos.redemptions.confirm({ phone: "+61412345678", redemptionId: init.redemption_id!, pin: "4821" });
    expect(done.discount_applied_amount).toBe(2);
    await wowlette.wallet.pos.redemptions.resendPin("r1");
    await wowlette.wallet.pos.redemptions.cancel("r1");
    await wowlette.wallet.passes.get("p1");
    const bytes = await wowlette.wallet.passes.applePass("p1");
    expect(bytes).toEqual(pk);
    expect(calls[8]!.headers.accept).toBe("*/*");
    expect(await wowlette.wallet.passes.googleSaveUrl("p1")).toBe("https://pay.google.com/gp/v/save/abc");
    await wowlette.wallet.passes.adjustBalance("p1", { pointsDelta: 50 });
    const v = await wowlette.wallet.passes.void("p1");
    expect(v.status).toBe("VOIDED");
    expect(calls.map((c) => `${c.method} ${c.url.pathname}`)).toEqual([
      "POST /v1/wallet/pos/customers/resolve",
      "POST /v1/wallet/pos/customers/enroll",
      "POST /v1/wallet/pos/transactions",
      "POST /v1/wallet/pos/redemptions/initiate",
      "POST /v1/wallet/pos/redemptions/confirm",
      "POST /v1/wallet/pos/redemptions/resend-pin",
      "POST /v1/wallet/pos/redemptions/cancel",
      "GET /v1/wallet/passes/p1",
      "GET /v1/wallet/passes/p1/apple.pkpass",
      "GET /v1/wallet/passes/p1/google-save-url",
      "PATCH /v1/wallet/passes/p1/balance",
      "POST /v1/wallet/passes/p1/void",
    ]);
    expect(calls[5]!.body).toEqual({ redemptionId: "r1" });
  });
});
