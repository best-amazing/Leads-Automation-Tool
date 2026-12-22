// scripts/deals/import-deals-csv.ts
// ─────────────────────────────────────────────────────────────────────────────
// Imports checked off-market deals (the CSV/TSV from deals-zillow-checker.js
// and deals-estimates.js) into the Team JED deals tab.
// See docs/deal-sourcing-implementation-plan.md (Phase 3).
//
//   npm run deals:import -- "C:/Users/USER/Downloads/deals-checked.csv" --dry-run
//   npm run deals:import -- "C:/Users/USER/Downloads/deals-checked.csv"
//   npm run deals:import -- --init     # only set up the tab's header row
//   npm run deals:import -- --backfill ["<checked file>"]   # fill deed dates and estimate links on deals already in the tab
//
// Each row is run through deal-rules.ts:
//   qualified     → imported (unless already in the tab)
//   needs-review  → not imported; listed with what's missing
//   rejected      → not imported; listed with the rules it breaks
// Repairs are $50,000 on every deal; ARV, equity, All-In/ARV and the ≤ 86%
// flag are worked out here. Rows with no seller phone or email are imported
// marked "contact needed". Each new deal gets its deed transfer date from
// public records (ATTOM, then Ohio's parcel service). After writing, the tab is grouped by day (oldest
// first, today at the bottom; each later day under a copy of the header row) and sorted by highest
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
import { fetchDeedRecord } from "../../src/scrapers/property-purchase-research/core/deed-data-resolver";
import { realtorSuggest } from "../../src/scrapers/realtor/realtor.oxylabs";
import {
  DEAL_SHEET_HEADERS,
  DealSheetHeader,
  buildDealSheetRow,
  col,
  CONTACT_NEEDED,
  fullDealAddress,
  DAILY_TARGET,
  dateCell,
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
  pendingInserts = [];
  if (header?.length) {
    const want = DEAL_SHEET_HEADERS.join("|");
    const old = header.map((h) => String(h).trim());
    while (old.length && !old[old.length - 1]) old.pop();
    const got = old.join("|");
    const missing = got === want ? [] : newColumnsSince(old);
    if (missing) {
      // An older layout: columns added since are inserted on the next write.
      // Until then the rows are read as if they were already there.
      pendingInserts = missing;
      const rows = values.slice(HEADER_ROW + 1).map((r) => DEAL_SHEET_HEADERS.map((h) => (old.includes(h) ? r[old.indexOf(h)] ?? "" : "")));
      return { sheetId: tab.sheetId ?? undefined, columnCount: tab.gridProperties?.columnCount ?? undefined, rows };
    }
    if (got !== want) {
      throw new Error(
        `The "${TAB}" tab's header row doesn't match the deals columns.\n  expected: ${DEAL_SHEET_HEADERS.join(", ")}\n  found:    ${header.join(", ")}\n` +
          `Fix the header row (or point DEALS_SHEET_NAME at another tab) and run again.`,
      );
    }
  }
  return { sheetId: tab.sheetId ?? undefined, columnCount: tab.gridProperties?.columnCount ?? undefined, rows: header?.length ? rows : [] };
}

/** 0-based indexes (in DEAL_SHEET_HEADERS) of columns the tab doesn't have yet. */
let pendingInserts: number[] = [];

/**
 * When the tab's header is an older layout (every column it has is in
 * DEAL_SHEET_HEADERS, in the same order), the indexes of the columns added
 * since. undefined when the header is something else.
 */
function newColumnsSince(old: string[]): number[] | undefined {
  let j = 0;
  const missing: number[] = [];
  DEAL_SHEET_HEADERS.forEach((h, i) => {
    if (old[j] === h) j++;
    else missing.push(i);
  });
  return j === old.length && missing.length ? missing : undefined;
}

/** Inserts the columns added since the tab was set up, keeping every row's cells under the right header. */
async function insertNewColumns(sheets: sheets_v4.Sheets, sheetId: number): Promise<void> {
  if (!pendingInserts.length) return;
  // Left to right, at their final positions: each insert accounts for the ones before it
  const requests: sheets_v4.Schema$Request[] = pendingInserts.map((i) => ({
    insertDimension: { range: { sheetId, dimension: "COLUMNS", startIndex: i, endIndex: i + 1 }, inheritFromBefore: false },
  }));
  for (const i of pendingInserts) {
    requests.push({
      updateCells: {
        range: { sheetId, startRowIndex: HEADER_ROW, endRowIndex: HEADER_ROW + 1, startColumnIndex: i, endColumnIndex: i + 1 },
        rows: [{ values: [{ userEnteredValue: { stringValue: DEAL_SHEET_HEADERS[i] }, userEnteredFormat: { textFormat: { bold: true } } }] }],
        fields: "userEnteredValue,userEnteredFormat.textFormat.bold",
      },
    });
  }
  await sheets.spreadsheets.batchUpdate({ spreadsheetId: SPREADSHEET_ID!, requestBody: { requests } });
  console.log(`Added the new column(s) to "${TAB}": ${pendingInserts.map((i) => DEAL_SHEET_HEADERS[i]).join(", ")}.`);
  pendingInserts = [];
}

/** Creates the tab if needed and writes the header row, frozen, with money/percent/date formats. */
async function ensureTab(sheets: sheets_v4.Sheets, state: TabState): Promise<number> {
  if (state.sheetId !== undefined && pendingInserts.length) {
    const added = pendingInserts.length;
    await insertNewColumns(sheets, state.sheetId);
    state.columnCount = (state.columnCount ?? 26) + added;
  }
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
    format("Deed Transfer Date", { type: "DATE", pattern: "yyyy-mm-dd" }),
    format("All-In/ARV %", { type: "PERCENT", pattern: "0.0%" }),
    ...MONEY_COLUMNS.map((h) => format(h, { type: "CURRENCY", pattern: "$#,##0" })),
  ];
}

/**
 * A copy of the header row separating one day's deals from the day before
 * (a data row never has "Date Added" in column A). The "Deals added <date>"
 * form was used briefly on 12/22/2026 and is still recognised so it's cleared.
 */
const isDayHeading = (r: (string | number)[] | undefined) => {
  const a = String(r?.[0] ?? "").trim();
  return a === DEAL_SHEET_HEADERS[0] || /^Deals added \d{4}-\d{2}-\d{2}/.test(a);
};

/**
 * Formats the data rows and groups them by day: oldest day first (under the
 * tab's own header row), each later day (today last) under a copy of the header row, and
 * each day's deals by highest equity (the instructions' ranking). Asked for on
 * 12/22/2026 so a day's deals aren't mixed in with earlier days'. The rows are
 * moved with sortRange, so any colouring the team adds to a row moves with it.
 */
async function sortTab(sheets: sheets_v4.Sheets, sheetId: number): Promise<void> {
  const read = async () =>
    ((
      await sheets.spreadsheets.values.get({
        spreadsheetId: SPREADSHEET_ID!,
        range: range(`A${HEADER_ROW + 2}:${lastColLetter}`),
        valueRenderOption: "UNFORMATTED_VALUE",
      })
    ).data.values ?? []) as (string | number)[][];

  // 1. Take out the old day headings (bottom up, so the row numbers stay right)
  const before = await read();
  const headings = before.map((r, i) => (isDayHeading(r) ? i : -1)).filter((i) => i >= 0).reverse();
  const start = HEADER_ROW + 1;
  const requests: sheets_v4.Schema$Request[] = headings.map((i) => ({
    deleteDimension: { range: { sheetId, dimension: "ROWS", startIndex: start + i, endIndex: start + i + 1 } },
  }));
  // 2. Oldest day first (today at the bottom), then highest equity
  requests.push(...columnFormats(sheetId, start), {
    sortRange: {
      range: { sheetId, startRowIndex: start, startColumnIndex: 0, endColumnIndex: DEAL_SHEET_HEADERS.length },
      sortSpecs: [
        { dimensionIndex: col("Date Added"), sortOrder: "ASCENDING" },
        { dimensionIndex: col("Equity"), sortOrder: "DESCENDING" },
      ],
    },
  });
  await sheets.spreadsheets.batchUpdate({ spreadsheetId: SPREADSHEET_ID!, requestBody: { requests } });

  // 3. A copy of the header row above each later day (bottom up again)
  const rows = await read();
  const groups: { at: number; date: string }[] = [];
  rows.forEach((r, i) => {
    if (!String(r[col("Address")] ?? "").trim() && !String(r[col("Date Added")] ?? "").trim()) return;
    const date = dateCell(r[col("Date Added")]) || "no date";
    if (groups.at(-1)?.date !== date) groups.push({ at: i, date });
  });
  const later = groups.slice(1); // the oldest day sits under the tab's own header
  if (!later.length) return;
  const insert: sheets_v4.Schema$Request[] = [];
  const values: sheets_v4.Schema$ValueRange[] = [];
  for (const [n, g] of [...later].reverse().entries()) {
    const row = start + g.at;
    insert.push(
      { insertDimension: { range: { sheetId, dimension: "ROWS", startIndex: row, endIndex: row + 1 }, inheritFromBefore: false } },
      {
        repeatCell: {
          range: { sheetId, startRowIndex: row, endRowIndex: row + 1, startColumnIndex: 0, endColumnIndex: DEAL_SHEET_HEADERS.length },
          cell: { userEnteredFormat: { backgroundColor: { red: 0.85, green: 0.92, blue: 0.83 }, textFormat: { bold: true } } },
          fields: "userEnteredFormat.backgroundColor,userEnteredFormat.textFormat.bold",
        },
      },
    );
    // Final row number of this header copy: its day's start, plus one for each copy above it
    const above = later.length - 1 - n;
    values.push({ range: range(`A${start + g.at + above + 1}`), values: [[...DEAL_SHEET_HEADERS]] });
  }
  await sheets.spreadsheets.batchUpdate({ spreadsheetId: SPREADSHEET_ID!, requestBody: { requests: insert } });
  await sheets.spreadsheets.values.batchUpdate({ spreadsheetId: SPREADSHEET_ID!, requestBody: { valueInputOption: "RAW", data: values } });
}

function keysOf(address: string, zip: string | undefined, link: string | undefined): string[] {
  return sheetKeys(address, zip, link);
}

const money = (v: string | number | undefined) =>
  typeof v === "number" ? `$${Math.round(v).toLocaleString()}` : String(v ?? "");

/** The last deed transfer date on public record (YYYY-MM-DD), or "" when none is found. */
async function deedDate(address: string, r: (string | number)[]): Promise<string> {
  try {
    const rec = await fetchDeedRecord({
      address,
      city: String(r[col("City")] ?? "") || undefined,
      state: String(r[col("State")] ?? "") || undefined,
      zip: String(r[col("Zip")] ?? "") || undefined,
    });
    return rec.deedTransferDate ?? "";
  } catch (err: any) {
    console.warn(`  deed lookup failed for ${address}: ${err.message ?? err}`);
    return "";
  }
}

const LINK_COLUMNS = ["Zillow Link", "Redfin Link", "Realtor Link", "Propwire Link"] as const;
const ESTIMATE_COLUMNS = ["Zillow Est", "Redfin Est", "Realtor Est", "Propwire Est"] as const;
const MATH_COLUMNS = ["ARV", "ARV From", "Equity", "All-In/ARV %", "≤ 86%"] as const;

/**
 * Fills the deed transfer date and the estimate links on deals already in
 * the tab, leaving every filled cell alone:
 *   • links from a checked file (the lookup's output, or the browser
 *     estimates script's), matched by address, when one is given
 *   • the deed date from public records
 *   • the Realtor.com link from Realtor's address search
 *   npm run deals:import -- --backfill ["<deals-checked.csv>"] [--dry-run]
 */
async function backfill(file: string | undefined): Promise<void> {
  if (!SPREADSHEET_ID) throw new Error("DEALS_SPREADSHEET_ID isn't set in .env");
  const dryRun = process.argv.includes("--dry-run");
  const auth = new google.auth.GoogleAuth({ keyFile: KEY_FILE, scopes: ["https://www.googleapis.com/auth/spreadsheets"] });
  const sheets = google.sheets({ version: "v4", auth });
  let state = await readTab(sheets);
  if (state.sheetId === undefined) throw new Error(`The "${TAB}" tab doesn't exist`);
  if (!dryRun && pendingInserts.length) {
    await ensureTab(sheets, state);
    state = await readTab(sheets);
  }

  // Checked rows by every key of their address (as found, and as matched on Zillow)
  const byKey = new Map<string, DealRow>();
  if (file) {
    for (const row of readDealRows(fs.readFileSync(file, "utf8"))) {
      const forms = [fullDealAddress(row), row["Matched Address"]].filter(Boolean) as string[];
      for (const a of forms) for (const k of keysOf(a, undefined, row.Link || undefined)) if (!byKey.has(k)) byKey.set(k, row);
    }
    console.log(`${path.basename(file)}: ${byKey.size} address key(s) to match against`);
  }

  const updates: sheets_v4.Schema$ValueRange[] = [];
  for (const [i, r] of state.rows.entries()) {
    const address = String(r[col("Address")] ?? "");
    if (!address || isDayHeading(r)) continue;
    const rowNo = HEADER_ROW + 2 + i;
    const filled: string[] = [];
    const set = (h: DealSheetHeader, v: string | undefined) => {
      if (!v || String(r[col(h)] ?? "").trim()) return;
      r[col(h)] = v;
      updates.push({ range: range(`${colLetter(col(h) + 1)}${rowNo}`), values: [[v]] });
      filled.push(h);
    };
    const link = String(r[col("Link")] ?? "") || undefined;
    const match = keysOf(address, String(r[col("Zip")] ?? ""), link).map((k) => byKey.get(k)).find(Boolean);
    if (match) for (const h of LINK_COLUMNS) set(h, match[h]);
    if (match) {
      // Estimates the tab doesn't have yet (e.g. Propwire Est from a later estimates run),
      // then ARV, Equity, All-In/ARV and the ≤ 86% flag worked out again from all of them.
      const before = filled.length;
      for (const h of ESTIMATE_COLUMNS) set(h, match[h]);
      if (filled.length > before) {
        const sheetRow = Object.fromEntries(DEAL_SHEET_HEADERS.map((h) => [h, String(r[col(h)] ?? "")])) as DealRow;
        const rebuilt = buildDealSheetRow(sheetRow, String(r[col("Date Added")] ?? ""));
        for (const h of MATH_COLUMNS) {
          const v = rebuilt[col(h)];
          if (String(v) === String(r[col(h)] ?? "")) continue;
          r[col(h)] = v;
          updates.push({ range: range(`${colLetter(col(h) + 1)}${rowNo}`), values: [[v]] });
          filled.push(h);
        }
      }
    }
    if (!String(r[col("Deed Transfer Date")] ?? "").trim()) set("Deed Transfer Date", await deedDate(address, r));
    if (!String(r[col("Realtor Link")] ?? "").trim()) {
      try {
        const hit = await realtorSuggest(address);
        if (hit?.mpr_id) set("Realtor Link", `https://www.realtor.com/realestateandhomes-detail/M${hit.mpr_id}`);
      } catch (err: any) {
        console.warn(`  Realtor search failed for ${address}: ${err.message ?? err}`);
      }
    }
    const missing = ["Deed Transfer Date", ...LINK_COLUMNS].filter((h) => !String(r[col(h as DealSheetHeader)] ?? "").trim());
    console.log(`row ${rowNo} ${address}: ${filled.length ? `filled ${filled.join(", ")}` : "nothing new"}${missing.length ? ` — still empty: ${missing.join(", ")}` : ""}`);
  }

  if (dryRun) {
    console.log(`\nDRY RUN: ${updates.length} cell(s) would be written.`);
    return;
  }
  if (updates.length) {
    await sheets.spreadsheets.values.batchUpdate({
      spreadsheetId: SPREADSHEET_ID,
      requestBody: { valueInputOption: "USER_ENTERED", data: updates },
    });
  }
  await sortTab(sheets, state.sheetId!);
  console.log(`\n✓ Wrote ${updates.length} cell(s) on "${TAB}".`);
}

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
    console.log(`"${TAB}" is ready: ${DEAL_SHEET_HEADERS.length} columns, ${state.rows.filter((r) => !isDayHeading(r)).length} deal(s) recorded.`);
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
  if (args.includes("--backfill")) {
    await backfill(args.find((a) => !a.startsWith("--")));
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
        : `"${TAB}" tab: ${tab.rows.filter((r) => !isDayHeading(r)).length} deal(s) already recorded.`,
    );
  } else if (dryRun) {
    console.log("DEALS_SPREADSHEET_ID isn't set: checking the rules and deduping within the file only.");
  } else {
    console.error("DEALS_SPREADSHEET_ID isn't set in .env — add the Team JED spreadsheet ID, or run with --dry-run.");
    process.exit(1);
  }

  const seen = new Set<string>();
  for (const r of tab.rows) {
    if (isDayHeading(r)) continue;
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
    // Public-record deed date (ATTOM, then Ohio's parcel service): no Oxylabs
    for (const r of toAdd) {
      if (!r[col("Deed Transfer Date")]) r[col("Deed Transfer Date")] = await deedDate(String(r[col("Address")]), r);
    }
    const sheetId = await ensureTab(sheets, tab);
    await sheets.spreadsheets.values.append({
      spreadsheetId: SPREADSHEET_ID,
      range: range(`A${HEADER_ROW + 1}`),
      valueInputOption: "USER_ENTERED",
      insertDataOption: "INSERT_ROWS",
      requestBody: { values: toAdd },
    });
    await sortTab(sheets, sheetId);
    console.log(`\n✓ Added ${toAdd.length} deal(s) to "${TAB}" grouped by day (oldest first, today at the bottom, highest equity within a day).`);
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
