// src/scrapers/property-purchase-research/run-adu-research.ts
// ─────────────────────────────────────────────────────────────────────────────
// Standalone entry point for the ADU property purchase research scraper.
//
// Usage:
//   npm run scrape:adu-research
//   node --max-old-space-size=512 -r ./polyfill-file.js -r ts-node/register \
//        src/scrapers/property-purchase-research/run-adu-research.ts
// ─────────────────────────────────────────────────────────────────────────────

import "dotenv/config";
import { ZillowAduScraper } from "../sources/zillow-adu.scraper";
import { RedfinAduScraper } from "../sources/redfin-adu.scraper";
import { CraigslistAduScraper } from "../sources/craigslist-adu.scraper";
import { CrexiAduScraper } from "../sources/crexi-adu.scraper";
import { RealtorAduScraper } from "../sources/realtor-adu.scraper";
import { CreativeListingAduScraper } from "../sources/creative-listing-adu.scraper";
import { OffmarketAduScraper } from "../sources/offmarket-adu.scraper";
import { PropwireAduScraper } from "../sources/propwire-adu.scraper";
import { ZillowCreativeScraper } from "../sources/zillow-creative.scraper";
import {
  ColdwellBankerAduScraper,
  CB_BACKFILL_BATCH_SIZE,
} from "../sources/coldwellbanker-adu.scraper";
import { logger } from "../../../utils/logger";
import { logOxylabsUsage } from "../../shared/oxylabs";
import { getLastBackfillStatus } from "../../../utils/backfill-store";
import { ADU_KEYWORDS, TARGET_STATES } from "../core/adu-keywords";
import {
  appendAduResult,
  writeAduResults,
  writeCsvOnly,
} from "../core/adu-csv-writer";
import { AduResearchListing } from "../core/adu-research.parser";
import {
  passesKeywordFilter,
  passesLocationFilter,
} from "../filters/adu-research.scraper";
import { routeLead } from "../core/lead-router";
import * as fs from "fs";
import * as path from "path";
import {
  flushAduSheetWrites,
  queueAduSheetWrite,
} from "../../../utils/google-sheets";
import { descriptionQueue } from "../../../utils/queue";
import { AduDedupeTracker } from "../core/adu-dedupe-tracker";

let capturedCount = 0;
const tracker = new AduDedupeTracker();

// Routing rules live in core/lead-router.ts (shared with the worker).
async function handleMatch(listing: AduResearchListing) {
  if (
    await routeLead(listing, tracker, {
      main: (l) => {
        appendAduResult(l);
        queueAduSheetWrite(l);
      },
      strict: (l) => queueAduSheetWrite(l, "strict"),
      creative: (l) => queueAduSheetWrite(l, "creative"),
    }, "[runner]")
  ) capturedCount++;
}

export async function runAduResearch(): Promise<void> {
  logger.info("═".repeat(60));
  logger.info("ADU Property Purchase Research Scraper");
  logger.info("═".repeat(60));
  logger.info(`Target states: ${TARGET_STATES.join(", ")}`);
  logger.info(`Keywords: ${ADU_KEYWORDS.length} patterns loaded`);
  logger.info("─".repeat(60));

  const maxListings = Number(process.env.MAX_LISTINGS ?? 5000);

  const zillow = new ZillowAduScraper({
    maxListings,
    onMatch: handleMatch,
  });

  const redfin = new RedfinAduScraper({
    maxListings,
    onMatch: handleMatch,
  });

  const creativeListing = new CreativeListingAduScraper({
    maxListings,
    onMatch: handleMatch,
  });

  const craigslist = new CraigslistAduScraper({
    maxListings,
    onMatch: handleMatch,
  });

  const crexi = new CrexiAduScraper({
    maxListings,
    onMatch: handleMatch,
  });

  const realtor = new RealtorAduScraper({
    maxListings,
    onMatch: handleMatch,
  });

  const offmarket = new OffmarketAduScraper({
    maxListings,
    onMatch: handleMatch,
  });

  const propwire = new PropwireAduScraper({ maxListings });

  // List #5: Zillow's keyword search for creative financing (off until its tab is set)
  const zillowCreative = new ZillowCreativeScraper({ maxListings });

  const coldwell = new ColdwellBankerAduScraper({
    maxListings,
    onMatch: handleMatch,
  });

  try {
    // Backpressure: once this many jobs are waiting/delayed, stop enqueueing
    // further batches this run — the next cron tick resumes from the stored
    // seen-set, so the queue never grows faster than the worker drains it.
    const maxBacklog = Number(process.env.ADU_MAX_QUEUE_BACKLOG ?? 2000);

    async function runContinuous(
      scraper: any,
      batchThreshold = Number(process.env.ADU_BACKFILL_BATCH_SIZE ?? 500),
    ): Promise<AduResearchListing[]> {
      const sourceName = scraper.sourceName;
      // The Coldwell Banker re-check keeps its batch status under its own key
      const statusKey: string = scraper.seenSource ?? sourceName;
      const allResults: AduResearchListing[] = [];
      while (true) {
        const results = await scraper.run();
        allResults.push(...(results as AduResearchListing[]));
        if (global.gc) global.gc();
        logger.info(
          `Memory after ${sourceName}: ${Math.round(process.memoryUsage().heapUsed / 1024 / 1024)} MB`,
        );

        const { processedCount } = await getLastBackfillStatus(statusKey);

        const backlog =
          (await descriptionQueue.getWaitingCount()) +
          (await descriptionQueue.getDelayedCount());

        if (processedCount >= batchThreshold && backlog >= maxBacklog) {
          logger.info(
            `[runner] ${sourceName} paused — queue backlog ${backlog} >= ${maxBacklog}; resuming next run.`,
          );
          break;
        } else if (processedCount >= batchThreshold) {
          logger.info(
            `[runner] ${sourceName} backfill hit batch limit, immediately fetching next batch...`,
          );
          // Small 500ms sleep to avoid hammering the DB
          await new Promise((r) => setTimeout(r, 500));
        } else {
          logger.info(
            `[runner] ${sourceName} backfill complete or reached end of inventory.`,
          );
          break;
        }
      }
      return allResults;
    }

    // Coldwell caps each batch at CB_BACKFILL_BATCH_SIZE, so compare against
    // that — against ADU_BACKFILL_BATCH_SIZE it never ran a second batch.
    //
    // The sites run in three lanes at once (ADU_PARALLEL=false runs them one
    // after another, as before). Each lane keeps its own order; Zillow's two
    // searches share a lane so Zillow is never hit from two lanes at once.
    // A cycle used to wait for every site in turn (Zillow last, behind
    // Coldwell Banker's backlog); now it takes about as long as its slowest lane.
    //
    // 12/22/2026: only Coldwell Banker runs. The Oxylabs plan is used up until
    // Jan 16, and the other sites are scraped by hand with the browser scripts
    // (scripts/browser-scrape). Uncomment a lane to bring a site back.
    // Oxylabs: Zillow, Zillow creative, Redfin (its Zillow page check),
    // Craigslist and Propwire. Crexi and CreativeListing don't use it but are
    // off too, so the server runs Coldwell Banker alone.
    const lanes: Array<[string, Array<() => Promise<AduResearchListing[]>>]> = [
      // ["zillow", [
      //   () => runContinuous(zillowCreative),
      //   () => runContinuous(zillow),
      // ]],
      ["coldwell", [
        () => runContinuous(coldwell, CB_BACKFILL_BATCH_SIZE),
        // () => runContinuous(redfin),
      ]],
      // ["small-sites", [
      //   () => runContinuous(creativeListing),
      //   () => runContinuous(craigslist),
      //   () => runContinuous(crexi),
      //   // Propwire needs a valid sign-in (propwire-session.json); without one it skips itself
      //   () => runContinuous(propwire),
      //   // () => runContinuous(realtor),
      //   // () => runContinuous(offmarket),
      // ]],
    ];
    // The other scrapers stay constructed (cheap) so the lanes above can be
    // uncommented without other edits; reference them so the build stays clean.
    void [zillow, zillowCreative, redfin, creativeListing, craigslist, crexi, propwire, realtor, offmarket];
    const runLane = async ([name, steps]: (typeof lanes)[number]) => {
      const out: AduResearchListing[] = [];
      for (const step of steps) out.push(...(await step()));
      logger.info(`[runner] lane ${name} finished (${out.length} listing(s))`);
      return out;
    };
    const finalResults: AduResearchListing[] = [];
    if (process.env.ADU_PARALLEL === "false") {
      for (const lane of lanes) finalResults.push(...(await runLane(lane)));
    } else {
      // One lane failing doesn't stop the others; the run still reports it
      const settled = await Promise.allSettled(lanes.map(runLane));
      settled.forEach((s, i) => {
        if (s.status === "fulfilled") finalResults.push(...s.value);
        else logger.error(`[runner] lane ${lanes[i][0]} failed: ${s.reason}`);
      });
      const failed = settled.find((s): s is PromiseRejectedResult => s.status === "rejected");
      if (failed) {
        await flushAduSheetWrites();
        throw failed.reason;
      }
    }
    if (global.gc) global.gc();
    await flushAduSheetWrites();


    try {
      const DEBUG_DIR = path.resolve("logs");
      fs.mkdirSync(DEBUG_DIR, { recursive: true });
      // Removed the intermediate CSV write as the finalResults are now fully filtered
    } catch (err) {
      logger.warn(`[runner] Failed to save combined CSV: ${err}`);
    }

    logger.info("═".repeat(60));
    logger.info(`ADU Research Complete — ${finalResults.length} matches found`);
    if (finalResults.length > 0) {
      logger.info(
        `Outputs incrementally streamed to CSV, JSON, and Google Sheets`,
      );
    }
    logOxylabsUsage("[adu] Oxylabs usage —");
    logger.info("═".repeat(60));
  } catch (err: any) {
    logger.error(`ADU Research scraper failed: ${err}`);
    throw err;
  }
}

// ── Direct execution ────────────────────────────────────────────────────────
// When run as `npm run scrape:adu-research`, surface failures and exit non-zero.
// The cron scheduler imports runAduResearch() instead and keeps going on error.
if (require.main === module) {
  runAduResearch().catch(() => {
    process.exit(1);
  });
}
