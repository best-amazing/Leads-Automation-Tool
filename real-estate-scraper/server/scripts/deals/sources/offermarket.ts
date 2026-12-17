// scripts/deals/sources/offermarket.ts
// ─────────────────────────────────────────────────────────────────────────────
// OfferMarket (task O3.2 / T4.5): live multi-unit listings under $300k in the
// target markets. Server port of scripts/console/deals/deals-offermarket.js.
//
// The listings directory (/listings-directory) links every listing with its
// full address in the link. Listings in the target markets are read from the
// site's own data endpoint (/_next/data/<buildId>/listings/<slug>.json).
// Requests go out plain first and through Oxylabs when OfferMarket refuses.
//
// OfferMarket hides the seller's phone and email (buyers message the seller on
// the listing), so contact is filled only when the description gives it.
// ─────────────────────────────────────────────────────────────────────────────
import { LIST_CACHE_TTL_MS, fetchPage } from "../oxylabs-client";
import { DealRow } from "../deal-columns";
import {
  DealSource, SourceOptions, MAX_ASKING_PRICE, MIN_PRICE, MIN_TOTAL_BEDS,
  emailOf, htmlText, inStates, marketGroup, num, pause, phoneOf, skipCounter, splitAddress, typeOf, unitsOf,
} from "./common";

const BASE = "https://www.offermarket.us";

export const offermarket: DealSource = {
  name: "offermarket",
  label: "OfferMarket",
  async run(opts: SourceOptions) {
    const { skipped, skip } = skipCounter();
    const fetchOpts = { render: false, directFirst: true, noCache: opts.noCache };

    const dir = await fetchPage(`${BASE}/listings-directory`, { ...fetchOpts, cacheTtlMs: LIST_CACHE_TTL_MS });
    if (dir.statusCode !== 200 || !dir.html) throw new Error(`listings directory answered ${dir.statusCode}`);
    const buildId = dir.html.match(/"buildId"\s*:\s*"([^"]+)"/)?.[1];
    if (!buildId) throw new Error("no buildId in the listings directory; OfferMarket may have changed");

    const slugs = [...new Set([...dir.html.matchAll(/href="\/listings\/([^"?#]+)/g)].map((m) => m[1]))];
    const targets: { slug: string; group: number }[] = [];
    for (const slug of slugs) {
      const m = slug.match(/-([A-Z]{2})-(\d{5})-USA$/);
      if (!m || !inStates(m[1], opts)) continue;
      const city = /-Columbus-OH-/.test(slug) ? "Columbus" : "";
      const group = marketGroup(m[1], m[2], city);
      if (group) targets.push({ slug, group });
    }
    targets.sort((a, b) => a.group - b.group);
    console.log(`[offermarket] ${slugs.length} listings in the directory, ${targets.length} in the target markets`);

    const rows: DealRow[] = [];
    for (const [i, t] of targets.slice(0, opts.maxListings).entries()) {
      if ((i + 1) % 50 === 0) console.log(`[offermarket] ${i + 1}/${Math.min(targets.length, opts.maxListings)} read, ${rows.length} kept`);
      const link = `${BASE}/listings/${t.slug}`;
      let d: any;
      try {
        const page = await fetchPage(`${BASE}/_next/data/${buildId}/listings/${t.slug}.json`, fetchOpts);
        if (page.statusCode === 404) { skip("listing gone"); continue; }
        if (page.statusCode !== 200) { skip(`HTTP ${page.statusCode}`); continue; }
        d = JSON.parse(page.html)?.pageProps?.staticPageData;
      } catch (err: any) {
        console.warn(`[offermarket] ${link}: ${err.message}`);
        skip("failed to load");
        continue;
      } finally {
        await pause(300, 700);
      }
      if (!d) { skip("no listing data"); continue; }
      if (String(d.Live) !== "true") { skip("not live"); continue; }
      if (String(d.Auction) === "true") { skip("auction"); continue; }
      if (d.type_of_listing && /rent/i.test(String(d.type_of_listing))) { skip("rental"); continue; }

      const description = htmlText(d.Description);
      const type = String(d.PropertyType ?? "");
      const units =
        (num(d.Units) ?? 0) >= 2 ? num(d.Units)!
        : /duplex/i.test(type) ? 2 : /triplex/i.test(type) ? 3 : /fourplex|quadplex/i.test(type) ? 4
        : unitsOf(`${type} ${description.slice(0, 600)}`);
      if (!units || /condo|townho|mobile|manufactured|land|lot\b/i.test(type)) { skip("not multi-unit"); continue; }
      const price = num(d.ListPrice);
      if (price == null || price >= MAX_ASKING_PRICE || price < MIN_PRICE) { skip("price out of range"); continue; }
      const beds = num(d.Bedrooms);
      if (beds != null && beds < MIN_TOTAL_BEDS) { skip("under 3 beds"); continue; }
      const full = num(d.FullBaths), half = num(d.HalfBaths) ?? 0;

      const a = splitAddress(d.Address);
      const phone = phoneOf(description);
      const email = emailOf(description, /@offermarket\.us$/i);
      const notes = [
        `OfferMarket listing ${d.id}${d.created_at ? `, listed ${String(d.created_at).slice(0, 10)}` : ""}`,
        !a.street && "street address not given on the listing",
        !phone && !email && "contact via OfferMarket (message the seller on the listing)",
        num(d.EstimatedValue) && `OfferMarket estimate $${num(d.EstimatedValue)!.toLocaleString()}`,
        d.Condition && d.Condition !== "null" && `condition: ${d.Condition}`,
        type && `type: ${type}`,
      ].filter(Boolean).join("; ");

      rows.push({
        Source: "OfferMarket",
        Address: a.street,
        City: a.city,
        State: a.state,
        Zip: a.zip,
        "Seller Phone": phone,
        "Seller Email": email,
        "Property Type": typeOf(units),
        Units: String(units),
        Beds: beds != null ? String(beds) : "",
        Baths: full != null ? String(full + half / 2) : "",
        "Asking Price": String(price),
        "Seller ARV": num(d.ARV) ? String(num(d.ARV)) : "",
        Link: link,
        Notes: notes,
      });
      console.log(`[offermarket]   ✓ ${d.Address} — $${price.toLocaleString()}, ${units} units`);
    }
    return { rows, skipped };
  },
};
