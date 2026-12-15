# Deal Sourcing Automation: Implementation Plan

This plan follows the Deal Sourcing Instructions (Dec 14, 2026 version, which replaces the 12-15-2026 draft). It uses browser-console scripts and server scripts only, with no paid scraping service. The task-by-task checklist is in [deal-sourcing-task-sheet.md](deal-sourcing-task-sheet.md).

## Goal

Record at least **30 qualified off-market deals per working day** with as little manual work as possible. Work the four ongoing tasks in this priority order:

1. **Off-market deals.** New work, and most of this plan.
2. **Keyword properties (Tool 1).** Already built. Maintenance only.
3. **$200k deals (Tab 2).** Already built. Maintenance only.
4. **Driving for dollars.** New. Built last.

## How the pieces fit

```
STAGE 1 · FIND  (approved deal sources only)
┌────────────────────────────────────────────────────────────────┐
│ Console scripts (your browser)   Parsers (server)              │
│   • Craigslist                     • WhatsApp chat export      │
│   • InvestorLift (logged in)       • Pasted posts: Facebook,   │
│   • OfferMarket · New Western        emails, texts             │
│   • BiggerPockets · Wadzoo                                     │
│   • Deal Depot · Louisville WH                                 │
└────────────────────────────────────────────────────────────────┘
          │  deals-candidates.csv
          ▼
STAGE 2 · CHECK  (estimate sites only, never a deal source)
┌────────────────────────────────────────────────────────────────┐
│ 2a  Zillow checker  (gatekeeper, runs on zillow.com)           │
│     • tries address forms: 798-800 → 798 → 800 → #1 / #2       │
│     • off market?  HS rating ≥ 3?  duplex+ with 3+ beds?       │
│     • records Zestimate, type, units, beds, baths              │
└────────────────────────────────────────────────────────────────┘
          │ pass                                │ fail / no match
          ▼                                     ▼
┌────────────────────────────────────────┐      rejected (with reason)
│ 2b  Estimate checker  (pass rows only) │      needs manual lookup
│     Redfin · Realtor.com · Propwire    │
└────────────────────────────────────────┘
          │  deals-checked.csv  (≥ 2 estimates)
          ▼
STAGE 3 · RECORD
┌────────────────────────────────────────────────────────────────┐
│ npm run deals:import   (--dry-run first)                       │
│   1. validate against deal-rules.ts                            │
│   2. dedupe against the sheet                                  │
│   3. ARV, equity, All-In/ARV, flag ≤ 86%                       │
│   4. append, then rank: priority group → equity                │
│   5. print today's count vs 30 + the ≤ 86% deals               │
└────────────────────────────────────────────────────────────────┘
          │                                     │
          ▼                                     ▼
   Team JED deals tab                    skiplists regenerated
                                         (source scripts skip known deals)
```

All stages pass data along as CSV files with one shared column set, which keeps the scripts independent of each other:

`Source, Address, City, State, Zip, Seller Name, Seller Phone, Seller Email, Property Type, Units, Beds, Baths, Asking Price, Agreed Price, Est. Repairs, Seller ARV, Link, Notes`

Stage 2 adds these columns: `Zillow Status, Zillow HS Rating, Zillow Est, Redfin Est, Realtor Est, Propwire Est, Matched Address`.

## Decisions

Most of these were settled by the Deal Sourcing Instructions (Dec 14, 2026 version).

| # | Decision | Answer | Status |
|---|---|---|---|
| D1 | Where deals are recorded | The **Team JED spreadsheet**. Still needed: its link, the tab name, and sharing it with the service account `adu-tool@amazing-properties-447020.iam.gserviceaccount.com` as Editor. Columns follow "What to record for every deal" | Waiting for the link |
| D2 | How ARV is worked out | The instructions don't define it, so use the existing pipeline rule in `src/runner.ts` (`scoreListings`): the **first available estimate** in the order Zillow → Redfin → Realtor.com → Propwire. All 4 estimates are still recorded. The equity and All-In/ARV formulas come from the instructions (repairs included, flag at ≤ 86%), not the pipeline's 70%/85% scores | Settled |
| D3 | What "Sold" on Zillow excludes | Take Zillow's **displayed status** literally. Skip it if the status reads Sold (or any other listed status). A property Zillow shows as "Off market" passes, even if it has a past sale in its history | Settled |
| D4 | Where WhatsApp deals come from | A chat export (`.txt`) from the deals group, run daily | Waiting for a sample export |
| D5 | Driving-for-dollars snapshot format and criteria | Needs the image from Discord or WhatsApp. **Blocks Phase 5** | Waiting |
| D6 | Estimated repairs | A **constant $50,000** on every deal, whatever the post or wholesaler says. It goes in the Est. Repairs column and into the equity and All-In/ARV maths | Settled |

## Qualification rules (shared module)

All the rules live in one module, `server/scripts/deals/deal-rules.ts`. The importer uses it directly, and the console scripts carry a copy of it, the same way the skiplists are copied today.

- Asking price **< $300,000**.
- **Duplex or larger**, with 2+ units and 3+ beds in total. Single-family homes, condos and townhouses are rejected.
- **Zillow high school rating ≥ 3.**
- **Off market on Zillow.** Rejected if Zillow's displayed status is For Sale, Active, Pending, Contingent, Foreclosure, Auction, For Rent or Sold (D3).
- **At least 2 estimates** from Zillow, Redfin, Propwire and Realtor.com.
- **The source is approved.** Bank-owned, foreclosure, city-owned, land-bank and auction sources are rejected, and so are MLS retail listing sites.
- **The market is allowed:**
  - Phase 1 markets: Columbus, OH (43xxx) first, then the rest of Ohio (43xxx–45xxx), then Milwaukee, WI (53xxx).
  - Phase 2 markets: Indianapolis 46xxx, Louisville 40xxx, Pittsburgh 15xxx, Detroit 48xxx, Kalamazoo 49xxx, Waterloo 50xxx.
  - Columbus is identified by its city name, because its 43xxx ZIP codes are shared with the rest of central Ohio.

**Ranking.** Each deal is sorted first by priority group:

1. Multi-family in Columbus, OH
2. Multi-family elsewhere in Ohio
3. Multi-family in Milwaukee, WI
4. Phase 2 markets

Within a group, deals are sorted by **equity = ARV − (asking + repairs)**, highest first. Every deal with **All-In/ARV ≤ 86%** is flagged, where All-In/ARV = (asking + repairs) ÷ ARV. ARV follows D2 and repairs follow D6.

**Existing code to reuse**
- **ARV:** the estimate order in `scoreListings` ([src/runner.ts](../src/runner.ts)). Move that order into a small shared helper, so the main pipeline and the deals importer can't drift apart.
- **Address matching on the estimate sites:** [address-normalizer.ts](../src/services/enrichment/address-normalizer.ts) and the estimate matcher in `src/services/enrichment/`.
- **InvestorLift seller values:** `arvEstimate` and `arvPercentage`, which [adu-research.parser.ts](../src/scrapers/property-purchase-research/core/adu-research.parser.ts) already reads but nothing uses. They fill "Seller ARV". Repairs are always $50,000 (D6).

## Phases

### Phase 0: Foundations
- Connect to the Team JED spreadsheet and create or confirm the deals tab (D1).
- Add `deal-rules.ts`, the shared CSV column definitions and the ranking maths, with unit tests for the equity, All-In/ARV and priority-group calculations.
- Extend `update-console-skiplists.ts` so the new deal scripts skip addresses already on the Off-Market Deals tab. Use the same `sheetKeys` format as today.

### Phase 1: Zillow deal checker (gatekeeper)
Most candidates fail here, so it runs first.

This is a console script, `scripts/console/deals/deals-zillow-checker.js`, run on zillow.com. You paste the candidates CSV into an `INPUT` constant at the top of the script. For each address it:
1. **Tries the address variations** (the duplex tip in the instructions):
   - The range as written: `798-800 Derrer Rd`
   - Each end of the range: `798 Derrer Rd`, then `800 Derrer Rd`
   - Each unit form: `1811 E Rich St #1`, `#2`, `Unit 1`, `Apt 1`

   It stops at the first one Zillow resolves to a property, and records which one matched.
2. **Reads the property:** the listing status, plus the date of the last sale if there is one; the high school rating; the Zestimate (and the rent Zestimate if it's shown); the home type, units, beds and baths.
3. **Marks the result** as pass or fail with the reason, and outputs a TSV/CSV that keeps every column of the input.

The Zillow data access from `zillow-tab2-checker.js` and `address-lookup.js` is reused.

### Phase 2: Estimate checkers (Redfin, Realtor.com, Propwire)
These run only for rows that passed Zillow.
- Extend `address-lookup.js` into `deals-estimates.js`. It detects which site it's running on and fills that site's estimate column (Redfin Estimate, the Realtor.com estimate, the Propwire estimate). It uses the same address variations as Phase 1.
- Before this phase can work, the Realtor.com GraphQL fix in `address-lookup.js` must be confirmed working. That fix was made earlier but hasn't been tested yet.
- The Propwire estimate field needs to be confirmed with `propwire-request-capture.js`.

### Phase 3: Deals importer and ranking
`scripts/deals/import-deals-csv.ts`, run with `npm run deals:import -- "<csv>" [--dry-run]`:
- Validates each row with `deal-rules.ts` and reports rejected rows with the reason.
- Dedupes against the sheet.
- Computes ARV (D2), equity, All-In/ARV and the ≤ 86% flag, with repairs per D6.
- Appends the rows, then re-sorts the tab by priority group and equity.
- Prints the **day's qualified count against the target of 30** and lists the deals flagged at ≤ 86%.
- Regenerates the skiplists afterwards, like `console:import`.

### Phase 4: Sources (Stage 1)
Build these in order of yield for the least work:

| Order | Source | Approach |
|---|---|---|
| 4a | WhatsApp deals group | `scripts/deals/parse-whatsapp.ts` reads the chat export and pulls out address, price, units, beds/baths, phone, email, poster and repairs/ARV if they're stated. Writes candidates CSV |
| 4b | Facebook groups and Marketplace, emails (Filmore Holdings), texts | **Manual browsing.** Paste the post text into `scripts/deals/parse-post.ts`, which uses the same parser as 4a, to get a candidates row. Facebook isn't automated: it needs your login and it bans automation |
| 4c | Craigslist | `deals-craigslist.js`, adapted from `tool1-craigslist.js`. Searches "wholesale", "off market", "investor special" and "cash only" in each market. Keeps multi-unit posts under $300k, and pulls the phone number and email from the post text |
| 4d | InvestorLift | `deals-investorlift.js`, adapted from `tool1-investorlift.js`. Run while logged in, so the seller and contact details are included. Filters to multi-family under $300k in the allowed markets |
| 4e | OfferMarket, New Western, BiggerPockets (Pocket Listings and Classifieds), Wadzoo | One console script per site, run while logged in. Each starts with a request-capture step (like `realtor-request-capture.js`) to find the site's listing API, then gets a script like 4d |
| 4f | Deal Depot, Louisville Wholesale Houses | One small console script per site that reads the page (Louisville market) |
| 4g | Creativelisting | Check whether a script is possible, then do it like 4e |
| — | BuyBox LLC (Pittsburgh), Filmore buyers list | Phone and email. Manual, with 4b used to record the deals |

Every source script processes markets in the required order: Columbus, then the rest of Ohio, then Milwaukee 53xxx. Phase 2 markets run only when a flag is set or the Phase 1 markets return no new deals. Each script outputs candidates CSV only, and never writes to the sheet directly.

### Phase 5: Driving for dollars (lowest priority)
This phase is blocked until D5 is answered.
1. **Geocode the seed properties.** `scripts/d4d/geocode-seeds.ts` sends the Wisconsin and Ohio seed list (current and sold) to the Census Bureau batch geocoder.
2. **Collect streets and addresses.** `scripts/d4d/fetch-parcels.ts` loads each county's parcel file:
   - Milwaukee: MPROP
   - Columbus: Franklin County
   - Dayton: Montgomery County
   - Cleveland: Cuyahoga County
   - Mansfield: Richland County

   It keeps parcels whose centre is within 3 miles of a seed and groups them by street. That covers Steps 2 and 3 of the driving-for-dollars task.
3. **Filter and format.** `scripts/d4d/build-list.ts` applies the snapshot criteria (for example absentee owner, tax delinquent, code violations, multi-unit land use). It orders rows by seed, then street, then house number, adds a Google Street View link to each, and writes the list in the snapshot format.
4. **Check the volume.** A 3-mile radius in Milwaukee covers tens of thousands of parcels. If the filters don't cut it to a list that can be driven, raise it with the team.

### Ongoing: Tool 1 and $200k maintenance
- Keep importing pasted results as now (`npm run console:import`).
- Open items:
  - The full-inventory Coldwell Banker run: check its coverage line.
  - The held "private quarters" rows: decide whether to add them.
  - The Louisville "second home" row: decide whether to keep it.
  - Rerun the deed backfill after the ATTOM quota resets.
  - Optionally loosen the $200k lot rule from 0.5 to 0.25 acre.

## Daily workflow once built

1. Export the WhatsApp chat and run `parse-whatsapp.ts`. This gives candidates.
2. Run the source scripts (4c–4f) in market order. Paste any manual finds through `parse-post.ts`. Put everything into one `deals-candidates.csv`.
3. Run `deals-zillow-checker.js` on zillow.com. The rows that pass are the survivors.
4. Run `deals-estimates.js` on Redfin, Realtor.com and Propwire for the survivors. This produces `deals-checked.csv`.
5. Run `npm run deals:import -- deals-checked.csv --dry-run`, review it, then run it without `--dry-run`.
6. Read the summary: the qualified count against the target of 30, and the deals flagged at ≤ 86%. Call the sellers of the flagged deals first.

## Risks and limits

- **Zillow address matching for duplexes.** Some properties won't resolve under any variation. These go to a "needs manual lookup" list and are not dropped silently.
- **Logged-in sites** (InvestorLift contacts, OfferMarket, New Western, BiggerPockets) depend on your browser session. Their scripts must stay slow, with the same random pauses as today's scripts, to avoid getting the accounts flagged.
- **Contact details** are often missing from public posts, mainly on Craigslist and in WhatsApp forwards. The importer accepts a row without them but marks it "contact needed".
- **Site changes.** Each console script fails loudly, with the same probe-and-capture pattern used in the Realtor scripts, so a broken site shows up on the first run.
- **Terms of service.** Zillow, Redfin and Realtor.com are used only to look up estimates and status, as the instructions require, at low volume from your own browser.
