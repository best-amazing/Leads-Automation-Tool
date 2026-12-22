// scripts/update-console-skiplists.ts
// Writes the listings already in the sheets and persistent dedupe store into every browser-console
// script, so a run skips what we already have instead of returning it again.
//
//   npm run console:skiplists
//
// Each sheet's browser scripts (scripts/browser-scrape/<sheet>/) get that
// sheet's listings: Tool 1, Tool 2, List #5, and the off-market deals already
// in the Team JED "Automated Deal Sourcing" tab. The list goes between the @skiplist-start / @skiplist-end markers;
// run this before pasting a script so the list is current.
import "dotenv/config";
import * as fs from "fs";
import * as path from "path";
import { google } from "googleapis";
import { resolveAduTab, tabRange } from "../../src/utils/google-sheets";
import { prisma } from "../../src/db/client";
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { sheetKeys } = require("./console-sheet-keys");

const KEY_FILE = path.join(__dirname, "..", "..", "amazing-properties-447020-b2f3946f4b3e.json");
const START = "// @skiplist-start";
let dealsTitle = "";
const END = "// @skiplist-end";

async function tabKeys(sheets: any, target: "main" | "strict" | "creative"): Promise<{ title: string; keys: string[]; rows: number }> {
  const tab = await resolveAduTab(sheets, target);
  const values: string[][] =
    (await sheets.spreadsheets.values.get({ spreadsheetId: tab.spreadsheetId, range: tabRange(tab.title, "A:Z") })).data.values ?? [];
  const keys = new Set<string>();
  let addrCol = 5, zipCol = 6, rows = 0;
  for (const r of values) {
    if ((r[0] || "").trim() === "Date Found") {
      addrCol = r.indexOf("Address");
      zipCol = r.findIndex((c) => /^zip/i.test(c));
      continue;
    }
    if (!/^\d{1,2}\/\d{1,2}\/\d{4}/.test((r[0] || "").trim())) continue;
    rows++;
    const url = r.find((c) => /^https?:\/\//.test(String(c))) ?? "";
    for (const k of sheetKeys(r[addrCol], zipCol >= 0 ? r[zipCol] : undefined, url)) keys.add(k);
  }

  // Also include dedupe keys from PostgreSQL AduDedupeKey table
  try {
    const dbRows = await prisma.aduDedupeKey.findMany({ select: { dedupKey: true } });
    for (const { dedupKey } of dbRows) {
      // Tool 1's keys have no prefix; Tool 2's start "strict|", List #5's "creative|"
      const scope = /^(strict|creative)\|/.exec(dedupKey)?.[1] ?? "main";
      if (scope !== target) continue;
      const raw = scope === "main" ? dedupKey : dedupKey.slice(scope.length + 1);
      const [street, zip] = raw.split("|");
      if (street && zip) {
        keys.add(`d:${street}|${zip}`);
        const m = street.match(/^\s*([a-z]?\d+)[a-z]?(?:\s*(?:-|&|and)\s*\d+[a-z]?)?\s+(.*)$/);
        const word = m && m[2]?.split(/\s+/).find((w: string) => w && !/^(n|s|e|w|ne|nw|se|sw|north|south|east|west)$/.test(w));
        if (word) keys.add(`a:${m[1]} ${word}|${zip}`);
      }
    }
  } catch (err) {
    console.warn("Could not query AduDedupeKey table from database:", err);
  }

  return { title: tab.title, keys: [...keys].sort(), rows };
}

/** Deals already recorded in the Team JED deals tab (DEALS_SPREADSHEET_ID / DEALS_SHEET_GID). */
async function dealsTabKeys(sheets: any): Promise<{ title: string; keys: string[]; rows: number } | undefined> {
  const spreadsheetId = process.env.DEALS_SPREADSHEET_ID?.trim();
  if (!spreadsheetId) return undefined;
  const gid = process.env.DEALS_SHEET_GID?.trim() ? Number(process.env.DEALS_SHEET_GID) : undefined;
  const name = process.env.DEALS_SHEET_NAME?.trim() || "Deals";
  const meta = await sheets.spreadsheets.get({ spreadsheetId, fields: "sheets.properties(sheetId,title)" });
  const tabs = (meta.data.sheets ?? []).map((t: any) => t.properties ?? {});
  const tab = tabs.find((p: any) => gid !== undefined && p.sheetId === gid) ?? tabs.find((p: any) => p.title === name);
  if (!tab) return { title: name, keys: [], rows: 0 };
  const values: string[][] =
    (await sheets.spreadsheets.values.get({ spreadsheetId, range: tabRange(tab.title, "A:AZ") })).data.values ?? [];
  // The header may sit under an instructions row (as on the Team JED tab)
  const headerRow = Math.max(0, values.slice(0, 5).findIndex((r) => r.includes("Address")));
  const [header = [], ...body] = values.slice(headerRow);
  const addrCol = header.indexOf("Address"), zipCol = header.indexOf("Zip"), linkCol = header.indexOf("Link");
  const keys = new Set<string>();
  let rows = 0;
  for (const r of body) {
    if (!r[addrCol] || r[addrCol] === "Address") continue; // skip the header copies between days
    rows++;
    for (const k of sheetKeys(r[addrCol], zipCol >= 0 ? r[zipCol] : undefined, linkCol >= 0 ? r[linkCol] : undefined)) keys.add(k);
  }
  return { title: tab.title, keys: [...keys].sort(), rows };
}

function block(indent: string, source: string, keys: string[]): string {
  const lines = [];
  // One store per sheet, so running one sheet's script doesn't hide listings from another's in the same tab
  const seenKey = `__antigravity_seen_listings:${source}`;
  for (let i = 0; i < keys.length; i += 8) lines.push(`${indent}  ${keys.slice(i, i + 8).map((k) => JSON.stringify(k)).join(", ")},`);
  return [
    `${indent}${START} — generated by \`npm run console:skiplists\`; don't edit by hand`,
    `${indent}// Listings already in "${source}"${source === dealsTitle ? "" : " + dedupe store"} (${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC) — skipped`,
    `${indent}const SKIP_KEYS = new Set([`,
    ...lines,
    `${indent}]);`,
    `${indent}const sheetKeys = ${sheetKeys.toString().replace(/\n/g, `\n${indent}`)};`,
    `${indent}const alreadyInSheet = (address, zip, url) => sheetKeys(address, zip, url).some((k) => SKIP_KEYS.has(k));`,
    `${indent}// Also load any listings already seen in this browser tab/session`,
    `${indent}try {`,
    `${indent}  const _prevSeen = JSON.parse(sessionStorage.getItem(${JSON.stringify(seenKey)}) || "[]");`,
    `${indent}  if (Array.isArray(_prevSeen)) _prevSeen.forEach((k) => SKIP_KEYS.add(k));`,
    `${indent}} catch {}`,
    `${indent}const markSeen = (address, zip, url) => {`,
    `${indent}  try {`,
    `${indent}    const ks = sheetKeys(address, zip, url);`,
    `${indent}    ks.forEach((k) => SKIP_KEYS.add(k));`,
    `${indent}    const _prev = JSON.parse(sessionStorage.getItem(${JSON.stringify(seenKey)}) || "[]");`,
    `${indent}    const _merged = [...new Set([..._prev, ...ks])].slice(-5000);`,
    `${indent}    sessionStorage.setItem(${JSON.stringify(seenKey)}, JSON.stringify(_merged));`,
    `${indent}  } catch {}`,
    `${indent}};`,
    `${indent}${END}`,
  ].join("\n");
}

(async () => {
  const auth = new google.auth.GoogleAuth({ keyFile: KEY_FILE, scopes: ["https://www.googleapis.com/auth/spreadsheets.readonly"] });
  const sheets = google.sheets({ version: "v4", auth });
  const main = await tabKeys(sheets, "main");
  const strict = await tabKeys(sheets, "strict");
  console.log(`${main.title}: ${main.rows} listings → ${main.keys.length} keys (sheet + DB)`);
  console.log(`${strict.title}: ${strict.rows} listings → ${strict.keys.length} keys (sheet + DB)`);
  const creative = await tabKeys(sheets, "creative").catch((err) => {
    console.warn(`List #5 tab not read (${err.message}) — its scripts' skiplist is left as is`);
    return null;
  });
  if (creative) console.log(`${creative.title}: ${creative.rows} listings → ${creative.keys.length} keys (sheet + DB)`);
  const deals = await dealsTabKeys(sheets);
  if (deals) {
    dealsTitle = deals.title;
    console.log(`${deals.title}: ${deals.rows} deals → ${deals.keys.length} keys`);
  } else console.log("DEALS_SPREADSHEET_ID isn't set — the deals scripts' skiplist is left as is");

  // [folder under scripts/, tab, only these files (all .js when omitted)]
  const folders: Array<[string, typeof main, string[]?]> = [
    ["browser-scrape/tool-1-adu-listings/2-scrape", main],
    ["browser-scrape/tool-2-under-200k/2-scrape", strict],
    ["console/tools", strict, ["zillow-tab2-checker.js", "realtor-tab2-checker.js"]],
    ...(creative ? ([["browser-scrape/list-5-creative-finance/2-scrape", creative]] as Array<[string, typeof main]>) : []),
    ...(deals
      ? ([
          ["browser-scrape/automated-deal-sourcing/2-scrape", deals],
          ["browser-scrape/automated-deal-sourcing/3-zillow-check", deals],
        ] as Array<[string, typeof main]>)
      : []),
  ];
  for (const [folder, tab, only] of folders) {
    const dir = path.join(__dirname, "..", folder);
    for (const name of fs.readdirSync(dir).filter((f) => f.endsWith(".js") && (!only || only.includes(f))).sort()) {
      const file = path.join(dir, name);
      const src = fs.readFileSync(file, "utf8");
      const a = src.indexOf(START);
      const b = src.indexOf(END);
      if (a < 0 || b < 0) continue;
      const indent = src.slice(src.lastIndexOf("\n", a) + 1, a);
      const out = src.slice(0, a - indent.length) + block(indent, tab.title, tab.keys) + src.slice(b + END.length);
      fs.writeFileSync(file, out);
      console.log(`  ${folder}/${name}: ${tab.keys.length} keys from ${tab.title}`);
    }
  }
  process.exit(0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
