// scripts/deals/sources/bp-classifieds.ts
// ─────────────────────────────────────────────────────────────────────────────
// BiggerPockets Classifieds (/forums/517-classifieds; task O3.5), through
// Oxylabs. The forum is mostly buyers, lenders and courses, so:
//   1. topic titles are screened first: buyer/lender/partner/marketing titles
//      are dropped, and only titles naming a target market, a price or
//      multi-unit words are opened;
//   2. the opening post must name a target-market city and state, a price
//      under $300k and a multi-unit property.
// Topics are public; the poster is contacted by BiggerPockets message, so the
// contact is the poster's name unless the post gives a phone or email.
// ─────────────────────────────────────────────────────────────────────────────
import * as cheerio from "cheerio";
import { LIST_CACHE_TTL_MS, fetchPage } from "../oxylabs-client";
import { DealRow } from "../deal-columns";
import { MARKETS } from "../deal-rules";
import {
  DealSource, SourceOptions, MAX_ASKING_PRICE, MIN_PRICE,
  emailOf, inStates, marketGroup, pause, phoneOf, priceIn, skipCounter, streetAddresses, typeOf, unitsOf,
} from "./common";

const BASE = "https://www.biggerpockets.com";
const PAGES = 3;

const NOT_A_DEAL_RE =
  /\b(seeking|looking for|wanted|want(?:ing)? to buy|buy box|buyers?|lenders?|loans?|dscr|financ\w*|refi|partners?(?:hips?)?|network|connect\w*|exposed|landlord|agents?|coach\w*|course|webinar|podcast|meetup|hiring|cpa|insurance|property manage\w*|question|\?)/i;
const MARKET_CITIES = ["columbus", "cleveland", "cincinnati", "dayton", "toledo", "akron", "canton", "youngstown", "ohio", "milwaukee", "indianapolis", "louisville", "pittsburgh", "detroit", "kalamazoo", "waterloo"];
const MARKET_WORD_RE = new RegExp(String.raw`\b(${MARKET_CITIES.join("|")}|OH|WI|IN|KY|PA|MI|IA)\b`, "i");
const DEAL_WORD_RE = /\$\s?\d|\b(duplex|triplex|fourplex|quadplex|[2-9][- ]?(?:unit|family|plex)|multi[- ]?family|off[- ]market|for sale|wholesale|under contract|assignment)\b/i;
const CITY_STATE_RE = /\b([A-Z][A-Za-z.]+(?:\s[A-Z][A-Za-z.]+){0,2}),\s*(OH|WI|IN|KY|PA|MI|IA|Ohio|Wisconsin|Indiana|Kentucky|Pennsylvania|Michigan|Iowa)\b(?:\s+(\d{5}))?/;
const STATE_CODE: Record<string, string> = { ohio: "OH", wisconsin: "WI", indiana: "IN", kentucky: "KY", pennsylvania: "PA", michigan: "MI", iowa: "IA" };

/** The market for a city with no ZIP given: the state's market whose name starts with the city (or the whole-state market). */
function groupWithoutZip(state: string, city: string): number | undefined {
  const c = city.toLowerCase();
  return MARKETS.find((m) => m.state === state && m.name.toLowerCase().startsWith(c))?.group
    ?? (state === "OH" ? MARKETS.find((m) => m.state === "OH" && !m.city)?.group : undefined);
}

export const bpClassifieds: DealSource = {
  name: "bp-classifieds",
  label: "BiggerPockets Classifieds",
  async run(opts: SourceOptions) {
    const { skipped, skip } = skipCounter();
    const fetchOpts = { render: false, noCache: opts.noCache };

    const topics = new Map<string, string>();
    for (let page = 1; page <= PAGES; page++) {
      const res = await fetchPage(`${BASE}/forums/517-classifieds${page > 1 ? `?page=${page}` : ""}`, { ...fetchOpts, cacheTtlMs: LIST_CACHE_TTL_MS });
      await pause(500, 1200);
      if (res.statusCode !== 200) { console.warn(`[bp-classifieds] page ${page}: HTTP ${res.statusCode}`); break; }
      const $ = cheerio.load(res.html);
      const before = topics.size;
      $("a[href*='/forums/517/topics/']").each((_, a) => {
        const href = $(a).attr("href")!.split(/[?#]/)[0];
        const title = $(a).text().replace(/\s+/g, " ").trim();
        if (title && !topics.has(href)) topics.set(href, title);
      });
      if (topics.size === before) break;
    }
    console.log(`[bp-classifieds] ${topics.size} topics`);

    const rows: DealRow[] = [];
    for (const [href, title] of topics) {
      if (NOT_A_DEAL_RE.test(title)) { skip("not a deal post (title)"); continue; }
      if (!MARKET_WORD_RE.test(title) && !DEAL_WORD_RE.test(title)) { skip("title names no market or deal"); continue; }
      if (rows.length >= opts.maxListings) { skip("over --max"); continue; }
      const link = BASE + href;
      let text = "";
      try {
        const res = await fetchPage(link, fetchOpts);
        if (res.statusCode !== 200) { skip(`HTTP ${res.statusCode}`); continue; }
        const $ = cheerio.load(res.html);
        $("script, style, nav, header, footer").remove();
        text = $("main, body").first().text().replace(/\s+/g, " ");
      } catch (err: any) {
        console.warn(`[bp-classifieds] ${link}: ${err.message}`);
        skip("failed to load");
        continue;
      } finally {
        await pause(500, 1200);
      }
      // The opening post: after the poster's "… posts · N votes" line, up to the reply count
      const start = text.search(/\bposts?\s*·\s*\d+\s*votes?/);
      const end = text.search(/\d+\s*Repl(?:y|ies)\b/);
      const post = text.slice(start >= 0 ? start : 0, end > start ? end : undefined);
      const all = `${title}. ${post}`;
      if (NOT_A_DEAL_RE.test(post.slice(0, 200)) && !/\$\s?\d/.test(all)) { skip("not a deal post"); continue; }

      // "City, ST [ZIP]", else a market city followed by a ZIP ("Indianapolis 46208"; state from the ZIP)
      let loc = all.match(CITY_STATE_RE);
      if (!loc) {
        const cz = all.match(new RegExp(String.raw`\b(${MARKET_CITIES.filter((c) => c !== "ohio").join("|")})\s+(\d{5})\b`, "i"));
        const st = cz && MARKETS.find((m) => m.zip.test(cz[2]))?.state;
        if (cz && st) loc = Object.assign([cz[0], cz[1][0].toUpperCase() + cz[1].slice(1).toLowerCase(), st, cz[2]], { index: cz.index }) as RegExpMatchArray;
      }
      if (!loc) { skip("no city and state"); if (process.env.DEALS_DEBUG) console.log(`[bp-classifieds]   no city/state: ${title}`); continue; }
      const state = STATE_CODE[loc[2].toLowerCase()] ?? loc[2].toUpperCase();
      const city = loc[1].replace(/^(?:in|at|near)\s+/i, "").trim();
      const zip = loc[3] ?? all.match(/\b(\d{5})\b/)?.[1] ?? "";
      if (!inStates(state, opts)) { skip("state not selected"); continue; }
      const group = zip ? marketGroup(state, zip, city) : groupWithoutZip(state, city);
      if (!group) { skip("outside the target markets"); continue; }

      const units = unitsOf(all);
      if (!units) { skip("not multi-unit"); continue; }
      const price = priceIn(all);
      if (price == null || price >= MAX_ASKING_PRICE || price < MIN_PRICE) { skip("price out of range"); continue; }

      const poster = text.slice(0, start >= 0 ? start : 0).match(/([A-Z][a-z]+ [A-Z][a-z]+)[^·]*·?\s*$/)?.[1] ?? "";
      const phone = phoneOf(post);
      const email = emailOf(post.replace(/\[email\s*protected\]/gi, ""));
      rows.push({
        Source: "BiggerPockets Classifieds",
        Address: streetAddresses(post)[0] ?? "",
        City: city,
        State: state,
        Zip: zip,
        "Seller Name": poster,
        "Seller Phone": phone,
        "Seller Email": email,
        "Property Type": typeOf(units),
        Units: String(units),
        Beds: post.match(/\b(\d{1,2})\s*(?:bd|beds?|bedrooms?)\b/i)?.[1] ?? "",
        Baths: post.match(/\b(\d(?:\.\d)?)\s*(?:ba|baths?|bathrooms?)\b/i)?.[1] ?? "",
        "Asking Price": String(price),
        Link: link,
        Notes: [`BiggerPockets Classifieds: "${title.slice(0, 120)}"`, !phone && !email && "contact the poster by BiggerPockets message"].filter(Boolean).join("; "),
      });
      console.log(`[bp-classifieds]   ✓ ${city}, ${state} — $${price.toLocaleString()}, ${units} units — ${title.slice(0, 60)}`);
    }
    return { rows, skipped };
  },
};
