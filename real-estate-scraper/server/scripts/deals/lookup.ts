// scripts/deals/lookup.ts
// ─────────────────────────────────────────────────────────────────────────────
// Stage 2 on the server (tasks O2.1 and O2.2): the Zillow check and the
// estimates for every candidate, through Oxylabs. Server version of
// scripts/console/deals/deals-zillow-checker.js and deals-estimates.js.
//
//   npm run deals:lookup -- data/deals/candidates-2026-12-17.csv
//   npm run deals:lookup -- <file> --out data/deals/checked.csv
//
// For each deal:
//   1. Zillow: finds the property, trying the address as written and then the
//      duplex forms ("798-800 Derrer Rd" → "798 …" and "800 …"; "#1/2" →
//      "#1", "Unit 1", no unit). Records the status, the Zestimate, and fills
//      Units / Beds / Baths / type / ZIP the post didn't give.
//   2. Redfin: the Redfin Estimate, and the high school's GreatSchools rating
//      from the Redfin home page (Zillow's page data doesn't carry ratings;
//      both sites show GreatSchools ratings). Skipped when Zillow shows the
//      home as listed, since the deal fails anyway.
//      Then the Realtor.com estimate (src/scrapers/realtor/realtor.oxylabs.ts)
//      and the Propwire estimated value (src/scrapers/propwire/propwire.oxylabs.ts,
//      which needs the cookie saved by npm run session:propwire).
//   3. Check Result: pass (off market on Zillow and meets the rules checked
//      here), fail (reason in Check Notes) or manual lookup (Zillow didn't
//      resolve the address).
// The importer (npm run deals:import) applies every rule again.
// ─────────────────────────────────────────────────────────────────────────────
import "dotenv/config";
import "../../src/utils/env-files-init";
import * as fs from "fs";
import * as path from "path";
import { DealRow, readDealRows, writeDealCsv, parseMoney, parseNumber } from "./deal-columns";
import {
  MAX_ASKING_PRICE, MIN_HS_RATING, MIN_TOTAL_BEDS, isMultiFamily, locationOf, marketOf, zillowStatusCheck,
} from "./deal-rules";
import { oxylabsFetchDetailed, logOxylabsUsage } from "../../src/scrapers/shared/oxylabs";
import { lookupRedfinEstimate } from "../../src/scrapers/redfin/redfin.address.enricher";
import { fetchRedfinSchools, highSchoolOf } from "../../src/scrapers/redfin/redfin.schools";
import { lookupRealtorViaOxylabs } from "../../src/scrapers/realtor/realtor.oxylabs";
import { lookupPropwireViaOxylabs, PropwireSessionError } from "../../src/scrapers/propwire/propwire.oxylabs";

/** Set once Propwire can't be used (no session, or it expired), so the run stops trying. */
let propwireOff = "";
import { todayEastern } from "./deal-sheet";

const ZILLOW = "https://www.zillow.com";

// ── Address forms ───────────────────────────────────────────────────────────

/** The full address, adding city/state/ZIP from their columns when the Address cell lacks them. */
export function fullAddress(r: DealRow): string {
  const a = (r.Address ?? "").trim();
  if (/\b\d{5}(?:-\d{4})?\s*$/.test(a)) return a;
  const { state, zip, city } = locationOf(r);
  const street = a.split(",")[0].trim();
  return [street, city, [state, zip].filter(Boolean).join(" ")].filter(Boolean).join(", ");
}

/** The address as written first, then the duplex range and unit forms. */
export function addressVariants(address: string): string[] {
  const [street, ...rest] = address.split(",");
  const tail = rest.length ? `,${rest.join(",")}` : "";
  const forms = [street.trim()];
  const range = street.trim().match(/^(\d+)[a-z]?\s*(?:-|&|and)\s*(\d+)[a-z]?\s+(.+)$/i);
  if (range) forms.push(`${range[1]} ${range[3]}`, `${range[2]} ${range[3]}`);
  for (const base of [...forms]) {
    const unit = base.match(/^(.*?)\s*(?:#|\bunits?\b|\bapt\.?|\bste\.?)\s*([a-z0-9]+)(?:\s*(?:\/|-|&|and)\s*([a-z0-9]+))?\s*$/i);
    if (!unit) continue;
    const plain = unit[1].trim();
    const units = [unit[2], unit[3]].filter(Boolean);
    forms.push(...units.map((u) => `${plain} #${u}`), ...units.map((u) => `${plain} Unit ${u}`), `${plain} Apt ${units[0]}`, plain);
  }
  return [...new Set(forms)].map((s) => `${s}${tail}`);
}

const houseNos = (a: string) => {
  const m = String(a).match(/^\s*(\d+)[a-z]?(?:\s*(?:-|&|and)\s*(\d+))?/i);
  return m ? [m[1], m[2]].filter(Boolean) : [];
};
const zipOf = (a: string) => (String(a).match(/\b(\d{5})(?:-\d{4})?\s*$/) ?? [])[1];
const streetWord = (a: string) =>
  String(a).split(",")[0].toLowerCase()
    .replace(/^\s*\d+[a-z]?(?:\s*(?:-|&|and)\s*\d+[a-z]?)?\s+/, "")
    .split(/\s+/).find((w) => w && !/^(n|s|e|w|ne|nw|se|sw|north|south|east|west)\.?$/.test(w)) ?? "";
/** Same house: a house number in common, and the same ZIP or the same street name. */
export const sameHome = (asked: string, got: string) => {
  const a = houseNos(asked), g = houseNos(got);
  if (a.length && !a.some((h) => g.includes(h))) return false;
  const z = zipOf(asked), gz = zipOf(got);
  return !z || !gz || gz === z || (!!streetWord(asked) && streetWord(asked) === streetWord(got));
};

// ── Zillow ──────────────────────────────────────────────────────────────────

class ZillowUnavailable extends Error {}

async function zillowPage(url: string): Promise<string | null> {
  const r = await oxylabsFetchDetailed(url, {
    loggerScope: "deals:zillow",
    render: true,
    minContentLength: 3_000,
    retryOn403: false,
    maxRetries: 2,
    cacheTtlMs: 24 * 60 * 60 * 1000,
  });
  if (r.content) return r.content;
  if (r.status === 404) return null;
  if (["quota", "budget", "auth", "no-credentials"].includes(r.reason ?? "")) throw new ZillowUnavailable(`Oxylabs: ${r.reason}`);
  throw new Error(`Zillow page failed (${r.reason ?? r.status})`);
}

const nextData = (html: string): any => {
  const m = html.match(/<script[^>]+id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i);
  try { return m ? JSON.parse(m[1]) : null; } catch { return null; }
};
function propertyOf(html: string): any {
  const props = nextData(html)?.props?.pageProps;
  let raw = props?.gdpClientCache ?? props?.componentProps?.gdpClientCache;
  try { if (typeof raw === "string") raw = JSON.parse(raw); } catch { return null; }
  const all = Object.values(raw ?? {}).map((v: any) => v?.property).filter(Boolean);
  all.sort((a: any, b: any) => Object.keys(b).length - Object.keys(a).length);
  return all[0] ?? null;
}

/** Zillow's property for this address form, or null. */
async function zillowLookup(address: string): Promise<{ p: any; matched: string } | null> {
  let html = await zillowPage(`${ZILLOW}/homes/${encodeURIComponent(address)}_rb/`);
  if (!html) return null;
  let p = propertyOf(html);
  if (!p) {
    const sr = nextData(html)?.props?.pageProps?.searchPageState?.cat1?.searchResults;
    const hit = [...(sr?.listResults ?? []), ...(sr?.mapResults ?? [])].find((r: any) => sameHome(address, r.address ?? ""));
    if (!hit?.zpid) return null;
    html = await zillowPage(`${ZILLOW}/homedetails/${hit.zpid}_zpid/`);
    p = html ? propertyOf(html) : null;
  }
  if (!p) return null;
  const a = p.address ?? {};
  const matched = `${a.streetAddress ?? ""}, ${a.city ?? ""}, ${a.state ?? ""} ${a.zipcode ?? ""}`;
  return sameHome(address, matched) ? { p, matched } : null;
}

/** Zillow status, turning foreclosure / auction flags into their own status. */
function statusOf(p: any): string {
  const sub = p.listingSubType ?? {};
  if (sub.is_forAuction || sub.isForAuction) return "AUCTION";
  if (sub.is_foreclosure || sub.is_bankOwned || sub.isForeclosure || sub.isBankOwned) return "FORECLOSURE";
  if (p.homeStatus === "FOR_SALE" && /contingent|under contract/i.test(`${p.contingentListingType ?? ""} ${p.listingStatus ?? ""}`)) return "CONTINGENT";
  return p.homeStatus ?? "";
}

// ── Rules this stage checks ─────────────────────────────────────────────────

function failures(r: DealRow): string[] {
  const f: string[] = [];
  if (!marketOf(r)) f.push("outside the target markets");
  const asking = parseMoney(r["Asking Price"]);
  if (asking !== undefined && asking >= MAX_ASKING_PRICE) f.push(`asking $${asking.toLocaleString()} is not under $300,000`);
  if (isMultiFamily(r["Property Type"], r.Units) === false) f.push("not a duplex or larger");
  const beds = parseNumber(r.Beds);
  if (beds !== undefined && beds < MIN_TOTAL_BEDS) f.push(`${beds} beds in total`);
  const hs = parseNumber(r["Zillow HS Rating"]);
  if (hs !== undefined && hs < MIN_HS_RATING) f.push(`high school rating ${hs}`);
  if (zillowStatusCheck(r["Zillow Status"]) === "fail") f.push(`listed on Zillow (${r["Zillow Status"]})`);
  return f;
}

// ── One deal ────────────────────────────────────────────────────────────────

export async function lookupDeal(row: DealRow): Promise<DealRow> {
  const r: DealRow = { ...row };
  const notes: string[] = [];
  const address = fullAddress(r);
  if (!houseNos(address).length) {
    return { ...r, "Check Result": "manual lookup", "Check Notes": "no street number in the address" };
  }

  // 1. Zillow
  let found: { p: any; matched: string } | null = null;
  try {
    for (const form of addressVariants(address)) {
      found = await zillowLookup(form);
      if (found) {
        if (form !== address) notes.push(`matched as "${form.split(",")[0]}"`);
        break;
      }
    }
  } catch (err: any) {
    if (err instanceof ZillowUnavailable) throw err;
    return { ...r, "Check Result": "manual lookup", "Check Notes": `Zillow error: ${err.message}` };
  }
  if (!found) {
    return { ...r, "Check Result": "manual lookup", "Check Notes": "not found on Zillow under any form of the address" };
  }

  const { p, matched } = found;
  const facts = p.resoFacts ?? {};
  r["Matched Address"] = matched;
  const askedZip = zipOf(address), gotZip = p.address?.zipcode;
  if (askedZip && gotZip && askedZip !== gotZip) { notes.push(`ZIP is ${gotZip} on Zillow (source said ${askedZip})`); r.Zip = gotZip; }
  r["Zillow Link"] = p.zpid ? `${ZILLOW}/homedetails/${p.zpid}_zpid/` : "";
  r["Zillow Status"] = statusOf(p);
  r["Zillow Est"] = p.zestimate > 0 ? String(p.zestimate) : "";
  const listed = zillowStatusCheck(r["Zillow Status"]) === "fail";
  if (!r["Zillow Est"] && !listed) notes.push("Zestimate not available on Zillow");

  const fill = (col: keyof DealRow, value: unknown, label: string) => {
    if (!r[col] && value !== undefined && value !== null && value !== "" && value !== 0) {
      r[col] = String(value);
      notes.push(`${label} from Zillow`);
    }
  };
  fill("Zip", p.address?.zipcode, "ZIP");
  fill("City", p.address?.city, "city");
  fill("State", p.address?.state, "state");
  fill("Units", facts.numberOfUnitsTotal ?? facts.unitCount, "units");
  fill("Beds", p.bedrooms ?? facts.bedrooms, "beds");
  fill("Baths", p.bathrooms ?? facts.bathrooms, "baths");
  fill("Property Type", p.homeType ?? facts.homeType, "type");

  // 2. Redfin estimate and the high school rating (only worth it when not already listed)
  if (!listed) {
    try {
      const rf = await lookupRedfinEstimate(matched);
      if (rf.found) {
        if (rf.redfinEstimate) r["Redfin Est"] = String(rf.redfinEstimate);
        else notes.push("Redfin Estimate not available");
        const hs = highSchoolOf(rf.url ? await fetchRedfinSchools(rf.url) : []);
        if (hs) {
          r["Zillow HS Rating"] = hs.rating ? `${hs.rating}/10` : "";
          notes.push(`HS: ${hs.name}${hs.rating ? ` (GreatSchools ${hs.rating}/10, via Redfin)` : " (not rated)"}`);
        } else notes.push("no high school rating found");
      } else notes.push("not found on Redfin");
    } catch (err: any) {
      if (err?.message === "OXYLABS_AUTH_FAILED") throw new ZillowUnavailable("Oxylabs rejected the credentials");
      notes.push(`Redfin error: ${err.message}`);
    }

    // 3. Realtor.com estimate
    try {
      const rl = await lookupRealtorViaOxylabs(matched);
      if (rl.estimate) r["Realtor Est"] = String(rl.estimate);
      else notes.push(rl.found ? "Realtor estimate not available" : "not found on Realtor.com");
    } catch (err: any) {
      notes.push(`Realtor error: ${err.message}`);
    }

    // 4. Propwire estimated value (needs propwire-session.json)
    if (propwireOff) notes.push(`Propwire skipped: ${propwireOff}`);
    else {
      try {
        const pw = await lookupPropwireViaOxylabs(matched);
        if (pw.estimate) r["Propwire Est"] = String(pw.estimate);
        else notes.push(pw.found ? "Propwire estimate not available" : pw.error === "session_expired" ? "Propwire session expired" : "not found on Propwire");
        if (pw.error === "session_expired") propwireOff = "session expired (run npm run session:propwire)";
      } catch (err: any) {
        if (err instanceof PropwireSessionError) {
          propwireOff = err.message;
          console.warn(`[deals:lookup] Propwire estimates off for this run: ${err.message}`);
        }
        notes.push(`Propwire error: ${err.message}`);
      }
    }
  }

  const fails = failures(r);
  if (zillowStatusCheck(r["Zillow Status"]) === "unknown") notes.push(`unrecognised Zillow status "${r["Zillow Status"]}" — check by hand`);
  r["Check Result"] = fails.length ? "fail" : "pass";
  r["Check Notes"] = [...fails, ...notes].join("; ");
  return r;
}

// ── Result cache ────────────────────────────────────────────────────────────
// deals:run runs back-to-back, so the same candidates come round every few
// minutes. A row's check is reused for DEALS_LOOKUP_CACHE_HOURS (default 24)
// as long as the address and asking price are unchanged.
const LOOKUP_CACHE_FILE = path.resolve(__dirname, "../../data/deals/lookup-cache.json");
const LOOKUP_CACHE_MS = Number(process.env.DEALS_LOOKUP_CACHE_HOURS ?? 24) * 60 * 60 * 1000;
const CHECK_KEYS = [
  "Matched Address", "Zillow Link", "Zillow Status", "Zillow HS Rating", "Zillow Est",
  "Redfin Est", "Realtor Est", "Propwire Est", "Check Result", "Check Notes", "Baths", "Beds",
] as const;
type CacheEntry = { at: number; check: DealRow };

function loadLookupCache(): Record<string, CacheEntry> {
  try {
    const all = JSON.parse(fs.readFileSync(LOOKUP_CACHE_FILE, "utf8")) as Record<string, CacheEntry>;
    const now = Date.now();
    return Object.fromEntries(Object.entries(all).filter(([, e]) => now - e.at <= LOOKUP_CACHE_MS));
  } catch {
    return {};
  }
}
const lookupKey = (r: DealRow) => {
  const a = fullAddress(r);
  return a && /\d/.test(r.Address ?? "") ? `${a.toLowerCase()}|${r["Asking Price"] ?? ""}` : "";
};

/** Looks up every row; stops early (keeping what it has) if Oxylabs is out of quota. */
export async function lookupDeals(rows: DealRow[]): Promise<DealRow[]> {
  const out: DealRow[] = [];
  const cache = LOOKUP_CACHE_MS > 0 ? loadLookupCache() : {};
  const save = () => {
    if (LOOKUP_CACHE_MS <= 0) return;
    fs.mkdirSync(path.dirname(LOOKUP_CACHE_FILE), { recursive: true });
    fs.writeFileSync(LOOKUP_CACHE_FILE, JSON.stringify(cache));
  };
  for (const [i, row] of rows.entries()) {
    const label = fullAddress(row) || row.Link || `row ${i + 1}`;
    const key = lookupKey(row);
    const hit = key ? cache[key] : undefined;
    if (hit) {
      const r = { ...row, ...hit.check };
      out.push(r);
      console.log(`[deals:lookup] ${i + 1}/${rows.length} ${label}: ${r["Check Result"]} (checked ${Math.round((Date.now() - hit.at) / 60000)} min ago)`);
      continue;
    }
    try {
      const r = await lookupDeal(row);
      out.push(r);
      if (key) {
        cache[key] = { at: Date.now(), check: Object.fromEntries(CHECK_KEYS.filter((k) => r[k] != null).map((k) => [k, r[k]])) as DealRow };
        save();
      }
      console.log(`[deals:lookup] ${i + 1}/${rows.length} ${label}: ${r["Check Result"]}${r["Check Notes"] ? ` — ${r["Check Notes"]}` : ""}`);
    } catch (err: any) {
      console.error(`[deals:lookup] stopped at ${label}: ${err.message}. ${rows.length - i} row(s) not looked up.`);
      out.push(...rows.slice(i).map((r) => ({ ...r, "Check Result": "manual lookup", "Check Notes": `not looked up: ${err.message}` })));
      break;
    }
  }
  return out;
}

if (require.main === module) {
  (async () => {
    const argv = process.argv.slice(2);
    const file = argv.find((a) => !a.startsWith("--"));
    if (!file) throw new Error("usage: npm run deals:lookup -- <candidates.csv> [--out <checked.csv>]");
    const outIdx = argv.indexOf("--out");
    const outFile = outIdx >= 0 ? path.resolve(argv[outIdx + 1]) : path.join(path.dirname(path.resolve(file)), `checked-${todayEastern()}.csv`);
    const rows = readDealRows(fs.readFileSync(file, "utf8"));
    console.log(`[deals:lookup] ${rows.length} deal(s) from ${file}`);
    const checked = await lookupDeals(rows);
    fs.writeFileSync(outFile, writeDealCsv(checked));
    const count = (v: string) => checked.filter((r) => r["Check Result"] === v).length;
    console.log(`\n${count("pass")} pass, ${count("fail")} fail, ${count("manual lookup")} manual lookup → ${outFile}`);
    console.log(`Next: npm run deals:import -- "${outFile}" --dry-run`);
    logOxylabsUsage();
  })().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}
