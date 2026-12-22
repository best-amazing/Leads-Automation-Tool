// npm run test:creative — List #5 keyword matching, property rules and sheet row.
import assert from "node:assert/strict";
import {
  bedsBathsFromText,
  creativeCriteriaFailure,
  creativeMarketStatus,
  creativePropertyType,
  creativeTerms,
  couldBeCreative,
  findCreativeKeywords,
} from "../core/creative-financing";
import { buildCreativeSheetRow, CREATIVE_SHEET_HEADERS } from "../../../utils/google-sheets";
import { zipMatch } from "../core/adu-keywords";
process.env.DAILY_STATS = "off"; // never count test runs into the real daily table

const kw = (text: string) => findCreativeKeywords(text).map((m) => m.keyword);

// ── Keywords ────────────────────────────────────────────────────────────────
const cases: Array<[string, string[]]> = [
  ["Owner financing available with 10% down.", ["owner financing", "down payment"]],
  ["SELLER FINANCING! Call today.", ["seller financing"]],
  ["Owner will carry the note.", ["owner will carry"]],
  ["OWC available", ["owner will carry"]],
  ["Seller carry back considered", ["seller carry back"]],
  ["Flexible terms for the right buyer", ["flexible terms"]],
  ["Terms available", ["terms available"]],
  ["Creative financing welcome", ["creative financing"]],
  ["Land contract or contract for deed", ["land contract", "contract for deed"]],
  ["Lease option, lease-purchase or rent to own", ["lease option", "lease purchase", "rent to own"]],
  ["No bank needed", ["no bank needed"]],
  ["Seller-held mortgage", ["seller held mortgage"]],
  ["VA assumable loan at 2.75% rate", ["VA assumable", "low rate"]],
  ["The loan is assumable.", ["assumable"]],
  ["Buyer can assume the existing loan", ["loan assumption"]],
  ["Keep the low rate! Take over payments of $1,100/mo", ["keep the rate", "take over payments"]],
  ["Subject-to deal, sub2 ok", ["subject to"]],
  ["Seller is behind on payments, little to no equity", ["little to no equity", "behind on payments"]],
  ["Motivated seller!", ["motivated seller"]],
  // Not offers, or not creative at all
  ["No owner financing. Cash or conventional only.", []],
  ["Seller financing not available", []],
  ["No rent to own, no land contract", []],
  ["Sale is subject to inspection and appraisal", []],
  ["Sold as-is, subject to the existing tenancy.", []],
  ["Buy it subject to the existing mortgage", ["subject to"]],
  ["Eligible for down payment assistance programs", []],
  ["Bring your down payment and your lender", []],
  // 1304 W 73rd St (12/18): a bank loan, not seller terms
  ["Purchase with low down payment FHA or VA financing, live in one unit, and rent the other.", []],
  ["Beautiful 4 bed 2 bath home with a big yard", []],
  // Seen on Zillow 12/18: a list of things NOT accepted
  ["Cash or conventional. No wholesalers, contract assignments, or owner financing.", []],
  ["No HOA, owner financing available.", ["owner financing"]],
  ["No wholesalers. Owner financing possible.", ["owner financing"]],
];
for (const [text, expected] of cases) {
  assert.deepEqual(kw(text), expected, `keywords in "${text}"`);
}

const snip = findCreativeKeywords("Great house. Huge yard and garage. Owner financing available to qualified buyers. Call now.")[0];
assert.equal(snip.snippet, "…Owner financing available to qualified buyers.…");

// ── Beds / baths from text ──────────────────────────────────────────────────
assert.deepEqual(bedsBathsFromText("4 bed 2 bath"), { beds: 4, baths: 2 });
assert.deepEqual(bedsBathsFromText("5bd/2.5ba"), { beds: 5, baths: 2.5 });
assert.deepEqual(bedsBathsFromText("four bedrooms and two full baths"), { beds: 4, baths: 2 });

// ── Property rules ──────────────────────────────────────────────────────────
const base = { url: "u", source: "zillow-adu", address: "1 Main St, Columbus, OH, 43201", zip: "43201", bedrooms: 4, bathrooms: 2, schoolRating: "5/10" };
const fail = (l: object, opts?: object) => creativeCriteriaFailure(l as any, opts as any);
assert.equal(fail(base), null, "4/2 SFR passes");
assert.equal(fail({ ...base, yearBuilt: 1890, price: 900_000 }), null, "any year, any price");
assert.equal(fail({ ...base, bedrooms: 3 }), "beds < 4 (3)");
assert.equal(fail({ ...base, bathrooms: 1.5 }), "baths < 2 (1.5)");
assert.equal(fail({ ...base, bedrooms: undefined }), "beds unknown");
assert.equal(fail({ ...base, bedrooms: undefined }, { requireKnown: false }), null, "unknown passes before the description");
assert.equal(fail({ ...base, bedrooms: undefined, description: "4 bed 2 bath" }), null, "beds from the text");
assert.equal(fail({ ...base, units: 3 }), "3 units");
assert.equal(fail({ ...base, title: "Triplex for sale" }), "3+ units");
assert.equal(fail({ ...base, homeType: "CONDO" }), "property type (CONDO)");
assert.equal(fail({ ...base, schoolRating: "2/10" }), "high school rating < 3 (2/10)");
assert.equal(fail({ ...base, schoolRating: "3/10" }), null);
assert.equal(fail({ ...base, schoolRating: undefined }), null, "unknown rating is still added");
assert.equal(fail({ ...base, schoolRating: undefined }, { requireSchool: true }), "high school rating unknown");
assert.equal(fail({ ...base, schoolRating: undefined }, { requireKnown: false }), null, "before the description");
assert.equal(fail({ ...base, description: "Owner may carry on this 5-door single-parcel portfolio" }), "3+ units");
assert.equal(fail({ ...base, description: "Stainless 2-door fridge and a 3 door garage" }), null);
assert.equal(fail({ ...base, description: "Great house with a 4 door refrigerator" }), null);
assert.equal(fail({ ...base, units: 2, bedrooms: 2, totalBedrooms: 4 }), null, "duplex counts both units' beds");

assert.equal(creativePropertyType({ ...base, title: "Duplex" } as any), "Duplex (2 units)");
assert.equal(creativePropertyType({ ...base, address: "798-800 Derrer Rd, Columbus, OH 43204" } as any), "Duplex (2 units)");
assert.equal(creativePropertyType({ ...base, address: "1811 E Rich St #1/2, Columbus, OH 43205" } as any), "Duplex (2 units)");
assert.equal(creativePropertyType(base as any), "Single Family");

assert.equal(couldBeCreative({ ...base, description: "" } as any), true, "no description yet");
assert.equal(couldBeCreative({ ...base, description: "Nice home" } as any), false, "description without a keyword");
assert.equal(couldBeCreative({ ...base, description: "Rent to own!" } as any), true);

assert.equal(creativeMarketStatus({ source: "zillow-adu" } as any), "On-Market (MLS/Portal)");
assert.equal(creativeMarketStatus({ source: "craigslist-adu" } as any), "Off-Market");

assert.equal(
  creativeTerms({ description: "Assumable 3.25% rate, balance of $142,000, payments of $1,050/mo, $15k down" } as any),
  "Rate 3.25%; Loan balance $142,000; Monthly payment $1,050; Down $15k",
);

// ── Sheet row ───────────────────────────────────────────────────────────────
const row = buildCreativeSheetRow({
  ...base,
  source: "craigslist-adu",
  url: "https://columbus.craigslist.org/reo/d/x/1.html",
  price: 189_000,
  yearBuilt: 1925,
  schoolRating: "5/10",
  deedTransferDate: "2019-06-03",
  description: "4 bed 2 bath. Owner financing with $10,000 down. Call John 614-555-0101.",
} as any);
assert.equal(row.length, CREATIVE_SHEET_HEADERS.length);
const col = (h: string) => row[CREATIVE_SHEET_HEADERS.indexOf(h)];
assert.equal(col("Market Status"), "Off-Market");
assert.equal(col("Source"), "Craigslist");
assert.equal(col("Address"), "1 Main St");
assert.equal(col("City"), "Columbus");
assert.equal(col("State"), "OH");
assert.equal(col("Zip"), "43201");
assert.equal(col("Asking Price"), "$189,000");
assert.equal(col("Matched Keyword(s)"), "owner financing, down payment");
assert.equal(col("Terms Details"), "Down $10,000");
assert.equal(col("Phone Number"), "614-555-0101");
assert.equal(col("Link"), "https://columbus.craigslist.org/reo/d/x/1.html");
assert.equal(col("Deed Transfer Date"), "2019-06-03");

// Rent is not a payment; a stated payment is
assert.equal(creativeTerms({ description: "Tenant pays $670/mo. Owner financing." } as any), "");
assert.equal(creativeTerms({ description: "Owner financing, monthly payment of $900" } as any), "Monthly payment $900");

// ZIP: the 5 digits after the state, not a 5-digit house number
assert.deepEqual(zipMatch("15610 Holmes Ave, Cleveland, OH 44110"), ["44110"]);
assert.deepEqual(zipMatch("10210 Pierpont Ave, Cleveland, OH, 44108"), ["44108"]);
assert.deepEqual(zipMatch("12 Main St 43201"), ["43201"]);
assert.equal(zipMatch("12 Main St"), null);

// 3564 W 67th St (12/18)
assert.equal(
  creativeTerms({ description: "Option 2: pay $17,000 down and take over payments on the existing loan of about $134,000 at 7.75%." } as any),
  "Rate 7.75%; Loan balance $134,000; Down $17,000",
);
assert.deepEqual(kw("Option 2: pay $17,000 down and take over payments on the existing loan"), ["take over payments", "down payment"]);

console.log("creative-financing tests passed");
