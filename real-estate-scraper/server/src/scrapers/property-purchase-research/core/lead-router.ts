// src/scrapers/property-purchase-research/core/lead-router.ts
// ─────────────────────────────────────────────────────────────────────────────
// Decides which spreadsheet(s) a matched lead goes to, and writes it there.
//
//   • Tool 1 (main): leads with an ADU keyword.
//   • Tool 2 (strict): leads meeting STRICT_CRITERIA, keyword or not.
//
// A keyword lead already on Tool 1 is still checked for Tool 2. Shared by the
// description worker and the Coldwell Banker second-sheet re-check, so both
// route leads the same way.
// ─────────────────────────────────────────────────────────────────────────────
import { logger } from "../../../utils/logger";
import { isSheetTargetConfigured } from "../../../utils/google-sheets";
import {
  passesNewConstructionGate,
  passesTargetStateGate,
  schoolRatingFailure,
  strictCriteriaFailure,
  validateLeadZip,
} from "../filters/adu-research.scraper";
import { fetchRedfinSchools, highSchoolOf } from "../../redfin/redfin.schools";
import { AduDedupeTracker } from "./adu-dedupe-tracker";
import { AduResearchListing } from "./adu-research.parser";
import { resolvePublicRecords } from "./public-records";
import { isWantedLead, qualifiesForStrictSheet } from "./strict-sheet";

export interface LeadWriter {
  /** Writes a keyword lead to Tool 1 (and its CSV). */
  main(listing: AduResearchListing): Promise<void> | void;
  /** Writes a lead to Tool 2. */
  strict(listing: AduResearchListing): Promise<void> | void;
}

/** Returns true when the lead was written to at least one sheet. */
export async function routeLead(
  listing: AduResearchListing,
  tracker: AduDedupeTracker,
  writer: LeadWriter,
  tag: string,
): Promise<boolean> {
  if (!isWantedLead(listing)) return false;
  if (!passesTargetStateGate(listing)) return false;

  if (!validateLeadZip(listing)) {
    logger.warn(
      `${tag} Ignoring lead outside allowed ZIPs for its state: ${listing.address || listing.url} | zip=${String(listing.zip ?? "(missing)")}`,
    );
    return false;
  }

  if (!passesNewConstructionGate(listing)) return false;

  // Keyword leads dedupe against the main sheet. A keyword lead that is
  // already there can still be new for the second sheet, so it isn't dropped
  // until that has been checked too.
  const keywordLead = !!listing.matchedKeyword;
  const newForMain = keywordLead && (await tracker.track(listing, "main"));
  let strictTracked = false;
  if (!newForMain) {
    const couldBeStrict =
      isSheetTargetConfigured("strict") && strictCriteriaFailure(listing) === null;
    if (!couldBeStrict || !(await tracker.track(listing, "strict"))) {
      logger.debug(`${tag} Skipping duplicate: ${listing.address || listing.url}`);
      return false;
    }
    strictTracked = true;
  }

  // Redfin leads carry no school rating: read it from the Redfin home page
  // (one cached request, only for leads that got this far), then apply the
  // high-school rule that every lead gets.
  if (!listing.schoolRating && /redfin\.com\//i.test(listing.url ?? "") && process.env.ADU_REDFIN_SCHOOLS !== "false") {
    try {
      const hs = highSchoolOf(await fetchRedfinSchools(listing.url!));
      if (hs?.rating) listing.schoolRating = `${hs.rating}/10`;
    } catch (err) {
      logger.debug(`${tag} Redfin schools failed for ${listing.url}: ${err instanceof Error ? err.message : err}`);
    }
    const school = schoolRatingFailure(listing);
    if (school) {
      logger.info(`${tag} Excluding (${school}): ${listing.address || listing.url}`);
      return false;
    }
  }

  logger.info(`${tag} Match: ${listing.address || listing.url}`);

  // Deed date + year built from public records, then the final
  // new-construction check with the most complete year available.
  await resolvePublicRecords(listing, tag);
  if (!passesNewConstructionGate(listing)) return false;

  let written = false;
  if (newForMain) {
    await writer.main(listing);
    written = true;
  }
  // Second spreadsheet: tighter criteria, no keyword needed (core/strict-sheet.ts)
  if (
    qualifiesForStrictSheet(listing) &&
    (strictTracked || (await tracker.track(listing, "strict")))
  ) {
    await writer.strict(listing);
    written = true;
  }
  return written;
}
