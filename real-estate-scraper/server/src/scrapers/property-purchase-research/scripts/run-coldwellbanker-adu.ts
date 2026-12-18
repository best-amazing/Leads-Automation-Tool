// src/scrapers/property-purchase-research/scripts/run-coldwellbanker-adu.ts
// ─────────────────────────────────────────────────────────────────────────────
// Standalone entry point for the Coldwell Banker ADU research scraper.
//
// Usage:
//   npm run scrape:coldwellbanker            # queues listings; needs `npm run scrape:adu-worker`
//   CB_STRICT_RECHECK=1 npm run scrape:coldwellbanker
//       One-off re-check of every current listing for both sheets. Fetches
//       and writes in this process (no worker needed) under its own seen set,
//       so it can run alongside the normal run. PowerShell:
//         $env:CB_STRICT_RECHECK="1"; npm run scrape:coldwellbanker
//
// Env:
//   CB_INVENTORY_MODE         new-day | new-week | full   (default: full)
//   CB_BACKFILL_BATCH_SIZE    max listings per run()      (default: 500)
//   CB_STRICT_RECHECK         1 = second-sheet re-check   (default: off)
//   CB_RECHECK_DELAY_MS       pause between re-check fetches (default: 5000)
// ─────────────────────────────────────────────────────────────────────────────

import "dotenv/config";
import {
  CB_BACKFILL_BATCH_SIZE,
  CB_STRICT_RECHECK,
  ColdwellBankerAduScraper,
} from "../sources/coldwellbanker-adu.scraper";

import { logger } from "../../../utils/logger";
import { getLastBackfillStatus } from "../../../utils/backfill-store";
import { TARGET_STATES } from "../core/adu-keywords";
import { appendAduResult } from "../core/adu-csv-writer";
import { AduResearchListing } from "../core/adu-research.parser";
import { routeLead } from "../core/lead-router";
import { writeAduResearchToSheets } from "../../../utils/google-sheets";
import { AduDedupeTracker } from "../core/adu-dedupe-tracker";

let capturedCount = 0;
const tracker = new AduDedupeTracker();

// Routing rules live in core/lead-router.ts (shared with the worker). Rows
// are written straight away: the re-check routes listings in this process.
async function handleMatch(listing: AduResearchListing) {
  if (
    await routeLead(listing, tracker, {
      main: async (l) => {
        appendAduResult(l);
        await writeAduResearchToSheets([l]);
      },
      strict: (l) => writeAduResearchToSheets([l], "strict"),
      creative: (l) => writeAduResearchToSheets([l], "creative"),
    }, "[runner]")
  ) capturedCount++;
}

export async function runColdwellBankerAduResearch(): Promise<void> {
  logger.info("═".repeat(60));
  logger.info("Coldwell Banker ADU Research Scraper");
  logger.info("═".repeat(60));
  logger.info(`Target states: ${TARGET_STATES.join(", ")}`);
  logger.info(`Inventory mode: ${process.env.CB_INVENTORY_MODE ?? "full"}`);
  if (CB_STRICT_RECHECK) {
    logger.info("Second-sheet re-check: every current listing is checked for both sheets once");
  }
  logger.info("─".repeat(60));

  const maxListings = Number(process.env.MAX_LISTINGS ?? 5000);

  const coldwell = new ColdwellBankerAduScraper({
    maxListings,
    onMatch: handleMatch,
  });

  try {
    // Same contract as zillow/redfin backfill: keep fetching batches while
    // the last batch hit the cap, so a full-inventory sweep progresses
    // batch-by-batch within a single invocation.
    const allResults: AduResearchListing[] = [];
    while (true) {
      const results = await coldwell.run();
      allResults.push(...(results as AduResearchListing[]));
      if (global.gc) global.gc();
      logger.info(
        `Memory after coldwellbanker-adu: ${Math.round(process.memoryUsage().heapUsed / 1024 / 1024)} MB`,
      );

      const { processedCount } = await getLastBackfillStatus(
        coldwell.seenSource,
      );
      if (processedCount >= CB_BACKFILL_BATCH_SIZE) {
        logger.info(
          `[runner] coldwellbanker-adu hit batch limit, immediately fetching next batch...`,
        );
        await new Promise((r) => setTimeout(r, 500));
      } else {
        logger.info(
          `[runner] coldwellbanker-adu backfill complete or reached end of inventory.`,
        );
        break;
      }
    }

    logger.info("═".repeat(60));
    logger.info(
      `Coldwell Banker ADU Research Complete — ${allResults.length} matches found`,
    );
    if (allResults.length > 0) {
      logger.info(
        `Outputs incrementally streamed to CSV, JSON, and Google Sheets`,
      );
    }
    logger.info("═".repeat(60));
  } catch (err: any) {
    logger.error(`Coldwell Banker ADU scraper failed: ${err}`);
    throw err;
  }
}

if (require.main === module) {
  runColdwellBankerAduResearch().catch(() => {
    process.exit(1);
  });
}
