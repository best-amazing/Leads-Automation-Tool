import { RawListing } from "../../../types/listing";
import { RedfinScraper } from "../../redfin/redfin.scraper";
import { ScraperOptions } from "../../base.scraper";
import { AduResearchListing } from "../core/adu-research.parser";
import {
  passesLocationFilter,
  passesPropertyCriteria,
  strictCriteriaFailure,
} from "../filters/adu-research.scraper";
import { countStat, todayCount } from "../../../utils/daily-stats";

// Redfin's listing pages are blocked, so its search data has no description:
// no ADU keyword (Tool 1) or creative-financing phrase (List #5) can be seen.
// Up to REDFIN_ZILLOW_LOOKUPS_PER_DAY listings a day (default 100; 0 = off),
// newest first, are queued with needsDescription: the worker reads the same
// home's Zillow page by address (about 1–2 Oxylabs requests each). Past that
// number only listings that qualify on search data alone (a keyword in the
// title, or Tool 2's rules) are queued, as before.
const LOOKUP_METRIC = "zillow_lookups_queued";
import { logger } from "../../../utils/logger";
import { findAduKeyword, zipMatch } from "../core/adu-keywords";
import { ADU_REDFIN_MARKETS } from "../core/adu-markets";
import { descriptionQueue } from "../../../utils/queue";

export class RedfinAduScraper extends RedfinScraper {
  readonly sourceName: string = "redfin-adu";

  constructor(options: ScraperOptions = {}) {
    // The ADU pipeline filters on listing.price (from GIS Phase 1), not AVM
    // estimates. belowTheFold is 403-blocked and the HTML fallback is
    // WAF-blocked (405), so Phase 2 would burn ~3 slow Oxylabs calls per
    // listing for no ADU value. Skip it entirely.
    //
    // allListings is false: the JSON GIS endpoint only ever returns Active listings.
    // We intentionally skip the GIS CSV endpoint so we do not fetch Contingent or Sold.
    //
    // persistOffset: resume from the stored {marketIndex, phaseIndex, start}
    // cursor each run() so the backfill walk continues past the 500-listing
    // depth cap and eventually sweeps the full served result set.
    options = {
      ...options,
      skipAvmEnrichment: true,
      allListings: false,
      persistOffset: true,
    };
    super(options);
    // ADU-specific markets in priority order (Ohio first). The persisted
    // cursor walks them in order, so Ohio is swept before the other states.
    this.markets = ADU_REDFIN_MARKETS;
  }

  async run(): Promise<RawListing[]> {
    logger.info(`[${this.sourceName}] Starting ADU research scrape via Redfin`);

    const rawResults = await super.run();

    const aduListings: AduResearchListing[] = rawResults.map((listing) => {
      const haystack = [listing.title, listing.description, listing.address]
        .join(" ")
        .toLowerCase();

      const matchedKeyword = findAduKeyword(haystack);

      let zip: string | undefined;
      if (listing.address) {
        const match = zipMatch(listing.address);
        if (match) zip = match[0];
      }

      return {
        ...listing,
        source: this.sourceName,
        totalBedrooms: listing.bedrooms,
        matchedKeyword,
        zip,
      } as AduResearchListing;
    });

    // Option A — newest-first post-sort: prioritize freshly listed homes
    // (lowest daysOnMarket) so the deed lookup / sheets emission order leads
    // with fresh leads each run. Listings without a DOM are sorted last.
    // Note: the base run() still walks Redfin's served price-desc order — the
    // persisted offset (persistOffset) guarantees full-depth coverage, and this
    // client-side sort only reorders emission within each fetched batch.
    aduListings.sort(
      (a, b) =>
        (a.daysOnMarket ?? Number.MAX_SAFE_INTEGER) -
        (b.daysOnMarket ?? Number.MAX_SAFE_INTEGER),
    );

    const perDay = Number(process.env.REDFIN_ZILLOW_LOOKUPS_PER_DAY ?? 100);
    let room = perDay > 0 ? Math.max(0, perDay - (await todayCount(this.sourceName, LOOKUP_METRIC))) : 0;
    const jobs: Array<{ listing: AduResearchListing; needsDescription: boolean }> = [];
    let dropped = 0;
    for (const l of aduListings) {
      // aduListings is sorted newest first
      if (!passesLocationFilter(l) || !passesPropertyCriteria(l)) continue;
      if (room > 0) {
        jobs.push({ listing: l, needsDescription: true });
        room--;
      } else if (l.matchedKeyword || strictCriteriaFailure(l) === null) {
        jobs.push({ listing: l, needsDescription: false });
      } else {
        dropped++;
      }
    }
    const lookups = jobs.filter((j) => j.needsDescription).length;

    logger.info(
      `[${this.sourceName}] ✓ ${jobs.length} queued (${lookups} with a Zillow description lookup) out of ${aduListings.length}; ${dropped} dropped (no lookups left today)`,
    );

    if (jobs.length > 0) {
      await descriptionQueue.addBulk(
        jobs.map(({ listing, needsDescription }) => ({
          name: 'fetch-description',
          data: { source: this.sourceName, listing, needsDescription },
        })),
      );
      countStat(this.sourceName, LOOKUP_METRIC, lookups);
    }

    return jobs.map((j) => j.listing);
  }
}
