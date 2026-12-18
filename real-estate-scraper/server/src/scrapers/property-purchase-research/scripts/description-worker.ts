import 'dotenv/config';
import { DelayedError, Job } from 'bullmq';
import { createDescriptionWorker } from '../../../utils/queue';
import { logger } from '../../../utils/logger';
import { logOxylabsUsage } from '../../shared/oxylabs';
import { AduResearchListing } from '../core/adu-research.parser';
import { aduRunState } from '../core/adu-run-state';
import {
  oxylabsFetch,
  extractNextData,
} from '../../zillow/zillow.scraper';
import { findAduKeyword, sameStreetAddress } from '../core/adu-keywords';
import { CRAIGSLIST_REAL_ESTATE_CATEGORIES, parseCraigslistDetailPage } from '../../craigslist/craigslist.parser';
import { ColdwellBankerAduScraper } from '../sources/coldwellbanker-adu.scraper';
import { extractLid } from '../../coldwellbanker/coldwellbanker.scraper';
import { unmarkSeenIds } from '../../../utils/backfill-store';

import { appendAduResult } from '../core/adu-csv-writer';
import { isDailyCapReachedCached, queueAduSheetWrite } from '../../../utils/google-sheets';
import { AduDedupeTracker } from '../core/adu-dedupe-tracker';
import { routeLead } from '../core/lead-router';
import { countStat } from '../../../utils/daily-stats';
import { formatAddressToSlug } from '../../zillow/zillow.address.enricher';

const tracker = new AduDedupeTracker();

// ── Per-source throttle ─────────────────────────────────────────────────────
// Some sources (e.g. Coldwell Banker) rate-limit aggressively. Each job for a
// throttled source reserves a start slot spaced SOURCE_MIN_DELAY_MS apart. A
// job whose slot is in the future is moved back to BullMQ's delayed set
// instead of sleeping, so it never occupies a worker slot while waiting and
// jobs for other sources keep flowing.
const SOURCE_MIN_DELAY_MS: Record<string, number> = {
  'coldwellbanker-adu': 5_000,  // 5s between CB fetch starts
  'craigslist-adu': 2_000,      // 2s between CL fetch starts
};
const nextSlotAt: Record<string, number> = {};
const SLOT_TOLERANCE_MS = 250;

/** Returns 0 when the job may run now, otherwise the timestamp to delay it to. */
function reserveSlot(job: Job, source: string): number {
  const minDelay = SOURCE_MIN_DELAY_MS[source];
  if (!minDelay) return 0; // no throttle for this source

  const now = Date.now();
  const reserved = job.data._slotAt;
  if (typeof reserved === 'number' && now >= reserved - SLOT_TOLERANCE_MS) {
    return 0; // this job's reserved slot has arrived
  }

  const slot = Math.max(now, nextSlotAt[source] ?? 0);
  nextSlotAt[source] = slot + minDelay;
  return slot - now <= SLOT_TOLERANCE_MS ? 0 : slot;
}

// Buffered: flushed to Sheets in batches and serialized, so concurrent jobs
// never race on the target row. Routing rules live in core/lead-router.ts.
async function handleMatch(listing: AduResearchListing) {
  await routeLead(listing, tracker, {
    main: (l) => {
      appendAduResult(l);
      queueAduSheetWrite(l);
    },
    strict: (l) => queueAduSheetWrite(l, 'strict'),
    creative: (l) => queueAduSheetWrite(l, 'creative'),
  }, '[worker]');
}

/**
 * Zillow detail fetcher
 */
/** What a Zillow property page tells us (empty when it isn't one). */
export interface ZillowDetail {
  description: string;
  units?: number;
  yearBuilt?: number;
  schoolRating?: string;
  status?: string;
  lotSqft?: number;
  hoaFee?: number;
  homeType?: string;
  agent: { agentName?: string; agentPhone?: string; agentEmail?: string };
  /** "street, city, ST zip" of the property the page is for */
  address?: string;
}

function parseZillowDetail(html: string): ZillowDetail {
  let description = '';
  let units: number | undefined;
  let yearBuilt: number | undefined;
  let schoolRating: string | undefined;
  let status: string | undefined;
  let lotSqft: number | undefined;
  let hoaFee: number | undefined;
  let homeType: string | undefined;
  let address: string | undefined;
  let agent: ZillowDetail['agent'] = {};
  const json = extractNextData(html);
  if (json) {
    const props = json?.props?.pageProps;
    description = props?.componentProps?.description ?? '';
    // Always read the property cache: it carries yearBuilt (needed for the
    // new-construction exclusion), status, lot size and schools even when
    // the description came from componentProps.
    const rawCache = props?.gdpClientCache ?? props?.componentProps?.gdpClientCache;
    if (rawCache) {
      try {
        const cache = typeof rawCache === 'string' ? JSON.parse(rawCache) : rawCache;
        for (const key of Object.keys(cache ?? {})) {
          const propData = cache[key]?.property;
          if (propData) {
            if (!description && propData.description) description = propData.description;
            const pa = propData.address;
            if (pa?.streetAddress) address = `${pa.streetAddress}, ${pa.city ?? ''}, ${pa.state ?? ''} ${pa.zipcode ?? ''}`.trim();
            // Zillow moved yearBuilt into resoFacts (seen 2026-12-18)
            const yb = propData.yearBuilt ?? propData.resoFacts?.yearBuilt;
            if (yb) yearBuilt = Number(yb);
            const ai = propData.attributionInfo;
            if (ai) {
              agent = {
                agentName: [ai.agentName, ai.brokerName && `(${String(ai.brokerName).trim()})`].filter(Boolean).join(" ") || undefined,
                agentPhone: ai.agentPhoneNumber || ai.brokerPhoneNumber || undefined,
                agentEmail: ai.agentEmail || undefined,
              };
            }
            if (propData.homeStatus) status = propData.homeStatus;
            if (propData.homeType) homeType = String(propData.homeType);
            // Monthly HOA: numeric field, else resoFacts text like "$45 monthly"
            const hoaRaw = propData.monthlyHoaFee ?? propData.resoFacts?.hoaFee ?? propData.resoFacts?.associationFee;
            if (hoaRaw != null) {
              const fee = typeof hoaRaw === 'number' ? hoaRaw : Number(String(hoaRaw).replace(/[^\d.]/g, ''));
              if (Number.isFinite(fee)) hoaFee = fee;
            }
            if (propData.lotAreaValue) {
              if (propData.lotAreaUnit === 'acres') lotSqft = Math.round(propData.lotAreaValue * 43560);
              else lotSqft = Math.round(propData.lotAreaValue);
            }
            if (Array.isArray(propData.schools) && propData.schools.length > 0) {
              const hs = propData.schools.find((s: any) => s.level === 'High');
              if (hs && hs.rating) schoolRating = `${hs.rating}/10`;
              else if (propData.schools[0].rating) schoolRating = `${propData.schools[0].rating}/10`;
            }
            break;
          }
        }
      } catch {}
    }
  }
  return { description, units, yearBuilt, schoolRating, status, lotSqft, hoaFee, homeType, agent, address };
}

async function processZillow(job: Job) {
  const { url, preFilter, sessionId } = job.data as { url: string; preFilter: AduResearchListing; sessionId: string };
  const sourceName = 'zillow-adu';
  
  logger.info(`[${sourceName}-worker] Fetching description: ${preFilter.address ?? url} (daysOnZillow=${preFilter.daysOnMarket ?? '?'})`);

  let description = '';
  let units: number | undefined;
  let yearBuilt: number | undefined;
  let schoolRating: string | undefined;
  let status: string | undefined;
  let lotSqft: number | undefined;
  let hoaFee: number | undefined;
  let homeType: string | undefined;
  let agent: { agentName?: string; agentPhone?: string; agentEmail?: string } = {};

  try {
    const FETCH_TIMEOUT_MS = Number(process.env.ADU_FETCH_TIMEOUT_MS ?? 180_000);
    // Simple promise race for timeout
    // A retried job gets a new session: the old one already failed
    let html: string | null = await Promise.race([
      oxylabsFetch(url, job.attemptsMade > 0 ? `zillow_${Date.now()}_${job.attemptsMade}` : sessionId),
      new Promise<null>((_, reject) => setTimeout(() => reject(new Error(`[hang] detail fetch ${url} did not finish`)), FETCH_TIMEOUT_MS))
    ]);

    // No page: let BullMQ retry (it backs off). Checking the listing without
    // its description would miss every keyword, and it is already marked seen,
    // so it would never come back. Only the last attempt goes on without it.
    if (!html && job.attemptsMade + 1 < (job.opts.attempts ?? 1)) {
      throw new Error(`no page for ${url}`);
    }

    if (html) {
      ({ description, units, yearBuilt, schoolRating, status, lotSqft, hoaFee, homeType, agent } = parseZillowDetail(html));
      html = null;
    }
  } catch (err) {
    logger.warn(`[${sourceName}-worker] ${url}: ${err instanceof Error ? err.message : err}`);
    throw err; // Let BullMQ handle retries
  }

  const enriched: AduResearchListing = {
    ...preFilter,
    description,
    units,
    yearBuilt: yearBuilt ?? preFilter.yearBuilt,
    schoolRating,
    status: status ?? preFilter.status,
    lotSqft: lotSqft ?? preFilter.lotSqft,
    hoaFee: hoaFee ?? preFilter.hoaFee,
    homeType: homeType ?? preFilter.homeType,
    ...agent,
  } as AduResearchListing;

  const haystack = [enriched.title, enriched.description, enriched.address].join(' ').toLowerCase();
  const matchedKeyword = findAduKeyword(haystack);

  enriched.matchedKeyword = matchedKeyword;
  if (matchedKeyword) {
    logger.info(`[${sourceName}-worker] ✓ MATCHED ADU KEYWORD: ${matchedKeyword}`);
  }
  // No keyword: handleMatch still checks it for the second spreadsheet
  await handleMatch(enriched);
}


// ── Redfin, read through Zillow ─────────────────────────────────────────────
// Redfin's own listing pages are blocked, so a Redfin listing comes with no
// description. For one the Redfin search marked (needsDescription), the worker
// opens the same home's Zillow page by address and reads the description,
// year built, school and agent there, so Tool 1's ADU keywords and List #5's
// phrases can be checked. The page must be for the same house number and
// street; otherwise the listing goes on with Redfin's data alone (Tool 2).

async function processRedfin(job: Job) {
  const listing = job.data.listing as AduResearchListing;
  if (!job.data.needsDescription || !listing.address) return handleMatch(listing);

  const url = `https://www.zillow.com/homes/${formatAddressToSlug(listing.address)}_rb/`;
  logger.info(`[redfin-adu-worker] Reading the Zillow page for ${listing.address}`);
  let detail: ZillowDetail | null = null;
  try {
    const FETCH_TIMEOUT_MS = Number(process.env.ADU_FETCH_TIMEOUT_MS ?? 180_000);
    const html = await Promise.race([
      oxylabsFetch(url, `redfin_zillow_${job.id}_${job.attemptsMade}`),
      new Promise<null>((_, reject) => setTimeout(() => reject(new Error(`[hang] Zillow page ${url} did not finish`)), FETCH_TIMEOUT_MS)),
    ]);
    if (!html) throw new Error(`no Zillow page for ${listing.address}`);
    detail = parseZillowDetail(html);
  } catch (err) {
    // Retry while attempts remain; the last attempt goes on with Redfin's data
    if (job.attemptsMade + 1 < (job.opts.attempts ?? 1)) throw err;
    logger.warn(`[redfin-adu-worker] ${listing.address}: ${err instanceof Error ? err.message : err}`);
  }

  const found = !!detail?.address && sameStreetAddress(listing.address, detail.address);
  countStat('redfin-adu', found ? 'zillow_found' : 'zillow_not_found');
  let enriched: AduResearchListing = listing;
  if (found && detail) {
    enriched = {
      ...listing,
      description: detail.description || listing.description,
      yearBuilt: listing.yearBuilt ?? detail.yearBuilt,
      schoolRating: listing.schoolRating ?? detail.schoolRating,
      lotSqft: listing.lotSqft ?? detail.lotSqft,
      hoaFee: listing.hoaFee ?? detail.hoaFee,
      homeType: listing.homeType ?? detail.homeType,
      agentName: (listing as any).agentName ?? detail.agent.agentName,
      agentPhone: (listing as any).agentPhone ?? detail.agent.agentPhone,
      agentEmail: (listing as any).agentEmail ?? detail.agent.agentEmail,
    } as AduResearchListing;
  } else {
    logger.info(`[redfin-adu-worker] No matching Zillow page for ${listing.address}: Redfin data only`);
  }
  const matchedKeyword = findAduKeyword([enriched.title, enriched.description, enriched.address].join(' ').toLowerCase());
  enriched.matchedKeyword = matchedKeyword;
  if (matchedKeyword) logger.info(`[redfin-adu-worker] ✓ MATCHED ADU KEYWORD: ${matchedKeyword}`);
  await handleMatch(enriched);
}

async function processCraigslist(job: Job) {
  const { url, preFilter } = job.data as { url: string; preFilter: AduResearchListing };
  const sourceName = 'craigslist-adu';
  
  logger.info(`[${sourceName}-worker] Fetching description: ${url}`);
  let description = "";
  let detail = {};

  try {
    const FETCH_TIMEOUT_MS = Number(process.env.ADU_FETCH_TIMEOUT_MS ?? 180_000);
    const detailHtml = await Promise.race([
      oxylabsFetch(url),
      new Promise<null>((_, reject) => setTimeout(() => reject(new Error(`[hang] detail fetch ${url} did not finish`)), FETCH_TIMEOUT_MS))
    ]);
    if (detailHtml) {
      detail = parseCraigslistDetailPage(detailHtml);
      description = (detail as any).description || "";
    }
  } catch (err) {
    logger.warn(`[${sourceName}-worker] ${url}: ${err instanceof Error ? err.message : err}`);
    // Let BullMQ retry the fetch; only on the final attempt fall through and
    // match on the search-page title alone.
    if (job.attemptsMade + 1 < (job.opts.attempts ?? 1)) throw err;
  }

  // Only real estate for sale: a post from any other section (items for sale,
  // "wanted", services) is never a lead, whatever its price.
  const category = (detail as any).category as string | undefined;
  if (category && !CRAIGSLIST_REAL_ESTATE_CATEGORIES.has(category)) {
    logger.info(`[${sourceName}-worker] Skipping non-real-estate post (category "${category}"): ${preFilter.title ?? url}`);
    return;
  }

  const enriched: AduResearchListing = {
    ...preFilter,
    ...detail,
    description,
  } as AduResearchListing;

  const haystack = [enriched.title, enriched.description, enriched.address].join(" ").toLowerCase();
  const matchedKeyword = findAduKeyword(haystack);

  enriched.matchedKeyword = matchedKeyword;
  if (matchedKeyword) {
    logger.info(`[${sourceName}-worker] ✓ MATCHED ADU KEYWORD: ${matchedKeyword}`);
  }
  // No keyword: handleMatch still checks it for the second spreadsheet
  await handleMatch(enriched);
}

async function processColdwellBanker(job: Job) {
  const { url, seenSource } = job.data as { url: string; seenSource?: string };
  const scraper = new ColdwellBankerAduScraper({ onMatch: handleMatch });
  let listing;
  try {
    listing = await scraper.fetchListingDetail(url);
  } catch (err) {
    // The listing was marked seen when it was queued. On the last attempt,
    // take it back off so the next run fetches it again instead of losing it.
    if (job.attemptsMade + 1 >= (job.opts.attempts ?? 1)) {
      const lid = extractLid(url);
      await unmarkSeenIds(seenSource ?? scraper.seenSource, [lid]).catch((e) =>
        logger.warn(`[coldwellbanker-adu-worker] Could not unmark ${lid}: ${e}`),
      );
      logger.warn(`[coldwellbanker-adu-worker] ${lid} failed on every attempt — will retry next run`);
    }
    throw err;
  }
  if (listing) {
    await (scraper as any).ingestAduListing(listing);
  }
}


async function processInvestorLift(job: Job) {
  const { listing } = job.data as { listing: AduResearchListing };
  const sourceName = 'investorlift-adu';

  // The listing already passed location + property filters in the scraper.
  // Apply keyword check and handleMatch directly — do NOT call enrichAfterFilter
  // because it would enqueue right back to this queue (infinite loop).
  const haystack = [listing.title, listing.description, listing.address]
    .join(' ')
    .toLowerCase();
  const matchedKeyword = findAduKeyword(haystack);

  listing.matchedKeyword = matchedKeyword;
  if (matchedKeyword) {
    logger.info(`[${sourceName}-worker] ✓ MATCHED ADU KEYWORD: ${matchedKeyword}`);
  }
  // No keyword: handleMatch still checks it for the second spreadsheet
  await handleMatch(listing);
}

// Create and export the worker
export const worker = createDescriptionWorker(async (job, token) => {
  const source = job.data.source;

  // Respect per-source rate limits without holding a worker slot
  const delayUntil = reserveSlot(job, source);
  if (delayUntil) {
    logger.debug(`[worker] Throttling ${source} job ${job.id} for ${delayUntil - Date.now()}ms`);
    await job.updateData({ ...job.data, _slotAt: delayUntil });
    await job.moveToDelayed(delayUntil, token);
    throw new DelayedError();
  }

  // A List #5-only job is no use once List #5 has today's rows: skip it
  // without a fetch, and forget it was seen so a later search can queue it again.
  const pre = job.data.preFilter;
  if (pre?.creativeOnly && (await isDailyCapReachedCached('creative')) === true) {
    logger.info(`[worker] List #5 is full for today: skipped job ${job.id} (${pre.address ?? job.data.url})`);
    if (pre.source && job.data.url) await unmarkSeenIds(pre.source, [job.data.url]).catch(() => undefined);
    countStat(pre.source, 'skipped_cap');
    return;
  }

  logger.info(`[worker] Processing job ${job.id} for source ${source}`);
  // Counted by the site the listing came from (zillow-creative jobs use the Zillow fetch)
  countStat(job.data.preFilter?.source ?? job.data.listing?.source ?? source, "checked");

  if (source === 'zillow-adu') {
    if (job.data.listing) {
      // Already matched on title/address during the search walk — no detail fetch.
      await handleMatch(job.data.listing);
    } else {
      await processZillow(job);
    }
  } else if (source === 'craigslist-adu') {
    await processCraigslist(job);
  } else if (source === 'coldwellbanker-adu') {
    await processColdwellBanker(job);
  } else if (source === 'investorlift-adu') {
    await processInvestorLift(job);
  } else if (source === 'redfin-adu') {
    await processRedfin(job);
  } else if (
    source === 'creative-listing-adu' ||
    source === 'crexi-adu' ||
    source === 'propwire-adu' ||
    source === 'offmarket-adu'
  ) {
    // These "fast" scrapers already did all the heavy lifting upfront.
    // They just enqueue the final listing here to be written to Google Sheets.
    await handleMatch(job.data.listing);
  } else {
    logger.warn(`[worker] Unknown source ${source}`);
  }
}, {
  concurrency: Number(process.env.ADU_DETAIL_CONCURRENCY ?? 5)
});

logger.info(`[worker] Description queue worker started successfully.`);

// The worker runs for days, so report Oxylabs usage every 30 minutes
setInterval(() => logOxylabsUsage('[worker] Oxylabs usage —'), 30 * 60 * 1000).unref();
