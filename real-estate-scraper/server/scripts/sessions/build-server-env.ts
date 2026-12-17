// scripts/sessions/build-server-env.ts
// ─────────────────────────────────────────────────────────────────────────────
// Builds .env.server (git-ignored): everything in .env, plus the files the
// server can't have uploaded, as base64 values that src/utils/env-files.ts
// writes back out at start-up:
//   the Google service-account key, investorlift-session.json, propwire-session.json
// Paste the result into the host's environment settings.
//
//   npm run env:server
//
// Prints only key names and warnings, never values. Run it again after
// refreshing a sign-in (session:investorlift, session:propwire).
// ─────────────────────────────────────────────────────────────────────────────
import * as fs from "fs";
import * as path from "path";
import { ENV_FILES, SERVER_ROOT } from "../../src/utils/env-files";

const OUT = path.join(SERVER_ROOT, ".env.server");
/** Local-only keys: a path on this machine means nothing on the server. */
const DROP = new Set(["GOOGLE_SERVICE_ACCOUNT_KEY_PATH", "INVESTORLIFT_SESSION_FILE"]);

const values = new Map<string, string>();
const envText = fs.readFileSync(path.join(SERVER_ROOT, ".env"), "utf8");
for (const line of envText.split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/);
  if (!m || DROP.has(m[1])) continue;
  values.set(m[1], m[2].trim()); // a later line wins, as with dotenv
}

const warnings: string[] = [];
for (const [key, file] of Object.entries(ENV_FILES)) {
  const p = path.join(SERVER_ROOT, file);
  if (!fs.existsSync(p)) {
    warnings.push(`${key}: ${file} not found here, left ${values.get(key) ? "as in .env" : "out"}`);
    continue;
  }
  const text = fs.readFileSync(p, "utf8");
  JSON.parse(text);
  values.set(key, Buffer.from(text).toString("base64"));
}

for (const [k, v] of values) {
  const bare = v.replace(/^["']|["']$/g, "");
  if (/localhost|127\.0\.0\.1|(?<![A-Za-z])[A-Za-z]:[\\/]|\/mnt\/c\//i.test(bare)) warnings.push(`${k}: points at this machine, change it for the server`);
}

const lines = [...values].map(([k, v]) => `${k}=${v}`);
fs.writeFileSync(OUT, lines.join("\n") + "\n", { mode: 0o600 });
console.log(`Wrote ${values.size} values to ${OUT}`);
console.log(`Files included: ${Object.keys(ENV_FILES).filter((k) => !warnings.some((w) => w.startsWith(k + ":"))).join(", ")}`);
if (warnings.length) console.log("Check:\n  " + warnings.join("\n  "));
