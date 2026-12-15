# Deal Sourcing Automation: Task Sheet

This is the checklist for [deal-sourcing-implementation-plan.md](deal-sourcing-implementation-plan.md).

- **Status:** ☐ to do · ◐ in progress · ☑ done · ⛔ blocked
- **Effort:** S = up to half a day · M = about 1 day · L = 2–3 days

## Decisions

See the plan for the full wording of each answer.

| ID | Decision | Answer | Owner | Status |
|---|---|---|---|---|
| D1 | Where deals are recorded | Team JED spreadsheet. Needs the link and tab name, and the sheet shared with `adu-tool@amazing-properties-447020.iam.gserviceaccount.com` as Editor | Team | ◐ |
| D2 | How ARV is worked out | Existing pipeline rule (`src/runner.ts`): first available of Zillow → Redfin → Realtor.com → Propwire. Equity and the 86% flag follow the instructions | — | ☑ |
| D3 | What "Sold" on Zillow excludes | Zillow's displayed status, taken literally. "Off market" passes | — | ☑ |
| D4 | How WhatsApp deals are exported | Daily `.txt` chat export. Needs a sample | Team | ◐ |
| D5 | Driving-for-dollars snapshot format and criteria | None yet. Blocks Phase 5 | Team | ⛔ |
| D6 | Estimated repairs | Constant $50,000 on every deal | — | ☑ |

## Phase 0: Foundations

| ID | Task | Depends on | Effort | Done when | Status |
|---|---|---|---|---|---|
| T0.1 | Connect to the Team JED spreadsheet, then create or confirm the deals tab with its headers | D1 | S | The importer can read the tab's headers | ☐ |
| T0.2 | `scripts/deals/deal-rules.ts`: criteria, priority groups, equity, All-In/ARV, the ≤ 86% flag | D2, D3, D6 | M | Unit tests pass for qualifying and failing rows, the ranking order and the ARV rule | ☐ |
| T0.2b | Move the ARV estimate order out of `scoreListings` into a shared helper that both the pipeline and the deals importer use | — | S | `runner.ts` behaves the same, and the deal rules use the helper | ☐ |
| T0.3 | Shared candidates/checked CSV column definitions and reader/writer | — | S | One module is used by every deals script | ☐ |
| T0.4 | Extend `update-console-skiplists.ts` to cover the deals tab and deal scripts | T0.1 | S | The deal scripts get a skiplist generated from the tab | ☐ |

## Phase 1: Zillow deal checker

| ID | Task | Depends on | Effort | Done when | Status |
|---|---|---|---|---|---|
| T1.1 | `scripts/console/deals/deals-zillow-checker.js`: takes the pasted candidates CSV and looks each one up on Zillow | T0.3 | M | Runs on zillow.com and outputs one row per input | ☐ |
| T1.2 | Address variations: the range as written, each end of the range, `#1/#2`, `Unit 1`, `Apt 1` | T1.1 | S | `798-800 Derrer Rd` and `1811 E Rich St #1/2` resolve, and the matched address is recorded | ☐ |
| T1.3 | Status check (Zillow's displayed status must be "Off market"), high school rating, Zestimate, type, units, beds, baths | T1.1, D3 | M | Each row is marked pass or fail with a reason | ☐ |
| T1.4 | List of rows that need a manual lookup | T1.2 | S | Rows that resolve under no variation are listed separately, not dropped | ☐ |

## Phase 2: Estimate checkers

| ID | Task | Depends on | Effort | Done when | Status |
|---|---|---|---|---|---|
| T2.1 | Confirm the Realtor.com GraphQL fix in `address-lookup.js` works (the open HTTP 400 issue) | — | S | You run it on 3 addresses and get estimates back | ☐ |
| T2.2 | Find the Propwire estimate field with `propwire-request-capture.js` | — | S | The field name and request are documented | ☐ |
| T2.3 | `deals-estimates.js`: detects which site it's on and fills the Redfin, Realtor.com or Propwire estimate column | T2.1, T2.2, T1.2 | M | A checked CSV has 2 or more estimates for the test rows | ☐ |

## Phase 3: Importer and ranking

| ID | Task | Depends on | Effort | Done when | Status |
|---|---|---|---|---|---|
| T3.1 | `scripts/deals/import-deals-csv.ts` with `--dry-run`, plus `npm run deals:import` | T0.2, T0.4 | M | A dry run reports new, rejected (with reasons) and already-in-sheet rows | ☐ |
| T3.2 | Append to the sheet, then re-sort the tab by priority group and equity | T3.1 | S | The tab order matches the ranking rules | ☐ |
| T3.3 | Daily summary: qualified today against the target of 30, plus the list of deals at ≤ 86% | T3.1 | S | Printed after every import | ☐ |
| T3.4 | Mark rows "contact needed" when the seller's phone and email are missing | T3.1 | S | Such rows are imported with the flag | ☐ |

## Phase 4: Sources

| ID | Task | Depends on | Effort | Done when | Status |
|---|---|---|---|---|---|
| T4.1 | `scripts/deals/parse-whatsapp.ts`: reads the chat export and writes candidates CSV | T0.3, D4 | M | A real export gives correct addresses, prices and phone numbers for 10 sample posts | ☐ |
| T4.2 | `scripts/deals/parse-post.ts`: turns pasted Facebook, email or text posts into a candidates row (same parser as T4.1) | T4.1 | S | 5 sample Facebook posts parse correctly | ☐ |
| T4.3 | `deals-craigslist.js`: the 4 search terms, multi-unit only, under $300k, in market order | T0.3 | M | One run over Columbus and Milwaukee produces candidates | ☐ |
| T4.4 | `deals-investorlift.js`: logged in, multi-family under $300k, with contact details | T0.3 | M | Candidates include the seller's name and phone | ☐ |
| T4.5 | Find the OfferMarket listing API with a request capture, then write its script | T0.3 | M | Candidates CSV from one run | ☐ |
| T4.6 | Same for New Western | T0.3 | M | Candidates CSV from one run | ☐ |
| T4.7 | Same for BiggerPockets (Pocket Listings and Classifieds) | T0.3 | M | Candidates CSV from one run | ☐ |
| T4.8 | Same for Wadzoo | T0.3 | M | Candidates CSV from one run | ☐ |
| T4.9 | Deal Depot and Louisville Wholesale Houses page readers | T0.3 | S | Candidates CSV for Louisville | ☐ |
| T4.10 | Check whether a Creativelisting script is possible | — | S | A decision on whether to build it or keep it manual | ☐ |

## Phase 5: Driving for dollars (blocked by D5)

| ID | Task | Depends on | Effort | Done when | Status |
|---|---|---|---|---|---|
| T5.1 | `scripts/d4d/geocode-seeds.ts`: Census batch geocoder for the WI and OH seed list | — | S | All 20 seeds (12 WI, 8 OH) have coordinates, with failures listed | ☐ |
| T5.2 | Confirm a bulk parcel download for each county: Milwaukee MPROP, Franklin, Montgomery, Cuyahoga, Richland | — | S | A source URL and field list for each county | ☐ |
| T5.3 | `scripts/d4d/fetch-parcels.ts`: parcels within 3 miles of each seed, grouped by street | T5.1, T5.2 | L | Street and address lists for each seed | ☐ |
| T5.4 | `scripts/d4d/build-list.ts`: snapshot criteria, driving order, Street View links, export in the snapshot format | T5.3, D5 | M | The output matches the snapshot format, starting with Milwaukee | ⛔ |
| T5.5 | Check the volume and agree the radius or filters with the team | T5.4 | S | The list is small enough to drive | ☐ |

## Ongoing: Tool 1 and $200k maintenance

| ID | Task | Status |
|---|---|---|
| M1 | Import pasted Tool 1 and $200k results as they arrive (`npm run console:import`) | Ongoing |
| M2 | Check the coverage line from the full-inventory Coldwell Banker run (chunks, failures, states at the 80 cap) | ☐ |
| M3 | Decide on the held "private quarters" rows (2734 Mingo Ct and 2342 Pinebark Dr, Indianapolis) | ☐ |
| M4 | Decide whether to keep the Louisville "second home" row (3605 Alameter Dr) | ☐ |
| M5 | Rerun `node scripts/backfill-deeds-direct.js tool1` after the ATTOM quota resets | ☐ |
| M6 | Optional: loosen the $200k lot rule from 0.5 to 0.25 acre | ☐ |

## Suggested build order

D1 (sheet link) → T0.1–T0.4 + T0.2b → T1.1–T1.4 → T2.1–T2.3 → T3.1–T3.4 → T4.1–T4.2 (first deals reach the sheet end to end) → T4.3–T4.10 → Phase 5 when D5 is answered.
