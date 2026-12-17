// scripts/sessions/export-propwire-session.ts
// Saves a signed-in Propwire cookie to propwire-session.json (git-ignored) for
// src/scrapers/propwire/propwire.oxylabs.ts. Run it again when deals:lookup
// reports "Propwire session expired".
//
//   npm run session:propwire
import * as fs from "fs";
import * as readline from "readline";
import { PROPWIRE_SESSION_FILE } from "../../src/scrapers/propwire/propwire.oxylabs";

console.log("=======================================================");
console.log("Sign in to propwire.com in Chrome, then press F12 and either:");
console.log("");
console.log(" A. Application tab → Cookies → https://propwire.com →");
console.log("    click 'propwire_session' and copy its Value; or");
console.log(" B. Network tab → reload → click the first request (the page");
console.log("    itself) → Request Headers → copy the whole 'cookie' value.");
console.log("");
console.log("Paste it below (here in the terminal, not in a chat).");
console.log("=======================================================\n");

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
rl.question("propwire_session value or whole cookie: ", (raw) => {
  rl.close();
  let cookie = raw.trim().replace(/^cookie:\s*/i, "");
  if (!cookie) {
    console.log("Nothing pasted. Exiting.");
    process.exit(1);
  }
  // A bare value (no "name=") is the propwire_session cookie on its own
  if (!cookie.includes("=") || !/[=;]/.test(cookie.slice(0, 60))) cookie = `propwire_session=${cookie}`;
  if (!/(?:^|;\s*)propwire_session=/.test(cookie)) {
    console.log("That has no propwire_session, so Propwire would treat the server as signed out.");
    console.log("Copy the propwire_session value from Application → Cookies (option A) and try again.");
    process.exit(1);
  }
  fs.writeFileSync(PROPWIRE_SESSION_FILE, JSON.stringify({ cookie, savedAt: new Date().toISOString() }, null, 2));
  console.log(`\nSaved to ${PROPWIRE_SESSION_FILE}.`);
  console.log("Check it with: npm run deals:lookup -- data/deals/candidates-<date>.csv");
});
