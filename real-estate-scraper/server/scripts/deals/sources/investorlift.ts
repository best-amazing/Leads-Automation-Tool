// scripts/deals/sources/investorlift.ts
// ─────────────────────────────────────────────────────────────────────────────
// InvestorLift marketplace (task O3.8 / T4.4): multi-unit deals under $300k
// in the target markets. Server port of scripts/browser-scrape/automated-deal-sourcing/2-scrape/deals-investorlift.js.
//
// Needs a logged-in session: investorlift-session.json, made with
// `npm run session:investorlift`. InvestorLift blocks proxied requests (see
// src/scrapers/investorlift/investorlift.scraper.ts), so this source calls the
// marketplace API directly with the session's cookies, not through Oxylabs.
//
// Street addresses: InvestorLift hides them. The street is taken from the
// description when the wholesaler wrote it there. This source never presses
// "Get address": that sends the seller an inquiry from the account and is
// capped at 5 a day, so it stays a manual step on the deals you pick.
// ─────────────────────────────────────────────────────────────────────────────
import * as fs from "fs";
import * as path from "path";
import { DealRow } from "../deal-columns";
import { SERVER_ROOT } from "../../../src/utils/server-root";
import {
  DealSource, SourceOptions, MAX_ASKING_PRICE, MIN_PRICE, MIN_TOTAL_BEDS,
  emailOf, htmlText, inStates, marketGroup, num, pause, phoneOf, skipCounter, typeOf, unitsOf,
} from "./common";

const API = "https://investorlift.com/marketplace/api/customer/api/properties";
const SESSION_FILE = path.join(SERVER_ROOT, "investorlift-session.json");
const LOOKBACK_DAYS = 60;
const REQUEST_TIMEOUT_MS = 90_000; // the list is ~17 MB
// property_type_id from /api/customer/api/dictionaries: 5 = multi-family;
// house types count only when the title or description says duplex etc.
const MULTI_FAMILY = 5;
const HOUSE_TYPES = new Set([1, 2, 3, 8]);
const STATUS_AVAILABLE = 2;

class SessionError extends Error {}

function cookieHeader(): string {
  if (!fs.existsSync(SESSION_FILE)) throw new SessionError(`no ${path.basename(SESSION_FILE)}; run npm run session:investorlift`);
  const state = JSON.parse(fs.readFileSync(SESSION_FILE, "utf8"));
  const cookies = (state.cookies ?? []).filter((c: any) => /investorlift\.com$/.test(String(c.domain ?? "")));
  if (!cookies.length) throw new SessionError("the session file has no InvestorLift cookies; run npm run session:investorlift");
  return cookies.map((c: any) => `${c.name}=${c.value}`).join("; ");
}

async function getJson(url: string, cookie: string): Promise<any> {
  const res = await fetch(url, {
    headers: {
      cookie,
      accept: "application/json",
      "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      referer: "https://investorlift.com/marketplace/",
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (res.status === 401 || res.status === 403) {
    throw new SessionError(`InvestorLift refused the session (HTTP ${res.status}); log in again and run npm run session:investorlift`);
  }
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

const STREET = String.raw`(?:st|street|ave|avenue|rd|road|dr|drive|blvd|boulevard|ln|lane|ct|court|pl|place|way|pkwy|parkway|cir|circle|ter|terrace|trl|trail|hwy|highway|pike)`;
const ADDRESS_RE = new RegExp(String.raw`\b(\d{1,6}(?:-\d{1,6})?\s+(?:[NSEW]\.?\s+)?(?:[A-Za-z0-9'.]+\s+){0,3}?${STREET})\b\.?`, "i");
/** Street written in the description; trusted only when the city follows or it opens the text. */
function streetOf(description: string, city: string): string {
  const m = description.match(ADDRESS_RE);
  if (!m || m.index === undefined || /^\d+\s+(?:sq|square|ft|acre|units?|beds?|baths?|bedroom|bathroom)\b/i.test(m[1])) return "";
  const after = description.slice(m.index + m[0].length, m.index + m[0].length + 40).toLowerCase();
  return after.includes(city.toLowerCase()) || m.index < 20 ? m[1].replace(/\s+/g, " ").trim() : "";
}

/** First value under a key matching `re`, a few levels deep. */
function findField(obj: any, re: RegExp, depth = 3): unknown {
  if (!obj || typeof obj !== "object" || depth < 0) return undefined;
  for (const [k, v] of Object.entries(obj)) if (re.test(k) && v != null && v !== "" && typeof v !== "object") return v;
  for (const v of Object.values(obj)) {
    const hit = findField(v, re, depth - 1);
    if (hit !== undefined) return hit;
  }
  return undefined;
}

export const investorlift: DealSource = {
  name: "investorlift",
  label: "InvestorLift",
  async run(opts: SourceOptions) {
    const { skipped, skip } = skipCounter();
    const cookie = cookieHeader();

    console.log("[investorlift] downloading the marketplace list (~17 MB)…");
    const list = await getJson(API, cookie);
    const cols: string[] = list.columns ?? [];
    const deals: any[] = Array.isArray(list.data?.[0])
      ? list.data.map((r: any[]) => Object.fromEntries(cols.map((c, i) => [c, r[i]])))
      : list.data ?? [];
    console.log(`[investorlift] ${deals.length} deal(s) on the marketplace`);

    const cutoff = new Date(Date.now() - LOOKBACK_DAYS * 86_400_000);
    const candidates: any[] = [];
    for (const d of deals) {
      const state = String(d.state_code ?? "").toUpperCase();
      const zip = String(d.zip ?? "").slice(0, 5);
      const city = String(d.city ?? "").trim();
      const group = inStates(state, opts) ? marketGroup(state, zip, city) : undefined;
      if (!group) continue; // outside the target markets, not counted
      if (d.status_index !== STATUS_AVAILABLE) { skip("not available"); continue; }
      const titleUnits = unitsOf(String(d.title ?? ""));
      if (d.property_type_id !== MULTI_FAMILY && !(HOUSE_TYPES.has(d.property_type_id) && titleUnits)) { skip("not multi-unit"); continue; }
      const price = num(d.price);
      if (price == null || price > MAX_ASKING_PRICE || price < MIN_PRICE) { skip("price out of range"); continue; }
      const beds = num(d.bedrooms);
      if (beds != null && beds < MIN_TOTAL_BEDS) { skip("under 3 beds"); continue; }
      const published = d.published_at ? new Date(String(d.published_at).replace(" ", "T")) : null;
      if (published && published < cutoff) { skip(`older than ${LOOKBACK_DAYS} days`); continue; }
      candidates.push({
        id: d.id, url: `https://investorlift.com/marketplace/deal/${d.id}`, state, zip, city, county: d.county ?? "", group,
        price, beds, baths: num(d.bathrooms), title: String(d.title ?? ""), titleUnits, published,
        arv: num(d.arv_estimate), lat: d.latitude, lng: d.longitude,
      });
    }
    candidates.sort((a, b) => a.group - b.group || (b.published?.getTime() ?? 0) - (a.published?.getTime() ?? 0));
    console.log(`[investorlift] ${candidates.length} multi-unit deal(s) in the target markets; reading up to ${opts.maxListings}`);

    const rows: DealRow[] = [];
    for (const c of candidates.slice(0, opts.maxListings)) {
      let d: any;
      try {
        d = await getJson(`${API}/${c.id}`, cookie);
        d = d?.data ?? d;
      } catch (err: any) {
        if (err instanceof SessionError) throw err;
        console.warn(`[investorlift] detail failed (${c.url}): ${err.message}`);
        skip("detail failed");
        continue;
      } finally {
        await pause(800, 1600);
      }
      const description = htmlText(d.description);
      const text = `${d.title ?? c.title} ${description}`;
      if (/\b(auction|foreclosure|bank[- ]owned|reo property|sheriff sale|tax sale)\b/i.test(text)) { skip("auction / bank-owned"); continue; }
      if (/\b(mobile home|manufactured home|condo)\b/i.test(c.title)) { skip("property type"); continue; }
      const units = num(findField(d, /^(units?|number_of_units|units_count|unit_count)$/i)) ?? (unitsOf(text) || c.titleUnits || 2);
      const beds = num(d.bedrooms) ?? c.beds;
      if (beds != null && beds < MIN_TOTAL_BEDS) { skip("under 3 beds"); continue; }
      const full = num(d.bathrooms) ?? c.baths;
      const baths = full != null ? full + (Number(d.half_bathrooms) || 0) / 2 : undefined;

      const manager = d.dispositions_manager?.name ?? "";
      const company = String(d.account?.title ?? "").replace(/\s*\(\d+\)\s*$/, "");
      const arv = num(d.arv_estimate) ?? c.arv;
      const phone = phoneOf(description);
      const email = emailOf(description);
      const street = streetOf(description, c.city);

      rows.push({
        Source: "InvestorLift",
        Address: street,
        City: c.city,
        State: c.state,
        Zip: c.zip,
        "Seller Name": manager && company ? `${manager} (${company})` : manager || company,
        "Seller Phone": phone,
        "Seller Email": email,
        "Property Type": typeOf(units),
        Units: String(units),
        Beds: beds != null ? String(beds) : "",
        Baths: baths != null ? String(baths) : "",
        "Asking Price": String(num(d.price) ?? c.price),
        "Seller ARV": arv ? String(arv) : "",
        Link: c.url,
        Notes: [
          `InvestorLift deal ${c.id}${c.published ? `, published ${c.published.toISOString().slice(0, 10)}` : ""}`,
          street ? "street from the deal description" : 'street address hidden: press "Get address" on the deal page (5 a day)',
          !phone && !email && "contact via InvestorLift (no phone/email shown)",
          c.lat && c.lng && `pin ${Number(c.lat).toFixed(5)},${Number(c.lng).toFixed(5)}`,
          d.condition?.title && `condition: ${d.condition.title}`,
          c.county,
          String(d.title ?? c.title).slice(0, 90),
        ].filter(Boolean).join("; "),
      });
    }
    return { rows, skipped };
  },
};
