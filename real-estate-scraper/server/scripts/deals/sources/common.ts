// scripts/deals/sources/common.ts
// ─────────────────────────────────────────────────────────────────────────────
// What every deal source shares: the source interface, the target-market
// filter and the text helpers the browser scripts in scripts/browser-scrape/automated-deal-sourcing/
// used (units, phone, email, address parts).
// ─────────────────────────────────────────────────────────────────────────────
import { DealRow } from "../deal-columns";
import { MARKETS, MAX_ASKING_PRICE, MIN_TOTAL_BEDS } from "../deal-rules";

export interface SourceOptions {
  /** Only these states, e.g. ["OH"]; empty = every target market. */
  states: string[];
  /** Most listings to read per run. */
  maxListings: number;
  /** Skip the day's page cache. */
  noCache: boolean;
}

export interface SourceResult {
  rows: DealRow[];
  /** Why listings were skipped, with counts. */
  skipped: Record<string, number>;
}

export interface DealSource {
  /** Name used on the command line, e.g. "offermarket". */
  name: string;
  /** Value of the Source column, e.g. "OfferMarket". */
  label: string;
  run(opts: SourceOptions): Promise<SourceResult>;
}

export const MIN_PRICE = 10_000;
export { MAX_ASKING_PRICE, MIN_TOTAL_BEDS };

/** Skip counter: `skip("not multi-unit")`. */
export function skipCounter() {
  const skipped: Record<string, number> = {};
  return { skipped, skip: (why: string) => void (skipped[why] = (skipped[why] ?? 0) + 1) };
}

/** Ranking group of the market a state + ZIP falls in (1 = Columbus … 4), or undefined outside them. */
export function marketGroup(state: string, zip: string, city = ""): number | undefined {
  const m = MARKETS.find((mk) => mk.state === state && mk.zip.test(zip) && (!mk.city || mk.city.test(city)));
  return m?.group;
}

export const inStates = (state: string, opts: SourceOptions) => !opts.states.length || opts.states.includes(state);

export const num = (v: unknown): number | undefined => {
  const n = Number(String(v ?? "").replace(/[$,\s]/g, ""));
  return Number.isFinite(n) && n > 0 ? n : undefined;
};

/** HTML → plain text. */
export const htmlText = (s: unknown): string =>
  String(s ?? "")
    .replace(/<\/?(?:p|br|div|li|ul|ol|h\d|tr|td)\b[^>]*>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();

const PHONE_RE = /(?:\+?1[\s.-]?)?\(?\b([2-9]\d{2})\)?[\s.-]?(\d{3})[\s.-]?(\d{4})\b/;
const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i;
export const phoneOf = (text: string) => {
  const m = text.match(PHONE_RE);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : "";
};
export const emailOf = (text: string, ignoreDomain?: RegExp) => {
  const e = text.match(EMAIL_RE)?.[0] ?? "";
  return ignoreDomain && ignoreDomain.test(e) ? "" : e;
};

/** Units the text claims, or 0 when it doesn't say multi-unit. */
export function unitsOf(text: string): number {
  const t = text.toLowerCase();
  const word: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6 };
  const m =
    t.match(/\b([2-9]|1\d)[- ]?(?:units?|plex|family|fam)\b/) ?? t.match(/\b(two|three|four|five|six)[- ](?:units?|family|fam)\b/);
  const n = m ? Number(word[m[1]] ?? m[1]) : 0;
  if (n >= 2) return n;
  if (/\b(fourplex|four-plex|quadplex|quad-plex|quadruplex)\b/.test(t)) return 4;
  if (/\b(triplex|tri-plex)\b/.test(t)) return 3;
  if (/\b(duplex|up\s*\/\s*down|two[- ]flat|2[- ]flat)\b|\bdouble\b(?![- ]?(?:sinks?|vanit|garage|doors?|ovens?|lots?|car|pane|wide|bowl|closets?|hung|beds?|shower|decker))|\bside[- ]by[- ]side\b(?![- ]?(?:fridge|refrigerator|washer|dryer|laundry))/.test(t)) return 2;
  if (/\b(multi[- ]?family|multi[- ]?unit)\b/.test(t)) return 2;
  return 0;
}

export const typeOf = (units: number) =>
  units === 2 ? "Duplex" : units === 3 ? "Triplex" : units === 4 ? "Fourplex" : units > 4 ? `Multi-family (${units} units)` : "Multi-family";

/** "1186 E 21st Ave, Columbus, OH 43211, USA" → parts. */
export function splitAddress(a: unknown) {
  const parts = String(a ?? "").replace(/,\s*USA$/i, "").split(",").map((p) => p.trim());
  const m = (parts.at(-1) ?? "").match(/^([A-Z]{2})\s+(\d{5})/);
  const street = parts.length >= 3 && /^\d/.test(parts[0]) ? parts[0] : "";
  return { street, city: parts.length >= 3 ? parts.at(-2) ?? "" : parts[0] ?? "", state: m?.[1] ?? "", zip: m?.[2] ?? "" };
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** A polite pause between requests to the same site. */
export const pause = (minMs: number, maxMs: number) => sleep(minMs + Math.random() * (maxMs - minMs));

const STREET = String.raw`(?:st|street|ave|avenue|rd|road|dr|drive|blvd|boulevard|ln|lane|ct|court|pl|place|way|pkwy|parkway|cir|circle|ter|terrace|trl|trail|hwy|highway|pike)`;
const STREET_ADDRESS_RE = new RegExp(
  String.raw`\b(\d{1,6}(?:-\d{1,6})?\s+(?:[NSEW]\.?\s+)?(?:[A-Za-z0-9'.]+\s+){0,3}?${STREET})\b\.?`, "gi");

/** Street addresses written in free text ("1620-1622 Smith Rd"); ranges first. */
export function streetAddresses(text: string): string[] {
  const found = [...text.matchAll(STREET_ADDRESS_RE)]
    .map((m) => m[1].replace(/\s+/g, " ").trim())
    .filter((a) => !/^\d+\s+(?:sq|square|ft|acre|units?|beds?|baths?|bedroom|bathroom|doors?|plex)\b/i.test(a));
  return [...found.filter((a) => /^\d+-\d+/.test(a)), ...found.filter((a) => !/^\d+-\d+/.test(a))];
}

/** A price written like "$185,000", "$185k" or "$1.2M" (first one in the text). */
export function priceIn(text: string): number | undefined {
  const m = text.match(/\$\s?(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*([kKmM])?\b/);
  if (!m) return undefined;
  const n = Number(m[1].replace(/,/g, "")) * (m[2] ? (/k/i.test(m[2]) ? 1_000 : 1_000_000) : 1);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : undefined;
}
