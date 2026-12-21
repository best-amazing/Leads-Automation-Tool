// scripts/deals/deal-columns.ts
// ─────────────────────────────────────────────────────────────────────────────
// The columns every off-market deals script reads and writes, plus a small
// CSV/TSV reader and writer. See docs/deal-sourcing-implementation-plan.md.
//
//   candidates  — Stage 1 output: a deal as found on an approved source
//   checked     — Stage 2 output: candidates + what Zillow / Redfin /
//                 Realtor.com / Propwire returned
//
// The browser-console scripts (scripts/browser-scrape/automated-deal-sourcing/) carry a copy of these
// column names. Keep them in sync.
// ─────────────────────────────────────────────────────────────────────────────

export const CANDIDATE_COLUMNS = [
  "Source",
  "Address",
  "City",
  "State",
  "Zip",
  "Seller Name",
  "Seller Phone",
  "Seller Email",
  "Property Type",
  "Units",
  "Beds",
  "Baths",
  "Asking Price",
  "Agreed Price",
  "Seller ARV",
  "Link",
  "Notes",
] as const;

export const CHECK_COLUMNS = [
  "Matched Address",
  "Zillow Link",
  "Zillow Status",
  "Zillow HS Rating",
  "Zillow Est",
  "Redfin Est",
  "Realtor Est",
  "Propwire Est",
  "Redfin Link",
  "Realtor Link",
  "Propwire Link",
  "Deed Transfer Date",
  "Check Result",
  "Check Notes",
] as const;

export const CHECKED_COLUMNS = [...CANDIDATE_COLUMNS, ...CHECK_COLUMNS] as const;

export type CandidateColumn = (typeof CANDIDATE_COLUMNS)[number];
export type CheckedColumn = (typeof CHECKED_COLUMNS)[number];
export type DealRow = Partial<Record<CheckedColumn, string>>;

// ── Reading ─────────────────────────────────────────────────────────────────

/** Splits CSV or TSV text into rows of cells. Handles quoted cells with commas, quotes and line breaks. */
export function parseDelimited(text: string): string[][] {
  const clean = text.replace(/^﻿/, "");
  const firstLine = clean.split(/\r?\n/, 1)[0] ?? "";
  const delimiter = firstLine.includes("\t") ? "\t" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (quoted) {
      if (ch === '"' && clean[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === delimiter) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && clean[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((c) => c.trim() !== "")) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== "")) rows.push(row);
  return rows;
}

/**
 * Reads deal rows by header name. Unknown headers are ignored, and blank
 * cells and missing columns are both left out of the row, so a file with only
 * some of the columns still reads.
 */
export function readDealRows(text: string): DealRow[] {
  const [header, ...body] = parseDelimited(text);
  if (!header) return [];
  const known = new Set<string>(CHECKED_COLUMNS);
  const index = header.map((h) => {
    const name = h.trim();
    return known.has(name) ? (name as CheckedColumn) : undefined;
  });
  return body.map((cells) => {
    const row: DealRow = {};
    index.forEach((col, i) => {
      const value = cells[i]?.trim();
      if (col && value) row[col] = value;
    });
    return row;
  });
}

// ── Writing ─────────────────────────────────────────────────────────────────

const csvCell = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** Writes rows as CSV with the given columns (the checked set by default). */
export function writeDealCsv(
  rows: DealRow[],
  columns: readonly CheckedColumn[] = CHECKED_COLUMNS,
): string {
  const lines = [columns.join(",")];
  for (const row of rows) lines.push(columns.map((c) => csvCell(row[c] ?? "")).join(","));
  return lines.join("\n") + "\n";
}

// ── Values ──────────────────────────────────────────────────────────────────

/** "$185,000", "185k", "1.2m" → number; anything else → undefined. */
export function parseMoney(value: string | undefined): number | undefined {
  const s = String(value ?? "").trim().toLowerCase().replace(/[$,\s]/g, "");
  const m = s.match(/^(\d+(?:\.\d+)?)(k|m)?$/);
  if (!m) return undefined;
  const n = Number(m[1]) * (m[2] === "k" ? 1_000 : m[2] === "m" ? 1_000_000 : 1);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

/** "3", "3.5", "7/10" → number; anything else → undefined. */
export function parseNumber(value: string | undefined): number | undefined {
  const m = String(value ?? "").match(/-?\d+(?:\.\d+)?/);
  if (!m) return undefined;
  const n = Number(m[0]);
  return Number.isFinite(n) ? n : undefined;
}
