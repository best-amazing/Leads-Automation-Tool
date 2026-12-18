// src/scrapers/property-purchase-research/core/creative-financing.ts
// ─────────────────────────────────────────────────────────────────────────────
// List #5: On & Off Market Creative Leads.
//
// Every lead must be:
//   • a single-family home or a 2-unit building (duplex), never 3+ units
//   • 4+ bedrooms and 2+ bathrooms (both known: from the listing or its text)
//   • any year built, any price, on-market or off-market
//   • a high school rated 3 or higher (a known rating below 3 is skipped)
//   • a match for 1+ approved creative financing keyword in the remarks,
//     description or deal post
//
// The same listings that Tool 1/Tool 2 read are checked here, so List #5 costs
// no extra requests. core/lead-router.ts writes the matches to the "creative"
// sheet target (utils/google-sheets.ts).
// ─────────────────────────────────────────────────────────────────────────────
import { AduResearchListing } from "./adu-research.parser";
const MIN_HIGH_SCHOOL_RATING = 3; // same rule as Tool 1/Tool 2 (filters/adu-research.scraper.ts)

/** Approved keywords, as [label written to the sheet, pattern]. Most specific first. */
export const CREATIVE_KEYWORDS: Array<[string, RegExp]> = [
  ["owner financing", /\bowner[- ]?financ(?:e|ed|ing)\b|\bowner (?:will|can|may|to) finance\b/i],
  ["seller financing", /\bseller[- ]?financ(?:e|ed|ing)\b|\bseller (?:will|can|may|to) finance\b/i],
  ["seller carry back", /\b(?:seller|owner) carry[- ]?backs?\b|\bcarry[- ]?back (?:note|financing|loan|mortgage)\b/i],
  ["owner will carry", /\bowner (?:will |may |can |to )?carry\b|\bOWC\b/i],
  ["seller will carry", /\bseller (?:will |may |can |to )?carry\b/i],
  ["owner terms", /\bowner terms\b/i],
  ["terms available", /\bterms (?:are )?available\b/i],
  ["flexible terms", /\bflexible terms\b/i],
  ["creative financing", /\bcreative (?:financing|finance|terms)\b/i],
  ["land contract", /\bland contracts?\b/i],
  ["contract for deed", /\bcontract for deed\b/i],
  ["installment sale", /\binstall?ment (?:sale|contract|land contract)\b/i],
  ["lease option", /\blease[- ]options?\b|\blease with (?:an )?option\b/i],
  ["lease purchase", /\blease[- ]purchase\b/i],
  ["rent to own", /\brent[- ]to[- ]own\b/i],
  ["no bank needed", /\bno banks? (?:needed|required|qualifying|financing|approval)\b|\bno bank qualifying\b/i],
  ["seller held mortgage", /\b(?:seller|owner)[- ]held (?:mortgage|note|financing|loan)\b/i],
  ["purchase money mortgage", /\bpurchase[- ]money mortgage\b/i],
  ["FHA assumable", /\bFHA[- ]assumable\b|\bassumable FHA\b/i],
  ["VA assumable", /\bVA[- ]assumable\b|\bassumable VA\b/i],
  ["USDA assumable", /\bUSDA[- ]assumable\b|\bassumable USDA\b/i],
  ["assumable loan", /\bassumable (?:loan|mortgage|financing|rate|note)\b/i],
  ["loan assumption", /\bloan assumption\b|\bassume (?:the |a |an |my |our |their |this )?(?:existing |current |low[- ]rate |va |fha )?(?:loan|mortgage|note)\b/i],
  ["assumable", /\bassumable\b/i],
  ["low rate transfer", /\blow[- ]rate transfer\b/i],
  ["low interest rate", /\blow[- ]interest[- ]rate\b/i],
  ["low rate", /\b[2-3](?:\.\d{1,3})?\s?% (?:interest )?(?:rate|mortgage|loan|fixed)\b/i],
  ["keep the rate", /\bkeep (?:the|their|my|this|that) (?:low )?(?:interest )?rate\b/i],
  ["take over loan", /\btake over (?:the |their |my |existing )?(?:loan|mortgage)\b/i],
  ["take over payments", /\btake over (?:the |their |my )?(?:monthly )?payments\b/i],
  ["existing financing", /\bexisting (?:financing|loan|mortgage) (?:in place|to (?:be )?(?:assume|take over|stay))\b|\bexisting financing\b/i],
  ["subject to", /\bsub[- ]?to\b|\bsub ?2\b|\bsubject[- ]to (?:deal|(?:the )?(?:existing|current|underlying) (?:loans?|mortgages?|financing|notes?|liens?|debt))\b|\bsubject-to\b/i],
  ["little to no equity", /\blittle (?:to|or) no equity\b/i],
  ["behind on payments", /\bbehind on (?:the |their |his |her )?(?:payments|mortgage|loan)\b/i],
  ["motivated seller", /\bmotivated (?:seller|owner)s?\b/i],
];

// "down payment" counts only next to seller carry, assumption, terms or payment wording
const DOWN_PAYMENT_RE = /\bdown[- ]?payment\b(?! assistance)|(?:\$\s?\d[\d,]*(?:\.\d+)?\s?[kK]?|\b\d{1,2}(?:\.\d)?\s?%)\s*down\b/gi;
// Seller carry, assumption, terms or a payment structure. Not "financing" or
// "rate" alone: "low down payment FHA or VA financing" is a bank loan.
const DOWN_PAYMENT_CONTEXT_RE =
  /\b(?:seller|owner|carry|assum|terms|take over|existing (?:loan|mortgage)|loan balance|balance of|monthly payments?|payments? of)/i;

// A match right after "no", "not", "without" … ("no owner financing", "not
// offering a lease option") or right before "not available" is not an offer.
const NEGATION_BEFORE_RE =
  /\b(?:no|not|never|without|cannot|can't|cant|won't|wont|isn't|is not|doesn't|does not|don't|do not|unable to|non)\b[^.!?;,]{0,18}$/i;
const NEGATION_AFTER_RE =
  /^[^.!?;]{0,12}\b(?:not (?:available|offered|accepted|considered|an option|possible)|n\/a|unavailable)\b/i;

// A list that opens with "No": "No wholesalers, contract assignments, or
// owner financing." Unless the clause also says the terms ARE offered
// ("No HOA, owner financing available").
const CLAUSE_NEGATION_RE = /^\s*(?:no|not|never|without|nor|we do not|we don't|does not|doesn't|will not|won't|cannot|can't)\b/i;
const CLAUSE_LIST_RE = /,|\bor\b|\bnor\b|\//i;
const CLAUSE_AFFIRM_RE = /\b(?:available|offered|offering|possible|considered|consider|welcome|accepted|accepting|ok|okay|open to|will|can)\b/i;

function offered(text: string, index: number, length: number): boolean {
  const before = text.slice(Math.max(0, index - 30), index);
  const after = text.slice(index + length, index + length + 30);
  if (NEGATION_BEFORE_RE.test(before) || NEGATION_AFTER_RE.test(after)) return false;
  const start = Math.max(...[".", "!", "?", ";", "\n"].map((c) => text.lastIndexOf(c, index - 1))) + 1;
  const endRel = text.slice(index + length).search(/[.!?;\n]/);
  const lead = text.slice(start, index);
  const rest = text.slice(index + length, endRel < 0 ? undefined : index + length + endRel);
  if (CLAUSE_NEGATION_RE.test(lead) && CLAUSE_LIST_RE.test(lead) && !CLAUSE_AFFIRM_RE.test(lead + " " + rest)) return false;
  return true;
}

export interface CreativeMatch {
  keyword: string;
  /** Text around the match, quoted in the sheet. */
  snippet: string;
}

/** The text a lead is searched in: title, remarks, description and deal post. */
export function creativeHaystack(l: Partial<AduResearchListing>): string {
  return [l.title, l.description, (l as any).remarks, (l as any).dealPost]
    .filter(Boolean)
    .join(" \n ")
    .replace(/\s+/g, " ");
}

function snippetAt(text: string, index: number, length: number): string {
  let start = Math.max(0, index - 110);
  let end = Math.min(text.length, index + length + 110);
  const sentenceStart = text.slice(start, index).search(/[.!?]\s+[^.!?]*$/);
  if (sentenceStart >= 0) start += sentenceStart + 2;
  const sentenceEnd = text.slice(index + length, end).search(/[.!?](\s|$)/);
  if (sentenceEnd >= 0) end = index + length + sentenceEnd + 1;
  return `${start > 0 ? "…" : ""}${text.slice(start, end).trim()}${end < text.length ? "…" : ""}`;
}

/** Every approved keyword in the text (first occurrence each), negations skipped. */
export function findCreativeKeywords(text: string): CreativeMatch[] {
  const found: CreativeMatch[] = [];
  if (!text) return found;
  // Words already claimed by a more specific keyword (the list is ordered
  // most specific first), so "seller carry back" isn't also "seller will carry"
  const spans: Array<[number, number]> = [];
  const overlaps = (s: number, e: number) => spans.some(([a, b]) => s < b && e > a);
  for (const [keyword, re] of CREATIVE_KEYWORDS) {
    const g = new RegExp(re.source, "gi");
    for (let m = g.exec(text); m; m = g.exec(text)) {
      const end = m.index + m[0].length;
      if (overlaps(m.index, end) || !offered(text, m.index, m[0].length)) continue;
      spans.push([m.index, end]);
      found.push({ keyword, snippet: snippetAt(text, m.index, m[0].length) });
      break;
    }
  }
  for (let m = DOWN_PAYMENT_RE.exec(text); m; m = DOWN_PAYMENT_RE.exec(text)) {
    const around = text.slice(Math.max(0, m.index - 120), m.index + m[0].length + 120).replace(m[0], "");
    if (DOWN_PAYMENT_CONTEXT_RE.test(around) && offered(text, m.index, m[0].length)) {
      found.push({ keyword: "down payment", snippet: snippetAt(text, m.index, m[0].length) });
      break;
    }
  }
  DOWN_PAYMENT_RE.lastIndex = 0;
  return found;
}

/** Matches for a lead, cached on it as creativeKeywords. */
export function creativeMatches(l: AduResearchListing): CreativeMatch[] {
  const matches = findCreativeKeywords(creativeHaystack(l));
  (l as any).creativeKeywords = matches;
  return matches;
}

// ── Beds / baths / units ────────────────────────────────────────────────────

const WORD_NUM: Record<string, number> = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 };
const num = (s: string) => WORD_NUM[s.toLowerCase()] ?? parseFloat(s);

/** Beds/baths stated in the text ("4 bed 2 bath", "4bd/2ba", "four bedrooms"). */
export function bedsBathsFromText(text: string): { beds?: number; baths?: number } {
  const n = "(\\d{1,2}(?:\\.\\d)?|two|three|four|five|six|seven|eight)";
  const beds = text.match(new RegExp(`\\b${n}\\s*-?\\s*(?:bed(?:room)?s?|bd|br)\\b`, "i"));
  const baths = text.match(new RegExp(`\\b${n}\\s*-?\\s*(?:full\\s+)?(?:bath(?:room)?s?|ba)\\b`, "i"));
  return { beds: beds ? num(beds[1]) : undefined, baths: baths ? num(baths[1]) : undefined };
}

const known = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v > 0;

/** Bedrooms for the 4+ rule: whole building for a duplex, else the listing's count. */
export function creativeBeds(l: AduResearchListing): number | undefined {
  if (known(l.totalBedrooms) && (!known(l.bedrooms) || l.totalBedrooms > l.bedrooms)) return l.totalBedrooms;
  if (known(l.bedrooms)) return l.bedrooms;
  return bedsBathsFromText(creativeHaystack(l)).beds;
}

export function creativeBaths(l: AduResearchListing): number | undefined {
  if (known(l.bathrooms)) return l.bathrooms;
  return bedsBathsFromText(creativeHaystack(l)).baths;
}

const MULTI_3PLUS_RE =
  /\b(?:tri-?plex|four-?plex|quad-?plex|quadruplex|fiveplex|[3-9]\s*-?\s*(?:units?|unit building|family|plex)|three[- ]unit|four[- ]unit|apartment (?:building|complex))\b/i;
const EXCLUDED_TYPE_RE =
  /\b(?:condo(?:minium)?|townho(?:use|me)|co-?op|manufactured|mobile(?: home)?|vacant land|bare land|land only|lot only|commercial|office|retail|industrial|timeshare)\b/i;
const EXCLUDED_TYPE_LABEL_RE = /^(?:condo|condominium|townhouse|townhome|co-?op|manufactured|mobile|lot|land|vacant land|farm|timeshare|commercial)/i;
const DUPLEX_RE = /\b(?:duplex|two[- ]unit|2[- ]unit|two[- ]family|2[- ]family|up\/down|side[- ]by[- ]side)\b|\b\d+\s*-\s*\d+\s+[A-Z]|#\s?1\s?\/\s?2\b/i;

/** "Single Family" or "Duplex (2 units)" for the sheet. */
export function creativePropertyType(l: AduResearchListing): string {
  const type = String(l.homeType ?? (l as any).propertyType ?? "");
  const text = `${l.title ?? ""} ${type} ${l.address ?? ""}`;
  if ((known(l.units) && l.units === 2) || DUPLEX_RE.test(text)) return "Duplex (2 units)";
  return "Single Family";
}

export interface CreativeCheckOptions {
  /**
   * false before the description is fetched: unknown beds/baths still pass, so
   * the listing gets its detail fetch. true (the default) for the final check.
   */
  requireKnown?: boolean;
  /**
   * A high school rating must be known (and 3+). Off by default: a lead whose
   * rating can't be found is still added (a known rating under 3 always fails).
   */
  requireSchool?: boolean;
}

/** "5-door", "12 doors", "five-door": a rental package of 3+ units. */
const DOORS_3PLUS_RE = /\b(?:[3-9]|\d{2,}|three|four|five|six|seven|eight|nine|ten)[- ]?doors?\b(?! ?(?:fridge|refrigerator|garage|closet))/i;

/** First reason a lead fails List #5's property rules, or null. */
export function creativeCriteriaFailure(
  l: AduResearchListing,
  { requireKnown = true, requireSchool = false }: CreativeCheckOptions = {},
): string | null {
  if (known(l.units) && l.units > 2) return `${l.units} units`;
  const typeLabel = String(l.homeType ?? (l as any).propertyType ?? "");
  if (EXCLUDED_TYPE_LABEL_RE.test(typeLabel)) return `property type (${typeLabel})`;
  const headline = `${l.title ?? ""} ${typeLabel}`;
  if (MULTI_3PLUS_RE.test(headline)) return "3+ units";
  if (EXCLUDED_TYPE_RE.test(headline)) return "property type";
  if (/\b(?:tri-?plex|four-?plex|quad-?plex)\b/i.test(l.description ?? "")) return "3+ units";
  if (DOORS_3PLUS_RE.test(`${headline} ${l.description ?? ""}`)) return "3+ units";

  const beds = creativeBeds(l);
  const baths = creativeBaths(l);
  if (beds === undefined ? requireKnown : beds < 4) return beds === undefined ? "beds unknown" : `beds < 4 (${beds})`;
  if (baths === undefined ? requireKnown : baths < 2) return baths === undefined ? "baths unknown" : `baths < 2 (${baths})`;

  const rating = parseFloat(String(l.schoolRating ?? ""));
  if (Number.isFinite(rating) && rating > 0 && rating < MIN_HIGH_SCHOOL_RATING)
    return `high school rating < ${MIN_HIGH_SCHOOL_RATING} (${l.schoolRating})`;
  if (requireSchool && !(Number.isFinite(rating) && rating > 0)) return "high school rating unknown";
  return null;
}

/** Could this listing still make List #5 once its description is read? */
export function couldBeCreative(l: AduResearchListing): boolean {
  if (creativeCriteriaFailure(l, { requireKnown: false })) return false;
  // Description already read: it must carry a keyword
  return l.description ? creativeMatches(l).length > 0 : true;
}

// ── Sheet fields ────────────────────────────────────────────────────────────

const ON_MARKET_SOURCES = /zillow|redfin|realtor|coldwell|crexi|propwire|mls/i;

/** "On-Market (MLS/Portal)" or "Off-Market". */
export function creativeMarketStatus(l: AduResearchListing): string {
  const explicit = String((l as any).marketStatus ?? "");
  if (explicit) return explicit;
  return ON_MARKET_SOURCES.test(String(l.source ?? "")) ? "On-Market (MLS/Portal)" : "Off-Market";
}

const SOURCE_NAMES: Array<[RegExp, string]> = [
  [/zillow/i, "Zillow"],
  [/redfin/i, "Redfin"],
  [/realtor/i, "Realtor.com"],
  [/coldwell/i, "Coldwell Banker"],
  [/crexi/i, "Crexi"],
  [/propwire/i, "Propwire"],
  [/craigslist/i, "Craigslist"],
  [/investorlift/i, "InvestorLift"],
  [/creative-?listing/i, "Creativelisting"],
  [/offmarket/i, "Offmarket"],
];

export function creativeSourceName(l: AduResearchListing): string {
  const s = String(l.source ?? "");
  return SOURCE_NAMES.find(([re]) => re.test(s))?.[1] ?? s;
}

/** Interest rate, loan balance, monthly payment and down payment stated in the text. */
export function creativeTerms(l: AduResearchListing): string {
  const text = creativeHaystack(l);
  const parts: string[] = [];
  const rate =
    text.match(/\b(\d{1,2}(?:\.\d{1,3})?\s?%)\s*(?:interest|rate|fixed|apr|mortgage|loan)/i) ??
    text.match(/\b(?:loan|mortgage|note|balance)\b[^.%]{0,60}\bat (\d{1,2}(?:\.\d{1,3})?\s?%)/i);
  if (rate) parts.push(`Rate ${rate[1].replace(/\s+/g, "")}`);
  const money = "\\$\\s?\\d{1,3}(?:,\\d{3})*(?:\\d+)?(?:\\.\\d+)?\\s?[kK]?\\b";
  const bal = text.match(new RegExp(`(?:balance|owed|owes|payoff|loan amount|mortgage of|(?:loan|mortgage) of)[^$.]{0,25}(${money})`, "i"));
  if (bal) parts.push(`Loan balance ${bal[1].replace(/\s+/g, "")}`);
  // Only an amount called a payment: "$650/mo" alone is usually the rent
  const pay =
    text.match(new RegExp(`(?:monthly payments?|payments? (?:of|are|is|would be|around|about)|piti|mortgage payment)[^$.]{0,20}(${money})`, "i")) ??
    text.match(new RegExp(`(${money})\\s*(?:\\/\\s?mo(?:nth)?\\b|per month|a month|monthly)\\s*(?:payments?|piti|mortgage)`, "i"));
  if (pay) parts.push(`Monthly payment ${pay[1].replace(/\s+/g, "")}`);
  const down =
    text.match(new RegExp(`(${money}|\\d{1,2}\\s?%)\\s*down\\b`, "i")) ??
    text.match(new RegExp(`down payment[^$%.]{0,20}(${money}|\\d{1,2}\\s?%)`, "i"));
  if (down) parts.push(`Down ${down[1].replace(/\s+/g, "")}`);
  return parts.join("; ");
}
