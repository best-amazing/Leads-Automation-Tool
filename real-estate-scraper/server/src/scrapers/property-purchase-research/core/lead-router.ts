// src/scrapers/property-purchase-research/core/lead-router.ts
// ─────────────────────────────────────────────────────────────────────────────
// Decides which spreadsheet(s) a matched lead goes to, and writes it there.
//
//   • Tool 1 (main): leads with an ADU keyword.
//   • Tool 2 (strict): leads meeting STRICT_CRITERIA, keyword or not.
//   • List #5 (creative): SFR/duplex, 4+ beds, 2+ baths, high school 3+, with
//     a creative financing keyword (core/creative-financing.ts). Checked on
//     its own: a lead can go to List #5 and Tool 1/Tool 2.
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
import { lookupRedfinEstimate } from "../../redfin/redfin.address.enricher";
import { displayAddress } from "./adu-csv-writer";
import { AduDedupeTracker } from "./adu-dedupe-tracker";
import { AduResearchListing } from "./adu-research.parser";
import { resolvePublicRecords } from "./public-records";
import { isWantedLead, qualifiesForStrictSheet } from "./strict-sheet";
import { creativeCriteriaFailure, creativeMatches } from "./creative-financing";

export interface LeadWriter {
  /** Writes a keyword lead to Tool 1 (and its CSV). */
  main(listing: AduResearchListing): Promise<void> | void;
  /** Writes a lead to Tool 2. */
  strict(listing: AduResearchListing): Promise<void> | void;
  /** Writes a lead to List #5 (On & Off Market Creative Leads). */
  creative?(listing: AduResearchListing): Promise<void> | void;
}

/** Reads the high school rating of a Redfin lead from its home page (cached). */
async function ensureRedfinSchool(listing: AduResearchListing, tag: string): Promise<void> {
  if (listing.schoolRating || (listing as any).schoolChecked) return;
  if (!/redfin\.com\//i.test(listing.url ?? "") || process.env.ADU_REDFIN_SCHOOLS === "false") return;
  (listing as any).schoolChecked = true;
  try {
    const hs = highSchoolOf(await fetchRedfinSchools(listing.url!));
    if (hs?.rating) listing.schoolRating = `${hs.rating}/10`;
  } catch (err) {
    logger.debug(`${tag} Redfin schools failed for ${listing.url}: ${err instanceof Error ? err.message : err}`);
  }
}

/** List #5. Returns true when the lead was written there. */
async function routeCreative(
  listing: AduResearchListing,
  tracker: AduDedupeTracker,
  writer: LeadWriter,
  tag: string,
): Promise<boolean> {
  if (!writer.creative || !isSheetTargetConfigured("creative")) return false;
  const matches = creativeMatches(listing);
  if (!matches.length) return false;
  if (!passesTargetStateGate(listing) || !validateLeadZip(listing)) return false;
  // The rating is looked up below, so it may still be missing here
  let failure = creativeCriteriaFailure(listing, { requireSchool: false });
  if (!failure) {
    await ensureRedfinSchool(listing, tag);
    // Zillow pages no longer carry schools: find the home on Redfin by address
    if (!listing.schoolRating && process.env.ADU_REDFIN_SCHOOLS !== "false") {
      try {
        const rf = await lookupRedfinEstimate(displayAddress(listing));
        const hs = rf.found && rf.url ? highSchoolOf(await fetchRedfinSchools(rf.url)) : undefined;
        if (hs?.rating) listing.schoolRating = `${hs.rating}/10`;
      } catch (err) {
        logger.debug(`${tag} Redfin school lookup failed for ${listing.address}: ${err instanceof Error ? err.message : err}`);
      }
    }
    failure = creativeCriteriaFailure(listing);
  }
  if (failure) {
    logger.info(`${tag} List #5: not added (${failure}), keyword "${matches[0].keyword}": ${listing.address || listing.url}`);
    return false;
  }
  if (!(await tracker.track(listing, "creative"))) return false;
  logger.info(`${tag} List #5 match (${matches.map((m) => m.keyword).join(", ")}): ${listing.address || listing.url}`);
  // Deed transfer date for List #5's "Deed Transfer Date" column
  if (!listing.deedTransferDate) await resolvePublicRecords(listing, tag);
  await writer.creative(listing);
  return true;
}

/** Returns true when the lead was written to at least one sheet. */
export async function routeLead(
  listing: AduResearchListing,
  tracker: AduDedupeTracker,
  writer: LeadWriter,
  tag: string,
): Promise<boolean> {
  const creative = await routeCreative(listing, tracker, writer, tag);
  // A listing let through only for List #5 (see couldBeCreative in the
  // filters) failed Tool 1/Tool 2's own property rules.
  if ((listing as any).creativeOnly) return creative;
  return (await routeTools(listing, tracker, writer, tag)) || creative;
}

/** Tool 1 and Tool 2. Returns true when the lead was written to at least one. */
async function routeTools(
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
  if (!listing.schoolRating && /redfin\.com\//i.test(listing.url ?? "")) {
    await ensureRedfinSchool(listing, tag);
    const school = schoolRatingFailure(listing);
    if (school) {
      logger.info(`${tag} Excluding (${school}): ${listing.address || listing.url}`);
      return false;
    }
  }

  logger.info(`${tag} Match: ${listing.address || listing.url}`);

  // Deed date + year built from public records, then the final
  // new-construction check with the most complete year available.
  // (skipped when routeCreative already looked it up for List #5)
  if (!listing.deedTransferDate) await resolvePublicRecords(listing, tag);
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
