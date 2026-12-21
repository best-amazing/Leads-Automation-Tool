// scripts/deals/sources/craigslist.ts
// ─────────────────────────────────────────────────────────────────────────────
// Craigslist, Real Estate For Sale (task O3.3 / T4.3): multi-unit posts under
// $300k in every target market, searching "wholesale", "off market",
// "investor special" and "cash only" plus the multi-unit words that find most
// duplexes. Server port of scripts/browser-scrape/automated-deal-sourcing/2-scrape/deals-craigslist.js.
//
// Reads each area's search page (<area>.craigslist.org/search/rea), then each
// post for the address, ZIP, beds, baths, date and any phone or email.
// Every request goes through Oxylabs: Craigslist blocks plain server requests.
//
// Kept: duplex or larger (the post must say so), 3+ beds when given, asking
// $10k–$300k, for sale (no buyer ads, rentals, land, mobile homes, auctions
// or bank-owned). Craigslist hides the poster's phone behind its reply
// button, so rows with no phone or email in the text say "contact needed".
// ─────────────────────────────────────────────────────────────────────────────
import * as cheerio from "cheerio";
import { LIST_CACHE_TTL_MS, fetchPage } from "../oxylabs-client";
import { DealRow } from "../deal-columns";
import {
  DealSource, SourceOptions, MAX_ASKING_PRICE, MIN_PRICE, MIN_TOTAL_BEDS,
  emailOf, inStates, num, pause, phoneOf, skipCounter, typeOf,
} from "./common";

const LOOKBACK_DAYS = 45;

// Areas in market priority order: Columbus → rest of Ohio → Milwaukee → Phase 2
const AREAS: [string, string][] = [
  ["columbus", "OH"],
  ["cleveland", "OH"], ["cincinnati", "OH"], ["dayton", "OH"], ["toledo", "OH"],
  ["akroncanton", "OH"], ["youngstown", "OH"], ["mansfield", "OH"], ["limaohio", "OH"],
  ["sandusky", "OH"], ["zanesville", "OH"], ["chillicothe", "OH"], ["athensohio", "OH"],
  ["ashtabula", "OH"], ["tuscarawas", "OH"],
  ["milwaukee", "WI"],
  ["indianapolis", "IN"], ["louisville", "KY"], ["pittsburgh", "PA"], ["detroit", "MI"],
  ["kalamazoo", "MI"], ["waterloo", "IA"],
];

// Two searches per area: Craigslist answers 404 when one query holds every term.
const QUERIES = [
  ["wholesale", '"off market"', '"investor special"', '"cash only"'],
  ["duplex", "triplex", "fourplex", "quadplex", '"multi family"', '"multi-family"', "multifamily",
   '"2 family"', '"two family"', '"3 family"', '"4 unit"', '"3 unit"', '"2 unit"'],
].map((terms) => terms.join(" | "));

const clean = (s: unknown) => String(s ?? "").replace(/[‐-―]/g, "-").replace(/\s+/g, " ").trim();

// Title only: sale posts quote rents and wholesalers sign off with "we buy houses".
const NOT_A_DEAL_TITLE: [RegExp, string][] = [
  [/\b(we buy|i buy|buying houses|wanted to buy|want to buy|looking to buy|looking for (?:a )?(?:house|home|property|duplex)|cash for (?:your )?(?:house|home)|sell (?:your|us your) (?:house|home))\b/i, "buyer ad"],
  [/\b(for rent|for lease|rent to own|lease to own|now leasing|available now)\b/i, "rental"],
  [/\b(condo|townhouse|townhome|vacant land|land only|lot only|vacant lot|acres? only)\b/i, "property type"],
];
// Title and body
const NOT_A_DEAL_ANY: [RegExp, string][] = [
  [/\b(rent to own|lease to own)\b/i, "rental"],
  [/\b(mobile home|manufactured home)\b/i, "property type"],
  [/\b(auction|foreclosure|bank[- ]owned|reo property|sheriff sale|tax sale)\b/i, "auction / bank-owned"],
];
function notADeal(title: string, body = ""): string | null {
  for (const [re, why] of NOT_A_DEAL_TITLE) if (re.test(title)) return why;
  for (const [re, why] of NOT_A_DEAL_ANY) if (re.test(`${title} ${body}`)) return why;
  return null;
}

/** Units the post claims; Craigslist also says "unit building" and "apartment building". */
function postUnits(text: string): number {
  const t = text.toLowerCase();
  const words: Record<string, string> = { two: "2", three: "3", four: "4", five: "5", six: "6" };
  const raw =
    t.match(/\b([2-9]|1\d)[- ]?(?:units?|unit building|plex|family|fam)\b/)?.[1] ??
    words[t.match(/\b(two|three|four|five|six)[- ](?:units?|family|fam)\b/)?.[1] ?? ""];
  const n = Number(raw);
  if (n >= 2) return n;
  if (/\b(fourplex|four-plex|quadplex|quad-plex|quadruplex)\b/.test(t)) return 4;
  if (/\b(triplex|tri-plex)\b/.test(t)) return 3;
  if (/\b(duplex|up\s*\/\s*down|two[- ]flat|2[- ]flat)\b|\bdouble\b(?![- ]?(?:sinks?|vanit|garage|doors?|ovens?|lots?|car|pane|wide|bowl|closets?|hung|beds?|shower|decker))|\bside[- ]by[- ]side\b(?![- ]?(?:fridge|refrigerator|washer|dryer|laundry))/.test(t)) return 2;
  if (/\b(multi[- ]?family|multi[- ]?unit|apartment building)\b/.test(t)) return 2;
  return 0;
}

const STREET = String.raw`(?:st|street|ave|avenue|rd|road|dr|drive|blvd|boulevard|ln|lane|ct|court|pl|place|way|pkwy|parkway|cir|circle|ter|terrace|trl|trail|hwy|highway|pike)`;
const ADDRESS_RE = new RegExp(
  String.raw`\b(\d{1,6}(?:-\d{1,6})?\s+(?:[NSEW]\.?\s+)?(?:[A-Za-z0-9'.]+\s+){0,3}?${STREET})\b\.?`, "gi");
/** A street address from the title or body; a range ("1620-1622 Smith Rd") wins. */
function addressOf(title: string, body: string): string {
  const found = [...`${title} \n ${body}`.matchAll(ADDRESS_RE)]
    .map((m) => clean(m[1]))
    .filter((a) => !/^\d+\s+(?:sq|square|ft|acre|units?|beds?|baths?|bedroom|bathroom)\b/i.test(a));
  return found.find((a) => /^\d+\s*-\s*\d+/.test(a)) ?? found[0] ?? "";
}

const arvOf = (text: string) => {
  const m = text.match(/\bARV\b[^$\d]{0,20}\$?\s*([\d,.]+)\s*(k|K)?/);
  if (!m) return "";
  const n = Number(m[1].replace(/,/g, "")) * (m[2] ? 1000 : 1);
  return n >= 20_000 && n < 5_000_000 ? String(Math.round(n)) : "";
};

interface Post { posted?: Date; price?: number; title: string; area: string; url: string }

// The city's own search page (columbus.craigslist.org/search/rea) honours the
// area through Oxylabs; the JSON feed (sapi.craigslist.org) doesn't, and
// Craigslist blocks plain requests from servers. So: Oxylabs, no JavaScript.
async function searchArea(area: string, noCache: boolean): Promise<Post[]> {
  const posts = new Map<string, Post>();
  for (const query of QUERIES) {
    const url = `https://${area}.craigslist.org/search/rea?query=${encodeURIComponent(query)}` +
      `&min_price=${MIN_PRICE}&max_price=${MAX_ASKING_PRICE}`;
    const page = await fetchPage(url, { render: false, noCache, cacheTtlMs: LIST_CACHE_TTL_MS });
    if (page.statusCode !== 200) throw new Error(`search HTTP ${page.statusCode}`);
    const $ = cheerio.load(page.html);
    $("li.cl-static-search-result").each((_, el) => {
      const href = String($(el).find("a").attr("href") ?? "");
      if (!href || posts.has(href)) return;
      posts.set(href, {
        title: clean($(el).find(".title").text()),
        price: num($(el).find(".price").text()),
        area: clean($(el).find(".location").text()) || area,
        url: href,
      });
    });
  }
  return [...posts.values()];
}

async function readPost(url: string, noCache: boolean) {
  const page = await fetchPage(url, { render: false, noCache });
  if (page.statusCode === 404 || page.statusCode === 410) return null;
  if (page.statusCode !== 200) throw new Error(`HTTP ${page.statusCode}`);
  const $ = cheerio.load(page.html);
  if ($(".removed, #has_been_removed").length) return null;
  const bodyEl = $("#postingbody");
  bodyEl.find(".print-qrcode-container, .printqrcode").remove();
  const attrs = $(".attrgroup span, .attrgroup .attr").map((_, s) => clean($(s).text())).get().join(" | ");
  let ld: any = null;
  try { ld = JSON.parse($("#ld_posting_data").text() || "null"); } catch {}
  const a = ld?.address ?? {};
  const postedAt = $(".postinginfos time, time.date").first().attr("datetime");
  return {
    posted: postedAt ? new Date(postedAt) : undefined,
    title: clean($("#titletextonly").text()),
    body: clean(bodyEl.text()),
    attrs,
    price: num($(".postingtitletext .price").first().text()),
    beds: num(attrs.match(/(\d+)\s*BR\b/i)?.[1] ?? ld?.numberOfBedrooms),
    baths: num(attrs.match(/(\d+(?:\.\d+)?)\s*Ba\b/i)?.[1] ?? ld?.numberOfBathroomsTotal),
    street: clean(a.streetAddress),
    city: clean(a.addressLocality),
    state: clean(a.addressRegion).toUpperCase(),
    zip: String(a.postalCode ?? "").match(/\d{5}/)?.[0] ?? "",
  };
}

export const craigslist: DealSource = {
  name: "craigslist",
  label: "Craigslist",
  async run(opts: SourceOptions) {
    const { skipped, skip } = skipCounter();
    const cutoff = new Date(Date.now() - LOOKBACK_DAYS * 86_400_000);
    const seen = new Set<string>();
    const rows: DealRow[] = [];
    let read = 0;

    for (const [area, areaState] of AREAS.filter(([, s]) => inStates(s, opts))) {
      let posts: Post[];
      try {
        posts = await searchArea(area, opts.noCache);
      } catch (err: any) {
        console.error(`[craigslist] ${area}: ${err.message}`);
        continue;
      }
      const fresh = posts.filter((p) => !seen.has(p.url));
      console.log(`[craigslist] ${area}: ${posts.length} result(s), ${fresh.length} new this run`);

      for (const p of fresh) {
        seen.add(p.url);
        const pre = notADeal(p.title);
        if (pre) { skip(pre); continue; }
        if (read >= opts.maxListings) { skip("over --max"); continue; }

        let d: Awaited<ReturnType<typeof readPost>>;
        read++;
        try {
          d = await readPost(p.url, opts.noCache);
        } catch (err: any) {
          console.warn(`[craigslist] ${p.url}: ${err.message}`);
          skip("post failed to load");
          continue;
        } finally {
          await pause(1200, 2500);
        }
        if (!d) { skip("post removed"); continue; }
        if (d.posted && d.posted < cutoff) { skip(`older than ${LOOKBACK_DAYS} days`); continue; }

        const text = `${d.title} ${d.body} ${d.attrs}`;
        const why = notADeal(d.title, `${d.body} ${d.attrs}`);
        if (why) { skip(why); continue; }
        const units = postUnits(text);
        if (!units) { skip("not multi-unit"); continue; }
        const price = d.price ?? p.price;
        if (price != null && (price > MAX_ASKING_PRICE || price < MIN_PRICE)) { skip("price out of range"); continue; }
        if (d.beds != null && d.beds < MIN_TOTAL_BEDS) { skip("under 3 beds"); continue; }

        // Craigslist's own street field is sometimes just "918" or "Union Avenue".
        const address = /^\d+\S*\s+\S/.test(d.street) ? d.street : addressOf(d.title, d.body) || d.street;
        const state = d.state || areaState;
        const phone = phoneOf(d.body);
        const email = emailOf(d.body, /craigslist\.org$/i);
        const notes = [
          `Craigslist ${p.area}${d.posted ? `, posted ${d.posted.toISOString().slice(0, 10)}` : ""}`,
          !address && "address needed",
          !phone && !email && "contact needed (use the reply button)",
          /\bshort sale\b/i.test(text) && "short sale",
          /\bwholesal/i.test(text) && "wholesaler post",
          /\b(occupied|tenants?|leased|rented)\b/i.test(text) && "tenant occupied",
          d.title.slice(0, 90),
        ].filter(Boolean).join("; ");

        rows.push({
          Source: "Craigslist",
          Address: address,
          City: d.city || p.area,
          State: state,
          Zip: d.zip,
          "Seller Phone": phone,
          "Seller Email": email,
          "Property Type": typeOf(units),
          Units: String(units),
          Beds: d.beds != null ? String(d.beds) : "",
          Baths: d.baths != null ? String(d.baths) : "",
          "Asking Price": price != null ? String(price) : "",
          "Seller ARV": arvOf(d.body),
          Link: p.url,
          Notes: notes,
        });
        console.log(`[craigslist]   ✓ ${address || "(no address)"} ${d.city} ${state}, $${price?.toLocaleString() ?? "?"}, ${units} units`);
      }
    }
    return { rows, skipped };
  },
};
