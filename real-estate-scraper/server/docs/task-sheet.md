# Task sheet: lead and deal automation

Last updated 2026-12-17. This one sheet replaces the deal-sourcing and Oxylabs pipeline task sheets. Their old task IDs are kept in the last column so earlier notes still make sense.

Status: **Done** · **Built, needs you** (the code is there; it waits for a sign-in or a decision) · **In progress** · **Not started** · **Parked** (won't be built unless something changes)

## 1. Where things stand

The server covers four sheets. Each one is fed by scrapers that fetch pages through Oxylabs (the paid username/password plan).

| Sheet | What lands there | Today |
|---|---|---|
| **Tool 1**: "Eddy Property Research Tool 1" | Listings whose description matches an ADU / extra-unit keyword | The server run exists but hasn't been tested since the move to Oxylabs. Results pasted from the browser scripts are still imported by hand (`npm run console:import`) |
| **Tool 2**: "Eddy Property under200k_Tool2" | Listings under $200k that pass the strict rules | Same as Tool 1: they share one run |
| **Deals**: Team JED, "Automated Deal Sourcing" tab | Off-market multi-unit deals under $300k that pass the Zillow check, with at least 1 estimate (Zillow, Redfin, Realtor or Propwire), ranked by equity | Works end to end on the server, with one command. It writes to the tab only when asked (`--write`) |
| **List #5**: Team JED, "Creative Finance Deals - Sheet 5" tab | Single-family homes and duplexes, 4+ beds, 2+ baths, any year and price, high school 3+, with a creative financing keyword (owner financing, land contract, assumable …) | Built 2026-12-18. Fed by every Tool 1/Tool 2 source plus Zillow's own keyword search (core/creative-financing.ts, sources/zillow-creative.scraper.ts) |

Every sheet takes at most 30 new rows a day (`ADU_DAILY_CAP`, deals: `DEALS_DAILY_CAP`). Leads past the cap are written first the next day.

## 2. Waiting on you

Nothing below can go further without one of these. Item 2 is done.

| # | What | Why it's needed | What it unblocks |
|---|---|---|---|
| 1 | ~~Sign in to **Propwire** and save the cookie~~ **Done 2026-12-17** (this cookie expires 2026-12-20; then sign in again and re-run `npm run session:propwire`) | Propwire shows its estimate only to signed-in users | The Propwire estimate on every deal (a 3rd or 4th estimate) |
| 2 | ~~Sign in to **Creativelisting**~~ | **Done 2026-12-17**: new token saved in `.env` | — |
| 3 | ~~Sign in to **New Western** in the browser~~ **Done 2026-12-17**, see the New Western row in section 3 | Signed out it only shows Dallas; changing the market asks for a sign-in | Building the New Western source (Indianapolis and Pittsburgh) |
| 4 | Say yes or no to the **Ohio test run of Tool 1 and Tool 2** | It writes leads to both sheets and can use thousands of Oxylabs requests | Checking and fixing every Tool 1/Tool 2 source on the server (section 5) |
| 5 | Decide on **Realtor.com for Tool 1** | Realtor blocks its API through Oxylabs; the only way left costs one rendered request per listing (Columbus alone has 1,928 homes under $300k) | Turning the Realtor source back on in Tool 1 |
| 6 | ~~Decide when the **daily deals run** starts~~ **Done 2026-12-17**: on, writes the tab, and runs like Tool 1/Tool 2: at start-up, then a new run as soon as the last one ends (`npm run pipelines`). On the server the same `DEALS_CRON_*` values must be set in its environment | — | Deals arriving all day without anyone running a command |
| 7 | Pick a **daily Oxylabs request cap** (`OXYLABS_DAILY_BUDGET`) | Without one a bad run could use the whole plan | Safe unattended runs |

How to do 1–3 is in [sessions-and-tokens.md](sessions-and-tokens.md).

## 3. Deal sourcing (the Deals tab)

### The pipeline

| Step | Command | Status | Notes | Old IDs |
|---|---|---|---|---|
| Collect candidates from the sites | `npm run deals:scrape -- all` | **Done** | One CSV a day in `data/deals/`, one row per property across sites | O3.1, T4.0 |
| Check each one on Zillow, get estimates and the school rating | `npm run deals:lookup -- <file>` | **Done** | Zillow status and Zestimate; Redfin, Realtor.com and Propwire estimates; high school rating from Redfin. Marks each row pass, fail or manual lookup | O2.1, O2.2, T1.5, T2.4 |
| Apply the rules and add to the tab | `npm run deals:import -- <file>` | **Done** | Dry run unless `--write`. Skips deals already on the tab, re-sorts by equity, prints the daily count against the target of 30 and the ≤ 86% deals | T3.1–T3.4 |
| All three in one go | `npm run deals:run -- all` | **Done** | Add `--write` to write the tab | O2.3 |
| Run it non-stop, like Tool 1/Tool 2 | `npm run pipelines` | **Done** | At start-up, then a new run once the last one ends (checked every 10 min). List pages are re-read after 60 min (`DEALS_LIST_CACHE_MINUTES`); a deal already checked is reused for 24 h (`DEALS_LOOKUP_CACHE_HOURS`). A phone alert only when a run fails or finds new qualified deals. **Hard stop at 30 qualified deals a day** (`DEALS_DAILY_CAP`): extra deals are held back (≤ 86% first, then highest equity) and runs are skipped until the next day | O4.1 |
| Morning summary to phone (ntfy) or webhook | cron worker | **Done 2026-12-17** | After each deals run: qualified today vs 30, ≤ 86% deals, Oxylabs requests used, expired sign-ins. Every morning at 8:00 (New York time): yesterday's Tool 1 rows, Tool 2 rows, qualified deals and Oxylabs requests (DAILY_SUMMARY_*) | O4.2 |

Last test (Ohio, 2026-12-17): 9 candidates → 3 pass, 3 fail (Zillow shows them sold), 3 manual lookup (the post gave no street). The 2 deals that qualify were already on the tab.

### The sites

| Site | Status | How it's read | Last result | Old IDs |
|---|---|---|---|---|
| OfferMarket | **Done** | Its public listing data; no Oxylabs needed | Ohio: 488 listings → 1 candidate | O3.2, T4.5 |
| Craigslist (wholesale, off market, investor special, cash only, plus multi-unit words) | **Done** | Through Oxylabs, every market area | Ohio: 2 candidates | O3.3, T4.3 |
| InvestorLift | **Done** | Saved sign-in (`npm run session:investorlift`). Never presses "Get address" (it notifies the seller) | Ohio: 36 multi-unit deals, 8 kept from the first 10 | O3.8, T4.4 |
| BiggerPockets Pocket Listings | **Done** | Through Oxylabs, duplex to multifamily in each target state | 6 candidates (Milwaukee 4, Pittsburgh 1, Detroit 1). No street or contact without a paid account, so these go to manual lookup with the link | O3.6, T4.7 |
| BiggerPockets Classifieds | **Done** | Through Oxylabs; keeps only posts with a target city, a price under $300k and a multi-unit property | 74 posts, none in our markets this week | O3.5, T4.7 |
| Deal Depot (Louisville) | **Done** | Public site, read directly | 7 active deals, all single-family, so none qualify | O3.4, T4.9 |
| Creativelisting | **Done** | Its deals API through Oxylabs (the site blocks non-US visitors), with the saved token | Ohio: 23 active deals → 3 duplexes; 2 fail on Zillow (for rent, recently sold), 1 has no street | O3.7, T4.10 |
| New Western | **On hold** (your call) | Checked 2026-12-17 while signed in. The account is tied to Indianapolis only (Pittsburgh is not open to it). Street addresses stay hidden until you have a call with their agent, and the deal list comes from an API signed with short-lived AWS keys, so a source would need to render the signed-in page. Indianapolis had 1 deal, a single-family house. | — | O3.9, T4.6 |
| Wadzoo | **Parked** | Free plan shows nothing near Columbus; addresses need Wadzoo Pro (no paid plans) | — | O3.10, T4.8 |
| Louisville Wholesale Houses | **Waiting** | No public listings; deals come by email after the buyers-list signup (submitted 2026-12-17) | — | O3.11 |
| Facebook groups and Marketplace | **Done 2026-12-17**: paste the text into a file and run `npm run deals:paste -- <file> --source "<name>"` (same rules, Zillow check and import; `--write` to write the tab) | Never scraped; posts are pasted | — | O3.13, T4.2 |
| WhatsApp groups | **Done 2026-12-17**: paste the text into a file and run `npm run deals:paste -- <file> --source "<name>"` (same rules, Zillow check and import; `--write` to write the tab) | Never scraped; messages are pasted | — | T4.1 |
| Wholesalers who only email (Louisville WH, Flip Indy, Filmore) | **Done 2026-12-17**: paste the text into a file and run `npm run deals:paste -- <file> --source "<name>"` (same rules, Zillow check and import; `--write` to write the tab) | You copy the emails in (decided 2026-12-17); reading Gmail automatically is not needed | — | O3.11, O3.11a |
| BuyBox LLC (Pittsburgh) | **Done 2026-12-17**: paste the text into a file and run `npm run deals:paste -- <file> --source "<name>"` (same rules, Zillow check and import; `--write` to write the tab) | Phone relationship; type the deal into the file | — | O3.12 |

### Estimates

| Estimate | Status | How |
|---|---|---|
| Zillow Zestimate | **Done** | Zillow property page through Oxylabs |
| Redfin Estimate | **Done** | Redfin through Oxylabs |
| Realtor.com estimate | **Done** | Realtor's address lookup, then the property page, through Oxylabs. No login |
| Propwire estimate | **Done** (tested on 2 Ohio addresses) | Saved Propwire sign-in; the server gets a fresh API token from it on each run |
| High school rating | **Done** | GreatSchools rating from the Redfin home page (Zillow's page data has none) |

## 4. Shared Oxylabs client

All done (O0.1–O0.5).
- Every scraper fetches through one client: `src/scrapers/shared/oxylabs.ts`.
- It uses the paid username/password plan. The API key is a separate plan that is out of quota and is only a fallback.
- It retries network errors, and falls back to public DNS when the local DNS drops Oxylabs.
- It can cache pages for a day.
- It counts requests per source and prints a usage line at the end of every run.
- It can stop for the day at a cap (`OXYLABS_DAILY_BUDGET`, not set yet: #7).
- Tests: `npm run test:oxylabs`.
- Fixed 2026-12-17: custom headers (sign-in tokens, cookies) were being dropped because Oxylabs ignores a top-level `headers` field. They now go in the request context with `force_headers`, so Creativelisting and Propwire sign-ins reach the site. Redfin's lookup is kept without custom headers, since it is blocked with them.
- Fixed 2026-12-17: cookies passed to Oxylabs were also dropped silently. The client now adds `force_cookies` whenever a request carries cookies, and a `Cookie` header is moved into the cookies field (Oxylabs refuses it as a header).

## 5. Tool 1 and Tool 2 on the server

One run (`npm run scrape:adu-research`, or the cron worker) feeds both sheets. This part waits on the Ohio test run (#4).

| Source | In the run? | Status | Old IDs |
|---|---|---|---|
| Zillow | Yes | **Done 2026-12-17**: works on the Ohio run; already-seen listings are skipped before any detail fetch. Since 2026-12-17, once a search has been read from the last page back to page 1, later runs read only its newest pages and stop at the first page with nothing new (a full re-read every ZILLOW_RESWEEP_DAYS, default 7) | O1.2 |
| Redfin | Yes | **Done 2026-12-17**: works on the Ohio run (1,000 listings a run, continues next run). Redfin leads now get the high-school rating from the Redfin page and are dropped below 3 | O1.3 |
| Craigslist | Yes | **Done**: works through Oxylabs (Columbus: 65 listings) | O1.6 |
| Coldwell Banker | Yes | **Done 2026-12-17**: works on the Ohio run (all 44,614 listings already seen, nothing new) | O1.7 |
| Creativelisting | Yes | **Done 2026-12-17**: the old proxy refused its login (HTTP 407); it now goes through Oxylabs. Ohio: 23 active deals read, 18 accepted | O1.7 |
| Realtor.com | Switched off | **Needs a decision** (#5) | O1.4 |
| Propwire | Built, off | **Built 2026-12-17, switched off**: Propwire's property search answers "blocked" (Oxylabs 613, DataDome bot check) even with the saved sign-in; only its address lookup works, which the deals estimates use. Turn on with PROPWIRE_ADU_ENABLED=true if Propwire stops blocking | O1.5 |
| Crexi | Yes | **Done 2026-12-17**: reads Crexi's search pages through Oxylabs (its API is blocked), newest first, 2 pages per search (CREXI_OXYLABS_PAGES) | O1.7 |
| Offmarket | Switched off | **Parked 2026-12-17**: the redesigned site hides the street address ("subscribe to see it"), and paid plans are out | O1.7 |

Then (not started):
- O1.8: compare the server results with the browser scripts on one market.
- O1.9: a week of clean cron runs.
- O1.10: note in the README that the browser scripts are the fallback only.

## 5b. List #5: On & Off Market Creative Leads

| Part | Status |
|---|---|
| Rules: SFR/duplex (3+ units out), 4+ beds, 2+ baths (from the listing or its text), any year, any price, high school 3+ (blank when unknown), 1+ creative keyword; "no owner financing" and the like are skipped | **Done 2026-12-18** |
| Columns: market status, source, address, type, units, beds, baths, year, school, price, terms (rate, balance, payment, down), keywords, quote, contact, link | **Done** |
| Every Tool 1/Tool 2 source (Zillow, Redfin, Coldwell Banker, Craigslist, Creativelisting, InvestorLift, Crexi) also checked for List #5 | **Done** |
| Zillow keyword search: 10 phrases × every target state, 4+ beds, 2+ baths, cached 24 h | **Done** |
| Deal sites (OfferMarket, BiggerPockets, New Western, Wadzoo) | Not started: they feed the deals tab only |
| Facebook / WhatsApp posts pasted into a List #5 option of `deals:paste` | Not started |
| Listing agent name and phone from Zillow | Not started: filled only when the text has them |

## 5c. Daily counts (database)

Every process adds to the `PipelineDailyCount` table (one row per day, site and measure; New York days), saved every 30 seconds: new listings seen, full checks, rows written and leads held back per tab (Tool 1, Tool 2, List #5, deals), and Oxylabs requests. Read it with `npm run stats:daily`. Added 2026-12-18 (migration `20261218120000_pipeline_daily_count`, already applied to the database).

## 5d. Speed (2026-12-18)

- The sites run in three lanes at once: Zillow (keyword search, then the city/statewide searches) | Coldwell Banker, then Redfin | Creativelisting, Craigslist, Crexi, Propwire. A cycle takes about as long as its slowest lane. `ADU_PARALLEL=false` goes back to one after another.
- An empty or bot-check page gets one immediate retry on a new Oxylabs session (a 403/613 block does not).
- A Zillow home page that still can't be read is retried by the queue (3 tries, with a new session) instead of being checked without its description and lost.
- Not changed yet: the worker's 5 checks at a time and the Craigslist/Coldwell Banker spacing. Tune them from `npm run stats:daily` after a few days.

## 6. Running it unattended

| Task | Status | Old IDs |
|---|---|---|
| All pipelines in one process: `npm run pipelines` (Tool 1, Tool 2 and deals, each starting a new run when the last ends; sheet writer) | **Done** | O4.1 |
| Morning summary | **Done 2026-12-17** | O4.2 |
| Guide to refreshing each site's sign-in | **Done**: [sessions-and-tokens.md](sessions-and-tokens.md) | O4.3 |
| Deploy the worker (Render or similar) with Redis, `.env` and the Google service account | **In progress**: `npm run env:server` builds `.env.server` to paste into the host (sign-in files and Google key included as base64); the deploy itself is yours | O4.4 |

## 7. Ongoing upkeep

| Task | Status | Old ID |
|---|---|---|
| Import pasted Tool 1 and Tool 2 browser results as they arrive (`npm run console:import`) | Ongoing | M1 |
| Check the coverage line from the full Coldwell Banker run | Not started | M2 |
| Decide on the held "private quarters" rows (2734 Mingo Ct, 2342 Pinebark Dr, Indianapolis) | Needs a decision | M3 |
| Decide whether to keep the Louisville "second home" row (3605 Alameter Dr) | Needs a decision | M4 |
| Rerun the Tool 1 deed backfill after the ATTOM quota resets | Not started | M5 |
| Optional: loosen the Tool 2 lot rule from 0.5 to 0.25 acre | Needs a decision | M6 |

## 8. Settled decisions

- **Where deals go:** the Team JED spreadsheet, "Automated Deal Sourcing" tab. The header is on row 2, under the instructions row.
- **ARV:** the first estimate available, in the order Zillow → Redfin → Realtor.com → Propwire. Repairs are a flat $50,000. Deals at All-In/ARV ≤ 86% are flagged.
- **Zillow status:** "Off market" passes. For sale, coming soon, pending, contingent, sold, for rent, auction and foreclosure fail.
- **Scraping:** Oxylabs for every site, except InvestorLift, which blocks proxies and uses a saved sign-in directly. Facebook and WhatsApp are never scraped. The browser scripts are the fallback.
- **No paid plans:** no Wadzoo Pro, no BiggerPockets Pro.

## Commands

| Command | What it does |
|---|---|
| `npm run stats:daily -- [YYYY-MM-DD] [--days 7]` | Daily counts per site from the database: new listings, full checks, rows written and held back per tab, Oxylabs requests |
| `npm run pipelines` | Every pipeline in one process: Tool 1, Tool 2 and the Deals tab, all non-stop, and the sheet writer |
| `npm run deals:paste -- <file> --source "Flip Indy" [--city Indianapolis --state IN] [--write]` | Deals from pasted emails or posts → Zillow check → import |
| `npm run env:server` | Build `.env.server` to paste into the server, sign-in files included |
| `npm run deals:run -- all` | Every deal site → Zillow check and estimates → dry-run import |
| `npm run deals:run -- all --write` | The same, and writes the Deals tab |
| `npm run deals:scrape -- craigslist --states OH --max 50` | One site, one state, at most 50 listings |
| `npm run deals:lookup -- data/deals/<file>.csv` | Zillow check and estimates for a candidates file |
| `npm run deals:import -- data/deals/<file>.csv --dry-run` | Shows what would be added, rejected or skipped |
| `npm run session:investorlift` / `session:propwire` | Save a site sign-in |
| `npm run scrape:adu-research` | The Tool 1 / Tool 2 run |
| `npm run console:import` | Import pasted browser-script results into Tool 1 / Tool 2 |
| `npm run test:oxylabs` | Oxylabs client tests (no network) |
