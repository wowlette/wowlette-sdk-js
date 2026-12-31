// Send one SMS and wait for its delivery status.
//   WOWLETTE_API_KEY=wl_test_… npx tsx examples/send-sms.ts +61412345678
import { countSegments, Wowlette, WowletteError } from "@wowlette/sdk";

const wowlette = new Wowlette({ apiKey: process.env.WOWLETTE_API_KEY! });
const to = process.argv[2] ?? "+61412345678";
const message = "Hi Olivia, your order A-101 is ready for pickup. Open till 8pm today.";

const parts = countSegments(message);
console.log(`${parts.segments} part(s), ${parts.encoding}`);

try {
  // On a free trial, use the shared trial sender ID (the one with trial: true).
  const senderIds = await wowlette.sms.senderIds.list();
  const sender = senderIds.find((s) => s.status === "approved") ?? senderIds[0];
  if (!sender?.mask) throw new Error("No sender ID yet. Register one in the Wowlette app.");

  const sent = await wowlette.sms.send(
    { sender_id: sender.mask, to, message, reference: "order-A-101" },
    { idempotencyKey: "order-A-101-ready" },
  );
  const id = sent.messages?.[0]?.id;
  console.log(`queued as ${id} (test: ${sent.test})`);

  for (let i = 0; i < 10 && id; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    const m = await wowlette.sms.get(id);
    console.log(m.status);
    if (m.status === "delivered" || m.status === "failed") break;
  }
} catch (e) {
  if (e instanceof WowletteError) console.error(`${e.status} ${e.code}: ${e.message} (request ${e.requestId ?? "n/a"})`);
  else throw e;
}
