# Deal Sourcing Automation: Task Sheet

This is the checklist for [deal-sourcing-implementation-plan.md](deal-sourcing-implementation-plan.md).

Moving this pipeline and the Tool 1 / $200k pipelines onto one Oxylabs server worker is tracked in [oxylabs-pipeline-task-sheet.md](oxylabs-pipeline-task-sheet.md). Its tasks name the T-IDs here that they finish.

- **Status:** ☐ to do · ◐ in progress · ☑ done · ⛔ blocked
- **Effort:** S = up to half a day · M = about 1 day · L = 2–3 days

## Decisions

See the plan for the full wording of each answer.

| ID | Decision | Answer | Owner | Status |
|---|---|---|---|---|
| D1 | Where deals are recorded | Team JED spreadsheet, tab "Automated Deal Sourcing" (gid 1891306990). Set as `DEALS_SPREADSHEET_ID` and `DEALS_SHEET_GID` in `.env`; the service account has edit access | Team | ☑ |
| D2 | How ARV is worked out | Existing pipeline rule (`src/runner.ts`): first available of Zillow → Redfin → Realtor.com → Propwire. Equity and the 86% flag follow the instructions | — | ☑ |
| D3 | What "Sold" on Zillow excludes | Zillow's displayed status, taken literally. "Off market" passes | — | ☑ |
| D4 | How WhatsApp deals are exported | Daily `.txt` chat export. Needs a sample | Team | ◐ |
| D6 | Estimated repairs | Constant $50,000 on every deal | — | ☑ |
| D7 | How sources and estimates are scraped | Oxylabs for every source except Facebook and WhatsApp, and for the Zillow, Redfin, Realtor.com and Propwire lookups. Estimates come before the ARV maths. Console scripts are a fallback. Key in `.env` as `OXYLABS_API_KEY` | Team | ☑ |

## Phase 0: Foundations

| ID | Task | Depends on | Effort | Done when | Status |
|---|---|---|---|---|---|
| T0.1 | Connect to the Team JED spreadsheet, then create or confirm the deals tab with its headers | D1 | S | The importer can read the tab's headers | ☑ `npm run deals:import -- --init` added 6 columns and wrote the 32 headers; the read-back matches |
| T0.2 | `scripts/deals/deal-rules.ts`: criteria, priority groups, equity, All-In/ARV, the ≤ 86% flag | D2, D3, D6 | M | Unit tests pass for qualifying and failing rows, the ranking order and the ARV rule | ☑ |
| T0.2b | Move the ARV estimate order out of `scoreListings` into a shared helper that both the pipeline and the deals importer use | — | S | `runner.ts` behaves the same, and the deal rules use the helper | ☑ |
| T0.3 | Shared candidates/checked CSV column definitions and reader/writer | — | S | One module is used by every deals script | ☑ |
| T0.4 | Extend `update-console-skiplists.ts` to cover the deals tab and deal scripts | T0.1 | S | The deal scripts get a skiplist generated from the tab | ☑ `npm run console:skiplists` now fills `deals-zillow-checker.js` from the deals tab, and the checker skips deals already recorded |
| T0.5 | Add the Oxylabs key to `.env` (`OXYLABS_API_KEY`, `OXYLABS_SEARCH_URL`) with placeholders in `.env.example` | D7 | S | The key is in the git-ignored `.env` | ☑ |
| T0.6 | `scripts/deals/oxylabs-client.ts`: Search API and Web Scraper API, both using the Bearer key, with retries, a concurrency cap, a per-day cache and a request count | T0.5 | M | One search and one page fetch succeed | ◐ built (`scripts/deals/oxylabs-client.ts`). The key authenticates on both APIs, but the plan quota is used up (HTTP 429), so no live fetch yet. The old username/password gets HTTP 401 |
| T0.7 | Reachability test: one search and one fetch each on Zillow, Redfin, Realtor.com, Propwire, Craigslist, InvestorLift, OfferMarket, New Western, BiggerPockets, Wadzoo, Deal Depot, Louisville WH and Creativelisting | T0.6 | S | A table shows which sites Oxylabs reads and which fields are visible without a login | ☑ `npm run deals:probe [-- site …]`, run 2026-12-17. Page fetches use OXYLABS_USERNAME/PASSWORD; the API key's plan (also the Search API) is out of quota, so the client switches over on its own. Through Oxylabs: **OK**: Zillow (41), Redfin (41), OfferMarket (488 OH), BiggerPockets Classifieds forum (25 topics). **Blocked**: Realtor.com (but its GraphQL API works without a proxy), Louisville WH. **Loads, no listings without a login/JS**: Propwire, Craigslist, InvestorLift, Creativelisting, New Western, Wadzoo. **Not probed**: Deal Depot (needs the Search API or the right URL) |

## Phase 1: Zillow lookup (gatekeeper)

The primary route is now the server lookup through Oxylabs (T1.5). The console checker `scripts/console/deals/deals-zillow-checker.js` (T1.1–T1.4) stays as the fallback for rows the server can't resolve. Shared code: `src/utils/arv.ts`, `scripts/deals/deal-columns.ts` and `scripts/deals/deal-rules.ts`. Tests: `npm run test:deals`.

| ID | Task | Depends on | Effort | Done when | Status |
|---|---|---|---|---|---|
| T1.1 | Fallback: `scripts/console/deals/deals-zillow-checker.js` takes the pasted candidates CSV and looks each one up on Zillow | T0.3 | M | Runs on zillow.com and outputs one row per input | ☑ live run 2026-12-15 on 18 Ohio deals: 4 pass, 11 fail (listed/sold on Zillow), 3 manual lookup |
| T1.2 | Address variations: the range as written, each end of the range, `#1/#2`, `Unit 1`, `Apt 1` | T1.1 | S | `798-800 Derrer Rd` and `1811 E Rich St #1/2` resolve, and the matched address is recorded | ☑ |
| T1.3 | Status check (Zillow's displayed status must be "Off market"), high school rating, Zestimate, type, units, beds, baths | T1.1, D3 | M | Each row is marked pass or fail with a reason | ☑ status, Zestimate, units/beds/baths read from the page data. Off-market pages carry no schools, so the HS rating is read from the rendered "Nearby schools" section in a hidden frame |
| T1.4 | List of rows that need a manual lookup | T1.2 | S | Rows that resolve under no variation are listed separately, not dropped | ☑ unresolved rows come back as "manual lookup". Matching fixed after the live run: ranges ("1541-1543") and a wrong source ZIP are now accepted when the street matches |
| T1.5 | `scripts/deals/lookup-estimates.ts` (`npm run deals:lookup`), Zillow step: Oxylabs search for each address variation → fetch the property page → parse status, HS rating, Zestimate, type, units, beds and baths → pass or fail with a reason | T0.6, T0.7, T1.2 | L | 10 known Columbus addresses give the same results as zillow.com | ☐ |

## Phase 2: Estimate lookups

Runs only for the rows that pass the Zillow step, in the same `deals:lookup` run, and always before the ARV maths. The console `deals-estimates.js` is the fallback.

| ID | Task | Depends on | Effort | Done when | Status |
|---|---|---|---|---|---|
| T2.1 | Fallback: confirm the Realtor.com GraphQL fix in `address-lookup.js` works (the open HTTP 400 issue) | — | S | You run it on 3 addresses and get estimates back | ☑ Realtor.com GraphQL works (no HTTP 400): 4 of 4 test deals got an estimate |
| T2.2 | Find the Propwire estimate field (Oxylabs page fetch, or `propwire-request-capture.js` if Propwire needs a login) | T0.7 | S | The field name and request are documented | ☑ Propwire `pw_property_detail` returns `estimated_value` a few levels down; the script now finds it wherever it sits. Propwire rate-limits fast (429), so the script waits 6–10 s per request |
| T2.3 | Fallback: `deals-estimates.js` detects which site it's on and fills the Redfin, Realtor.com or Propwire estimate column | T2.1, T2.2, T1.2 | M | A checked CSV has 2 or more estimates for the test rows | ☑ live on Redfin (3 of 4), Realtor.com (4 of 4) and Propwire (3 of 3 before the rate limit). Values rounded to whole dollars |
| T2.4 | `lookup-estimates.ts`, estimate step: Oxylabs search, fetch and parse for Redfin, Realtor.com and Propwire, using the same address variations; writes `deals-checked.csv` plus a "needs manual lookup" list | T1.5, T2.2 | L | The 10 test rows have 2 or more estimates each, matching the sites | ☐ |

## Phase 3: Importer and ranking

| ID | Task | Depends on | Effort | Done when | Status |
|---|---|---|---|---|---|
| T3.1 | `scripts/deals/import-deals-csv.ts` with `--dry-run`, plus `npm run deals:import` | T0.2, T0.4 | M | A dry run reports new, rejected (with reasons) and already-in-sheet rows | ☑ dry run verified against the live tab |
| T3.2 | Append to the sheet, then re-sort the tab by highest equity (instructions' ranking; ≤ 86% called out) | T3.1 | S | The tab order matches the ranking rules | ☑ first real import 2026-12-15: 3 deals added and the tab re-sorted (846 Babbitt Rd, 2224 E 80th St, 4360 Ingleside Rd). All three have negative equity at the Zillow ARV |
| T3.3 | Daily summary: qualified today against the target of 30, plus the list of deals at ≤ 86% | T3.1 | S | Printed after every import | ☑ |
| T3.4 | Mark rows "contact needed" when the seller's phone and email are missing | T3.1 | S | Such rows are imported with the flag | ☑ |

## Phase 4: Sources

| ID | Task | Depends on | Effort | Done when | Status |
|---|---|---|---|---|---|
Facebook and WhatsApp are never scraped (T4.1, T4.2). Every other source is a server script in `scripts/deals/sources/` that goes through Oxylabs, run with `npm run deals:scrape -- <source|all>`. Each one writes candidates CSV in market order and skips deals already on the deals tab.

| ID | Task | Depends on | Effort | Done when | Status |
|---|---|---|---|---|---|
| T4.0 | Shared source runner `npm run deals:scrape`: market order, dedupe against the deals tab, merge into one `deals-candidates.csv` | T0.3, T0.6 | S | `deals:scrape -- all` runs every built source and writes one file | ☐ |
| T4.1 | `scripts/deals/parse-whatsapp.ts`: reads the chat export and writes candidates CSV (not scraped) | T0.3, D4 | M | A real export gives correct addresses, prices and phone numbers for 10 sample posts | ☐ |
| T4.2 | `scripts/deals/parse-post.ts`: turns pasted Facebook, email or text posts into a candidates row, using the same parser as T4.1 (not scraped) | T4.1 | S | 5 sample Facebook posts parse correctly | ☐ |
| T4.3 | Craigslist via Oxylabs: the 4 search terms, multi-unit only, under $300k, phone and email from the post text | T4.0 | M | One run over Columbus and Milwaukee produces candidates | ◐ built as a browser script while Oxylabs is paused: `scripts/console/deals/deals-craigslist.js` (run on www.craigslist.org; covers every market in one run). Columbus test run: 60 posts → 17 candidates. The phone sits behind the reply button, so rows get "contact needed". Next: a full all-markets run |
| T4.4 | InvestorLift via Oxylabs: multi-family under $300k, with Seller ARV from `arvEstimate`. Contacts are behind the login, so those rows are marked "contact needed" | T4.0 | M | Candidates CSV from one run | ◐ built as a browser script: `scripts/console/deals/deals-investorlift.js` (run logged in on investorlift.com). Live test: 58,890 marketplace deals → 52 multi-unit deals in the target markets (4 in Columbus). Of the first 25, about half had the street in the description; the rest need "Get address" (5 a day, and it notifies the seller; `REVEAL_ADDRESSES` defaults to 0). Seller ARV comes from `arv_estimate`. Phone/email only when written in the description |
| T4.5 | OfferMarket via Oxylabs: find the listing page or API, then parse it | T4.0, T0.7 | M | Candidates CSV from one run | ◐ built: `scripts/console/deals/deals-offermarket.js`. No login or proxy needed: it reads `/listings-directory` (about 9,000 slugs) and each listing's Next.js data JSON (`/_next/data/<buildId>/listings/<slug>.json`). It also runs from Node, since server-side fetch works and the 9.6 MB directory page freezes a browser tab. Ohio test: 488 listings, 480 expired, 1 candidate (4223 Bucyrus Ave, Cleveland, duplex, $75k, seller phone in the description). All-markets run in progress |
| T4.6 | Same for New Western | T4.0, T0.7 | M | Candidates CSV from one run | ☐ probed: properties live on marketplace.newwestern.com. Its API (`marketplace-v3-api.newwestern.com`) answers 403 without a session, and the public page only lists markets. Needs a logged-in browser script (account required) |
| T4.7 | Same for BiggerPockets (Pocket Listings and Classifieds) | T4.0, T0.7 | M | Candidates CSV from one run | ☐ probed: Cloudflare challenge (403) from a server. Needs a browser script |
| T4.8 | Same for Wadzoo | T4.0, T0.7 | M | Candidates CSV from one run | ☐ probed: React app (app.wadzoo.com) over `wadzoo-api-…run.app/v2`. Every data endpoint answers 401 without a login. Needs a logged-in browser script (account required) |
| T4.9 | Deal Depot and Louisville Wholesale Houses via Oxylabs | T4.0 | S | Candidates CSV for Louisville | ☐ probed: Louisville Wholesale Houses posts no public listings, only a buyers-list signup, so its deals arrive by email (handle with T4.2). dealdepot.com is a parked domain, so the correct Deal Depot URL is needed |
| T4.10 | Creativelisting: check whether Oxylabs can read it, then build it or keep it manual | T0.7 | S | A decision is recorded | ◐ decision: build. The site answers 403 to anonymous fetches, but `src/scrapers/creative-listing/` already calls its `/api/deals` with Cognito tokens (the CL_* settings exist in .env). Next: map its output to the candidates CSV |

## Ongoing: Tool 1 and $200k maintenance

| ID | Task | Status |
|---|---|---|
| M1 | Import pasted Tool 1 and $200k results as they arrive (`npm run console:import`) | Ongoing |
| M2 | Check the coverage line from the full-inventory Coldwell Banker run (chunks, failures, states at the 80 cap) | ☐ |
| M3 | Decide on the held "private quarters" rows (2734 Mingo Ct and 2342 Pinebark Dr, Indianapolis) | ☐ |
| M4 | Decide whether to keep the Louisville "second home" row (3605 Alameter Dr) | ☐ |
| M5 | Rerun `node scripts/sheets/backfill-deeds-direct.js tool1` after the ATTOM quota resets | ☐ |
| M6 | Optional: loosen the $200k lot rule from 0.5 to 0.25 acre | ☐ |

## Suggested build order

Done so far: D1 (sheet link), T0.1–T0.5 and T0.2b.

Next:
1. T0.6–T0.7: the Oxylabs client and the reachability test.
2. T1.5 → T2.4: the server lookup, with the estimates collected before the ARV maths.
3. T3.2: the first live import.
4. T4.0 → T4.3 → T4.4: the first scraped deals reach the sheet end to end.
5. T4.5–T4.10.
6. T4.1–T4.2, once a WhatsApp export sample arrives.

The console checkers (T1.1, T1.3, T1.4, T2.1, T2.3) are fallback only.
