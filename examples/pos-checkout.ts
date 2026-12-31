// A checkout at the counter: find or enrol the customer, award points for the
// bill, and redeem points with the PIN the customer reads out.
//   WOWLETTE_API_KEY=wl_live_… CARD_TEMPLATE_ID=… npx tsx examples/pos-checkout.ts
import { Wowlette } from "@wowlette/sdk";

const wowlette = new Wowlette({ apiKey: process.env.WOWLETTE_API_KEY! });
const phone = "+61412345678";
const bill = 42.5;

// 1. Who is this? (phone typed, or barcodeValue scanned from the card)
let customer = await wowlette.wallet.pos.resolve({ phone });

// 2. New customer: first name and mobile, done. The card link goes out by SMS.
if (!customer.exists) {
  const enrolled = await wowlette.wallet.pos.enroll({ phone, firstName: "Olivia", cardTemplateId: process.env.CARD_TEMPLATE_ID! });
  console.log(`enrolled ${enrolled.member?.fullName}, card at ${enrolled.publicInstallUrl}`);
  customer = await wowlette.wallet.pos.resolve({ phone });
}
console.log(`${customer.loyalty?.first_name} has ${customer.loyalty?.points_balance} points`);

// 3. Earn on this bill. Always pass your invoice number.
const purchase = await wowlette.wallet.pos.recordPurchase({ phone, amount: bill, invoiceId: `INV-${Date.now()}` });
console.log(`+${purchase.points_awarded} points, balance ${purchase.new_points_balance}`);

// 4. Redeem 200 points: the customer gets a PIN by SMS and reads it out.
if ((purchase.new_points_balance ?? 0) >= 200) {
  const started = await wowlette.wallet.pos.redemptions.initiate({ phone, pointsToRedeem: 200 });
  const pin = await askCashier("PIN from the customer's phone: ");
  const done = await wowlette.wallet.pos.redemptions.confirm({ phone, redemptionId: started.redemption_id!, pin });
  console.log(`take $${done.discount_applied_amount} off the bill; balance ${done.new_points_balance}`);
}

async function askCashier(prompt: string): Promise<string> {
  const { createInterface } = await import("node:readline/promises");
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(prompt);
  rl.close();
  return answer.trim();
}
