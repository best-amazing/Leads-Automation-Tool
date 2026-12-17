// scripts/deals/sources/creativelisting.ts
// ─────────────────────────────────────────────────────────────────────────────
// Creativelisting (creativelisting.com; task O3.7): creative-finance deals
// (subject-to, seller finance) from its /api/deals JSON, one state at a time.
//
// Auth: the Cognito ID token from src/scrapers/creative-listing (refreshed
// from CL_REFRESH_TOKEN in .env, good for 30 days after the last sign-in).
// Requests go out plain first and through Oxylabs when refused.
// Each deal carries the originator's name, phone and email.
// ─────────────────────────────────────────────────────────────────────────────
import { oxylabsFetchDetailed } from "../../../src/scrapers/shared/oxylabs";
import { LIST_CACHE_TTL_MS } from "../oxylabs-client";
import { buildApiUrl, clTokens, refreshCognitoTokens, CLDeal } from "../../../src/scrapers/creative-listing/creative-listing.scraper";
import { DealRow } from "../deal-columns";
import { MARKETS } from "../deal-rules";
import {
  DealSource, SourceOptions, MAX_ASKING_PRICE, MIN_PRICE, MIN_TOTAL_BEDS,
  emailOf, htmlText, inStates, marketGroup, pause, phoneOf, skipCounter, typeOf, unitsOf,
} from "./common";

const MAX_PAGES = 40;

export class CreativelistingAuthError extends Error {}

async function apiPage(state: string, page: number, noCache: boolean): Promise<{ deals: CLDeal[]; totalPages: number }> {
  const headers = { Authorization: `Bearer ${clTokens.authToken}`, Accept: "application/json" };
  const r = await oxylabsFetchDetailed(buildApiUrl({ state, page }), {
    loggerScope: "deals:creativelisting",
    render: false,
    directFirst: true,
    directHeaders: headers,
    targetHeaders: headers,
    extraContext: [{ key: "force_headers", value: true }],
    blockedStatuses: [403, 429],
    minContentLength: 0,
    retryOn403: false,
    maxRetries: 2,
    cacheTtlMs: noCache ? 0 : LIST_CACHE_TTL_MS,
  });
  if (r.status === 401) throw new CreativelistingAuthError("Creativelisting refused the token (401)");
  const j = JSON.parse(r.content || "{}");
  return { deals: j.deals ?? [], totalPages: Number(j.pagination?.totalPages) || 1 };
}

export const creativelisting: DealSource = {
  name: "creativelisting",
  label: "Creativelisting",
  async run(opts: SourceOptions) {
    const { skipped, skip } = skipCounter();
    if (!(await refreshCognitoTokens()) && !clTokens.authToken) {
      throw new CreativelistingAuthError("no Creativelisting token: sign in at creativelisting.com and update CL_REFRESH_TOKEN in .env");
    }
    const states = [...new Set(MARKETS.map((m) => m.state))].filter((s) => inStates(s, opts));
    const rows: DealRow[] = [];

    for (const state of states) {
      let total = 0;
      for (let page = 1; page <= MAX_PAGES; page++) {
        let res: { deals: CLDeal[]; totalPages: number };
        try {
          res = await apiPage(state, page, opts.noCache);
        } catch (err: any) {
          if (err instanceof CreativelistingAuthError) {
            throw new CreativelistingAuthError(`${err.message}; the refresh token has likely expired: sign in at creativelisting.com and update CL_REFRESH_TOKEN in .env`);
          }
          console.warn(`[creativelisting] ${state} page ${page}: ${err.message}`);
          break;
        } finally {
          await pause(800, 1600);
        }
        total += res.deals.length;
        for (const d of res.deals) {
          if (rows.length >= opts.maxListings) { skip("over --max"); continue; }
          if (d.status && !/active/i.test(d.status)) { skip("not active"); continue; }
          const st = (d.state ?? "").toUpperCase();
          const zip = String(d.zipCode ?? "").slice(0, 5);
          if (!marketGroup(st, zip, d.city ?? "")) { skip("outside the target markets"); continue; }
          const story = htmlText(d.story);
          const kind = `${d.listingType ?? ""} ${d.assetCategory ?? ""} ${d.dealCategory ?? ""}`;
          const units = unitsOf(`${kind} ${story.slice(0, 800)}`);
          if (!units || /single|condo|town|land|lot\b|mobile/i.test(d.listingType ?? "") && !/multi/i.test(kind)) { skip("not multi-unit"); continue; }
          const price = Number(d.purchasePrice);
          if (!price || price >= MAX_ASKING_PRICE || price < MIN_PRICE) { skip("price out of range"); continue; }
          if (d.bedrooms != null && d.bedrooms < MIN_TOTAL_BEDS) { skip("under 3 beds"); continue; }

          const o = d.originator ?? {};
          rows.push({
            Source: "Creativelisting",
            Address: d.hideAddress ? "" : (d.streetAddress ?? ""),
            City: d.city ?? "",
            State: st,
            Zip: zip,
            "Seller Name": o.name ?? "",
            "Seller Phone": o.phoneNumber ? phoneOf(o.phoneNumber) || o.phoneNumber : phoneOf(story),
            "Seller Email": o.email ?? emailOf(story),
            "Property Type": typeOf(units),
            Units: String(units),
            Beds: d.bedrooms != null ? String(d.bedrooms) : "",
            Baths: d.bathrooms != null ? String(d.bathrooms) : "",
            "Asking Price": String(price),
            Link: `https://www.creativelisting.com/deals/${d.id}`,
            Notes: [
              `Creativelisting ${[d.purchaseType, d.dealCategory].filter(Boolean).join(", ") || "deal"}`,
              d.downPayment && `down payment $${Number(d.downPayment).toLocaleString()}`,
              d.monthlyCost && `monthly $${Number(d.monthlyCost).toLocaleString()}`,
              d.hideAddress && "street hidden by the seller (ask the originator)",
            ].filter(Boolean).join("; "),
          });
          console.log(`[creativelisting]   ✓ ${d.city}, ${st} ${zip} — $${price.toLocaleString()}, ${units} units`);
        }
        if (page >= res.totalPages || !res.deals.length) break;
      }
      console.log(`[creativelisting] ${state}: ${total} active deal(s) read`);
    }
    return { rows, skipped };
  },
};
