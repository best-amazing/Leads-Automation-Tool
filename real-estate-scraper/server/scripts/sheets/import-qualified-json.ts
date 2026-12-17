// scripts/import-qualified-json.ts
// Imports the qualified-listings-*.json file downloaded by the Tab 2 browser
// scanners (scripts/console/tab2-scanner/*) into the first research sheet.
//
//   npm run console:import:qualified -- "C:/Users/USER/Downloads/qualified-listings-realtor.json"
//   npm run console:import:qualified -- <file.json> --dry-run
//   npm run console:import:qualified -- <file.json> --no-db-dedupe
import "dotenv/config";
import * as fs from "fs";
import * as path from "path";
import { google } from "googleapis";
import { resolveAduTab, tabRange, writeAduResearchToSheets } from "../../src/utils/google-sheets";
import { AduDedupeTracker } from "../../src/scrapers/property-purchase-research/core/adu-dedupe-tracker";
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { sheetKeys } = require("./console-sheet-keys");

const KEY_FILE = path.join(__dirname, "..", "..", "amazing-properties-447020-b2f3946f4b3e.json");

const num = (s?: string) => {
  const n = Number(String(s ?? "").replace(/[$,]/g, ""));
  return Number.isFinite(n) && n > 0 ? n : undefined;
};

const year = (s?: string) => {
  const n = Number(String(s ?? "").trim());
  return Number.isInteger(n) && n >= 1800 && n <= 2100 ? n : undefined;
};

const sourceName = (s?: string) => {
  const v = String(s ?? "").trim().toLowerCase();
  if (!v) return "realtor-adu";
  return v.endsWith("-adu") ? v : `${v}-adu`;
};

function toListing(it: any): any {
  const lotAcres = num(it.lot);
  return {
    source: sourceName(it.source),
    status: it.status || "Active",
    address: it.address,
    zip: it.zip,
    price: num(it.price),
    bedrooms: num(it.beds),
    totalBedrooms: num(it.totalBedrooms) ?? num(it.beds),
    bathrooms: num(it.baths),
    squareFeet: num(it.sqft),
    lotSqft: lotAcres ? Math.round(lotAcres * 43_560) : undefined,
    units: num(it.units),
    yearBuilt: year(it.yearBuilt ?? it.year),
    schoolRating: it.schoolRating || undefined,
    daysOnMarket: num(it.dom),
    homeType: it.type || undefined,
    matchedKeyword: it.matchedKeyword || it.keyword || undefined,
    description: it.descriptionPreview || it.description || undefined,
    url: it.link,
    ownerName: it.ownerName || undefined,
    ownerPhone: it.phone || undefined,
    ownerEmail: it.email || undefined,
    deedTransferDate: it.deedDate || undefined,
  };
}

async function sheetKeySet(sheets: any, target: "main" | "strict"): Promise<Set<string>> {
  const tab = await resolveAduTab(sheets, target);
  const values: string[][] =
    (await sheets.spreadsheets.values.get({ spreadsheetId: tab.spreadsheetId, range: tabRange(tab.title, "A:Z") })).data.values ?? [];
  const keys = new Set<string>();
  let a = 5, z = 6;
  for (const r of values) {
    if ((r[0] || "").trim() === "Date Found") { a = r.indexOf("Address"); z = r.findIndex((c) => /^zip/i.test(c)); continue; }
    for (const k of sheetKeys(r[a], z >= 0 ? r[z] : undefined, r.find((c) => /^https?:\/\//.test(String(c))))) keys.add(k);
  }
  return keys;
}

(async () => {
  const file = process.argv.slice(2).find((a) => !a.startsWith("--"));
  const dryRun = process.argv.includes("--dry-run");
  const skipDbDedupe = process.argv.includes("--no-db-dedupe");
  if (!file || !fs.existsSync(file)) {
    console.error("Usage: npm run console:import:qualified -- <qualified-listings.json> [--dry-run] [--no-db-dedupe]");
    process.exit(1);
  }

  const records = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!Array.isArray(records)) {
    console.error(`${path.basename(file)}: expected a JSON array of listings`);
    process.exit(1);
  }
  console.log(`${path.basename(file)}: ${records.length} qualified row(s)`);

  const auth = new google.auth.GoogleAuth({ keyFile: KEY_FILE, scopes: ["https://www.googleapis.com/auth/spreadsheets"] });
  const sheets = google.sheets({ version: "v4", auth });
  const inMain = await sheetKeySet(sheets, "main");
  const tracker = new AduDedupeTracker();

  const toAdd: any[] = [];
  for (const record of records) {
    const listing = toListing(record);
    const keys: string[] = sheetKeys(listing.address, listing.zip, listing.url);
    if (keys.some((k) => inMain.has(k))) {
      console.log(`  skip (already in sheet): ${listing.address}`);
      continue;
    }
    if (!dryRun && !skipDbDedupe && !(await tracker.track(listing))) {
      console.log(`  skip (dedupe tracker): ${listing.address}`);
      continue;
    }
    toAdd.push(listing);
    keys.forEach((k) => inMain.add(k));
  }

  console.log(`Ready to append ${toAdd.length} listing(s) to the first sheet.`);
  if (dryRun) {
    console.log("Dry run — nothing written.");
    process.exit(0);
  }
  if (toAdd.length) {
    await writeAduResearchToSheets(toAdd, "main");
    console.log(`Wrote ${toAdd.length} listing(s) to the first sheet.`);
  }
  process.exit(0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
