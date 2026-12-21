// scripts/browser-scrape/list-5-creative-finance/3-import/import-list5.ts
// ─────────────────────────────────────────────────────────────────────────────
// Imports the rows a List #5 browser script copied (../2-scrape/list5-*.js)
// into List #5 (Creative Finance Deals).
//
//   npm run list5:import -- "C:/Users/USER/Downloads/list5-zillow.tsv"
//   npm run list5:import -- <file> --dry-run      # report only, writes nothing
//
// The file may be tab-separated (what the scripts copy) or comma-separated.
// Each row goes through the server's own List #5 routing (core/lead-router.ts):
// a creative financing keyword that isn't negated, the target states and
// ZIPs, single family or duplex, 4+ beds, 2+ baths, and a high school rating
// of 3+ (looked up on Redfin when the row has none; unknown still passes).
// Rows already on List #5 (same house, or in the dedupe store) are skipped.
// ─────────────────────────────────────────────────────────────────────────────
import "dotenv/config";
import "../../../../src/utils/env-files-init";
import * as fs from "fs";
import * as path from "path";
import { google } from "googleapis";
import { resolveAduTab, tabRange, writeAduResearchToSheets } from "../../../../src/utils/google-sheets";
import { AduDedupeTracker } from "../../../../src/scrapers/property-purchase-research/core/adu-dedupe-tracker";
import { routeLead } from "../../../../src/scrapers/property-purchase-research/core/lead-router";
import { creativeCriteriaFailure, creativeMatches } from "../../../../src/scrapers/property-purchase-research/core/creative-financing";
import { AduResearchListing } from "../../../../src/scrapers/property-purchase-research/core/adu-research.parser";
import { SERVER_ROOT } from "../../../../src/utils/server-root";
import { prisma } from "../../../../src/db/client";
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { sheetKeys } = require(path.join(SERVER_ROOT, "scripts/sheets/console-sheet-keys"));

const KEY_FILE = path.join(SERVER_ROOT, "amazing-properties-447020-b2f3946f4b3e.json");

/** Rows of a tab- or comma-separated file, keyed by its header row. */
function parseTable(text: string): Record<string, string>[] {
  const firstLine = text.split(/\r?\n/, 1)[0];
  const sep = firstLine.includes("\t") ? "\t" : ",";
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && !cell) quoted = true;
    else if (ch === sep) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [header, ...body] = rows.filter((r) => r.some((c) => c.trim()));
  return body.map((r) => Object.fromEntries(header.map((h, i) => [h.trim(), (r[i] ?? "").trim()])));
}

const num = (s?: string) => {
  const n = Number(String(s ?? "").replace(/[$,]/g, ""));
  return Number.isFinite(n) && n > 0 ? n : undefined;
};

/** Keys of every home already on List #5. */
async function listFiveKeys(): Promise<Set<string>> {
  const auth = new google.auth.GoogleAuth({ keyFile: KEY_FILE, scopes: ["https://www.googleapis.com/auth/spreadsheets.readonly"] });
  const sheets = google.sheets({ version: "v4", auth });
  const tab = await resolveAduTab(sheets, "creative");
  const values: string[][] =
    (await sheets.spreadsheets.values.get({ spreadsheetId: tab.spreadsheetId, range: tabRange(tab.title, "A:Z") })).data.values ?? [];
  const keys = new Set<string>();
  let a = 3, z = 6;
  for (const r of values) {
    if ((r[0] || "").trim() === "Date Found") { a = r.indexOf("Address"); z = r.findIndex((c) => /^zip/i.test(c)); continue; }
    for (const k of sheetKeys(r[a], z >= 0 ? r[z] : undefined, r.find((c) => /^https?:\/\//.test(String(c))))) keys.add(k);
  }
  return keys;
}

function toListing(r: Record<string, string>): AduResearchListing {
  const url = r.Link ?? "";
  const source = /zillow/i.test(url) ? "zillow-creative" : /creativelisting/i.test(url) ? "creative-listing-adu"
    : /redfin/i.test(url) ? "redfin-adu" : /coldwellbanker/i.test(url) ? "coldwellbanker-adu" : String(r.Source || "console").toLowerCase();
  return {
    source,
    status: "Active",
    address: r.Address,
    title: r.Address,
    city: r.City || undefined,
    state: r.State,
    zip: r.Zip,
    price: num(r.Price),
    bedrooms: num(r.Beds),
    totalBedrooms: num(r.Beds),
    bathrooms: num(r.Baths),
    squareFeet: num(r.SqFt),
    yearBuilt: num(r["Year Built"]),
    homeType: r["Home Type"] || undefined,
    units: num(r.Units),
    schoolRating: r["School Rating"] || undefined,
    description: r.Description || undefined,
    ownerName: r.Seller || undefined,
    ownerPhone: r["Seller Phone"] || undefined,
    ownerEmail: r["Seller Email"] || undefined,
    marketStatus: r["Market Status"] || undefined,
    url,
    // List #5 only: Tool 1/Tool 2 have their own scripts and import
    creativeOnly: true,
  } as unknown as AduResearchListing;
}

(async () => {
  const file = process.argv.slice(2).find((a) => !a.startsWith("--"));
  const dryRun = process.argv.includes("--dry-run");
  if (!file || !fs.existsSync(file)) {
    console.error('Usage: npm run list5:import -- "<file from a list5 browser script>" [--dry-run]');
    process.exit(1);
  }
  const records = parseTable(fs.readFileSync(file, "utf8"));
  console.log(`${path.basename(file)}: ${records.length} row(s)${dryRun ? " — DRY RUN, nothing is written" : ""}`);

  const onSheet = await listFiveKeys();
  // A dry run must not record anything in the dedupe store
  const tracker = dryRun ? ({ track: async () => true } as unknown as AduDedupeTracker) : new AduDedupeTracker();
  const toWrite: AduResearchListing[] = [];
  const skipped: Record<string, number> = {};
  const skip = (why: string, address: string) => {
    skipped[why] = (skipped[why] ?? 0) + 1;
    console.log(`  skip (${why}): ${address}`);
  };

  for (const r of records) {
    const listing = toListing(r);
    const label = listing.address || listing.url || "(no address)";
    if (sheetKeys(listing.address, listing.zip, listing.url).some((k: string) => onSheet.has(k))) { skip("already on List #5", label); continue; }
    if (!creativeMatches(listing).length) { skip("no creative keyword (or it is negated)", label); continue; }
    const before = creativeCriteriaFailure(listing, { requireKnown: true });
    if (before) { skip(before, label); continue; }
    const written = await routeLead(listing, tracker, { main: () => {}, strict: () => {}, creative: (l) => { toWrite.push(l); } }, "[list5-import]");
    if (!written) { skip("List #5 rules or dedupe (see the line above)", label); continue; }
    for (const k of sheetKeys(listing.address, listing.zip, listing.url)) onSheet.add(k);
    console.log(`  ✓ ${label}${listing.schoolRating ? ` — HS ${listing.schoolRating}` : ""}`);
  }

  console.log(`\nNew for List #5: ${toWrite.length} | skipped: ${JSON.stringify(skipped)}`);
  if (dryRun) console.log("Dry run — nothing written.");
  else if (toWrite.length) {
    await writeAduResearchToSheets(toWrite, "creative");
    console.log(`✓ Wrote ${toWrite.length} row(s) to List #5.`);
  }
  await prisma.$disconnect().catch(() => {});
  process.exit(0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
