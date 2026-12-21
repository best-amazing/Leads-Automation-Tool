// scripts/deals/deal-sheet.ts
// ─────────────────────────────────────────────────────────────────────────────
// The Team JED deals tab: its columns, and how a checked deal becomes a row.
// Pure functions only (no Google calls), so they can be unit-tested; the
// importer (import-deals-csv.ts) does the reading and writing.
//
// Columns follow "What to record for every deal" in the Deal Sourcing
// Instructions (Dec 14, 2026), plus the ranking columns the tab is sorted by
// (highest Equity first) and the ≤ 86% call-out. Priority is kept as information (the market group).
// ─────────────────────────────────────────────────────────────────────────────
import { DealRow, parseMoney, parseNumber } from "./deal-columns";
import { dealMath, locationOf, marketOf } from "./deal-rules";

export const DEAL_SHEET_HEADERS = [
  "Date Added",
  "Priority",
  "Market",
  "Source",
  "Address",
  "City",
  "State",
  "Zip",
  "Seller Name",
  "Seller Phone",
  "Seller Email",
  "Contact",
  "Property Type",
  "Units",
  "Beds",
  "Baths",
  "Asking Price",
  "Agreed Price",
  "Est. Repairs",
  "Zillow Est",
  "Redfin Est",
  "Realtor Est",
  "Propwire Est",
  "ARV",
  "ARV From",
  "Equity",
  "All-In/ARV %",
  "≤ 86%",
  "Zillow HS Rating",
  "Zillow Status",
  "Deed Transfer Date",
  "Link",
  "Zillow Link",
  "Redfin Link",
  "Realtor Link",
  "Propwire Link",
  "Notes",
] as const;

export type DealSheetHeader = (typeof DEAL_SHEET_HEADERS)[number];

/** Column index (0-based) of a header, for sorting and reading back. */
export const col = (h: DealSheetHeader): number => DEAL_SHEET_HEADERS.indexOf(h);

export const CONTACT_NEEDED = "contact needed";

/** "contact needed" when the row has neither a phone number nor an email. */
export function contactStatus(row: DealRow): string {
  const phone = (row["Seller Phone"] ?? "").replace(/\D/g, "");
  const email = /\S+@\S+\.\S+/.test(row["Seller Email"] ?? "");
  return phone.length >= 7 || email ? "" : CONTACT_NEEDED;
}

/** "798-800 Derrer Rd, Columbus, OH 43204" from the row's own columns. */
export function fullDealAddress(row: DealRow): string {
  const address = (row.Address ?? "").trim();
  if (/\b\d{5}(?:-\d{4})?\s*$/.test(address)) return address;
  const { state, zip } = locationOf(row);
  const street = address.split(",")[0].trim();
  return [street, row.City?.trim(), [state, zip].filter(Boolean).join(" ")].filter(Boolean).join(", ");
}

const ARV_SITE_LABEL = { zillow: "Zillow", redfin: "Redfin", realtor: "Realtor.com", propwire: "Propwire" } as const;

/**
 * The sheet row for a qualified deal. Money and percentages are numbers (the
 * percentage as "82.4%", which Sheets reads as a number), so the tab can be
 * sorted and summed.
 */
export function buildDealSheetRow(row: DealRow, dateAdded: string): (string | number)[] {
  const math = dealMath(row);
  const market = marketOf(row);
  const { state, zip, city } = locationOf(row);
  const num = (v: string | undefined) => parseMoney(v) ?? "";
  const values: Record<DealSheetHeader, string | number> = {
    "Date Added": dateAdded,
    Priority: market?.group ?? 9,
    Market: market?.name ?? "",
    Source: row.Source ?? "",
    Address: fullDealAddress(row),
    City: city ?? "",
    State: state ?? "",
    Zip: zip ?? "",
    "Seller Name": row["Seller Name"] ?? "",
    "Seller Phone": row["Seller Phone"] ?? "",
    "Seller Email": row["Seller Email"] ?? "",
    Contact: contactStatus(row),
    "Property Type": row["Property Type"] ?? "",
    Units: parseNumber(row.Units) ?? "",
    Beds: parseNumber(row.Beds) ?? "",
    Baths: parseNumber(row.Baths) ?? "",
    "Asking Price": math.asking ?? "",
    "Agreed Price": num(row["Agreed Price"]),
    "Est. Repairs": math.repairs,
    "Zillow Est": num(row["Zillow Est"]),
    "Redfin Est": num(row["Redfin Est"]),
    "Realtor Est": num(row["Realtor Est"]),
    "Propwire Est": num(row["Propwire Est"]),
    ARV: math.arv ?? "",
    "ARV From": math.arvSite ? ARV_SITE_LABEL[math.arvSite] : "",
    Equity: math.equity ?? "",
    "All-In/ARV %": math.allInPct !== undefined ? `${(math.allInPct * 100).toFixed(1)}%` : "",
    "≤ 86%": math.flagged ? "YES" : "",
    "Zillow HS Rating": parseNumber(row["Zillow HS Rating"]) ?? "",
    "Zillow Status": row["Zillow Status"] ?? "",
    "Deed Transfer Date": row["Deed Transfer Date"] ?? "",
    Link: row.Link ?? row["Zillow Link"] ?? "",
    "Zillow Link": row["Zillow Link"] ?? "",
    "Redfin Link": row["Redfin Link"] ?? "",
    "Realtor Link": row["Realtor Link"] ?? "",
    "Propwire Link": row["Propwire Link"] ?? "",
    Notes: [row.Notes, row["Check Notes"]].filter(Boolean).join("; "),
  };
  return DEAL_SHEET_HEADERS.map((h) => values[h]);
}

/** Today in Eastern time as YYYY-MM-DD (the markets are all Eastern/Central). */
export function todayEastern(now = new Date()): string {
  return now.toLocaleDateString("en-CA", { timeZone: "America/New_York" });
}

export interface DaySummary {
  date: string;
  qualifiedToday: number;
  target: number;
  flagged: { address: string; allInPct: string; equity: string | number; contact: string }[];
}

/** Most qualified deals added per day: a hard stop (DEALS_DAILY_CAP, default 30). */
export const DAILY_TARGET = Number(process.env.DEALS_DAILY_CAP ?? 30);

/**
 * A "Date Added" cell as YYYY-MM-DD, however Sheets returns it: the text
 * written, a date serial number, or a M/D/YYYY display string.
 */
export function dateCell(v: string | number | undefined): string {
  if (typeof v === "number") return new Date(Date.UTC(1899, 11, 30) + v * 86_400_000).toISOString().slice(0, 10);
  const s = String(v ?? "").trim();
  const us = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  return us ? `${us[3]}-${us[1].padStart(2, "0")}-${us[2].padStart(2, "0")}` : s;
}

/** An "All-In/ARV %" cell as "82.4%", whether Sheets returns 0.824 or the text. */
export function pctCell(v: string | number | undefined): string {
  return typeof v === "number" ? `${(v * 100).toFixed(1)}%` : String(v ?? "");
}

/** Qualified deals added on `date`, against the daily target, and those at ≤ 86%. */
export function summarizeDay(sheetRows: (string | number)[][], date: string): DaySummary {
  const today = sheetRows.filter((r) => dateCell(r[col("Date Added")]) === date);
  return {
    date,
    qualifiedToday: today.length,
    target: DAILY_TARGET,
    flagged: today
      .filter((r) => String(r[col("≤ 86%")] ?? "").trim().toUpperCase() === "YES")
      .map((r) => ({
        address: String(r[col("Address")] ?? ""),
        allInPct: pctCell(r[col("All-In/ARV %")]),
        equity: r[col("Equity")] ?? "",
        contact: String(r[col("Contact")] ?? ""),
      })),
  };
}
