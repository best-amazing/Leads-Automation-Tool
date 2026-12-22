import { google } from "googleapis";
import * as fs from "fs";
import {
  extractKeywordContext,
  displayAddress,
} from "../scrapers/property-purchase-research/core/adu-csv-writer";
import * as os from "os";
import { logger } from "./logger";
import { countStat } from "./daily-stats";
import { AduResearchListing } from "../scrapers/property-purchase-research/core/adu-research.parser";
import {
  creativeBaths,
  creativeBeds,
  creativeHaystack,
  creativeMarketStatus,
  creativeMatches,
  creativePropertyType,
  creativeSourceName,
  creativeTerms,
  CreativeMatch,
} from "../scrapers/property-purchase-research/core/creative-financing";

import * as path from "path";
import { SERVER_ROOT } from "./server-root";

function getServiceAccountPath(): string {
  // If the key is provided base64-encoded (e.g. on Render, where files can't
  // be uploaded), decode it to a temp file on first use.
  const b64 = process.env.GOOGLE_SERVICE_ACCOUNT_KEY_B64;
  if (b64) {
    try {
      const decoded = Buffer.from(b64, "base64").toString("utf-8");
      JSON.parse(decoded); // validate it's a JSON key
      const tempPath = path.join(os.tmpdir(), "google-service-account.json");
      if (
        !fs.existsSync(tempPath) ||
        fs.readFileSync(tempPath, "utf-8") !== decoded
      ) {
        fs.writeFileSync(tempPath, decoded, { mode: 0o600 });
        logger.info(
          "[sheets] Decoded GOOGLE_SERVICE_ACCOUNT_KEY_B64 to temp key file",
        );
      }
      return tempPath;
    } catch (err) {
      logger.error(
        `[sheets] Failed to decode GOOGLE_SERVICE_ACCOUNT_KEY_B64: ${err}`,
      );
    }
  }

  let raw = process.env.GOOGLE_SERVICE_ACCOUNT_KEY_PATH || "";
  if (raw.startsWith("/mnt/c/")) {
    raw = "C:\\" + raw.slice(7).replace(/\//g, "\\");
  }

  const candidates = [
    raw,
    path.resolve(raw),
    path.join(process.cwd(), "amazing-properties-447020-b2f3946f4b3e.json"),
    path.join(SERVER_ROOT, "amazing-properties-447020-b2f3946f4b3e.json"),
    path.join(
      __dirname,
      "../..",
      "amazing-properties-447020-b2f3946f4b3e.json",
    ),
    path.join(
      __dirname,
      "../../..",
      "amazing-properties-447020-b2f3946f4b3e.json",
    ),
  ];

  for (const cand of candidates) {
    if (cand && fs.existsSync(cand)) {
      return cand;
    }
  }

  return raw;
}

export const ADU_SHEET_HEADERS = [
  "Date Found",
  "Owner",
  "Source",
  "Listing Status",
  "Days on Market",
  "Address",
  "Zip",
  "Price",
  "Beds",
  "Baths",
  "SqFt",
  "Lot Size (acres)",
  "Property Owner",
  "Phone Number",
  "Email address",
  "Units",
  "Total Bedrooms",
  "Year Built",
  "School Rating",
  "Deed Transfer Date",
  "Matched Keyword",
  "Link",
  "Description Preview",
  // Added 10/26/2026 so management can judge a lead without opening it.
  // Appended (not inserted) so existing columns and readers keep their place.
  "Property Type",
  "HOA ($/mo)",
];

/** "SINGLE_FAMILY" / "single_family" / "MultiFamily" → "Single Family". */
export function propertyTypeLabel(l: Pick<AduResearchListing, "homeType">): string {
  const raw = String((l as any).homeType ?? (l as any).propertyType ?? "").trim();
  if (!raw || /^unknown$/i.test(raw)) return "";
  return raw
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * Maps a listing to the exact sheet row order of ADU_SHEET_HEADERS.
 * Exported so the column mapping can be unit-checked offline without
 * touching the live spreadsheet.
 */
export function buildAduSheetRow(l: AduResearchListing): any[] {
  // safely extract keyword text if it's an object or string
  const matchedKw =
    typeof l.matchedKeyword === "string"
      ? l.matchedKeyword
      : (l.matchedKeyword as any)?.name || "";

  return [
    new Date().toLocaleDateString(),
    "Eddy Ephraim",
    l.source || "",
    l.status || "",
    l.daysOnMarket != null ? l.daysOnMarket.toString() : "",
    displayAddress(l),
    l.zip || "",
    l.price ? `$${l.price.toLocaleString()}` : "",
    l.bedrooms || "",
    l.bathrooms != null ? l.bathrooms : "",
    l.squareFeet || "",
    l.lotSqft != null ? (l.lotSqft / 43560).toFixed(2) : "",
    l.ownerName || "",
    l.ownerPhone || "",
    l.ownerEmail || "",
    l.units || "",
    l.totalBedrooms || "",
    // "Unknown" flags leads that passed the new-construction check on
    // wording alone (no listing or public-record year) for manual review.
    l.yearBuilt || "Unknown",
    l.schoolRating || "",
    l.deedTransferDate || "", // resolved via ATTOM / OGRIP
    matchedKw,
    l.url || "",
    extractKeywordContext(l.description, matchedKw).replace(/\n/g, " "),
    propertyTypeLabel(l),
    (l as any).hoaFee > 0 ? `$${Number((l as any).hoaFee).toLocaleString()}` : "",
  ];
}

// ── List #5: On & Off Market Creative Leads ────────────────────────────────
// Columns follow "What to Record for Every Lead" in the List #5 instructions.
export const CREATIVE_SHEET_HEADERS = [
  "Date Found",
  "Market Status",
  "Source",
  "Address",
  "City",
  "State",
  "Zip",
  "Property Type",
  "Units",
  "Beds",
  "Baths",
  "Year Built",
  "High School Rating",
  "Asking Price",
  "Terms Details",
  "Matched Keyword(s)",
  "Quote / Snippet",
  "Contact Name",
  "Phone Number",
  "Email address",
  "Link",
  // Added 12/21/2026, after Link so the older columns keep their place.
  "Deed Transfer Date",
];
const CREATIVE_LINK_INDEX = CREATIVE_SHEET_HEADERS.indexOf("Link");

function addressParts(l: AduResearchListing): { street: string; city: string; state: string } {
  const full = displayAddress(l);
  const parts = full.split(",").map((s) => s.trim()).filter(Boolean);
  const state = String(l.state ?? parts.find((p) => /^[A-Z]{2}(\s+\d{5})?$/.test(p))?.slice(0, 2) ?? "");
  const city = String(l.city ?? (parts.length >= 3 ? parts[parts.length - (/^\d{5}/.test(parts[parts.length - 1]) ? 3 : 2)] : ""));
  return { street: parts[0] ?? full, city, state };
}

export function buildCreativeSheetRow(l: AduResearchListing): any[] {
  const matches: CreativeMatch[] = (l as any).creativeKeywords ?? creativeMatches(l);
  const text = creativeHaystack(l);
  const agent = l as any;
  const phone = l.ownerPhone || agent.agentPhone || text.match(/\(?\b\d{3}\)?[\s.-]?\d{3}[\s.-]\d{4}\b/)?.[0] || "";
  const email = l.ownerEmail || agent.agentEmail || text.match(/[\w.+-]+@[\w-]+\.[\w.]+/)?.[0] || "";
  const { street, city, state } = addressParts(l);
  const units = creativePropertyType(l).startsWith("Duplex") ? 2 : 1;
  return [
    new Date().toLocaleDateString(),
    creativeMarketStatus(l),
    creativeSourceName(l),
    street,
    city,
    state,
    l.zip || "",
    creativePropertyType(l),
    units,
    creativeBeds(l) ?? "",
    creativeBaths(l) ?? "",
    l.yearBuilt || "",
    l.schoolRating || "",
    l.price ? `$${l.price.toLocaleString()}` : "",
    creativeTerms(l),
    matches.map((m) => m.keyword).join(", "),
    [...new Set(matches.map((m) => m.snippet))].join(" | ").slice(0, 1000),
    l.ownerName || agent.agentName || "",
    phone,
    email,
    l.url || "",
    l.deedTransferDate || "", // resolved via ATTOM / OGRIP in routeCreative
  ];
}

/** Column layout of a target: Tool 1/Tool 2 share one, List #5 has its own. */
function rowFormat(target: SheetTarget): { headers: string[]; build: (l: AduResearchListing) => any[]; linkIndex: number; lastCol: string } {
  if (target === "creative") {
    return { headers: CREATIVE_SHEET_HEADERS, build: buildCreativeSheetRow, linkIndex: CREATIVE_LINK_INDEX, lastCol: "V" };
  }
  return { headers: ADU_SHEET_HEADERS, build: buildAduSheetRow, linkIndex: 21, lastCol: "W" };
}

function buildAduDupKey(listing: AduResearchListing): string | null {
  if (listing.url) return `url:${listing.url}`;
  const address = String(listing.address ?? "").trim();
  const zip = String(listing.zip ?? "").trim();
  if (!address && !zip) return null;
  const normalizedAddress = address
    .replace(/\s+/g, " ")
    .replace(
      /\b(st|street|ave|avenue|rd|road|blvd|boulevard|dr|drive|ln|lane|ct|court|pl|place|way)\b/gi,
      "",
    )
    .replace(/[^a-z0-9\s]/gi, "")
    .trim()
    .toLowerCase();
  return `addr:${normalizedAddress}|zip:${zip}`;
}

// ── Spreadsheet targets ─────────────────────────────────────────────────────
// "main"   — Eddy Property Research Tool 1 (the original criteria)
// "strict" — Eddy Property Research Tool 2 (tighter criteria)
//
// Tabs are found by their tab ID (the "gid" in the sheet URL), which never
// changes when a tab is renamed; the name is only a fallback (and is used if
// the tab ever has to be created). Matching by name alone meant a rename made
// the writer silently create a new tab with the old name and write there.
// Overrides: SPREADSHEET_ID[_STRICT], ADU_{MAIN,STRICT}_SHEET_GID,
// ADU_{MAIN,STRICT}_SHEET_TAB.
export type SheetTarget = "main" | "strict" | "creative";

function targetConfig(target: SheetTarget): {
  spreadsheetId: string | undefined;
  sheetGid: number | undefined;
  sheetName: string;
} {
  const gid = (envVar: string, fallback: number) => {
    const v = Number(process.env[envVar] ?? fallback);
    return Number.isInteger(v) ? v : undefined;
  };
  if (target === "creative") {
    // List #5. Off until its tab is named (ADU_CREATIVE_SHEET_TAB) or its tab
    // ID is given (ADU_CREATIVE_SHEET_GID); SPREADSHEET_ID_CREATIVE when it is
    // in another workbook.
    const named = !!(process.env.ADU_CREATIVE_SHEET_TAB || process.env.ADU_CREATIVE_SHEET_GID);
    return {
      spreadsheetId: named ? process.env.SPREADSHEET_ID_CREATIVE || process.env.SPREADSHEET_ID : undefined,
      sheetGid: process.env.ADU_CREATIVE_SHEET_GID ? gid("ADU_CREATIVE_SHEET_GID", -1) : undefined,
      sheetName: process.env.ADU_CREATIVE_SHEET_TAB || "On & Off Market Creative Leads",
    };
  }
  if (target === "strict") {
    return {
      spreadsheetId: process.env.SPREADSHEET_ID_STRICT || process.env.SPREADSHEET_ID,
      sheetGid: gid("ADU_STRICT_SHEET_GID", 1040532908),
      sheetName: process.env.ADU_STRICT_SHEET_TAB || "Eddy Property Research Tool 2",
    };
  }
  return {
    spreadsheetId: process.env.SPREADSHEET_ID,
    sheetGid: gid("ADU_MAIN_SHEET_GID", 320377775),
    sheetName: process.env.ADU_MAIN_SHEET_TAB || "Eddy Property Research Tool 1",
  };
}

export function isSheetTargetConfigured(target: SheetTarget): boolean {
  return !!targetConfig(target).spreadsheetId;
}

/** A1 range on a tab, quoted so any tab name (spaces, symbols) is valid. */
export function tabRange(title: string, range: string): string {
  return `'${title.replace(/'/g, "''")}'!${range}`;
}

/**
 * Resolves a target's tab — by tab ID first, then by name — returning its
 * current title. Returns sheetId undefined when the tab doesn't exist.
 */
export async function resolveAduTab(
  sheets: ReturnType<typeof google.sheets>,
  target: SheetTarget,
): Promise<{ spreadsheetId: string; sheetId: number | undefined; title: string }> {
  const { spreadsheetId, sheetGid, sheetName } = targetConfig(target);
  if (!spreadsheetId) throw new Error(`[sheets:${target}] SPREADSHEET_ID not set`);
  const meta = await sheets.spreadsheets.get({
    spreadsheetId,
    fields: "sheets.properties(sheetId,title)",
  });
  const tabs = (meta.data.sheets ?? []).map((s) => s.properties ?? {});
  const tab =
    tabs.find((p) => sheetGid != null && p.sheetId === sheetGid) ??
    tabs.find((p) => p.title === sheetName);
  return {
    spreadsheetId,
    sheetId: tab?.sheetId ?? undefined,
    title: tab?.title ?? sheetName,
  };
}

/**
 * Last used row and whether today's day block already exists, from column A.
 * A header block is written once per day: find the last header row, then
 * check whether any data rows after it are dated today. Read from the sheet
 * itself (not process memory) so it is restart-proof and sees other writers.
 */
export function tabTail(colA: unknown[][]): { lastRow: number; hasTodayData: boolean } {
  const todayStr = new Date().toLocaleDateString();
  let lastHeaderIdx = -1;
  for (let i = colA.length - 1; i >= 0; i--) {
    if (colA[i]?.[0] === "Date Found") {
      lastHeaderIdx = i;
      break;
    }
  }
  let hasTodayData = false;
  for (let i = lastHeaderIdx + 1; i < colA.length; i++) {
    if (colA[i]?.[0] === todayStr) {
      hasTodayData = true;
      break;
    }
  }
  return { lastRow: colA.length, hasTodayData };
}

// Per-spreadsheet cached state. Each target has its own existing-link cache,
// last-row pointer, daily-header flag, write chain and buffer, so duplicates
// are tracked within each spreadsheet independently.
interface TargetState {
  existingLinks: Set<string> | null;
  stateLoaded: boolean;
  lastRow: number;
  hasTodayData: boolean;
  sheetId: number | undefined;
  sheetTitle: string | undefined;
  // Writes are serialized per spreadsheet: each write computes its target row
  // from lastRow, so concurrent writes would otherwise overwrite each other.
  writeChain: Promise<void>;
  buffer: AduResearchListing[];
  flushTimer: NodeJS.Timeout | null;
}

const targetStates = new Map<SheetTarget, TargetState>();

function stateFor(target: SheetTarget): TargetState {
  let st = targetStates.get(target);
  if (!st) {
    st = {
      existingLinks: null,
      stateLoaded: false,
      lastRow: 0,
      hasTodayData: false,
      sheetId: undefined,
      sheetTitle: undefined,
      writeChain: Promise.resolve(),
      buffer: [],
      flushTimer: null,
    };
    targetStates.set(target, st);
  }
  return st;
}

// Sheets client is resolved once per process (reset on error) instead of
// re-authenticating per write; it's shared by both spreadsheets.
let cachedSheetsClient: ReturnType<typeof google.sheets> | null = null;

export function writeAduResearchToSheets(
  listings: AduResearchListing[],
  target: SheetTarget = "main",
): Promise<void> {
  const st = stateFor(target);
  const run = st.writeChain.then(() =>
    withSheetWriteLock(target, () => writeAduResearchToSheetsNow(listings, target)),
  );
  st.writeChain = run.catch(() => {});
  return run;
}

// ── Cross-process write lock ────────────────────────────────────────────────
// writeChain only serializes writes inside one process. Each write reads where
// the tab ends and then writes below it, so two processes writing the same tab
// at once (the description worker and the Coldwell Banker re-check, or a
// manual import) could overwrite each other's rows. A Postgres advisory lock
// per spreadsheet makes them take turns. If the DB can't be reached the write
// goes ahead without it, as before.
const SHEET_LOCK_IDS: Record<SheetTarget, number> = { main: 740_101, strict: 740_102, creative: 740_103 };

async function withSheetWriteLock(
  target: SheetTarget,
  write: () => Promise<void>,
): Promise<void> {
  let started = false;
  try {
    const { prisma } = await import("../db/client");
    await prisma.$transaction(
      async (tx) => {
        await tx.$executeRawUnsafe(`SELECT pg_advisory_xact_lock(${SHEET_LOCK_IDS[target]})`);
        started = true;
        await write();
      },
      { maxWait: 120_000, timeout: 300_000 },
    );
  } catch (err) {
    if (started) {
      // The write itself ran; only surface a failure it raised.
      if (err instanceof Error && /transaction|timeout|expired/i.test(err.message)) {
        logger.warn(`[sheets:${target}] Write lock released late: ${err.message}`);
        return;
      }
      throw err;
    }
    logger.warn(`[sheets:${target}] Could not take the cross-process write lock (${err}) — writing without it`);
    await write();
  }
}

// ── Buffered writer ─────────────────────────────────────────────────────────
// Matches are collected and flushed as one append every ADU_SHEETS_FLUSH_SIZE
// rows or ADU_SHEETS_FLUSH_MS, keeping well under the Sheets write quota.
const SHEETS_FLUSH_SIZE = Number(process.env.ADU_SHEETS_FLUSH_SIZE ?? 20);
const SHEETS_FLUSH_MS = Number(process.env.ADU_SHEETS_FLUSH_MS ?? 15_000);
let sheetsExitHooked = false;

export function queueAduSheetWrite(
  listing: AduResearchListing,
  target: SheetTarget = "main",
): void {
  const st = stateFor(target);
  st.buffer.push(listing);
  hookSheetsFlushOnExit();
  if (st.buffer.length >= SHEETS_FLUSH_SIZE) {
    void flushTarget(target);
  } else if (!st.flushTimer) {
    st.flushTimer = setTimeout(() => void flushTarget(target), SHEETS_FLUSH_MS);
  }
}

async function flushTarget(target: SheetTarget): Promise<void> {
  const st = stateFor(target);
  if (st.flushTimer) {
    clearTimeout(st.flushTimer);
    st.flushTimer = null;
  }
  const batch = st.buffer;
  st.buffer = [];
  if (batch.length > 0) {
    await writeAduResearchToSheets(batch, target).catch((err) =>
      logger.error(`[sheets:${target}] Buffered flush failed: ${err}`),
    );
  } else {
    await st.writeChain;
  }
}

/** Flushes buffered rows for every spreadsheet. */
export async function flushAduSheetWrites(): Promise<void> {
  await Promise.all([...targetStates.keys()].map(flushTarget));
}

function hookSheetsFlushOnExit(): void {
  if (sheetsExitHooked) return;
  sheetsExitHooked = true;
  for (const signal of ["SIGTERM", "SIGINT"] as const) {
    process.once(signal, () => {
      const buffered = [...targetStates.values()].reduce((n, s) => n + s.buffer.length, 0);
      logger.info(`[sheets] ${signal} — flushing ${buffered} buffered row(s)`);
      // Best effort: other shutdown handlers may exit first. Cap the wait so a
      // hung Sheets call can't block shutdown.
      Promise.race([
        flushAduSheetWrites(),
        new Promise((r) => setTimeout(r, 10_000)),
      ]).finally(() => process.exit(0));
    });
  }
}

// ── Daily cap (Tool 1, Tool 2 and List #5, each on its own) ────────────────
// ADU_DAILY_CAP rows a day per tab (default 30; 0 = no cap). Leads past the
// cap are kept in data/adu-holdover-<target>.json and written first the next
// day, so none are lost.
function dailyCap(): number {
  const v = Number(process.env.ADU_DAILY_CAP ?? 30);
  return Number.isFinite(v) ? v : 30;
}

/** Data rows dated today in column A (header rows say "Date Found"). */
function countToday(colA: unknown[][]): number {
  const today = new Date().toLocaleDateString();
  return colA.filter((r) => r?.[0] === today).length;
}

const HOLDOVER_MAX = 500;
function holdoverPath(target: SheetTarget): string {
  return path.resolve(process.cwd(), "data", `adu-holdover-${target}.json`);
}

function loadHoldover(target: SheetTarget): AduResearchListing[] {
  try {
    const list = JSON.parse(fs.readFileSync(holdoverPath(target), "utf8"));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function saveHoldover(target: SheetTarget, listings: AduResearchListing[]): void {
  try {
    const file = holdoverPath(target);
    if (!listings.length) {
      if (fs.existsSync(file)) fs.unlinkSync(file);
      return;
    }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(listings.slice(0, HOLDOVER_MAX)));
  } catch (err) {
    logger.warn(`[sheets:${target}] Could not save held-back leads: ${err}`);
  }
}

/** Has this tab reached today's cap? null when it can't be read. */
export async function isDailyCapReached(target: SheetTarget): Promise<boolean | null> {
  const cap = dailyCap();
  if (cap <= 0) return false;
  const n = await countAduRowsForDate(target, new Date());
  return n == null ? null : n >= cap;
}

const capCache = new Map<SheetTarget, { at: number; reached: boolean | null }>();
/**
 * isDailyCapReached, read from the sheet at most every few minutes
 * (ADU_CAP_CHECK_MINUTES, default 5): the worker asks it once per job.
 */
export async function isDailyCapReachedCached(target: SheetTarget): Promise<boolean | null> {
  const maxAge = Number(process.env.ADU_CAP_CHECK_MINUTES ?? 5) * 60_000;
  const hit = capCache.get(target);
  if (hit && Date.now() - hit.at < maxAge) return hit.reached;
  const reached = await isDailyCapReached(target).catch(() => null);
  capCache.set(target, { at: Date.now(), reached });
  return reached;
}

async function writeAduResearchToSheetsNow(
  newListings: AduResearchListing[],
  target: SheetTarget,
) {
  if (newListings.length === 0) return;
  // Leads held back by yesterday's cap go first
  const listings = [...loadHoldover(target), ...newListings];

  const { spreadsheetId } = targetConfig(target);
  let sheetName = targetConfig(target).sheetName;
  if (!spreadsheetId) {
    logger.warn(
      `[sheets:${target}] SPREADSHEET_ID not set, skipping Google Sheets upload.`,
    );
    return;
  }
  const st = stateFor(target);

  const keyPath = getServiceAccountPath();

  if (!fs.existsSync(keyPath)) {
    logger.error(
      `[sheets:${target}] Google service account key not found at ${keyPath}. Skipping upload.`,
    );
    return;
  }

  let heldCounted = false; // a retry must not count the same held leads twice
  let attempt = 0;
  const maxRetries = 3;

  while (attempt < maxRetries) {
    try {
      if (!cachedSheetsClient) {
        const auth = new google.auth.GoogleAuth({
          keyFile: keyPath,
          scopes: ["https://www.googleapis.com/auth/spreadsheets"],
        });
        cachedSheetsClient = google.sheets({ version: "v4", auth });
        st.sheetId = undefined;
        st.sheetTitle = undefined;
      }
      const sheets = cachedSheetsClient;

      // Resolve the tab once per process: by tab ID, so renames are harmless
      let sheetExists = st.sheetId !== undefined;
      let sheetId: number | undefined = st.sheetId;
      if (!sheetExists) {
        const tab = await resolveAduTab(sheets, target);
        sheetId = tab.sheetId;
        sheetExists = sheetId !== undefined;
        st.sheetTitle = tab.title;
      }
      sheetName = st.sheetTitle ?? sheetName;

      if (!sheetExists) {
        logger.warn(
          `[sheets:${target}] Tab not found by ID or name — creating "${sheetName}". ` +
            `If the tab was renamed or deleted, check ADU_*_SHEET_GID.`,
        );
        const createRes = await sheets.spreadsheets.batchUpdate({
          spreadsheetId,
          requestBody: {
            requests: [
              {
                addSheet: {
                  properties: {
                    title: sheetName,
                  },
                },
              },
            ],
          },
        });
        sheetId =
          createRes.data.replies?.[0]?.addSheet?.properties?.sheetId ??
          undefined;
      }
      st.sheetId = sheetId;

      const format = rowFormat(target);
      const headers = format.headers;

      const rows = listings.map(format.build);

      // Load the current state of the sheet once per process so we always know
      // the exact last row (no table-detection guessing).
      if (!st.stateLoaded) {
        st.stateLoaded = true;
        st.existingLinks = new Set<string>();
        st.lastRow = 0;
        st.hasTodayData = false;

        try {
          const getRes = await sheets.spreadsheets.values.get({
            spreadsheetId,
            range: tabRange(sheetName, `A:${format.lastCol}`),
          });

          const existingRows = getRes.data.values || [];
          st.lastRow = existingRows.length;

          if (st.lastRow > 0) {
            const headerRow = existingRows[0];
            let linkIndex = headerRow.indexOf("Link");
            if (linkIndex === -1) linkIndex = format.linkIndex;

            for (let i = 1; i < existingRows.length; i++) {
              const row = existingRows[i];
              if (row && row[linkIndex]) {
                st.existingLinks.add(row[linkIndex]);
              }
            }
          }
        } catch (err) {
          // If sheet doesn't exist yet, get() might throw, which is fine
        }
      }

      // Re-read where the tab ends before EVERY write. A cached row pointer
      // only knows this process's own writes, so rows added by anyone else —
      // the other runner/worker process, a manual import — got overwritten.
      const colA =
        (
          await sheets.spreadsheets.values.get({
            spreadsheetId,
            range: tabRange(sheetName, "A:A"),
          })
        ).data.values || [];
      ({ lastRow: st.lastRow, hasTodayData: st.hasTodayData } = tabTail(colA));

      const dedupedKeys = new Set<string>();
      const rowsWithListings = rows.map((row, rowIndex) => ({
        row,
        listing: listings[rowIndex],
      }));

      const keptRows = rowsWithListings
        .filter(({ row, listing }) => {
          const link = row[format.linkIndex];
          if (link && st.existingLinks?.has(link)) {
            return false;
          }

          const rowKey = link ? `url:${String(link)}` : null;
          if (rowKey && st.existingLinks?.has(rowKey)) {
            return false;
          }

          const addressKey = listing ? buildAduDupKey(listing) : null;
          if (addressKey) {
            if (st.existingLinks?.has(addressKey)) {
              return false;
            }
            if (dedupedKeys.has(addressKey)) {
              return false;
            }
            dedupedKeys.add(addressKey);
          }

          return true;
        });

      // Daily cap: rows dated today already on the tab count against it; the
      // rest wait in the holdover file and go first on the next day.
      const cap = dailyCap();
      const remaining = cap > 0 ? Math.max(0, cap - countToday(colA)) : Infinity;
      const overflow = keptRows.slice(remaining).map(({ listing }) => listing).filter(Boolean);
      saveHoldover(target, overflow);
      const bySource = (list: AduResearchListing[], metric: string) => {
        for (const l of list) countStat(l?.source, `${metric}:${target}`);
      };
      // Held back by the cap (a lead already in the holdover file was counted when first held)
      if (!heldCounted) bySource(overflow.filter((l) => newListings.includes(l)), "held_back");
      heldCounted = true;
      if (overflow.length) {
        logger.info(
          `[sheets:${target}] Daily cap of ${cap} reached — holding ${overflow.length} lead(s) for tomorrow`,
        );
      }
      const newRows = keptRows.slice(0, remaining).map(({ row }) => row);

      if (newRows.length === 0) {
        logger.info(
          overflow.length
            ? `[sheets:${target}] Nothing written: today's cap is full.`
            : `[sheets:${target}] All ${listings.length} listings already exist in Google Sheets. Skipping append.`,
        );
        break; // break instead of return
      }

      let nextRow = st.lastRow + 1;

      // Write a bold header at the top of today's block, but only once per day.
      // Restart-proof: the decision comes from the sheet state (no data rows
      // dated today exist yet), not process memory.
      if (!st.hasTodayData && sheetId !== undefined) {
        logger.info(`[sheets:${target}] Writing bold header row at row ${nextRow}...`);
        await sheets.spreadsheets.batchUpdate({
          spreadsheetId,
          requestBody: {
            requests: [
              {
                updateCells: {
                  range: {
                    sheetId,
                    startRowIndex: nextRow - 1,
                    startColumnIndex: 0,
                    endColumnIndex: headers.length,
                  },
                  rows: [
                    {
                      values: headers.map((h) => ({
                        userEnteredValue: { stringValue: h },
                        userEnteredFormat: { textFormat: { bold: true } },
                      })),
                    },
                  ],
                  fields: "userEnteredValue,userEnteredFormat.textFormat.bold",
                },
              },
            ],
          },
        });
        st.hasTodayData = true;
        nextRow += 1;
        st.lastRow += 1;
      }

      logger.info(
        `[sheets:${target}] Writing ${newRows.length} new rows to "${sheetName}" starting at row ${nextRow} (skipped ${listings.length - newRows.length} duplicates)...`,
      );
      const response = await sheets.spreadsheets.values.update({
        spreadsheetId,
        range: tabRange(sheetName, `A${nextRow}`),
        valueInputOption: "USER_ENTERED",
        requestBody: {
          values: newRows,
        },
      });

      // Daily count of rows written, by the site each lead came from
      bySource(keptRows.slice(0, remaining).map(({ listing }) => listing), "written");

      // Update caches
      st.lastRow += newRows.length;
      if (st.existingLinks) {
        for (const row of newRows) {
          const link = row[format.linkIndex];
          if (link) {
            st.existingLinks.add(String(link));
            st.existingLinks.add(`url:${String(link)}`);
          }
        }

        for (const listing of listings) {
          if (listing) {
            const addressKey = buildAduDupKey(listing);
            if (addressKey) {
              st.existingLinks.add(addressKey);
            }
          }
        }
      }

      const updatedRange = response.data.updatedRange;
      logger.info(
        `[sheets:${target}] Successfully wrote to Google Sheets at range: ${updatedRange}`,
      );
      break; // Success! Break out of the retry loop
    } catch (error: any) {
      attempt++;
      st.stateLoaded = false; // reload true sheet state before retrying
      cachedSheetsClient = null;
      st.sheetId = undefined;
      st.sheetTitle = undefined;
      logger.error(
        `[sheets:${target}] Failed to write to Google Sheets (attempt ${attempt}/${maxRetries}): ${error.message}`,
      );
      if (attempt >= maxRetries) {
        logger.error(
          `[sheets:${target}] Max retries reached. Listing could not be uploaded.`,
        );
        break;
      }
      // Wait before retrying (2s, 4s, etc)
      await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }
}

/**
 * Rows on a Tool 1 ("main") or Tool 2 ("strict") tab whose "Date Found" is
 * `date` (written with toLocaleDateString(), as buildAduSheetRow does).
 * Null when the tab isn't configured or can't be read. Used by the summary.
 */
export async function countAduRowsForDate(target: SheetTarget, date: Date): Promise<number | null> {
  if (!isSheetTargetConfigured(target)) return null;
  try {
    const auth = new google.auth.GoogleAuth({
      keyFile: getServiceAccountPath(),
      scopes: ["https://www.googleapis.com/auth/spreadsheets.readonly"],
    });
    const sheets = google.sheets({ version: "v4", auth });
    const { spreadsheetId, title } = await resolveAduTab(sheets, target);
    const res = await sheets.spreadsheets.values.get({ spreadsheetId, range: tabRange(title, "A:A") });
    const day = date.toLocaleDateString();
    return (res.data.values ?? []).filter((r) => String(r?.[0] ?? "") === day).length;
  } catch (err) {
    logger.warn(`[sheets:${target}] Could not count rows: ${err instanceof Error ? err.message : err}`);
    return null;
  }
}
