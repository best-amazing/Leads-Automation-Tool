// scripts/deals/import-deals-csv.ts
// ─────────────────────────────────────────────────────────────────────────────
// Imports checked off-market deals (the CSV/TSV from deals-zillow-checker.js
// and deals-estimates.js) into the Team JED deals tab.
// See docs/deal-sourcing-implementation-plan.md (Phase 3).
//
//   npm run deals:import -- "C:/Users/USER/Downloads/deals-checked.csv" --dry-run
//   npm run deals:import -- "C:/Users/USER/Downloads/deals-checked.csv"
//   npm run deals:import -- --init     # only set up the tab's header row
//
// Each row is run through deal-rules.ts:
//   qualified     → imported (unless already in the tab)
//   needs-review  → not imported; listed with what's missing
//   rejected      → not imported; listed with the rules it breaks
// Repairs are $50,000 on every deal; ARV, equity, All-In/ARV and the ≤ 86%
// flag are worked out here. Rows with no seller phone or email are imported
// marked "contact needed". After writing, the tab is re-sorted by highest
// equity, and the day's count against the target of 30 is printed
// with the deals at ≤ 86%.
//
// Needs in .env:
//   DEALS_SPREADSHEET_ID   the Team JED spreadsheet ID (from its link)
//   DEALS_SHEET_GID        the deals tab's ID (the gid= in its link), so a rename is harmless
//   DEALS_SHEET_NAME       the deals tab by name, if no gid (default "Deals"; created if missing)
// Without DEALS_SPREADSHEET_ID a --dry-run still checks the rules and dedupes
// within the file.
// ─────────────────────────────────────────────────────────────────────────────
import "dotenv/config";
import "../../src/utils/env-files-init";
import * as fs from "fs";
import * as path from "path";
import { google, sheets_v4 } from "googleapis";
import { readDealRows, DealRow } from "./deal-columns";
import { qualifyDeal } from "./deal-rules";
import { countStat, flushStats } from "../../src/utils/daily-stats";
import { SERVER_ROOT } from "../../src/utils/server-root";
import { prisma } from "../../src/db/client";
import {
  DEAL_SHEET_HEADERS,
  buildDealSheetRow,
  col,
  CONTACT_NEEDED,
  fullDealAddress,
  DAILY_TARGET,
  summarizeDay,
  todayEastern,
} from "./deal-sheet";
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { sheetKeys } = require(path.join(SERVER_ROOT, "scripts/sheets/console-sheet-keys"));

const KEY_FILE =
  process.env.GOOGLE_SERVICE_ACCOUNT_KEY_PATH && fs.existsSync(process.env.GOOGLE_SERVICE_ACCOUNT_KEY_PATH)
    ? process.env.GOOGLE_SERVICE_ACCOUNT_KEY_PATH
    : path.join(SERVER_ROOT, "amazing-properties-447020-b2f3946f4b3e.json");
const SPREADSHEET_ID = process.env.DEALS_SPREADSHEET_ID?.trim();
const TAB_GID = process.env.DEALS_SHEET_GID?.trim() ? Number(process.env.DEALS_SHEET_GID) : undefined;
/** The tab's current title: found by DEALS_SHEET_GID first (so a rename is harmless), else by name. */
let TAB = process.env.DEALS_SHEET_NAME?.trim() || "Deals";
/** 1 → "A", 26 → "Z", 32 → "AF". */
const colLetter = (n: number): string => (n > 26 ? colLetter(Math.floor((n - 1) / 26)) : "") + String.fromCharCode(65 + ((n - 1) % 26));
const lastColLetter = colLetter(DEAL_SHEET_HEADERS.length);
const range = (r: string) => `'${TAB.replace(/'/g, "''")}'!${r}`;
/** 0-based index of the header row, found by readTab (rows above it are left alone). */
let HEADER_ROW = 0;

const MONEY_COLUMNS = [
  "Asking Price", "Agreed Price", "Est. Repairs", "Zillow Est", "Redfin Est",
  "Realtor Est", "Propwire Est", "ARV", "Equity",
] as const;

interface TabState {
  sheetId?: number;
  columnCount?: number;
  /** Data rows (header excluded). */
  rows: (string | number)[][];
}

async function readTab(sheets: sheets_v4.Sheets): Promise<TabState> {
  const meta = await sheets.spreadsheets.get({ spreadsheetId: SPREADSHEET_ID, fields: "sheets.properties(sheetId,title,gridProperties.columnCount)" });
  const tabs = (meta.data.sheets ?? []).map((s) => s.properties ?? {});
  const tab = tabs.find((p) => TAB_GID !== undefined && p.sheetId === TAB_GID) ?? tabs.find((p) => p.title === TAB);
  if (!tab) return { rows: [] };
  TAB = tab.title ?? TAB;
  const values = ((
    await sheets.spreadsheets.values.get({
      spreadsheetId: SPREADSHEET_ID,
      range: range(`A:${lastColLetter}`),
      valueRenderOption: "UNFORMATTED_VALUE",
      dateTimeRenderOption: "FORMATTED_STRING",
    })
  ).data.values ?? []) as (string | number)[][];
  // The header is row 1 unless the team keeps a note above it (row 1 of the
  // "Automated Deal Sourcing" tab is "Deal Sourcing Instructions").
  const found = values.slice(0, 5).findIndex((r) => String(r?.[0] ?? "").trim() === DEAL_SHEET_HEADERS[0]);
  HEADER_ROW = found >= 0 ? found : 0;
  const header = values[HEADER_ROW];
  const rows = values.slice(HEADER_ROW + 1);
  if (header?.length) {
    const want = DEAL_SHEET_HEADERS.join("|");
    const got = header.map((h) => String(h).trim()).join("|");
    if (got !== want) {
      throw new Error(
        `The "${TAB}" tab's header row doesn't match the deals columns.\n  expected: ${DEAL_SHEET_HEADERS.join(", ")}\n  found:    ${header.join(", ")}\n` +
          `Fix the header row (or point DEALS_SHEET_NAME at another tab) and run again.`,
      );
    }
  }
  return { sheetId: tab.sheetId ?? undefined, columnCount: tab.gridProperties?.columnCount ?? undefined, rows: header?.length ? rows : [] };
}

/** Creates the tab if needed and writes the header row, frozen, with money/percent/date formats. */
async function ensureTab(sheets: sheets_v4.Sheets, state: TabState): Promise<number> {
  let sheetId = state.sheetId;
  if (sheetId === undefined) {
    const res = await sheets.spreadsheets.batchUpdate({
      spreadsheetId: SPREADSHEET_ID!,
      requestBody: { requests: [{ addSheet: { properties: { title: TAB } } }] },
    });
    sheetId = res.data.replies?.[0]?.addSheet?.properties?.sheetId ?? undefined;
    if (sheetId === undefined) throw new Error(`Couldn't create the "${TAB}" tab`);
    console.log(`Created the "${TAB}" tab.`);
  }
  const missingCols = DEAL_SHEET_HEADERS.length - (state.columnCount ?? 26);
  if (missingCols > 0) {
    await sheets.spreadsheets.batchUpdate({
      spreadsheetId: SPREADSHEET_ID!,
      requestBody: { requests: [{ appendDimension: { sheetId, dimension: "COLUMNS", length: missingCols } }] },
    });
    console.log(`Added ${missingCols} column(s) to "${TAB}" for the deals columns.`);
  }
  const head = await sheets.spreadsheets.values.get({ spreadsheetId: SPREADSHEET_ID, range: range("A1:A1") });
  if (!head.data.values?.[0]?.[0]) {
    await sheets.spreadsheets.values.update({
      spreadsheetId: SPREADSHEET_ID,
      range: range("A1"),
      valueInputOption: "RAW",
      requestBody: { values: [[...DEAL_SHEET_HEADERS]] },
    });
    await sheets.spreadsheets.batchUpdate({
      spreadsheetId: SPREADSHEET_ID!,
      requestBody: {
        requests: [
          { updateSheetProperties: { properties: { sheetId, gridProperties: { frozenRowCount: 1 } }, fields: "gridProperties.frozenRowCount" } },
          {
            repeatCell: {
              range: { sheetId, startRowIndex: 0, endRowIndex: 1 },
              cell: { userEnteredFormat: { textFormat: { bold: true } } },
              fields: "userEnteredFormat.textFormat.bold",
            },
          },
          ...columnFormats(sheetId, 1),
        ],
      },
    });
    console.log(`Wrote the header row on "${TAB}".`);
  }
  return sheetId;
}

/**
 * Number formats for the data rows from startRowIndex (0-based) down: dates,
 * the All-In/ARV percentage and money. Rows are written USER_ENTERED, so
 * without these a date shows as its day number (46377) and money as 69900.
 */
function columnFormats(sheetId: number, startRowIndex: number): sheets_v4.Schema$Request[] {
  const format = (header: string, numberFormat: sheets_v4.Schema$NumberFormat): sheets_v4.Schema$Request => ({
    repeatCell: {
      range: { sheetId, startRowIndex, startColumnIndex: col(header as any), endColumnIndex: col(header as any) + 1 },
      cell: { userEnteredFormat: { numberFormat } },
      fields: "userEnteredFormat.numberFormat",
    },
  });
  return [
    format("Date Added", { type: "DATE", pattern: "yyyy-mm-dd" }),
    format("All-In/ARV %", { type: "PERCENT", pattern: "0.0%" }),
    ...MONEY_COLUMNS.map((h) => format(h, { type: "CURRENCY", pattern: "$#,##0" })),
  ];
}

/** Formats the data rows and re-sorts them by highest equity (the instructions' ranking). */
async function sortTab(sheets: sheets_v4.Sheets, sheetId: number): Promise<void> {
  await sheets.spreadsheets.batchUpdate({
    spreadsheetId: SPREADSHEET_ID!,
    requestBody: {
      requests: [
        ...columnFormats(sheetId, HEADER_ROW + 1),
        {
          sortRange: {
            range: { sheetId, startRowIndex: HEADER_ROW + 1, startColumnIndex: 0, endColumnIndex: DEAL_SHEET_HEADERS.length },
            sortSpecs: [
              { dimensionIndex: col("Equity"), sortOrder: "DESCENDING" },
            ],
          },
        },
      ],
    },
  });
}

function keysOf(address: string, zip: string | undefined, link: string | undefined): string[] {
  return sheetKeys(address, zip, link);
}

const money = (v: string | number | undefined) =>
  typeof v === "number" ? `$${Math.round(v).toLocaleString()}` : String(v ?? "");

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  if (args.includes("--init")) {
    // Set up the tab (header row, formats, enough columns) without importing anything.
    if (!SPREADSHEET_ID) throw new Error("DEALS_SPREADSHEET_ID isn't set in .env");
    const auth = new google.auth.GoogleAuth({ keyFile: KEY_FILE, scopes: ["https://www.googleapis.com/auth/spreadsheets"] });
    const sheets = google.sheets({ version: "v4", auth });
    const state = await readTab(sheets);
    const sheetId = await ensureTab(sheets, state);
    if (state.rows.length) await sortTab(sheets, sheetId);
    console.log(`"${TAB}" is ready: ${DEAL_SHEET_HEADERS.length} columns, ${state.rows.length} deal(s) recorded.`);
    return;
  }
  if (args.includes("--check-cap")) {
    // Exit 3 when today's qualified deals already reached the daily cap (used by deals:run)
    if (!SPREADSHEET_ID) return;
    const auth = new google.auth.GoogleAuth({ keyFile: KEY_FILE, scopes: ["https://www.googleapis.com/auth/spreadsheets"] });
    const dateArg = args[args.indexOf("--date") + 1];
    const forDate = args.includes("--date") && /^\d{4}-\d{2}-\d{2}$/.test(dateArg ?? "") ? dateArg : todayEastern();
    const day = summarizeDay((await readTab(google.sheets({ version: "v4", auth }))).rows, forDate);
    console.log(`${day.date}: ${day.qualifiedToday} of ${day.target} qualified deal(s) recorded today`);
    if (day.qualifiedToday >= day.target) process.exitCode = 3;
    return;
  }
  const file = args.find((a) => !a.startsWith("--"));
  if (!file) {
    console.error('Usage: npm run deals:import -- "<deals-checked.csv>" [--dry-run]');
    process.exit(1);
  }
  const rows = readDealRows(fs.readFileSync(file, "utf8"));
  console.log(`${path.basename(file)}: ${rows.length} row(s)${dryRun ? " — DRY RUN, nothing is written" : ""}\n`);

  // ── Sheet ────────────────────────────────────────────────────────────────
  let sheets: sheets_v4.Sheets | undefined;
  let tab: TabState = { rows: [] };
  if (SPREADSHEET_ID) {
    const auth = new google.auth.GoogleAuth({ keyFile: KEY_FILE, scopes: ["https://www.googleapis.com/auth/spreadsheets"] });
    sheets = google.sheets({ version: "v4", auth });
    tab = await readTab(sheets);
    console.log(
      tab.sheetId === undefined
        ? `The "${TAB}" tab doesn't exist yet${dryRun ? " — it would be created" : " — creating it"}.`
        : `"${TAB}" tab: ${tab.rows.length} deal(s) already recorded.`,
    );
  } else if (dryRun) {
    console.log("DEALS_SPREADSHEET_ID isn't set: checking the rules and deduping within the file only.");
  } else {
    console.error("DEALS_SPREADSHEET_ID isn't set in .env — add the Team JED spreadsheet ID, or run with --dry-run.");
    process.exit(1);
  }

  const seen = new Set<string>();
  for (const r of tab.rows) {
    const link = String(r[col("Link")] ?? "").trim() || undefined;
    for (const k of keysOf(String(r[col("Address")] ?? ""), String(r[col("Zip")] ?? ""), link)) seen.add(k);
  }

  // ── Check each row ───────────────────────────────────────────────────────
  const date = todayEastern();
  const toAdd: (string | number)[][] = [];
  const duplicates: string[] = [];
  const review: string[] = [];
  const rejected: string[] = [];
  rows.forEach((row: DealRow, i) => {
    const label = `row ${i + 2}: ${fullDealAddress(row) || "(no address)"}`;
    const check = qualifyDeal(row);
    if (check.status === "rejected") {
      rejected.push(`${label} — ${check.failures.join("; ")}${check.missing.length ? ` (also missing: ${check.missing.join(", ")})` : ""}`);
      return;
    }
    if (check.status === "needs-review") {
      review.push(`${label} — missing ${check.missing.join(", ")}`);
      return;
    }
    const sheetRow = buildDealSheetRow(row, date);
    const keys = keysOf(String(sheetRow[col("Address")]), String(sheetRow[col("Zip")]), String(sheetRow[col("Link")] || "") || undefined);
    if (keys.some((k) => seen.has(k))) {
      duplicates.push(label);
      return;
    }
    keys.forEach((k) => seen.add(k));
    toAdd.push(sheetRow);
  });

  // ── Daily cap (hard stop) ────────────────────────────────────────────────
  // At most DAILY_TARGET deals a day: the ≤ 86% deals first, then highest equity.
  const room = Math.max(0, DAILY_TARGET - summarizeDay(tab.rows, date).qualifiedToday);
  const heldBack: string[] = [];
  if (toAdd.length > room) {
    const amount = (v: unknown) => Number(String(v ?? "").replace(/[$,\s]/g, "")) || 0;
    toAdd.sort((a, b) =>
      Number(b[col("≤ 86%")] === "YES") - Number(a[col("≤ 86%")] === "YES") || amount(b[col("Equity")]) - amount(a[col("Equity")]));
    for (const r of toAdd.splice(room)) heldBack.push(String(r[col("Address")]));
  }

  // ── Report ───────────────────────────────────────────────────────────────
  console.log(`\nNew qualified deals: ${toAdd.length}`);
  if (heldBack.length) console.log(`Daily cap of ${DAILY_TARGET} reached: ${heldBack.length} more held back (they come back on tomorrow's runs):\n  ${heldBack.join("\n  ")}`);
  for (const r of toAdd) {
    const flag = r[col("≤ 86%")] === "YES" ? "  ★ ≤ 86%" : "";
    const contact = r[col("Contact")] === CONTACT_NEEDED ? "  (contact needed)" : "";
    console.log(
      `  [${r[col("Priority")]}] ${r[col("Address")]} — ask ${money(r[col("Asking Price")])}, ARV ${money(r[col("ARV")])} (${r[col("ARV From")]}), ` +
        `equity ${money(r[col("Equity")])}, All-In/ARV ${r[col("All-In/ARV %")]}${flag}${contact}`,
    );
  }
  if (duplicates.length) console.log(`\nAlready in the tab (skipped): ${duplicates.length}\n  ${duplicates.join("\n  ")}`);
  if (review.length) console.log(`\nNeeds review (not imported): ${review.length}\n  ${review.join("\n  ")}`);
  if (rejected.length) console.log(`\nRejected: ${rejected.length}\n  ${rejected.join("\n  ")}`);

  // ── Write ────────────────────────────────────────────────────────────────
  if (!dryRun && sheets && toAdd.length) {
    const sheetId = await ensureTab(sheets, tab);
    await sheets.spreadsheets.values.append({
      spreadsheetId: SPREADSHEET_ID,
      range: range(`A${HEADER_ROW + 1}`),
      valueInputOption: "USER_ENTERED",
      insertDataOption: "INSERT_ROWS",
      requestBody: { values: toAdd },
    });
    await sortTab(sheets, sheetId);
    console.log(`\n✓ Added ${toAdd.length} deal(s) to "${TAB}" and re-sorted it by highest equity.`);
    // Daily counts (PipelineDailyCount), by the deal's source
    for (const r of toAdd) countStat(String(r[col("Source")] || "deals"), "written:deals");
    tab = await readTab(sheets);
  } else if (!dryRun && !toAdd.length) {
    console.log("\nNothing new to write.");
  }

  if (!dryRun && heldBack.length) countStat("deals", "held_back:deals", heldBack.length);
  if (!dryRun) await flushStats();

  // ── Daily summary ────────────────────────────────────────────────────────
  const day = summarizeDay(dryRun ? [...tab.rows, ...toAdd] : tab.rows, date);
  console.log(
    `\n${date}: ${day.qualifiedToday} qualified deal(s) recorded today${dryRun ? " (counting this file)" : ""} — target ${day.target}` +
      (day.qualifiedToday >= day.target ? " ✓" : `, ${day.target - day.qualifiedToday} to go`),
  );
  if (day.flagged.length) {
    console.log(`Deals at All-In/ARV ≤ 86% today (call these first):`);
    for (const f of day.flagged) console.log(`  ★ ${f.address} — ${f.allInPct}, equity ${money(f.equity)}${f.contact ? ` (${f.contact})` : ""}`);
  }
}

main()
  // Saving the daily counts opens a database connection, which would keep the
  // process alive after a write (and the deals cron waiting on it for ever)
  .then(() => prisma.$disconnect())
  .catch((err) => {
    console.error(err?.message ?? err);
    process.exit(1);
  });
