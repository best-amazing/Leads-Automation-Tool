# Deal Sourcing Automation: Implementation Plan

This plan follows the Deal Sourcing Instructions (Dec 14, 2026 version, which replaces the 12-15-2026 draft). The task-by-task checklist is in [task-sheet.md](task-sheet.md).

**Scraping goes through Oxylabs (D7).**
- Every deal source except Facebook and WhatsApp is scraped by server scripts that send their requests through Oxylabs.
- Each candidate is then looked up on Zillow, Redfin, Realtor.com and Propwire, also through Oxylabs, to get its estimates.
- ARV and the deal maths are worked out only after that.
- Facebook and WhatsApp stay manual and parser-based.
- The browser-console scripts are kept as a fallback for any site Oxylabs can't get through.

## Goal

Record at least **30 qualified off-market deals per working day** with as little manual work as possible. Work the three ongoing tasks in this priority order:

1. **Off-market deals.** New work, and most of this plan.
2. **Keyword properties (Tool 1).** Already built. Maintenance only.
3. **$200k deals (Tab 2).** Already built. Maintenance only.

## How the pieces fit

```
STAGE 1 · FIND  (approved deal sources only)
┌────────────────────────────────────────────────────────────────┐
│ Oxylabs scrapers (server)          Parsers (server)            │
│   • Craigslist                       • WhatsApp chat export    │
│   • InvestorLift                     • Pasted posts: Facebook, │
│   • OfferMarket · New Western          emails, texts           │
│   • BiggerPockets · Wadzoo                                     │
│   • Deal Depot · Louisville WH       (Facebook and WhatsApp    │
│   • Creativelisting (if possible)     are never scraped)       │
└────────────────────────────────────────────────────────────────┘
          │  deals-candidates.csv
          ▼
STAGE 2 · LOOK UP  (estimate sites only, never a deal source)
┌────────────────────────────────────────────────────────────────┐
│ npm run deals:lookup   (server, through Oxylabs)               │
│  2a  Zillow (gatekeeper)                                       │
│      • tries address forms: 798-800 → 798 → 800 → #1 / #2      │
│      • off market?  HS rating ≥ 3?  duplex+ with 3+ beds?      │
│      • records Zestimate, type, units, beds, baths             │
│  2b  Redfin · Realtor.com · Propwire  (Zillow passes only)     │
│      • same address forms; records each site's estimate        │
└────────────────────────────────────────────────────────────────┘
          │ pass, ≥ 1 estimate                  │ fail / no match
          ▼                                     ▼
   deals-checked.csv                     rejected (with reason)
                                         needs manual lookup
          │                              (console checkers = fallback)
          ▼
STAGE 3 · CALCULATE + RECORD
┌────────────────────────────────────────────────────────────────┐
│ npm run deals:import   (--dry-run first)                       │
│   1. validate against deal-rules.ts                            │
│   2. dedupe against the sheet                                  │
│   3. ARV, equity, All-In/ARV, flag ≤ 86%                       │
│   4. append, then rank: highest equity; call out ≤ 86%         │
│   5. print today's count vs 30 + the ≤ 86% deals               │
└────────────────────────────────────────────────────────────────┘
          │                                     │
          ▼                                     ▼
   Team JED deals tab                    skiplists regenerated
                                         (sources skip known deals)
```

All stages pass data along as CSV files with one shared column set, which keeps the scripts independent of each other:

`Source, Address, City, State, Zip, Seller Name, Seller Phone, Seller Email, Property Type, Units, Beds, Baths, Asking Price, Agreed Price, Est. Repairs, Seller ARV, Link, Notes`

Stage 2 adds these columns: `Zillow Status, Zillow HS Rating, Zillow Est, Redfin Est, Realtor Est, Propwire Est, Matched Address`.

## Oxylabs access

The credentials are in `.env`, which git ignores:

| Variable | Used for |
|---|---|
| `OXYLABS_API_KEY`, `OXYLABS_SEARCH_URL` | **Search API** (`POST https://webapi.oxylabs.io/v1/search`, header `Authorization: Bearer <key>`, body `{ "query", "max_results" }`). Finds the right property page on each site, for example `"798 Derrer Rd Columbus OH 43204 zillow"`, and the listing pages on the deal sources |
| `OXYLABS_USERNAME`, `OXYLABS_PASSWORD` | **Web Scraper API** (basic auth). Fetches the page found by the search, with JavaScript rendering where the site needs it, so its data can be parsed |

One shared client, `scripts/deals/oxylabs-client.ts`, wraps both calls:
- It retries and backs off on errors.
- It caps concurrency.
- It logs how many requests each run used, so cost is visible.
- It caches responses for the day, so a re-run of the same addresses costs nothing extra.

## Decisions

Most of these were settled by the Deal Sourcing Instructions (Dec 14, 2026 version).

| # | Decision | Answer | Status |
|---|---|---|---|
| D1 | Where deals are recorded | The **Team JED spreadsheet**, tab "Automated Deal Sourcing" (gid 1891306990), set in `.env` as `DEALS_SPREADSHEET_ID` and `DEALS_SHEET_GID`. Columns follow "What to record for every deal", plus the ranking columns | Settled |
| D2 | How ARV is worked out | The instructions don't define it, so use the existing pipeline rule in `src/runner.ts` (`scoreListings`): the **first available estimate** in the order Zillow → Redfin → Realtor.com → Propwire. All 4 estimates are still recorded. The equity and All-In/ARV formulas come from the instructions (repairs included, flag at ≤ 86%), not the pipeline's 70%/85% scores | Settled |
| D3 | What "Sold" on Zillow excludes | Take Zillow's **displayed status** literally. Skip it if the status reads Sold (or any other listed status). A property Zillow shows as "Off market" passes, even if it has a past sale in its history | Settled |
| D4 | Where WhatsApp deals come from | A chat export (`.txt`) from the deals group, run daily | Waiting for a sample export |
| D6 | Estimated repairs | A **constant $50,000** on every deal, whatever the post or wholesaler says. It goes in the Est. Repairs column and into the equity and All-In/ARV maths | Settled |
| D7 | How sources and estimates are scraped | **Oxylabs** for every source except Facebook and WhatsApp, and for the Zillow, Redfin, Realtor.com and Propwire lookups. Estimates are collected before any ARV maths. The console scripts are a fallback only | Settled |

## Qualification rules (shared module)

All the rules live in one module, `server/scripts/deals/deal-rules.ts`. The importer and the lookup script use it directly. The console scripts carry a copy of it, the same way the skiplists are copied.

- Asking price **< $300,000**.
- **Duplex or larger**, with 2+ units and 3+ beds in total. Single-family homes, condos and townhouses are rejected.
- **Zillow high school rating ≥ 3.**
- **Off market on Zillow.** Rejected if Zillow's displayed status is For Sale, Active, Pending, Contingent, Foreclosure, Auction, For Rent or Sold (D3).
- **At least 1 estimate** from Zillow, Redfin, Propwire or Realtor.com (was 2 until 12/22/2026; when Zillow has no Zestimate, another site's is enough).
- **The source is approved.** Bank-owned, foreclosure, city-owned, land-bank and auction sources are rejected, and so are MLS retail listing sites.
- **The market is allowed:**
  - Phase 1 markets: Columbus, OH (43xxx) first, then the rest of Ohio (43xxx–45xxx), then Milwaukee, WI (53xxx).
  - Phase 2 markets: Indianapolis 46xxx, Louisville 40xxx, Pittsburgh 15xxx, Detroit 48xxx, Kalamazoo 49xxx, Waterloo 50xxx.
  - Columbus is identified by its city name, because its 43xxx ZIP codes are shared with the rest of central Ohio.

**Ranking** (from the instructions):

- Rank deals by highest **equity = ARV − (asking + repairs)**. ARV follows D2 and repairs follow D6.
- Call out every deal at **All-In/ARV ≤ 86%**, where All-In/ARV = (asking + repairs) ÷ ARV. These are the deals wanted most: the import summary lists them and the tab marks them in the "≤ 86%" column.
- Off-market deals always come before anything else. This holds automatically, because a deal that isn't off market on Zillow never qualifies for the tab.

No deal is dropped for low or negative equity; it simply ranks lower. The market group (Columbus, rest of Ohio, Milwaukee, Phase 2) is kept in the Priority column for information and sets the order the sources are searched in, but it doesn't affect the ranking.

**Existing code to reuse**
- **ARV:** `pickArv` in [src/utils/arv.ts](../src/utils/arv.ts), shared with `scoreListings` in [src/runner.ts](../src/runner.ts).
- **Address matching on the estimate sites:** [address-normalizer.ts](../src/services/enrichment/address-normalizer.ts) and the estimate matcher in `src/services/enrichment/`.
- **Page parsing:** the Zillow, Redfin, Realtor.com and Propwire field paths that the console checkers (`deals-zillow-checker.js`, `deals-estimates.js`, `address-lookup.js`) already read. They move into server-side parsers.
- **InvestorLift seller values:** `arvEstimate` and `arvPercentage`, which [adu-research.parser.ts](../src/scrapers/property-purchase-research/core/adu-research.parser.ts) already reads but nothing uses. They fill "Seller ARV". Repairs are always $50,000 (D6).

## Phases

### Phase 0: Foundations
- Connect to the Team JED spreadsheet and create or confirm the deals tab (D1). **Done.**
- Add `deal-rules.ts`, the shared CSV column definitions and the ranking maths, with unit tests. **Done.**
- Extend `update-console-skiplists.ts` to cover the deals tab. **Done.**
- **New:** add `scripts/deals/oxylabs-client.ts` (Search API and Web Scraper API, with retries, a concurrency cap, a per-day cache and request counts). Test the key with one search and one page fetch per site, and record which sites Oxylabs gets through.

### Phase 1: Zillow lookup (gatekeeper)
Most candidates fail here, so it runs first. It is part of `scripts/deals/lookup-estimates.ts`, run as `npm run deals:lookup -- deals-candidates.csv`. For each address it:
1. **Tries the address variations** (the duplex tip in the instructions):
   - The range as written: `798-800 Derrer Rd`
   - Each end of the range: `798 Derrer Rd`, then `800 Derrer Rd`
   - Each unit form: `1811 E Rich St #1`, `#2`, `Unit 1`, `Apt 1`

   For each form it searches with Oxylabs for the Zillow property page, fetches the page, and stops at the first form that resolves to the same property. It records which form matched.
2. **Reads the property:** the listing status, plus the date of the last sale if there is one; the high school rating; the Zestimate (and the rent Zestimate if it's shown); the home type, units, beds and baths.
3. **Marks the result** as pass or fail with the reason.

The console script `deals-zillow-checker.js` stays as the fallback for rows the server lookup can't resolve.

### Phase 2: Estimate lookups (Redfin, Realtor.com, Propwire)
These run only for rows that passed Zillow, in the same `deals:lookup` run.
- Each site gets a search through Oxylabs, a page fetch and a parser, using the same address variations as Phase 1.
- The parser fills that site's estimate column: Redfin Estimate, the Realtor.com estimate, or the Propwire estimate.
- Propwire may need a logged-in session for its estimate. If Oxylabs can't reach it, Propwire falls back to `deals-estimates.js` in the browser.
- The output is `deals-checked.csv`, with every input column plus the Stage 2 columns.
- Rows with no estimate go to the "needs manual lookup" list, and the console `deals-estimates.js` is used for those.

### Phase 3: Deals importer and ranking
`scripts/deals/import-deals-csv.ts`, run with `npm run deals:import -- "<csv>" [--dry-run]`:
- Validates each row with `deal-rules.ts` and reports rejected rows with the reason.
- Dedupes against the sheet.
- Computes ARV (D2) from the estimates collected in Stage 2, then equity, All-In/ARV and the ≤ 86% flag, with repairs per D6.
- Appends the rows, then re-sorts the tab by highest equity.
- Prints the **day's qualified count against the target of 30** and lists the deals flagged at ≤ 86%.
- Regenerates the skiplists afterwards, like `console:import`.

### Phase 4: Sources (Stage 1)
Each Oxylabs source is a server script in `scripts/deals/sources/`, with a shared runner: `npm run deals:scrape -- <source|all>`. Build them in order of yield for the least work:

| Order | Source | Approach |
|---|---|---|
| 4a | WhatsApp deals group | **Not scraped.** `scripts/deals/parse-whatsapp.ts` reads the chat export and pulls out address, price, units, beds/baths, phone, email, poster and repairs/ARV if they're stated. Writes candidates CSV |
| 4b | Facebook groups and Marketplace, emails (Filmore Holdings), texts | **Not scraped.** Manual browsing. Paste the post text into `scripts/deals/parse-post.ts`, which uses the same parser as 4a, to get a candidates row. Facebook needs your login and bans automation |
| 4c | Craigslist | Oxylabs. Searches "wholesale", "off market", "investor special" and "cash only" in each market's Craigslist site, fetches each post, keeps multi-unit posts under $300k, and pulls the phone number and email from the post text |
| 4d | InvestorLift | Oxylabs. Reads the public marketplace for multi-family under $300k in the allowed markets, including `arvEstimate` and `arvPercentage`. Seller contact details are behind the login: see the risks below |
| 4e | OfferMarket, New Western, BiggerPockets (Pocket Listings and Classifieds), Wadzoo | Oxylabs. First test what each site shows without a login. Then write a parser for its listing pages or its listing API |
| 4f | Deal Depot, Louisville Wholesale Houses | Oxylabs page fetch and a small parser (Louisville market) |
| 4g | Creativelisting | Check whether Oxylabs can read it, then do it like 4e or keep it manual |
| — | BuyBox LLC (Pittsburgh), Filmore buyers list | Phone and email. Manual, with 4b used to record the deals |

Every source processes markets in the required order: Columbus, then the rest of Ohio, then Milwaukee 53xxx. Phase 2 markets run only when a flag is set or the Phase 1 markets return no new deals. Each source writes candidates CSV only, never to the sheet. Each source also skips deals already on the deals tab, using the same `sheetKeys` format as the skiplists.

### Ongoing: Tool 1 and $200k maintenance
- Keep importing pasted results as now (`npm run console:import`).
- Open items:
  - The full-inventory Coldwell Banker run: check its coverage line.
  - The held "private quarters" rows: decide whether to add them.
  - The Louisville "second home" row: decide whether to keep it.
  - Rerun the deed backfill after the ATTOM quota resets.
  - Optionally loosen the $200k lot rule from 0.5 to 0.25 acre.

## Daily workflow once built

1. Export the WhatsApp chat and run `parse-whatsapp.ts`. Paste any Facebook, email or text finds through `parse-post.ts`.
2. Run `npm run deals:scrape -- all`. This scrapes the Oxylabs sources in market order and merges everything into one `deals-candidates.csv`.
3. Run `npm run deals:lookup -- deals-candidates.csv`. This does the Zillow gate, then the Redfin, Realtor.com and Propwire estimates, and produces `deals-checked.csv` and a "needs manual lookup" list.
4. Optionally, clear the manual-lookup list with the console checkers in the browser.
5. Run `npm run deals:import -- deals-checked.csv --dry-run`, review it, then run it without `--dry-run`. This step works out ARV, equity and All-In/ARV.
6. Read the summary: the qualified count against the target of 30, and the deals flagged at ≤ 86%. Call the sellers of the flagged deals first.

## Risks and limits

- **Oxylabs cost.** Each address can take up to 4 sites × several address forms × (1 search + 1 fetch). These limits keep the cost down:
  - Zillow runs first and stops a row early.
  - The address forms stop at the first match.
  - Responses are cached for the day.
  - Each run prints its request count.
- **Logged-in data.** Oxylabs doesn't carry your logins. These depend on your session:
  - InvestorLift seller contacts
  - OfferMarket, New Western and BiggerPockets details
  - Possibly Propwire estimates

  Rows from those sites arrive without contact details and are marked "contact needed". Fill them in from the browser, or with the logged-in console scripts at a slow pace.
- **Zillow address matching for duplexes.** Some properties won't resolve under any variation. These go to a "needs manual lookup" list and are not dropped silently.
- **Contact details** are often missing from public posts, mainly on Craigslist and in WhatsApp forwards. The importer accepts a row without them but marks it "contact needed".
- **Site changes.** Each parser fails loudly when an expected field is missing, so a broken site shows up on the first run, not as silently empty estimates.
- **Terms of service.** Zillow, Redfin, Realtor.com and Propwire are used only to look up estimates and status, as the instructions require. Facebook and WhatsApp are never scraped.
