// src/scrapers/property-purchase-research/sources/coldwellbanker-adu.scraper.ts
// ─────────────────────────────────────────────────────────────────────────────
// ADU research wrapper around the Coldwell Banker sitemap scraper.
//
// Mirrors ZillowAduScraper / RedfinAduScraper:
//   • DB-backed seen-set (backfill-store) keyed on the stable lid- id, so
//     "process the entire inventory" converges — each run only fetches
//     listings never processed before.
//   • Discovery-time dedup happens BEFORE any detail fetch, so re-sweeps of
//     the full sitemap cost ~50 free HTTP calls instead of thousands.
//   • Same ADU filter chain (location → property criteria → keyword match on
//     the description, or the second sheet's criteria) and the same
//     routing to both spreadsheets (core/lead-router.ts).
//
// Inventory mode via CB_INVENTORY_MODE env:
//   "new-day"  — fresh listings added today
//   "new-week" — rolling week window
//   "full"     — entire active inventory (default)
//
// Batch cap: CB_BACKFILL_BATCH_SIZE (default 500) per run() call; the
// runner's runContinuous() loop immediately starts the next batch while
// processedCount >= the cap, exactly like zillow/redfin backfill behavior.
//
// Normal mode: listings are queued for the description worker. A listing is
// marked seen when it is queued (so runContinuous() doesn't re-queue it while
// the worker is busy). If its detail fetch fails on every retry, the worker
// takes it back off the seen set so the next run tries again — see
// processColdwellBanker in scripts/description-worker.ts.
//
// CB_STRICT_RECHECK=1: a one-off sweep that checks every current listing for
// both sheets again. Listings seen before the second spreadsheet existed
// (Oct 2026) were only ever checked for Tool 1. It uses its own seen set
// (`coldwellbanker-adu:strict-recheck`) and batch status, and fetches and
// routes each listing itself instead of using the shared queue, so it can run
// alongside the normal run without slowing it down. A listing is marked seen
// only after it was processed. The dedupe store (claimed per key in the DB)
// stops a row from being written twice, even across the two processes.
// Pace: CB_RECHECK_DELAY_MS (default 5000) between fetches.
//
// There is no days-on-market limit: every active listing is checked.
// ─────────────────────────────────────────────────────────────────────────────

import { RawListing } from "../../../types/listing";
import {
  ColdwellBankerScraper,
  CbInventoryMode,
  discoverUnseenListingUrls,
  extractLid,
} from "../../coldwellbanker/coldwellbanker.scraper";
import { ScraperOptions } from "../../base.scraper";
import { AduResearchListing } from "../core/adu-research.parser";
import {
  passesLocationFilter,
  passesKeywordOrStrictFilter,
  passesPropertyCriteria,
} from "../filters/adu-research.scraper";
import { logger } from "../../../utils/logger";
import { sleep, jitter } from "../../../utils/browser";
import {
  filterUnseenIds,
  markSeenIds,
  saveBackfillStatus,
} from "../../../utils/backfill-store";
import { findAduKeyword, TARGET_STATES } from "../core/adu-keywords";
import { descriptionQueue } from "../../../utils/queue";

export const CB_BACKFILL_BATCH_SIZE = Number(process.env.CB_BACKFILL_BATCH_SIZE ?? 500);
const BACKFILL_BATCH_SIZE = CB_BACKFILL_BATCH_SIZE;
export const CB_STRICT_RECHECK = /^(1|true|yes)$/i.test(process.env.CB_STRICT_RECHECK ?? "");
const CB_RECHECK_DELAY_MS = Number(process.env.CB_RECHECK_DELAY_MS ?? 5_000);

export class ColdwellBankerAduScraper extends ColdwellBankerScraper {
  readonly sourceName: string = "coldwellbanker-adu";

  /** Listings whose fetch failed during this re-check process — not retried until the next run. */
  private failedThisRun = new Set<string>();

  /**
   * Key of the seen set and batch status this run reads and writes. The
   * re-check keeps its own, so it never disturbs the normal run's progress.
   */
  get seenSource(): string {
    return CB_STRICT_RECHECK ? `${this.sourceName}:strict-recheck` : this.sourceName;
  }

  constructor(options: ScraperOptions = {}) {
    super(options);
  }

  override async run(): Promise<RawListing[]> {
    logger.info(
      `[${this.sourceName}] Starting ADU research scrape via Coldwell Banker` +
        (CB_STRICT_RECHECK ? ` — second-sheet re-check (seen set "${this.seenSource}")` : ""),
    );
    this.visited.clear();
    this.results = [];

    const mode = (process.env.CB_INVENTORY_MODE as CbInventoryMode) || "full";
    logger.info(`[${this.sourceName}] Inventory mode: ${mode}`);
    const batchCap = Math.min(BACKFILL_BATCH_SIZE, this.options.maxListings);

    // ── Discover only this batch's unseen listings ───────────────────────
    // Chunks are read in TARGET_STATES priority order (Ohio first) and the
    // seen check runs per chunk against the DB, so neither the full sitemap
    // inventory (~200k URLs) nor the full seen set is ever held in memory,
    // and discovery stops as soon as the batch is full.
    let batch: string[];
    try {
      const discovery = await discoverUnseenListingUrls(
        mode,
        TARGET_STATES,
        batchCap,
        async (lids) =>
          (await filterUnseenIds(this.seenSource, lids)).filter(
            (lid) => !this.failedThisRun.has(lid),
          ),
      );
      batch = discovery.urls;
      logger.info(
        `[${this.sourceName}] ${discovery.skippedSeen} already seen, ` +
          `${batch.length} to process (batch cap ${batchCap})`,
      );
    } catch (err) {
      // Never treat a DB/sitemap failure as "everything is new". Record an
      // empty batch so runContinuous() stops instead of looping on the
      // previous batch's processedCount.
      logger.error(`[${this.sourceName}] Discovery failed, skipping batch: ${err}`);
      await saveBackfillStatus(this.seenSource, 0).catch(() => {});
      return this.results;
    }

    if (CB_STRICT_RECHECK) {
      await this.recheckBatch(batch);
    } else {
      // ── Enqueue detail fetch to BullMQ ──────────────────────────────────
      if (batch.length > 0) {
        await descriptionQueue.addBulk(
          batch.map((url) => ({
            name: "fetch-description",
            data: { source: this.sourceName, url, seenSource: this.seenSource },
          })),
        );
      }
      logger.info(`[${this.sourceName}] Enqueued ${batch.length} new listing(s)`);
      // Mark this batch seen (insert-only). Failed fetches are taken back
      // off the seen set by the worker.
      await markSeenIds(this.seenSource, batch.map(extractLid));
    }

    await saveBackfillStatus(this.seenSource, batch.length);
    return this.results;
  }

  /**
   * Re-check mode: fetch and route each listing in this process, one at a
   * time. A listing is marked seen only once it was processed; a failed fetch
   * is left unseen so the next run tries it again.
   */
  private async recheckBatch(batch: string[]): Promise<void> {
    let failed = 0;
    for (const [i, url] of batch.entries()) {
      const lid = extractLid(url);
      try {
        const listing = await this.fetchListingDetail(url);
        if (listing) await this.ingestAduListing(listing as AduResearchListing);
        await markSeenIds(this.seenSource, [lid]);
      } catch (err) {
        failed++;
        this.failedThisRun.add(lid);
        logger.warn(
          `[${this.sourceName}] Re-check fetch failed for ${lid} — will retry next run: ${
            err instanceof Error ? err.message : err
          }`,
        );
      }
      if ((i + 1) % 50 === 0) {
        logger.info(
          `[${this.sourceName}] Re-check progress: ${i + 1}/${batch.length} in this batch, ` +
            `${this.results.length} lead(s), ${failed} failed`,
        );
      }
      await sleep(jitter(CB_RECHECK_DELAY_MS, 1_000));
    }
    logger.info(
      `[${this.sourceName}] Re-check batch done: ${batch.length} checked, ` +
        `${this.results.length} lead(s), ${failed} failed`,
    );
  }

  /** Apply ADU filters and emit matches through onMatch. */
  async ingestAduListing(listing: AduResearchListing): Promise<void> {
    listing.source = this.sourceName;
    listing.totalBedrooms = listing.bedrooms;

    // Stage 1: location — URLs are state-scoped but verify parsed state
    if (!passesLocationFilter(listing)) return;
    // Stage 2: hard property criteria (price/beds/baths/year/type exclusions)
    if (!passesPropertyCriteria(listing)) return;
    // Stage 3: ADU keyword match against title/description/address, or the
    // second sheet's criteria (no keyword needed there)
    if (!passesKeywordOrStrictFilter(listing)) return;

    const haystack = [listing.title, listing.description, listing.address]
      .join(" ")
      .toLowerCase();
    listing.matchedKeyword = findAduKeyword(haystack);

    this.visited.add(extractLid(listing.url));
    this.results.push(listing);
    logger.info(
      listing.matchedKeyword
        ? `[${this.sourceName}] ✓ MATCHED ADU KEYWORD: ${listing.matchedKeyword} — ${listing.address}`
        : `[${this.sourceName}] ✓ No keyword, second-sheet candidate — ${listing.address}`,
    );

    if (this.options.onMatch) {
      try {
        await this.options.onMatch(listing);
      } catch (err) {
        logger.warn(
          `[${this.sourceName}] onMatch failed for ${listing.url}: ${
            err instanceof Error ? err.message : err
          }`,
        );
      }
    }
  }
}
