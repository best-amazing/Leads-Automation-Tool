// src/scrapers/realtor/realtor.oxylabs.ts
// ─────────────────────────────────────────────────────────────────────────────
// Address → Realtor.com estimate, every request through the shared Oxylabs
// client (no Kasada tokens, no proxy setup).
//
//   1. parser-external.geo.moveaws.com/suggest  (Realtor's public address
//      suggest service) → the property's mpr_id
//   2. www.realtor.com/realestateandhomes-detail/M<mpr_id>, rendered (the plain
//      page answers 613) → __NEXT_DATA__ → home.estimates.current_values
//
// The best estimate is the one Realtor marks isbest_homevalue; low and high are
// the smallest and largest of the providers' values.
// ─────────────────────────────────────────────────────────────────────────────
import * as cheerio from "cheerio";
import { oxylabsFetchDetailed } from "../shared/oxylabs";

export interface RealtorOxylabsEstimate {
  found: boolean;
  mprId: string | null;
  url: string | null;
  address: string | null;
  estimate: number | null;
  estimateLow: number | null;
  estimateHigh: number | null;
  status: string | null;
  listPrice: number | null;
  beds: number | null;
  baths: number | null;
  sqft: number | null;
  error?: string;
}

const DAY = 24 * 60 * 60 * 1000;

interface Suggestion { mpr_id?: string; line?: string; city?: string; state_code?: string; postal_code?: string; area_type?: string }

const houseNumber = (s: string | undefined) => (s ?? "").trim().match(/^(\d+)/)?.[1];

/** Realtor's suggestion for the address, only when house number (and ZIP, if given) agree. */
export async function realtorSuggest(address: string): Promise<Suggestion | null> {
  const url =
    `https://parser-external.geo.moveaws.com/suggest?input=${encodeURIComponent(address)}` +
    `&client_id=rdc-home&limit=5&area_types=address`;
  const r = await oxylabsFetchDetailed(url, {
    loggerScope: "realtor",
    render: false,
    directFirst: true,
    minContentLength: 0,
    retryOn403: false,
    maxRetries: 2,
    cacheTtlMs: 30 * DAY,
  });
  if (!r.content) return null;
  let hits: Suggestion[] = [];
  try {
    hits = JSON.parse(r.content)?.autocomplete ?? [];
  } catch {
    return null;
  }
  const num = houseNumber(address);
  const zip = address.match(/\b(\d{5})(?:-\d{4})?\s*$/)?.[1];
  return (
    hits.find(
      (h) =>
        h.area_type === "address" && h.mpr_id &&
        (!num || houseNumber(h.line) === num) &&
        (!zip || !h.postal_code || h.postal_code === zip),
    ) ?? null
  );
}

/** Walks any JSON value for the first object that has `estimates.current_values`. */
function findHome(node: any, depth = 0): any {
  if (!node || typeof node !== "object" || depth > 12) return null;
  if (Array.isArray(node?.estimates?.current_values)) return node;
  for (const v of Object.values(node)) {
    const hit = findHome(v, depth + 1);
    if (hit) return hit;
  }
  return null;
}

export function parseRealtorDetail(html: string): Omit<RealtorOxylabsEstimate, "found" | "mprId" | "url" | "address"> & { address: string | null } | null {
  const $ = cheerio.load(html);
  const raw = $("#__NEXT_DATA__").text();
  if (!raw) return null;
  let home: any;
  try {
    home = findHome(JSON.parse(raw));
  } catch {
    return null;
  }
  if (!home) return null;
  const values: { estimate?: number; isbest_homevalue?: boolean }[] = home.estimates.current_values;
  const nums = values.map((v) => v.estimate).filter((v): v is number => typeof v === "number").sort((a, b) => a - b);
  const best = values.find((v) => v.isbest_homevalue)?.estimate ?? nums[Math.floor(nums.length / 2)] ?? null;
  const d = home.description ?? {};
  const a = home.location?.address ?? {};
  const n = (v: unknown) => (typeof v === "number" ? v : v != null && v !== "" && !isNaN(Number(v)) ? Number(v) : null);
  return {
    address: [a.line, a.city, [a.state_code, a.postal_code].filter(Boolean).join(" ")].filter(Boolean).join(", ") || null,
    estimate: n(best),
    estimateLow: nums.length > 1 ? nums[0] : null,
    estimateHigh: nums.length > 1 ? nums[nums.length - 1] : null,
    status: home.status ?? null,
    listPrice: n(home.list_price),
    beds: n(d.beds),
    baths: n(d.baths_consolidated ?? d.baths),
    sqft: n(d.sqft),
  };
}

export async function lookupRealtorViaOxylabs(address: string): Promise<RealtorOxylabsEstimate> {
  const empty: RealtorOxylabsEstimate = {
    found: false, mprId: null, url: null, address: null, estimate: null, estimateLow: null,
    estimateHigh: null, status: null, listPrice: null, beds: null, baths: null, sqft: null,
  };
  const hit = await realtorSuggest(address);
  if (!hit?.mpr_id) return { ...empty, error: "address_not_found" };
  const url = `https://www.realtor.com/realestateandhomes-detail/M${hit.mpr_id}`;
  const page = await oxylabsFetchDetailed(url, {
    loggerScope: "realtor",
    render: true,
    minContentLength: 20_000,
    retryOn403: false,
    maxRetries: 2,
    cacheTtlMs: 7 * DAY,
  });
  const detail = page.content ? parseRealtorDetail(page.content) : null;
  if (!detail) return { ...empty, mprId: hit.mpr_id, url, error: page.reason ?? "no_estimate_data" };
  return { ...empty, ...detail, found: true, mprId: hit.mpr_id, url, address: detail.address ?? hit.line ?? null };
}
