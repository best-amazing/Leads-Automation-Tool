// scripts/deals/paste.test.ts — checks for the pasted-email parser (npm run test:deals-paste)
import assert from "node:assert/strict";
import { parsePasted } from "./paste";
process.env.DAILY_STATS = "off"; // never count test runs into the real daily table

const email = `
Subject: NEW DEALS this week - Louisville

Hey investors, 3 new ones for you:

1) 1706 Wilson Ave, Louisville, KY 40210
Duplex - 2/1 each side, both units rented ($1,450 rents total)
Asking: $139,900  ARV: $210k  Est repairs $25k

2) 4512 Southern Pkwy Louisville KY 40214 — single family 3/1, $89,000

3) 2210-2212 Garland Ave, Louisville, KY 40211
Triplex, 6 beds total, 3 baths. Price $185K. ARV $260,000

4) 3301 Main St, Dayton, TX 77535 duplex $120,000

Call or text Mike (502) 555-0147 or deals@example-wholesaler.com
`;

const { rows, skipped } = parsePasted(email, { source: "Louisville Wholesale Houses" });
const by = (s: string) => rows.find((r) => r.Address === s);

assert.equal(rows.length, 2, `rows: ${rows.map((r) => r.Address).join(" | ")}; skipped: ${JSON.stringify(skipped)}`);
const wilson = by("1706 Wilson Ave")!;
assert.ok(wilson, "Wilson Ave found");
assert.equal(wilson.City, "Louisville");
assert.equal(wilson.State, "KY");
assert.equal(wilson.Zip, "40210");
assert.equal(wilson["Asking Price"], "139900");
assert.equal(wilson["Seller ARV"], "210000");
assert.equal(wilson.Units, "2");
assert.equal(wilson.Beds, "4");
assert.equal(wilson["Seller Phone"], "(502) 555-0147");
assert.equal(wilson["Seller Email"], "deals@example-wholesaler.com");
assert.match(wilson.Notes!, /repairs \$25,000/);

const garland = by("2210-2212 Garland Ave")!;
assert.ok(garland, "Garland Ave found");
assert.equal(garland["Asking Price"], "185000");
assert.equal(garland.Units, "3");
assert.equal(garland.Beds, "6");
assert.equal(garland["Seller ARV"], "260000");

const why = Object.fromEntries(skipped.map(([a, w]) => [a.split(",")[0], w]));
assert.equal(why["4512 Southern Pkwy"], "not multi-unit");
assert.equal(why["3301 Main St"], "outside the target markets");

// No city/state in the text: --city/--state fill them in
const bare = parsePasted("Fourplex at 812 Oak St. 2 bed each, asking $240k.", { source: "Flip Indy", city: "Indianapolis", state: "IN" });
assert.equal(bare.rows.length, 1, JSON.stringify(bare.skipped));
assert.equal(bare.rows[0].City, "Indianapolis");
assert.equal(bare.rows[0].State, "IN");
assert.equal(bare.rows[0].Units, "4");
assert.equal(bare.rows[0].Beds, "8");
assert.equal(bare.rows[0]["Asking Price"], "240000");

// No state anywhere: skipped with a hint
const none = parsePasted("Duplex at 99 Elm St, $100,000", { source: "x" });
assert.equal(none.rows.length, 0);
assert.match(none.skipped[0][1], /no state/);

console.log("pasted-email parser checks passed");
