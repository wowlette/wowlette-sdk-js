// Regenerates src/generated/*.ts from the OpenAPI documents in openapi/.
// The documents are the ones published at https://wowlette.com/openapi/;
// `npm run gen -- --pull` fetches fresh copies first.
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const specs = [
  ["sms", "sms.yaml"],
  ["loyalty", "loyalty.json"],
  ["wallet", "wallet.yaml"],
];

if (process.argv.includes("--pull")) {
  for (const [, file] of specs) {
    const res = await fetch(`https://wowlette.com/openapi/${file}`);
    if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`);
    writeFileSync(resolve(root, "openapi", file), await res.text());
    console.log(`pulled openapi/${file}`);
  }
}

for (const [name, file] of specs) {
  execFileSync(
    "npx",
    ["openapi-typescript", resolve(root, "openapi", file), "-o", resolve(root, "src/generated", `${name}.ts`), "--root-types", "--root-types-no-schema-prefix", "--alphabetize", "--default-non-nullable", "false"],
    { stdio: "inherit", cwd: root },
  );
}
