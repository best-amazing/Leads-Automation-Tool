// scripts/deals/sources/dealdepot.ts
// ─────────────────────────────────────────────────────────────────────────────
// Deal Depot (dealdepot.biz, Joe Homebuyer Kentucky; task O3.4): Louisville
// wholesale deals. Every deal is public, so no buyers-list signup is needed.
//
// /available-deals/ lists each deal as "Active" (buy it now), "Pending" or
// "Sold". Only Active deals are read. Each deal page gives price, ARV, beds,
// baths, sqft and the description, which says whether it is multi-unit.
// Buyers make offers through the form on the deal page, so the contact is
// "Deal Depot offer form" unless the description gives a phone or email.
// Plain requests work; Oxylabs is only the fallback.
// ─────────────────────────────────────────────────────────────────────────────
import * as cheerio from "cheerio";
import { LIST_CACHE_TTL_MS, fetchPage } from "../oxylabs-client";
import { DealRow } from "../deal-columns";
import {
  DealSource, SourceOptions, MAX_ASKING_PRICE, MIN_PRICE, MIN_TOTAL_BEDS,
  emailOf, inStates, marketGroup, num, pause, phoneOf, skipCounter, splitAddress, typeOf, unitsOf,
} from "./common";

const BASE = "https://dealdepot.biz";
const STATUS_ADDRESS_RE = /(Active|Pending|Sold)\s*(\d[^$]*?,\s*[A-Za-z .]+,\s*[A-Za-z]{2}\s+\d{5})/g;
/** The page's own status, written straight before the price label ("SoldStarting Price"). */
const PAGE_STATUS_RE = /(Active|Pending|Sold)\s*(?:Buy It Now|Starting Price)/;

export const dealdepot: DealSource = {
  name: "dealdepot",
  label: "Deal Depot",
  async run(opts: SourceOptions) {
    const { skipped, skip } = skipCounter();
    const fetchOpts = { render: false, directFirst: true, noCache: opts.noCache };
    if (!inStates("KY", opts)) return { rows: [], skipped };

    const list = await fetchPage(`${BASE}/available-deals/`, { ...fetchOpts, cacheTtlMs: LIST_CACHE_TTL_MS });
    if (list.statusCode !== 200 || !list.html) throw new Error(`available-deals answered ${list.statusCode}`);
    const $ = cheerio.load(list.html);

    // Status by address, from the card text ("Active1706 Wilson Ave, Louisville, KY 40210…")
    $("script, style").remove();
    const text = $("body").text().replace(/\s+/g, " ");
    const statusOf = new Map<string, string>();
    for (const m of text.matchAll(STATUS_ADDRESS_RE)) statusOf.set(m[2].toLowerCase().replace(/\s+/g, " ").trim(), m[1]);

    const links = [...new Set(
      $("a[href]").map((_, a) => $(a).attr("href")!).get()
        .filter((h) => /^https:\/\/dealdepot\.biz\/\d[\w-]*-[a-z]{2}-\d{5}\/?$/.test(h)),
    )];
    const active = [...statusOf.entries()].filter(([, s]) => s === "Active").length;
    console.log(`[dealdepot] ${links.length} deal pages linked, ${active} active`);

    const rows: DealRow[] = [];
    const slugOf = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const statusBySlug = new Map([...statusOf.entries()].map(([addr, s]) => [slugOf(addr), s]));
    for (const link of links) {
      const known = statusBySlug.get(link.replace(/\/$/, "").split("/").pop()!);
      if (known && known !== "Active") { skip(known.toLowerCase()); continue; }
      if (rows.length >= opts.maxListings) { skip("over --max"); continue; }
      let html = "";
      try {
        const page = await fetchPage(link, fetchOpts);
        if (page.statusCode !== 200) { skip(`HTTP ${page.statusCode}`); continue; }
        html = page.html;
      } catch (err: any) {
        console.warn(`[dealdepot] ${link}: ${err.message}`);
        skip("failed to load");
        continue;
      } finally {
        await pause(300, 800);
      }
      const $d = cheerio.load(html);
      const title = $d("h1").first().text().replace(/\s+/g, " ").trim();
      $d("script, style, nav, header, footer, form").remove();
      const body = $d("main, article, body").first().text().replace(/\s+/g, " ").trim();
      const status = statusOf.get(title.toLowerCase()) ?? body.match(PAGE_STATUS_RE)?.[1] ?? "";
      if (status !== "Active") { skip(status ? `${status.toLowerCase()}` : "no status"); continue; }

      const a = splitAddress(title);
      const state = a.state.toUpperCase();
      if (!marketGroup(state, a.zip, a.city)) { skip("outside the target markets"); continue; }

      const price = num(body.match(/(?:Buy It Now|Starting Price)\s*\$([\d,]+)/i)?.[1]);
      if (price == null || price >= MAX_ASKING_PRICE || price < MIN_PRICE) { skip("price out of range"); continue; }
      const description = body.slice(body.indexOf("Showing") >= 0 ? body.indexOf("Showing") : 0);
      const units = unitsOf(description);
      if (!units) { skip("not multi-unit"); continue; }
      const beds = num(body.match(/Beds\s*(\d+)/)?.[1]);
      if (beds != null && beds < MIN_TOTAL_BEDS) { skip("under 3 beds"); continue; }

      const phone = phoneOf(description);
      const email = emailOf(description);
      rows.push({
        Source: "Deal Depot",
        Address: a.street,
        City: a.city,
        State: state,
        Zip: a.zip,
        "Seller Name": "Deal Depot (Joe Homebuyer Kentucky)",
        "Seller Phone": phone,
        "Seller Email": email,
        "Property Type": typeOf(units),
        Units: String(units),
        Beds: beds != null ? String(beds) : "",
        Baths: body.match(/Baths\s*([\d.]+)/)?.[1] ?? "",
        "Asking Price": String(price),
        "Seller ARV": String(num(body.match(/ARV\s*\$([\d,]+)/)?.[1]) ?? ""),
        Link: link,
        Notes: [
          "Deal Depot buy-it-now deal",
          num(body.match(/Repairs?\s*\$([\d,]+)/i)?.[1]) && `repairs $${num(body.match(/Repairs?\s*\$([\d,]+)/i)?.[1])!.toLocaleString()}`,
          body.match(/Occupancy\s*(\w+)/)?.[1] && `occupancy: ${body.match(/Occupancy\s*(\w+)/)![1]}`,
          !phone && !email && "contact via the offer form on the deal page",
        ].filter(Boolean).join("; "),
      });
      console.log(`[dealdepot]   ✓ ${title} — $${price.toLocaleString()}, ${units} units`);
    }
    return { rows, skipped };
  },
};
