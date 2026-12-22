// scripts/deals/deal-rules.ts
// ─────────────────────────────────────────────────────────────────────────────
// Qualification, maths and ranking for off-market deals, from the Deal
// Sourcing Instructions (Dec 14, 2026). See docs/deal-sourcing-implementation-plan.md.
//
// A deal qualifies only when every rule is met:
//   • asking price under $300,000
//   • duplex or larger, 3+ bedrooms in total
//   • Zillow high school rating 3 or higher
//   • off market on Zillow (Zillow's displayed status, taken literally)
//   • at least 1 estimate from Zillow, Redfin, Realtor.com or Propwire (when
//     Zillow has no Zestimate, one from another site is enough; changed from 2
//     on 12/22/2026 at the team's request)
//   • in a target market, from an approved source
//
// A rule that can't be checked because a value is missing makes the deal
// "needs-review" instead of "qualified", so nothing unverified is recorded as
// a qualified deal.
//
// Maths: ARV = the shared rule in src/utils/arv.ts; repairs = $50,000 on
// every deal; All-In = asking + repairs; equity = ARV − All-In; deals at
// All-In/ARV ≤ 86% are flagged.
// ─────────────────────────────────────────────────────────────────────────────
import { pickArv, EstimateSite } from "../../src/utils/arv";
import { DealRow, parseMoney, parseNumber } from "./deal-columns";

export const MAX_ASKING_PRICE = 300_000;
export const MIN_TOTAL_BEDS = 3;
export const MIN_HS_RATING = 3;
export const MIN_ESTIMATES = 1;
export const REPAIRS = 50_000;
export const FLAG_ALL_IN_PCT = 0.86;

// ── Markets ─────────────────────────────────────────────────────────────────
// In priority order. Columbus is matched by city name: its 43xxx ZIPs are
// shared with the rest of central Ohio.
export interface Market {
  name: string;
  phase: 1 | 2;
  /** Ranking group: 1 Columbus, 2 rest of Ohio, 3 Milwaukee, 4 Phase 2 markets. */
  group: 1 | 2 | 3 | 4;
  state: string;
  zip: RegExp;
  city?: RegExp;
}

export const MARKETS: Market[] = [
  { name: "Columbus, OH", phase: 1, group: 1, state: "OH", zip: /^43/, city: /^columbus$/i },
  { name: "Ohio", phase: 1, group: 2, state: "OH", zip: /^4[345]/ },
  { name: "Milwaukee, WI", phase: 1, group: 3, state: "WI", zip: /^53/ },
  { name: "Indianapolis, IN", phase: 2, group: 4, state: "IN", zip: /^46/ },
  { name: "Louisville, KY", phase: 2, group: 4, state: "KY", zip: /^40/ },
  { name: "Pittsburgh, PA", phase: 2, group: 4, state: "PA", zip: /^15/ },
  { name: "Detroit, MI", phase: 2, group: 4, state: "MI", zip: /^48/ },
  { name: "Kalamazoo, MI", phase: 2, group: 4, state: "MI", zip: /^49/ },
  { name: "Waterloo, IA", phase: 2, group: 4, state: "IA", zip: /^50/ },
];

/** State, ZIP and city from the row's own columns, else from the address text. */
export function locationOf(row: DealRow): { state?: string; zip?: string; city?: string } {
  const address = row.Address ?? "";
  const zip = (row.Zip?.match(/\d{5}/) ?? address.match(/\b(\d{5})(?:-\d{4})?\s*$/))?.[0]?.slice(0, 5);
  const state = (row.State?.trim() || address.match(/\b([A-Z]{2})\s+\d{5}/)?.[1] || "").toUpperCase() || undefined;
  const parts = address.split(",").map((p) => p.trim());
  const city = row.City?.trim() || (parts.length >= 3 ? parts[parts.length - 2] : undefined);
  return { state, zip, city };
}

export function marketOf(row: DealRow): Market | undefined {
  const { state, zip, city } = locationOf(row);
  if (!state || !zip) return undefined;
  return MARKETS.find(
    (m) => m.state === state && m.zip.test(zip) && (!m.city || (!!city && m.city.test(city))),
  );
}

// ── Property type ───────────────────────────────────────────────────────────
const MULTI_TYPE_RE =
  /\b(duplex|triplex|fourplex|quadplex|[2-4][- ]?plex|multi[- _]?family|mfh|multi[- ]?unit|apartments?)\b/i;
const NOT_MULTI_TYPE_RE =
  /\b(single[- _]?family|sfh|sfr|condo(minium)?|town ?(house|home)|mobile|manufactured|land|lot)\b/i;

/** true = duplex or larger, false = not, undefined = can't tell. */
export function isMultiFamily(type: string | undefined, units: string | undefined): boolean | undefined {
  const u = parseNumber(units);
  if (u !== undefined) return u >= 2;
  const t = String(type ?? "");
  if (MULTI_TYPE_RE.test(t)) return true;
  if (NOT_MULTI_TYPE_RE.test(t)) return false;
  return undefined;
}

// ── Zillow status ───────────────────────────────────────────────────────────
// Zillow's own values (homeStatus) and the words it shows on the page.
// "OTHER" is the value Zillow uses for homes it displays as "Off market".
const OFF_MARKET_STATUSES = new Set(["OFF_MARKET", "OTHER"]);
const LISTED_STATUSES = new Set([
  "FOR_SALE", "ACTIVE", "COMING_SOON", "PENDING", "CONTINGENT", "UNDER_CONTRACT",
  "FORECLOSURE", "FORECLOSED", "PRE_FORECLOSURE", "AUCTION", "FOR_RENT",
  "SOLD", "RECENTLY_SOLD",
]);

/** "pass" = off market, "fail" = a status the instructions skip, "unknown" = can't tell. */
export function zillowStatusCheck(status: string | undefined): "pass" | "fail" | "unknown" {
  const s = String(status ?? "").replace(/\(.*\)/, "").trim().toUpperCase().replace(/[\s-]+/g, "_");
  if (!s) return "unknown";
  if (OFF_MARKET_STATUSES.has(s)) return "pass";
  if (LISTED_STATUSES.has(s)) return "fail";
  return "unknown";
}

// ── Sources ─────────────────────────────────────────────────────────────────
// Not allowed as a deal source: bank-owned, foreclosure, city-owned, land
// bank and auction sites, or MLS / retail listing sites.
const BANNED_SOURCE_RE =
  /\b(bank[- ]owned|reo|foreclos\w*|city[- ]owned|land ?bank|auctions?|hud ?homes?|mls|zillow|redfin|realtor\.com|realtor|homes\.com|trulia)\b/i;

export function bannedSource(row: DealRow): string | undefined {
  const host = (() => {
    try { return row.Link ? new URL(row.Link).hostname.replace(/^www\./, "") : ""; } catch { return ""; }
  })();
  const hit = `${row.Source ?? ""} ${host}`.match(BANNED_SOURCE_RE);
  return hit ? hit[0] : undefined;
}

// ── Estimates and maths ─────────────────────────────────────────────────────
export function estimatesOf(row: DealRow): Record<EstimateSite, number | undefined> {
  return {
    zillow: parseMoney(row["Zillow Est"]),
    redfin: parseMoney(row["Redfin Est"]),
    realtor: parseMoney(row["Realtor Est"]),
    propwire: parseMoney(row["Propwire Est"]),
  };
}

export interface DealMath {
  asking?: number;
  arv?: number;
  arvSite?: EstimateSite;
  repairs: number;
  allIn?: number;
  /** (asking + repairs) ÷ ARV, e.g. 0.82 */
  allInPct?: number;
  equity?: number;
  /** All-In/ARV at or below 86% */
  flagged: boolean;
}

export function dealMath(row: DealRow): DealMath {
  const asking = parseMoney(row["Asking Price"]);
  const arv = pickArv(estimatesOf(row));
  const math: DealMath = { asking, arv: arv?.value, arvSite: arv?.site, repairs: REPAIRS, flagged: false };
  if (asking === undefined || !arv) return math;
  math.allIn = asking + REPAIRS;
  math.allInPct = math.allIn / arv.value;
  math.equity = arv.value - math.allIn;
  math.flagged = math.allInPct <= FLAG_ALL_IN_PCT;
  return math;
}

// ── Qualification ───────────────────────────────────────────────────────────
export interface DealCheck {
  status: "qualified" | "needs-review" | "rejected";
  /** Rules the deal breaks. */
  failures: string[];
  /** Rules that couldn't be checked because a value is missing. */
  missing: string[];
  market?: Market;
}

export function qualifyDeal(row: DealRow): DealCheck {
  const failures: string[] = [];
  const missing: string[] = [];

  const market = marketOf(row);
  if (!market) {
    const { state, zip } = locationOf(row);
    if (!state || !zip) missing.push("state and ZIP");
    else failures.push(`outside the target markets (${state} ${zip})`);
  }

  const banned = bannedSource(row);
  if (banned) failures.push(`source not allowed (${banned})`);
  else if (!row.Source?.trim()) missing.push("source");

  const asking = parseMoney(row["Asking Price"]);
  if (asking === undefined) missing.push("asking price");
  else if (asking >= MAX_ASKING_PRICE) failures.push(`asking $${asking.toLocaleString()} is not under $300,000`);

  const multi = isMultiFamily(row["Property Type"], row.Units);
  if (multi === undefined) missing.push("property type or units");
  else if (!multi) failures.push(`not a duplex or larger (${row["Property Type"] || `${row.Units} unit`})`);

  const beds = parseNumber(row.Beds);
  if (beds === undefined) missing.push("beds");
  else if (beds < MIN_TOTAL_BEDS) failures.push(`${beds} beds in total (needs ${MIN_TOTAL_BEDS}+)`);

  const hs = parseNumber(row["Zillow HS Rating"]);
  if (hs === undefined) missing.push("Zillow high school rating");
  else if (hs < MIN_HS_RATING) failures.push(`Zillow high school rating ${hs} (needs ${MIN_HS_RATING}+)`);

  const status = zillowStatusCheck(row["Zillow Status"]);
  if (status === "fail") failures.push(`listed on Zillow (${row["Zillow Status"]})`);
  else if (status === "unknown") missing.push(row["Zillow Status"] ? `Zillow status "${row["Zillow Status"]}"` : "Zillow status");

  const estimateCount = Object.values(estimatesOf(row)).filter((v) => v !== undefined).length;
  if (estimateCount < MIN_ESTIMATES) failures.push(`${estimateCount} estimate(s) (needs ${MIN_ESTIMATES}+)`);

  const statusOut = failures.length ? "rejected" : missing.length ? "needs-review" : "qualified";
  return { status: statusOut, failures, missing, market };
}

// ── Ranking ─────────────────────────────────────────────────────────────────
// Per the Deal Sourcing Instructions: rank by highest equity, ARV − (Asking +
// Repairs). Off-market deals come before anything else, which holds because a
// deal that isn't off market on Zillow never qualifies. Deals at ≤ 86%
// All-In/ARV are called out (dealMath().flagged), not ranked separately.
/** Highest equity first; deals with no equity figure go last. */
export function rankDeals<T extends DealRow>(rows: T[]): T[] {
  const keyed = rows.map((row) => ({ row, equity: dealMath(row).equity ?? Number.NEGATIVE_INFINITY }));
  keyed.sort((a, b) => b.equity - a.equity);
  return keyed.map((k) => k.row);
}
