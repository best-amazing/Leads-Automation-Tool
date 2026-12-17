// scripts/deals/sources/biggerpockets.ts
// ─────────────────────────────────────────────────────────────────────────────
// BiggerPockets Pocket Listings (task O3.6): duplex to multifamily listings in
// the target markets, read from the public marketplace search through Oxylabs
// (BiggerPockets refuses plain requests from the server).
//
//   /real-estate-listings?location=<ST>&listing_type=Marketplace::Listings::<Type>&page=N
//
// The search filter takes one property type at a time, so each state is
// searched once per multi-unit type. The search cards carry price, type, beds,
// baths and "City, ST ZIP". The street, description and seller contact sit
// behind a BiggerPockets sign-in, so rows come without a street address and
// deals:lookup marks them "manual lookup" (open the link and check by hand).
// A free account sees new listings 7 days late; those cards have no link of
// their own, so the row links to the search page instead.
// ─────────────────────────────────────────────────────────────────────────────
import * as cheerio from "cheerio";
import { LIST_CACHE_TTL_MS, fetchPage } from "../oxylabs-client";
import { DealRow } from "../deal-columns";
import { MARKETS } from "../deal-rules";
import {
  DealSource, SourceOptions, MAX_ASKING_PRICE, MIN_PRICE, MIN_TOTAL_BEDS,
  inStates, marketGroup, num, pause, skipCounter, typeOf,
} from "./common";

const BASE = "https://www.biggerpockets.com";
const MAX_PAGES = 10;

/** BiggerPockets listing types that are duplex or larger, with their unit count (0 = not given). */
const TYPES: Record<string, number> = { Duplex: 2, Triplex: 3, Quadplex: 4, Multifamily: 0 };

const searchUrl = (state: string, type: string, page: number) =>
  `${BASE}/real-estate-listings?location=${state}&listing_type=${encodeURIComponent(`Marketplace::Listings::${type}`)}` +
  (page > 1 ? `&page=${page}` : "");

interface Card { price?: number; type: string; beds?: number; baths?: number; sqft?: number; city: string; state: string; zip: string; href?: string }

/** Each search card is the smallest element around one "City, ST ZIP" heading that also holds a price. */
function parseCards(html: string): Card[] {
  const $ = cheerio.load(html);
  const cards: Card[] = [];
  $("h2").each((_, el) => {
    const loc = $(el).text().trim().match(/^(.+),\s*([A-Z]{2})\s+(\d{5})$/);
    if (!loc) return;
    let card = $(el).parent();
    for (let i = 0; i < 8 && !/\$\d/.test(card.text()); i++) card = card.parent();
    const text = card.text().replace(/\s+/g, " ");
    const href = (card.is("a") ? card : card.find('a[href^="/real-estate-listings/"]').first()).attr("href")
      ?? $(el).closest('a[href^="/real-estate-listings/"]').attr("href");
    cards.push({
      price: num(text.match(/\$([\d,]+)/)?.[1]?.replace(/,/g, "")),
      type: text.match(/\b(SFR|Condo|Duplex|Triplex|Quadplex|Townhouse|Multifamily|Commercial|Industrial|Multiple properties|Vacation rental|Lot|Other)\b/)?.[1] ?? "",
      beds: num(text.match(/(\d+)\s*bd\b/)?.[1]),
      baths: num(text.match(/([\d.]+)\s*ba\b/)?.[1]),
      sqft: num(text.match(/([\d,]+)\s*sqft/)?.[1]?.replace(/,/g, "")),
      city: loc[1].trim(),
      state: loc[2],
      zip: loc[3],
      href: href && href !== "/real-estate-listings/new" ? href.split(/[?#]/)[0] : undefined,
    });
  });
  return cards;
}

export const biggerpockets: DealSource = {
  name: "biggerpockets",
  label: "BiggerPockets Pocket Listings",
  async run(opts: SourceOptions) {
    const { skipped, skip } = skipCounter();
    const fetchOpts = { render: false, noCache: opts.noCache };
    const states = [...new Set(MARKETS.map((m) => m.state))].filter((s) => inStates(s, opts));
    const rows: DealRow[] = [];
    const seen = new Set<string>();

    for (const state of states) {
      for (const [type, typeUnits] of Object.entries(TYPES)) {
        for (let page = 1; page <= MAX_PAGES; page++) {
          const url = searchUrl(state, type, page);
          let html = "";
          try {
            const res = await fetchPage(url, { ...fetchOpts, cacheTtlMs: LIST_CACHE_TTL_MS });
            if (res.statusCode !== 200) { console.warn(`[biggerpockets] ${state} ${type} page ${page}: HTTP ${res.statusCode}`); break; }
            html = res.html;
          } catch (err: any) {
            console.warn(`[biggerpockets] ${state} ${type} page ${page}: ${err.message}`);
            break;
          } finally {
            await pause(500, 1200);
          }
          const total = num(html.match(/(\d+)\s+results?\b/)?.[1]);
          const cards = parseCards(html);
          if (page === 1) console.log(`[biggerpockets] ${state} ${type}: ${total ?? cards.length} result(s)`);
          if (!cards.length) break;

          for (const c of cards) {
            if (rows.length >= opts.maxListings) { skip("over --max"); continue; }
            const key = c.href ?? `${c.city}|${c.zip}|${c.price}|${c.beds}|${c.baths}|${c.sqft}`;
            if (seen.has(key)) continue;
            seen.add(key);
            const group = marketGroup(c.state, c.zip, c.city);
            if (!group) { skip("outside the target markets"); continue; }
            if (c.type && !(c.type in TYPES)) { skip("not multi-unit"); continue; }
            if (c.price == null || c.price >= MAX_ASKING_PRICE || c.price < MIN_PRICE) { skip("price out of range"); continue; }
            if (c.beds != null && c.beds < MIN_TOTAL_BEDS) { skip("under 3 beds"); continue; }

            const units = TYPES[c.type || type] || 0;
            const link = c.href ? BASE + c.href : searchUrl(state, type, page);
            rows.push({
              Source: "BiggerPockets",
              City: c.city,
              State: c.state,
              Zip: c.zip,
              "Property Type": units ? typeOf(units) : "Multi-Family",
              Units: units ? String(units) : "",
              Beds: c.beds != null ? String(c.beds) : "",
              Baths: c.baths != null ? String(c.baths) : "",
              "Asking Price": String(c.price),
              Link: link,
              Notes: [
                `BiggerPockets ${c.type || type}${c.sqft ? `, ${c.sqft.toLocaleString()} sqft` : ""}`,
                "street address and seller contact need a BiggerPockets sign-in (open the link)",
                !c.href && "listed in the last 7 days (link is the search page; free accounts see it later)",
              ].filter(Boolean).join("; "),
            });
            console.log(`[biggerpockets]   ✓ ${c.city}, ${c.state} ${c.zip} — $${c.price.toLocaleString()}, ${c.type || type}`);
          }
          if (!/>\s*Next\s*</.test(html) || (total != null && page * cards.length >= total)) break;
        }
      }
    }
    return { rows, skipped };
  },
};
