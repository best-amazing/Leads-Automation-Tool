// src/utils/env-files.ts
// ─────────────────────────────────────────────────────────────────────────────
// On a host where files can't be uploaded (Render and similar), the files the
// scrapers read are passed as base64 env values and written out at start-up.
// A file that already exists is left alone, so a session the server refreshed
// itself is not overwritten.
//
//   GOOGLE_SERVICE_ACCOUNT_KEY_B64 → amazing-properties-447020-b2f3946f4b3e.json
//   INVESTORLIFT_SESSION_B64       → investorlift-session.json
//   PROPWIRE_SESSION_B64           → propwire-session.json
//
// Make a value with: npm run env:server (writes .env.server from .env + files).
// ─────────────────────────────────────────────────────────────────────────────
import * as fs from "fs";
import * as path from "path";

import { SERVER_ROOT } from "./server-root";

export { SERVER_ROOT };

export const ENV_FILES: Record<string, string> = {
  GOOGLE_SERVICE_ACCOUNT_KEY_B64: "amazing-properties-447020-b2f3946f4b3e.json",
  INVESTORLIFT_SESSION_B64: "investorlift-session.json",
  PROPWIRE_SESSION_B64: "propwire-session.json",
};

let done = false;

/** Writes each file whose env value is set and which doesn't exist yet. */
export function writeEnvFiles(): string[] {
  if (done) return [];
  done = true;
  const written: string[] = [];
  for (const [key, file] of Object.entries(ENV_FILES)) {
    const b64 = process.env[key]?.trim();
    const target = path.join(SERVER_ROOT, file);
    if (!b64 || fs.existsSync(target)) continue;
    try {
      const text = Buffer.from(b64, "base64").toString("utf8");
      JSON.parse(text); // every one of these files is JSON
      fs.writeFileSync(target, text, { mode: 0o600 });
      written.push(file);
    } catch (err) {
      console.error(`[env-files] ${key} is not valid base64 JSON: ${err instanceof Error ? err.message : err}`);
    }
  }
  if (written.length) console.log(`[env-files] wrote ${written.join(", ")} from env`);
  return written;
}
