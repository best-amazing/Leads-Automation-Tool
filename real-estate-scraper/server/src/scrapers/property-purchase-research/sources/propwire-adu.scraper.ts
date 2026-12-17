// src/scrapers/property-purchase-research/sources/propwire-adu.scraper.ts
// ─────────────────────────────────────────────────────────────────────────────
// Propwire as a Tool 1 / Tool 2 source (task O1.5).
//
// Calls api.propwire.com/api/property_search through Oxylabs with the saved
// Propwire sign-in (propwire-session.json, see propwire.oxylabs.ts): each
// target state statewide, for-sale homes (lead type "mls_active") up to the
// price cap. Listings already seen in an earlier run are skipped; the rest go
// through the same location / keyword-or-strict / property filters as the
// other sources and are queued for the sheet writer.
//
// Env:
//   PROPWIRE_ADU_LEAD_TYPES  lead types (default "mls_active")
//   PROPWIRE_ADU_PAGES       pages of 50 per state per run (default 2)
//   PROPWIRE_ADU_CACHE_HOURS reuse a search response this long (default 6)
//   PROPWIRE_ADU_ENABLED     "true" to run it (default off, see below)
// Without a valid Propwire sign-in it logs a warning and returns nothing.
//
// Off by default: checked 2026-12-17, property_search is behind DataDome and
// answers 613 through Oxylabs (the signed-in search page too), while the
// auto_complete call the deals lookup uses gets through. Turn it on only after
// confirming a search returns results.
// ─────────────────────────────────────────────────────────────────────────────
import { RawListing } from "../../../types/listing";
import { logger } from "../../../utils/logger";
import { config } from "../../../config";
import { descriptionQueue } from "../../../utils/queue";
import { filterUnseenIds, markSeenIds } from "../../../utils/backfill-store";
import { propwirePropertySearch, PropwireSessionError } from "../../propwire/propwire.oxylabs";
import { parsePropwireApiResponse } from "../../propwire/propwire.parser";
import { AduResearchListing } from "../core/adu-research.parser";
import { findAduKeyword, TARGET_STATES } from "../core/adu-keywords";
import { ADU_STATE_MARKETS } from "../core/adu-markets";
import {
  passesKeywordOrStrictFilter,
  passesLocationFilter,
  passesPropertyCriteria,
} from "../filters/adu-research.scraper";

const PAGE_SIZE = 50;

export class PropwireAduScraper {
  readonly sourceName = "propwire-adu";

  constructor(private readonly options: { maxListings?: number; onMatch?: unknown } = {}) {}

  async run(): Promise<AduResearchListing[]> {
    if (process.env.PROPWIRE_ADU_ENABLED !== "true") {
      logger.info(`[${this.sourceName}] off (PROPWIRE_ADU_ENABLED=true to run it)`);
      return [];
    }
    const leadTypes = (process.env.PROPWIRE_ADU_LEAD_TYPES ?? "mls_active").split(",").map((s) => s.trim()).filter(Boolean);
    const pages = Number(process.env.PROPWIRE_ADU_PAGES ?? 2);
    const cacheHours = Number(process.env.PROPWIRE_ADU_CACHE_HOURS ?? 6);
    const maxPrice = Number((config as any)?.filter?.maxPrice) || 300_000;
    logger.info(`[${this.sourceName}] Starting: ${TARGET_STATES.join(", ")} | ${leadTypes.join(", ")} | ≤ $${maxPrice.toLocaleString()} | ${pages} page(s)/state`);

    const raw: RawListing[] = [];
    try {
      for (const market of ADU_STATE_MARKETS) {
        for (let page = 0; page < pages; page++) {
          const json = await propwirePropertySearch({
            size: PAGE_SIZE,
            result_index: page * PAGE_SIZE,
            house: true,
            locations: [{ searchType: "T", state: market.stateAbbr, stateName: market.name, title: `${market.name}, USA` }],
            lead_type_filters: leadTypes,
            estimated_value: { max: maxPrice },
          }, cacheHours);
          if (!json) break;
          const { listings, hasMore } = parsePropwireApiResponse(json, page * PAGE_SIZE);
          logger.info(`[${this.sourceName}] ${market.name} page ${page + 1}: ${listings.length} listing(s)`);
          raw.push(...listings);
          if (!hasMore || listings.length === 0) break;
        }
      }
    } catch (err) {
      if (err instanceof PropwireSessionError) {
        logger.warn(`[${this.sourceName}] ${err.message} — skipping Propwire this run`);
        return [];
      }
      throw err;
    }

    // Skip listings seen in earlier runs
    const byUrl = new Map(raw.filter((l) => l.url).map((l) => [l.url, l]));
    const unseen = await filterUnseenIds(this.sourceName, [...byUrl.keys()]);
    const fresh = unseen.map((u) => byUrl.get(u)!).slice(0, this.options.maxListings ?? Infinity);

    const adu: AduResearchListing[] = fresh.map((l) => ({
      ...l,
      source: this.sourceName,
      totalBedrooms: l.bedrooms,
      matchedKeyword: findAduKeyword([l.title, l.description, l.address].join(" ").toLowerCase()),
      zip: l.address?.match(/\b\d{5}(-\d{4})?\b/)?.[0],
    }) as AduResearchListing);
    const passed = adu.filter((l) => passesLocationFilter(l) && passesKeywordOrStrictFilter(l) && passesPropertyCriteria(l));

    if (passed.length) {
      await descriptionQueue.addBulk(passed.map((listing) => ({ name: "fetch-description", data: { source: this.sourceName, listing } })));
    }
    await markSeenIds(this.sourceName, unseen);
    logger.info(`[${this.sourceName}] ✓ ${passed.length} passed the filters (${fresh.length} new of ${raw.length} read)`);
    return passed;
  }
}
