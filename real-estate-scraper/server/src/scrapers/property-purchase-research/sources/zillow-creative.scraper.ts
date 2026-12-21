// src/scrapers/property-purchase-research/sources/zillow-creative.scraper.ts
// ─────────────────────────────────────────────────────────────────────────────
// List #5 (On & Off Market Creative Leads): Zillow's own keyword search.
//
// Zillow searches listing remarks for a phrase (searchQueryState filterState
// "att"; checked 2026-12-17: Ohio, 4+ beds, 2+ baths, "owner financing" → 41
// homes). For each target state and each phrase below, this reads the search
// (newest first, 4+ beds, 2+ baths, any price) and queues every listing not
// seen before for the usual Zillow detail fetch in the description worker.
// The worker reads the full description and school rating, and the router
// confirms the keyword (skipping "no owner financing" and the like) and the
// List #5 rules before writing the List #5 tab.
//
// These listings go to List #5 only (creativeOnly): Tool 1/Tool 2 keep their
// own searches.
//
// Off until the List #5 tab is configured (ADU_CREATIVE_SHEET_TAB / _GID).
//   ZILLOW_CREATIVE_KEYWORDS     comma-separated phrases (default below)
//   ZILLOW_CREATIVE_PAGES        pages per search, 41 homes each (default 3)
//   ZILLOW_CREATIVE_CACHE_HOURS  reuse a search page this long (default 24)
//   ZILLOW_CREATIVE_ENABLED      "false" to turn this source off
//   ZILLOW_CREATIVE_DAILY_JOBS   most detail checks queued a day (default 150)
//
// Sharing the queue with Tool 1/Tool 2: these jobs carry a BullMQ priority, and
// BullMQ runs every job without one first, so Tool 1/Tool 2 listings are never
// stuck behind List #5's. Listings are queued newest first, up to the daily
// number; the rest stay unseen for the next run. Once List #5 has today's rows
// (ADU_DAILY_CAP) the search is skipped, and the worker drops waiting jobs.
// ─────────────────────────────────────────────────────────────────────────────
import { logger } from "../../../utils/logger";
import { descriptionQueue } from "../../../utils/queue";
import { filterUnseenIds, markSeenIds, getLastBackfillStatus, saveBackfillStatus } from "../../../utils/backfill-store";
import { isDailyCapReachedCached, isSheetTargetConfigured } from "../../../utils/google-sheets";
import { countStat, todayCount } from "../../../utils/daily-stats";
import { oxylabsFetch } from "../../shared/oxylabs";
import { extractNextData } from "../../zillow/zillow.scraper";
import { parseZillowResults } from "../../zillow/zillow.parser";
import { RawListing } from "../../../types/listing";
import { AduResearchListing } from "../core/adu-research.parser";
import { TARGET_STATES, zipMatch } from "../core/adu-keywords";
import { creativeCriteriaFailure } from "../core/creative-financing";
import { passesLocationFilter } from "../filters/adu-research.scraper";

export const ZILLOW_CREATIVE_KEYWORDS = (
  process.env.ZILLOW_CREATIVE_KEYWORDS ??
  "owner financing,seller financing,owner will carry,land contract,contract for deed,rent to own,lease option,lease purchase,assumable,creative financing"
)
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

/** BullMQ priority of these jobs: jobs with none (Tool 1/Tool 2) go first. */
export const CREATIVE_JOB_PRIORITY = 10;

/** Zillow search URL: a state, a remarks phrase, 4+ beds, 2+ baths, newest first. */
export function zillowKeywordSearchUrl(state: string, phrase: string, page = 1): string {
  const query: Record<string, unknown> = {
    filterState: {
      beds: { min: 4 },
      baths: { min: 2 },
      att: { value: phrase },
      // no land, condos, townhomes, manufactured or apartments
      land: { value: false },
      con: { value: false },
      tow: { value: false },
      manu: { value: false },
      apa: { value: false },
      sort: { value: "days" },
    },
  };
  if (page > 1) query.pagination = { currentPage: page };
  return `https://www.zillow.com/${state.toLowerCase()}/?searchQueryState=${encodeURIComponent(JSON.stringify(query))}`;
}

export class ZillowCreativeScraper {
  readonly sourceName = "zillow-creative";

  constructor(private readonly options: { maxListings?: number } = {}) {}

  async run(): Promise<AduResearchListing[]> {
    if (process.env.ZILLOW_CREATIVE_ENABLED === "false") return [];
    if (!isSheetTargetConfigured("creative")) {
      logger.info(`[${this.sourceName}] off until the List #5 tab is set (ADU_CREATIVE_SHEET_TAB)`);
      return [];
    }
    if ((await isDailyCapReachedCached("creative")) === true) {
      logger.info(`[${this.sourceName}] List #5 has today's rows: no search this run`);
      return [];
    }
    const dailyJobs = Number(process.env.ZILLOW_CREATIVE_DAILY_JOBS ?? 150);
    const room = dailyJobs > 0 ? dailyJobs - (await todayCount(this.sourceName, "queued")) : Infinity;
    if (room <= 0) {
      logger.info(`[${this.sourceName}] ${dailyJobs} detail checks already queued today: no search this run`);
      return [];
    }
    const pages = Number(process.env.ZILLOW_CREATIVE_PAGES ?? 2);
    // Each state + phrase search runs at most once per ZILLOW_CREATIVE_SEARCH_HOURS
    // (default 24), remembered in the database so restarts don't repeat it.
    const searchEveryMs = Number(process.env.ZILLOW_CREATIVE_SEARCH_HOURS ?? 24) * 3_600_000;
    let searchesSkipped = 0;
    const cacheTtlMs = Number(process.env.ZILLOW_CREATIVE_CACHE_HOURS ?? 24) * 3_600_000;
    logger.info(
      `[${this.sourceName}] Starting: ${TARGET_STATES.join(", ")} × ${ZILLOW_CREATIVE_KEYWORDS.length} phrase(s), up to ${pages} page(s) each`,
    );

    const byUrl = new Map<string, RawListing & { creativeSearch: string }>();
    for (const state of TARGET_STATES) {
      for (const phrase of ZILLOW_CREATIVE_KEYWORDS) {
        const searchKey = `${this.sourceName}:searched:${state}:${phrase}`;
        if (searchEveryMs > 0) {
          const last = await getLastBackfillStatus(searchKey).catch(() => null);
          if (last?.lastRunAt && Date.now() - last.lastRunAt.getTime() < searchEveryMs) {
            searchesSkipped++;
            continue;
          }
        }
        for (let page = 1; page <= pages; page++) {
          const html = await oxylabsFetch(zillowKeywordSearchUrl(state, phrase, page), {
            loggerScope: "zillow",
            cacheTtlMs,
          });
          const json = html ? extractNextData(html) : null;
          const searchJson = json?.props?.pageProps?.searchPageState;
          if (!searchJson) {
            logger.warn(`[${this.sourceName}] ${state} "${phrase}" page ${page}: no search results read`);
            break;
          }
          if (page === 1) await saveBackfillStatus(searchKey, 0).catch(() => {});
          const { listings } = parseZillowResults(searchJson, false);
          for (const l of listings) if (l.url && !byUrl.has(l.url)) byUrl.set(l.url, { ...l, creativeSearch: phrase });
          const totalPages = Number(searchJson?.cat1?.searchList?.totalPages) || 1;
          logger.info(`[${this.sourceName}] ${state} "${phrase}" page ${page}/${totalPages}: ${listings.length} home(s)`);
          if (page >= totalPages || listings.length === 0) break;
        }
      }
    }

    if (searchesSkipped) logger.info(`[${this.sourceName}] ${searchesSkipped} search(es) ran in the last ${searchEveryMs / 3_600_000}h — skipped`);
    const unseen = await filterUnseenIds(this.sourceName, [...byUrl.keys()]);
    // Newest first across every state and phrase
    const age = (l: RawListing) => Number(l.daysOnMarket ?? l.daysOnZillow ?? Infinity);
    const candidates = unseen
      .slice(0, this.options.maxListings ?? Infinity)
      .map((u) => byUrl.get(u)!)
      .sort((a, b) => age(a) - age(b));
    const queued: AduResearchListing[] = [];
    // Listings looked at this run (queued or ruled out); the rest stay unseen
    const fresh: RawListing[] = [];
    for (const raw of candidates) {
      if (queued.length >= room) break;
      fresh.push(raw);
      const preFilter = {
        ...raw,
        description: "",
        source: this.sourceName,
        totalBedrooms: raw.bedrooms,
        zip: zipMatch(raw.address)?.[0],
        daysOnMarket: raw.daysOnMarket ?? raw.daysOnZillow,
        creativeOnly: true,
      } as AduResearchListing;
      if (!passesLocationFilter(preFilter)) continue;
      const failure = creativeCriteriaFailure(preFilter, { requireKnown: false });
      if (failure) {
        logger.debug(`[${this.sourceName}] skipped (${failure}): ${preFilter.address}`);
        continue;
      }
      queued.push(preFilter);
    }
    if (queued.length) {
      // The worker's Zillow detail fetch reads the description and schools
      await descriptionQueue.addBulk(
        queued.map((preFilter) => ({
          name: "fetch-description",
          data: { source: "zillow-adu", url: preFilter.url, preFilter },
          opts: { priority: CREATIVE_JOB_PRIORITY },
        })),
      );
      countStat(this.sourceName, "queued", queued.length);
    }
    await markSeenIds(this.sourceName, fresh.map((l) => l.url));
    logger.info(
      `[${this.sourceName}] ✓ ${queued.length} queued for a detail check (${fresh.length} looked at, ${unseen.length} new of ${byUrl.size} found; room today ${room})`,
    );
    return queued;
  }
}
