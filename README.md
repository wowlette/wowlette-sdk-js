# @wowlette/sdk

The official Node.js and TypeScript client for the [Wowlette](https://wowlette.com) APIs: send SMS to 190+ countries, enrol loyalty members, award and redeem points, and issue Apple Wallet and Google Wallet loyalty cards from your own systems.

- One API key for the SMS, Loyalty and Wallet APIs
- Typed requests and responses, generated from the published OpenAPI documents
- Safe retries: GET requests and idempotent sends are retried with backoff, purchases and redemptions never are
- One error class, whichever API the error came from
- No dependencies. Node 18+, Deno, Bun and edge runtimes with a global `fetch`

```bash
npm install @wowlette/sdk
```

## Quick start

```ts
import { Wowlette } from "@wowlette/sdk";

const wowlette = new Wowlette({ apiKey: process.env.WOWLETTE_API_KEY! });

// Send an SMS
const sent = await wowlette.sms.send({
  sender_id: "WOWLETTE",
  to: "+61412345678",
  message: "Hi Olivia, your order A-101 is ready for pickup.",
  reference: "order-A-101",
});
console.log(sent.messages?.[0]?.id, sent.segments, "part(s)");

// Award points at the counter and refresh the customer's wallet card
const purchase = await wowlette.wallet.pos.recordPurchase({
  phone: "+61412345678",
  amount: 24.5,
  invoiceId: "INV-2026-001",
});
console.log(`${purchase.points_awarded} points, balance ${purchase.new_points_balance}`);
```

Create an API key in the Wowlette app under Settings → API keys and choose what it may do: `sms:send`, `sms:read`, `loyalty:pos`, `loyalty:read`, `wallet:issue`. Keep it on your server or POS back office, never in a browser or a mobile app.

## SMS

```ts
// One message to up to 100 numbers, now or later
await wowlette.sms.send({
  sender_id: "WOWLETTE",
  to: ["+61412345678", "+64211234567"],
  message: "Sale starts Saturday. Members get 20% off.",
  schedule_at: "2027-01-10T09:00:00+11:00",
});

// A personalised campaign to up to 10,000 numbers
await wowlette.sms.sendBulk({
  sender_id: "WOWLETTE",
  name: "Order ready",
  message: "Hi {{name}}, order {{order}} is ready for pickup.",
  recipients: [
    { to: "+61412345678", vars: { name: "Olivia", order: "A-101" } },
    { to: "+393123456789", vars: { name: "Marco", order: "A-102" } },
  ],
});

// Delivery status
const msg = await wowlette.sms.get("msg_5iu6f43yfldhvqilzajrh2qq");
console.log(msg.status, msg.delivered_at);

// Campaigns and sender IDs
const page = await wowlette.sms.campaigns.get("cmp_df2jgawxjjy2bcoiwyvsentt", { page: 1, pageSize: 100 });
await wowlette.sms.campaigns.cancel("cmp_…"); // only before it starts sending
const senderIds = await wowlette.sms.senderIds.list();
```

### Test keys

A `wl_test_…` key goes through the same validation and returns the same responses as a live key, but nothing is delivered and no credits are used. Messages are marked `delivered` within seconds and carry `test: true`. The Loyalty and Wallet APIs don't have a test mode yet and refuse test keys; use a separate test organisation with a live key for them.

### Counting parts before you send

The SDK includes the counter the API bills with, so you can show the cost in your own UI:

```ts
import { countSegments, toPlainCharacters, canBecomePlain } from "@wowlette/sdk";

const info = countSegments("It’s ready – come in…");
// { encoding: "UCS-2", segments: 1, perSegment: 70, nonGsmChars: ["’", "–", "…"], … }

if (canBecomePlain(info)) {
  const plain = toPlainCharacters("It’s ready – come in…"); // "It's ready - come in..."
  countSegments(plain).encoding; // "GSM-7": 160 characters per part again
}
```

## Loyalty cards at the point of sale

The Wallet API's POS endpoints award or redeem points and update the card on the customer's phone in one call. Identify the customer by `phone` or by the `barcodeValue` scanned from their card; staff can also type the Member ID printed on it.

```ts
// Who is this?
const found = await wowlette.wallet.pos.resolve({ barcodeValue: "100245" });
if (!found.exists) {
  // Enrol in under 3 seconds: first name and mobile. The card link is sent by SMS/email as your settings say.
  const { member, pass, publicInstallUrl } = await wowlette.wallet.pos.enroll({
    phone: "+61412345678",
    firstName: "Olivia",
    cardTemplateId: "cmv960es90000i5xl50iyz9p2-loyalty-points",
  });
}

// Earn
const purchase = await wowlette.wallet.pos.recordPurchase({ phone: "+61412345678", amount: 42, invoiceId: "INV-2026-002" });

// Redeem: the customer gets a 4-digit PIN by SMS and reads it out
const started = await wowlette.wallet.pos.redemptions.initiate({ phone: "+61412345678", pointsToRedeem: 200 });
const done = await wowlette.wallet.pos.redemptions.confirm({ phone: "+61412345678", redemptionId: started.redemption_id!, pin: "4821" });
console.log(`Take $${done.discount_applied_amount} off the bill`);
```

### Cards

```ts
const pass = await wowlette.wallet.passes.get("cmw3k9q2d0001");
const pkpass = await wowlette.wallet.passes.applePass(pass.id!); // Uint8Array; serve as application/vnd.apple.pkpass
const saveUrl = await wowlette.wallet.passes.googleSaveUrl(pass.id!); // "Save to Google Wallet" link
await wowlette.wallet.passes.adjustBalance(pass.id!, { pointsDelta: 50 }); // a goodwill bonus
await wowlette.wallet.passes.void(pass.id!);
```

### Branches, the earning rule, refunds and corrections

These live on the Loyalty API, whose fields are `snake_case` and whose responses come wrapped in `{ status, data }`.

```ts
const me = await wowlette.loyalty.verifyKey(); // which business this key belongs to

await wowlette.loyalty.config.update({ points_earned: 1, spend_amount: 1 }); // 1 point per $1

const branch = await wowlette.loyalty.branches.create({
  branch_code: "BRIGHTON",
  branch_name: "Brighton",
  latitude: -37.9185,
  longitude: 144.9999, // Apple Wallet shows the card on the lock screen near here
});

// A member's record and balance
const lookup = await wowlette.loyalty.customers.lookup("+61412345678");

// Correct or refund a purchase recorded with an invoice_id
await wowlette.loyalty.transactions.refund({ invoice_id: "INV-2026-002", amount: 0 }); // fully refunded
const tx = await wowlette.loyalty.transactions.get("6c0f2b9e-…");
await wowlette.loyalty.transactions.update("6c0f2b9e-…", { amount: 38 });
```

## Webhooks

Instead of polling, let Wowlette call you. Register an HTTPS endpoint (here, or in the app under Settings → Webhooks) and it receives a signed JSON POST when a customer joins, points or stamps are earned or redeemed, a text is delivered or fails, or a bulk send completes. Webhooks are part of the Business plan.

```ts
const hook = await wowlette.webhooks.create({
  url: "https://example.com/wowlette/webhook",
  events: ["loyalty.points.earned", "loyalty.member.enrolled", "sms.delivered"], // or ["*"]
});
console.log(hook.secret); // whsec_…, shown once: keep it with your server's secrets

await wowlette.webhooks.test(hook.id); // queues a "ping" so you can check your handler
const recent = await wowlette.webhooks.deliveries(hook.id);
await wowlette.webhooks.redeliver(hook.id, recent[0].id);
const { secret } = await wowlette.webhooks.rotateSecret(hook.id);
const catalogue = await wowlette.webhooks.eventTypes();
```

Each delivery carries a `Wowlette-Signature` header, an HMAC-SHA256 of the timestamp and the raw body. `verifyWebhook` checks it in constant time, rejects deliveries older than five minutes, and returns the typed event. Give it the **raw** request bytes, not re-serialised JSON.

```ts
import express from "express";
import { verifyWebhook, WebhookSignatureError } from "@wowlette/sdk";

app.post("/wowlette/webhook", express.raw({ type: "application/json" }), async (req, res) => {
  try {
    const event = await verifyWebhook(req.body, req.header("Wowlette-Signature"), process.env.WOWLETTE_WEBHOOK_SECRET!);
    if (event.type === "loyalty.points.earned") queue.add("sync-crm", event.data);
    res.sendStatus(204); // any 2xx within 10 s; do the work afterwards
  } catch (e) {
    res.status(e instanceof WebhookSignatureError ? 400 : 500).end();
  }
});
```

`event.id` is stable across retries, so remembering the ids you've handled makes repeats harmless. Failed deliveries are retried for about a day; an endpoint that fails for three days is turned off and says so in the app. The full event list and payloads: [wowlette.com/docs/webhooks](https://wowlette.com/docs/webhooks/).

## Errors

Every failure is a `WowletteError` with the HTTP `status`, a stable `code`, a readable `message`, the `field` at fault for validation errors, the response as `details`, and the `requestId` to quote to support. Network failures and timeouts are `WowletteConnectionError` with `status: 0`.

```ts
import { WowletteError } from "@wowlette/sdk";

try {
  await wowlette.sms.send({ sender_id: "WOWLETTE", to: "0412", message: "Hi" });
} catch (e) {
  if (e instanceof WowletteError) {
    switch (e.code) {
      case "validation_failed":        console.error(`Fix ${e.field}: ${e.message}`); break;
      case "sender_id_not_approved":   // ask the merchant to register a sender ID
      case "rate_limited":             // wait e.retryAfterMs
      case "invalid_api_key":
      default:                         console.error(e.status, e.code, e.message, e.requestId);
    }
  } else throw e;
}
```

Codes the APIs send include `invalid_api_key`, `insufficient_scope`, `sender_id_not_approved`, `trial_recipient_not_allowed`, `not_found`, `not_cancellable`, `rate_limited`, `idempotency_key_reused`, `request_in_progress`, and the Loyalty API's redemption codes such as `redemption_invalid_pin` and `redemption_expired`. When an API gives no code, the SDK derives one from the status: `bad_request`, `unauthorized`, `forbidden`, `not_found`, `conflict`, `payload_too_large`, `validation_failed`, `rate_limited`, `server_error`.

## Retries and idempotency

Networks fail, and a timed-out request may or may not have reached Wowlette. The SDK's policy:

- **GET requests** are retried on network errors, timeouts, `429` and `5xx`, with exponential backoff and the `Retry-After` header when given. Default: 2 retries, so 3 attempts.
- **SMS sends** (`sms.send`, `sms.sendBulk`) are retried too, because the SDK sends an `Idempotency-Key` with every one. Pass your own key, such as an order ID plus the event, to make repeats from your side safe as well: the same key and body within 24 hours returns the first response and never sends twice.
- **Purchases, enrolments and redemptions** are not retried automatically. They don't take an idempotency key yet, so a repeat could award points twice. If one times out, `resolve` the customer or `get` the transaction and compare before sending again, and always pass an invoice ID so it can be corrected later.

```ts
const wowlette = new Wowlette({
  apiKey: "wl_live_…",
  timeoutMs: 15_000, // default 30 s
  maxRetries: 3,     // default 2
  userAgent: "my-pos/4.2", // appended to the User-Agent
  fetch: myFetch,    // a proxy, an agent, or a mock in tests
});

await wowlette.sms.send(body, { idempotencyKey: `order-${order.id}-ready`, timeoutMs: 5_000, signal: controller.signal });
```

## TypeScript

Every request and response is typed. Friendly aliases cover the common shapes (`SendSmsRequest`, `PurchaseResult`, `Pass`, `Branch`, …) and the raw OpenAPI types are exported as `SmsApi`, `LoyaltyApi` and `WalletApi` for anything else:

```ts
import type { SendResult, Pass, LoyaltyApi } from "@wowlette/sdk";
type LookupData = LoyaltyApi.components["schemas"]["CustomerLookupResponse"];
```

The SMS and Wallet APIs use the field names shown above (`sender_id`, `schedule_at`; `firstName`, `invoiceId`); the Loyalty API is `snake_case` throughout. The SDK keeps each API's names so the docs at [wowlette.com/docs](https://wowlette.com/docs/) always match your code.

## Documentation

- [API overview and authentication](https://wowlette.com/docs/)
- [SMS API reference](https://wowlette.com/docs/api/sms/) · [Loyalty API reference](https://wowlette.com/docs/api/loyalty/) · [Wallet API reference](https://wowlette.com/docs/api/wallet/)
- [Errors](https://wowlette.com/docs/errors/) · [Retries and idempotency](https://wowlette.com/docs/idempotency/) · [Webhooks](https://wowlette.com/docs/webhooks/)
- [Pricing](https://wowlette.com/pricing/): plans include SMS credits every month; wallet cards are included

## Contributing

```bash
npm install
npm test         # unit tests against a mocked fetch
npm run typecheck
npm run build    # ESM + CJS + .d.ts into dist/
npm run gen      # regenerate src/generated from openapi/ (add --pull to fetch the latest documents first)
```

Issues and pull requests are welcome. For account or delivery questions, contact support from the Wowlette app.

## License

MIT © Quintessence Visionary Studio Pty Ltd
