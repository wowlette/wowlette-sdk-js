// Serve a member's wallet card from your own domain: the .pkpass for iPhones
// and a redirect to the Google Wallet save link for Android.
//   WOWLETTE_API_KEY=wl_live_… npx tsx examples/wallet-card-server.ts
//   then open http://localhost:3000/card/<passId>/apple or /google
import { createServer } from "node:http";
import { Wowlette, WowletteError } from "@wowlette/sdk";

const wowlette = new Wowlette({ apiKey: process.env.WOWLETTE_API_KEY! });

createServer(async (req, res) => {
  const m = /^\/card\/([A-Za-z0-9_-]+)\/(apple|google)$/.exec(req.url ?? "");
  if (!m) { res.writeHead(404).end("not found"); return; }
  const [, passId, wallet] = m;
  try {
    if (wallet === "apple") {
      const bytes = await wowlette.wallet.passes.applePass(passId!);
      res.writeHead(200, { "Content-Type": "application/vnd.apple.pkpass", "Content-Disposition": `attachment; filename="${passId}.pkpass"` });
      res.end(Buffer.from(bytes));
    } else {
      const url = await wowlette.wallet.passes.googleSaveUrl(passId!);
      res.writeHead(302, { Location: url }).end();
    }
  } catch (e) {
    const status = e instanceof WowletteError && e.status ? e.status : 502;
    res.writeHead(status, { "Content-Type": "text/plain" }).end(e instanceof Error ? e.message : "error");
  }
}).listen(3000, () => console.log("http://localhost:3000/card/<passId>/apple"));
