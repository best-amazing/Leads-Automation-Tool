// scripts/deals/deal-rules.test.ts — run with `npm run test:deals`
import assert from "node:assert/strict";
import { pickArv } from "../../src/utils/arv";
import {
  CHECKED_COLUMNS,
  DealRow,
  parseDelimited,
  parseMoney,
  readDealRows,
  writeDealCsv,
} from "./deal-columns";
import {
  dealMath,
  isMultiFamily,
  marketOf,
  qualifyDeal,
  rankDeals,
  zillowStatusCheck,
} from "./deal-rules";
import {
  buildDealSheetRow,
  col,
  CONTACT_NEEDED,
  contactStatus,
  dateCell,
  DEAL_SHEET_HEADERS,
  fullDealAddress,
  pctCell,
  summarizeDay,
  todayEastern,
} from "./deal-sheet";
process.env.DAILY_STATS = "off"; // never count test runs into the real daily table

// A deal that meets every rule
const good: DealRow = {
  Source: "InvestorLift",
  Address: "1811 E Rich St, Columbus, OH 43205",
  City: "Columbus",
  State: "OH",
  Zip: "43205",
  "Property Type": "Duplex",
  Units: "2",
  Beds: "4",
  Baths: "2",
  "Asking Price": "$150,000",
  "Zillow Status": "OTHER",
  "Zillow HS Rating": "4/10",
  "Zillow Est": "$260,000",
  "Redfin Est": "$250,000",
  Link: "https://investorlift.com/marketplace/deal/123",
};
const with_ = (patch: DealRow): DealRow => ({ ...good, ...patch });

// ── ARV rule (shared with src/runner.ts) ────────────────────────────────────
assert.deepEqual(pickArv({ zillow: 200, redfin: 300 }), { value: 200, site: "zillow" }, "Zillow first");
assert.deepEqual(pickArv({ redfin: 300, propwire: 100 }), { value: 300, site: "redfin" }, "then Redfin");
assert.deepEqual(pickArv({ realtor: 0, propwire: 100 }), { value: 0, site: "realtor" }, "0 counts, as in runner.ts");
assert.equal(pickArv({}), undefined, "no estimates");

// ── Qualification ───────────────────────────────────────────────────────────
assert.equal(qualifyDeal(good).status, "qualified", qualifyDeal(good).failures.join("; "));
// One estimate is enough, from any site: no Zestimate but a Redfin estimate still qualifies.
assert.equal(qualifyDeal(with_({ "Zillow Est": "" })).status, "qualified", "Redfin estimate only");
assert.equal(qualifyDeal(with_({ "Redfin Est": "" })).status, "qualified", "Zillow estimate only");

const rejected: Array<[string, DealRow]> = [
  ["asking at $300,000", with_({ "Asking Price": "300000" })],
  ["single-family", with_({ "Property Type": "Single Family", Units: "" })],
  ["1 unit", with_({ Units: "1" })],
  ["2 beds", with_({ Beds: "2" })],
  ["HS rating 2", with_({ "Zillow HS Rating": "2/10" })],
  ["for sale on Zillow", with_({ "Zillow Status": "FOR_SALE" })],
  ["sold on Zillow", with_({ "Zillow Status": "Sold" })],
  ["pending on Zillow", with_({ "Zillow Status": "PENDING" })],
  ["for rent on Zillow", with_({ "Zillow Status": "FOR_RENT" })],
  ["no estimates", with_({ "Zillow Est": "", "Redfin Est": "" })],
  ["outside markets (Tennessee)", with_({ State: "TN", Zip: "37201", City: "Nashville", Address: "1 Main St, Nashville, TN 37201" })],
  ["Wisconsin outside 53xxx", with_({ State: "WI", Zip: "54301", City: "Green Bay", Address: "1 Main St, Green Bay, WI 54301" })],
  ["auction source", with_({ Source: "Hubzu auction" })],
  ["MLS listing site as source", with_({ Source: "Zillow" })],
  ["bank-owned source", with_({ Source: "Bank-owned list" })],
];
for (const [label, row] of rejected) {
  assert.equal(qualifyDeal(row).status, "rejected", `should reject: ${label}`);
}

const needsReview: Array<[string, DealRow]> = [
  ["no HS rating", with_({ "Zillow HS Rating": "" })],
  ["no Zillow status", with_({ "Zillow Status": "" })],
  ["unrecognised Zillow status", with_({ "Zillow Status": "SOMETHING_NEW" })],
  ["no beds", with_({ Beds: "" })],
  ["no type or units", with_({ "Property Type": "", Units: "" })],
  ["no asking price", with_({ "Asking Price": "call for price" })],
];
for (const [label, row] of needsReview) {
  const check = qualifyDeal(row);
  assert.equal(check.status, "needs-review", `should need review: ${label} → ${check.status} ${check.failures}`);
}

// ── Zillow status ───────────────────────────────────────────────────────────
assert.equal(zillowStatusCheck("OTHER"), "pass");
assert.equal(zillowStatusCheck("Off market"), "pass");
assert.equal(zillowStatusCheck("OFF_MARKET"), "pass");
assert.equal(zillowStatusCheck("RECENTLY_SOLD"), "fail");
assert.equal(zillowStatusCheck("Pre-foreclosure"), "fail");
assert.equal(zillowStatusCheck("FOR_SALE (auction)"), "fail");
assert.equal(zillowStatusCheck(""), "unknown");

// ── Property type ───────────────────────────────────────────────────────────
assert.equal(isMultiFamily("MULTI_FAMILY", ""), true);
assert.equal(isMultiFamily("Triplex", ""), true);
assert.equal(isMultiFamily("4-plex", ""), true);
assert.equal(isMultiFamily("SINGLE_FAMILY", ""), false);
assert.equal(isMultiFamily("Single Family", "2"), true, "unit count wins over a wrong type");
assert.equal(isMultiFamily("", ""), undefined);

// ── Markets and priority groups ─────────────────────────────────────────────
assert.equal(marketOf(good)?.group, 1, "Columbus");
assert.equal(marketOf(with_({ City: "Westerville", Zip: "43081", Address: "1 Main St, Westerville, OH 43081" }))?.group, 2, "rest of Ohio (shares 43xxx)");
assert.equal(marketOf(with_({ City: "Dayton", Zip: "45402", Address: "1 Main St, Dayton, OH 45402" }))?.group, 2, "rest of Ohio 45xxx");
assert.equal(marketOf(with_({ City: "Milwaukee", State: "WI", Zip: "53206", Address: "1 Main St, Milwaukee, WI 53206" }))?.group, 3, "Milwaukee");
assert.equal(marketOf(with_({ City: "Kalamazoo", State: "MI", Zip: "49001", Address: "1 Main St, Kalamazoo, MI 49001" }))?.name, "Kalamazoo, MI");
assert.equal(
  marketOf({ Address: "798-800 Derrer Rd, Columbus, OH 43204" })?.name,
  "Columbus, OH",
  "state, ZIP and city read from the address when the columns are empty",
);

// ── Maths ───────────────────────────────────────────────────────────────────
const m = dealMath(good); // asking 150k + 50k repairs = 200k; ARV = Zillow 260k
assert.equal(m.repairs, 50_000);
assert.equal(m.arv, 260_000);
assert.equal(m.arvSite, "zillow");
assert.equal(m.allIn, 200_000);
assert.equal(m.equity, 60_000);
assert.ok(Math.abs((m.allInPct ?? 0) - 200 / 260) < 1e-9);
assert.equal(m.flagged, true, "77% is at or below 86%");
// 86% exactly is flagged; just above is not
assert.equal(dealMath(with_({ "Asking Price": "122000", "Zillow Est": "200000" })).flagged, true, "86.0%");
assert.equal(dealMath(with_({ "Asking Price": "123000", "Zillow Est": "200000" })).flagged, false, "86.5%");
assert.equal(dealMath(with_({ "Zillow Est": "", "Redfin Est": "" })).equity, undefined, "no ARV, no equity");

// ── Ranking ─────────────────────────────────────────────────────────────────
const ohioBig = with_({ City: "Dayton", Zip: "45402", Address: "9 A St, Dayton, OH 45402", "Zillow Est": "400000" });
const columbusSmall = with_({ "Zillow Est": "210000" });
const columbusBig = with_({ "Zillow Est": "300000" });
const milwaukee = with_({ City: "Milwaukee", State: "WI", Zip: "53206", Address: "1 Main St, Milwaukee, WI 53206", "Zillow Est": "900000" });
assert.deepEqual(
  rankDeals([milwaukee, ohioBig, columbusSmall, columbusBig]),
  [milwaukee, ohioBig, columbusBig, columbusSmall],
  "highest equity first, whatever the market",
);

// ── CSV / TSV ───────────────────────────────────────────────────────────────
assert.deepEqual(parseDelimited('a,b\n"1,5","say ""hi"""\n'), [["a", "b"], ["1,5", 'say "hi"']]);
assert.deepEqual(parseDelimited("a\tb\r\n1\t2\r\n"), [["a", "b"], ["1", "2"]], "TSV with CRLF");
assert.deepEqual(parseDelimited('a,b\n"line one\nline two",x\n'), [["a", "b"], ["line one\nline two", "x"]], "line break inside quotes");
const roundTrip = readDealRows(writeDealCsv([good]));
assert.deepEqual(roundTrip[0], Object.fromEntries(CHECKED_COLUMNS.filter((c) => good[c] !== undefined).map((c) => [c, good[c]])), "write then read");
assert.deepEqual(readDealRows("Address,Unknown Column\n1 Main St,x\n"), [{ Address: "1 Main St" }], "unknown columns ignored");
assert.equal(parseMoney("185k"), 185_000);
assert.equal(parseMoney("$1.2m"), 1_200_000);
assert.equal(parseMoney("TBD"), undefined);

// ── Sheet rows (deal-sheet.ts) ──────────────────────────────────────────────
{
  const row = buildDealSheetRow(good, "2026-12-15");
  const at = (h: Parameters<typeof col>[0]) => row[col(h)];
  assert.equal(row.length, DEAL_SHEET_HEADERS.length);
  assert.equal(at("Priority"), 1, "Columbus is group 1");
  assert.equal(at("Market"), "Columbus, OH");
  assert.equal(at("Est. Repairs"), 50_000, "repairs are always $50,000");
  assert.equal(at("ARV"), 260_000);
  assert.equal(at("ARV From"), "Zillow");
  assert.equal(at("Equity"), 60_000, "260k - (150k + 50k)");
  assert.equal(at("All-In/ARV %"), "76.9%");
  assert.equal(at("≤ 86%"), "YES");
  assert.equal(at("Zillow HS Rating"), 4);
  assert.equal(at("Contact"), CONTACT_NEEDED, "no phone or email");
  assert.equal(contactStatus(with_({ "Seller Phone": "(614) 555-0101" })), "", "phone is enough");
  assert.equal(contactStatus(with_({ "Seller Email": "a@b.com" })), "", "email is enough");
  assert.equal(contactStatus(with_({ "Seller Phone": "call" })), CONTACT_NEEDED, "not a phone number");
  assert.equal(
    fullDealAddress({ Address: "798-800 Derrer Rd", City: "Columbus", State: "OH", Zip: "43204" }),
    "798-800 Derrer Rd, Columbus, OH 43204",
  );

  // The daily summary reads the cells however Sheets returns them
  assert.equal(dateCell(46371), "2026-12-15", "date serial");
  assert.equal(dateCell("12/15/2026"), "2026-12-15");
  assert.equal(pctCell(0.824), "82.4%");
  const stored = [...row];
  stored[col("Date Added")] = 46371;
  stored[col("All-In/ARV %")] = 0.769;
  const notFlagged = buildDealSheetRow(with_({ "Asking Price": "190000" }), "2026-12-15");
  const yesterday = buildDealSheetRow(good, "2026-12-14");
  const day = summarizeDay([stored, notFlagged, yesterday], "2026-12-15");
  assert.equal(day.qualifiedToday, 2);
  assert.equal(day.target, 30);
  assert.deepEqual(day.flagged.map((f) => f.allInPct), ["76.9%"]);
  assert.equal(todayEastern(new Date("2026-12-16T03:00:00Z")), "2026-12-15", "10pm Eastern is still the 15th");
}

console.log("deal rules checks passed");
