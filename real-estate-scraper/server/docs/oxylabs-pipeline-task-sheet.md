# Task sheet: one Oxylabs pipeline for Tool 1, $200k Tool 2 and deal sourcing

Plan: [oxylabs-pipeline-implementation-plan.md](oxylabs-pipeline-implementation-plan.md). Where a task finishes a task from [deal-sourcing-task-sheet.md](deal-sourcing-task-sheet.md), its ID is given in brackets; mark both when it's done.

Status: ☐ not started · ◐ in progress or partly built · ☑ done. Effort: S under half a day, M about a day, L several days.

## O0: Shared Oxylabs client and account

| ID | Task | Depends on | Effort | Done when | Status |
|---|---|---|---|---|---|
| O0.1 | Decide the Oxylabs account setup. The username/password plan works; the API-key plan (the only one with the Search API) is out of quota | — | S | The team decides: keep both, or one plan. `.env.example` says which variables are needed | ◐ found 2026-12-17: Basic works, the key returns QUOTA_EXCEEDED |
| O0.2 | Extend `src/scrapers/shared/oxylabs.ts` into the one client: both auth methods with switch-over on quota, a `render` switch, an optional day cache, per-source request counters, and `direct-first` mode (plain fetch, then Oxylabs on 403/429 or a bot page) | O0.1 | M | Unit tests cover the auth switch, the cooldown, the cache and the direct-first fallback | ☑ 2026-12-17. `oxylabsFetch` keeps its old signature; `oxylabsFetchDetailed` also returns `via` (oxylabs/direct/cache) and a failure reason. Options: `render`, `minContentLength`, `blockedStatuses`, `directFirst`, `cacheTtlMs`, `followRedirects`, `userAgentType`. 13 tests (`npm run test:oxylabs`, no network); live check `npm run oxylabs:check` (Zillow via Oxylabs: 82 listings; Redfin search direct, no Oxylabs request) |
| O0.3 | Point every caller at it: `redfin.scraper.ts`, `zillow.address.enricher.ts`, `redfin.address.enricher.ts`, `propwire.scraper.ts`, the Zillow `oxylabsFetch` export, `loopnet.scraper.ts`, and `scripts/deals/oxylabs-client.ts` (keep its Search API wrapper) | O0.2 | M | `grep -r "realtime.oxylabs.io"` finds only the shared client, and the existing scrapers still pass their checks | ☑ 2026-12-17. Redfin scraper, Redfin and Zillow address enrichers, Propwire, LoopNet and the deals `fetchPage` all use the shared client; the deals client keeps only its Search API wrapper. New client options keep each caller's old behaviour: `retryOn403: false` (a 403 is final for Redfin, Propwire and the enrichers), `targetHeaders` (Redfin autocomplete XHR headers), `extraPayload`/`extraContext` (Propwire cookie and `wait_for_selector`, LoopNet `load_images`, `timeout_s`, `residential`). Redfin gis/gis-csv now try a direct request first. Pages with a non-200 status are never cached. Only `scripts/test-coldwellbanker.ts`, a manual probe script, still calls Oxylabs on its own. Checks: 16/16 client tests; live Redfin and Zillow estimates for 4223 Bucyrus Ave (Redfin $103,677, Zestimate $139,200); deals `fetchPage` on Deal Depot (200) |
| O0.4 | Daily request cap (`OXYLABS_DAILY_BUDGET`) and a usage line in every run summary (requests per source, cache hits, failures) | O0.2 | S | A run that reaches the cap stops new Oxylabs calls, finishes cleanly and says so | ☑ 2026-12-17. The cap is counted per UTC day in `.oxylabs-cache/usage-<date>.json`. The usage line prints at the end of every ADU run (and so every cron run), every 30 minutes from the description worker, and at the end of `deals:probe`. Later deals scripts call `logOxylabsUsage()` the same way |
| O0.5 | Reachability probe for every site | — | S | A table shows what each site gives through Oxylabs | ☑ `npm run deals:probe`, 2026-12-17 [T0.7] |

## O1: Sheets 1 and 2 on the server

| ID | Task | Depends on | Effort | Done when | Status |
|---|---|---|---|---|---|
| O1.1 | Run `npm run scrape:adu-research` for Ohio with the working Oxylabs login. Record per source: candidates, leads written to Tool 1 and Tool 2, requests used | O0.1 | S | A table of results per source; failing sources listed | ☐ |
| O1.2 | Zillow source: skip listings already in the dedupe store before the detail fetch, and cache detail pages | O0.2, O1.1 | S | Requests per new lead drop, measured on an Ohio run | ☐ |
| O1.3 | Redfin source: `gis` search with `direct-first`; details and `belowTheFold` schools through Oxylabs, so every lead has a school rating | O0.2, O1.1 | S | An Ohio run writes Redfin leads with school ratings | ☐ |
| O1.4 | Realtor source: replace Playwright/Kasada/`PROXY_URLS` with direct GraphQL. Search with `ConsumerSearchQuery` (descriptions included), schools from `home(property_id){ nearby_schools }`. Oxylabs only as a fallback | O0.2 | M | An Ohio run writes Realtor leads with schools and starts no browser | ☐ |
| O1.5 | Propwire source for Tool 1: new `sources/propwire-adu.scraper.ts` on `api.propwire.com` with `PROPWIRE_BEARER_TOKEN`; reports an expired token instead of failing | O0.2 | M | Propwire leads reach Tool 1 from the server run | ☐ |
| O1.6 | Craigslist source: move to the www/area URL scheme (the same fix as `tool1-craigslist.js` and `tool2-craigslist.js`) | O0.2 | S | The probe and an Ohio run find Craigslist posts | ☐ |
| O1.7 | Re-test Coldwell Banker, Crexi, Creativelisting and Offmarket in the run; fix or switch off each one that fails | O1.1 | M | Each source is either writing leads or switched off with a note | ☐ |
| O1.8 | Parity check: run the server sources and the matching browser scripts on one market, then compare candidates, rejects by reason and leads written | O1.3–O1.6 | M | Differences are explained or fixed, criteria included | ☐ |
| O1.9 | Cron worker runs every source for every state with alerts on; one week of clean runs | O1.8, O0.4 | S | A week of runs without manual help, and alerts tested | ☐ |
| O1.10 | Browser scripts become the fallback only: README note on when to use them | O1.9 | S | Documented | ☐ |

## O2: Deal checks and estimates on the server

| ID | Task | Depends on | Effort | Done when | Status |
|---|---|---|---|---|---|
| O2.1 | Zillow step of `scripts/deals/lookup-estimates.ts` (`npm run deals:lookup`): the same steps as `deals-zillow-checker.js`, using `zillow.address.enricher.ts` to find the property through Zillow's own search via Oxylabs (not the Search API, which is out of quota). Tries the address forms (ranges, unit numbers), records status, high-school rating, Zestimate and units/beds/baths, and marks each row pass, fail or manual lookup | O0.3 | M | The 5 OfferMarket candidates from 2026-12-16 give the same results as the browser checker | ☐ [T1.5] |
| O2.2 | Estimate step of `lookup-estimates.ts`: Zillow Zestimate (Oxylabs), Redfin AVM (`redfin.address.enricher.ts`), Realtor estimate (GraphQL, direct), Propwire (token). Keeps the ARV order Zillow → Redfin → Realtor → Propwire | O2.1, O1.4, O1.5 | M | Passed candidates get 2+ estimates without a browser | ☐ [T2.4, T2.2] |
| O2.3 | `npm run deals:run`: scrape → lookup → import in one command, with one summary | O2.2, O3.1 | S | One command takes the sources to ranked rows on the deals tab | ☐ |

## O3: Deal sources

| ID | Task | Access | Depends on | Effort | Done when | Status |
|---|---|---|---|---|---|---|
| O3.1 | Source runner `npm run deals:scrape -- <source\|all>`: market order, dedupe against the deals tab, one `deals-candidates.csv` | — | O0.3 | S | `all` runs every built source and writes one file | ☐ [T4.0] |
| O3.2 | OfferMarket: port `deals-offermarket.js` to `scripts/deals/sources/offermarket.ts` | Direct | O3.1 | S | Matches the 2026-12-16 Node run (1,463 listings → 5 candidates) | ◐ the browser script runs from Node [T4.5] |
| O3.3 | Craigslist: the 4 search terms in every market, multi-unit, under $300k, phone/email from the post | Oxylabs | O1.6, O3.1 | M | One run over Columbus and Milwaukee gives candidates | ◐ browser script built [T4.3] |
| O3.4 | Deal Depot (dealdepot.biz): parse `/available-deals/` and each property page | Direct | O3.1 | S | Louisville candidates with address, price and beds | ☐ every deal is public on the home page (address, price, ARV, beds, baths, sqft), so no buyers-list signup is needed [T4.9] |
| O3.5 | BiggerPockets Classifieds (`/forums/517-classifieds`): read the topics, keep deal posts in target markets, parse address, price and contact | Oxylabs | O3.1 | M | A run gives candidates or a clear "no deals this week" | ◐ the probe reads 25 topics [T4.7] |
| O3.6 | BiggerPockets Pocket Listings: page through `/real-estate-listings` (filter by city/state), parse the cards (price, beds, baths, sqft, city, ZIP, auction flag), then read each deal page for the street, ARV and the provider's contact | Oxylabs (free account if the cards need a login) | O3.1 | M | Candidates from one run | ◐ found 2026-12-17: about 4,200 live listings, 350 pages. A free account (created, set to Columbus, Indianapolis, Louisville, Pittsburgh) sees deals 7 days after Pro members; Pro ($39 a month) gets them on day one and can DM any member. Map feed: `/api/v3/real_estate_listings/pins` (id, lat, lng, price only) [T4.7] |
| O3.7 | Creativelisting: map the existing Cognito API scraper's output to the candidates CSV | Login token (self-refreshing) | O3.1 | S | Candidates from one run | ◐ decision: build [T4.10] |
| O3.8 | InvestorLift: server source using a saved session or the existing Playwright scraper; `REVEAL_ADDRESSES` stays 0 | Login | O3.1 | M | Candidates from one run, rows without a contact marked "contact needed" | ◐ browser script built [T4.4] |
| O3.9 | New Western, including the Indianapolis office: source on `marketplace-v3-api.newwestern.com` with a saved session | Login | O3.1 | M | Candidates from one run | ◐ account created and email confirmed 2026-12-17. Without a login the marketplace already shows price, city, ZIP and beds; the login unlocks the street address [T4.6] |
| O3.10 | Wadzoo: source on its `/v2` API with a saved session | Login | O3.1 | M | Candidates from one run | ◐ account created 2026-12-17 (home Columbus, OH; buy box multi-family, 3 beds). The free plan only shows deals within 60 miles of home and showed none; full addresses, seller contacts and other markets need Wadzoo Pro (paid). Build only if the team pays for Pro [T4.8] |
| O3.11 | Email-only wholesalers: their deals arrive at the deal-sourcing Gmail, which the server reads (Gmail API) and puts through the post parser into the deals tab | Email | T4.2 | S per wholesaler | Each one's deals reach the deals tab through the parser | ◐ Louisville Wholesale Houses form submitted 2026-12-17 (no on-page confirmation; check for a welcome email). Flip Indy Investments and Filmore Holdings have no deal site of their own: Flip Indy posts in BiggerPockets Classifieds (covered by O3.5), and nothing was found online for Filmore. Join their lists by contacting them through BiggerPockets [T4.2, T4.9] |
| O3.11a | Email flow for wholesalers who only email deals. (1) A Gmail filter puts their emails under a "Deals" label (the team creates it, or Claude does after asking). (2) The server reads that label through the Gmail API with read-only scope: a one-time Google consent by the inbox owner, and the refresh token goes in `.env`. The Google service account that writes the sheets can't read a personal Gmail. (3) Processed message ids are stored so each email is read once. (4) The post parser (T4.2) pulls each deal out (address, price, beds/units, ARV, contact) and opens a linked deal page when the email only has a link. (5) The deals go through `deals:lookup` (Zillow off-market check, estimates) and into the Automated Deal Sourcing tab, with the wholesaler as Source and a link to the email | — | T4.2 | S | The server lists new labelled emails and one test email reaches the deals tab | ☐ |
| O3.12 | BuyBox LLC (Pittsburgh, (412) 347-7456): phone relationship; deals are entered through the post parser | Manual | T4.2 | S | Documented in the daily workflow | ☐ |
| O3.13 | Facebook groups and Marketplace: paste posts into the post parser (never scraped) | Manual | T4.2 | — | Covered by T4.2 | ☐ [T4.2] |

## O4: Schedule and operations

| ID | Task | Depends on | Effort | Done when | Status |
|---|---|---|---|---|---|
| O4.1 | Extend `run-adu-research-cron.ts` to also start `deals:run` once a day before the team starts; the two share the Oxylabs budget | O2.3, O1.9 | S | The worker runs both on schedule | ☐ |
| O4.2 | Daily summary to ntfy/webhook: Tool 1 and Tool 2 leads written, deals qualified against the target of 30, deals at ≤ 86%, Oxylabs requests used, blocked sources, expired tokens | O4.1, O0.4 | S | The summary arrives every morning | ☐ |
| O4.3 | Token refresh guide: one section per login site, saying where to copy the token from and which `.env` variable to set | O3.7–O3.10, O1.5 | S | Written in the README | ☐ |
| O4.4 | Deploy the worker (Render worker service or similar) with Redis, `.env` secrets and the Google service account | O4.1 | M | Runs unattended for a week | ☐ |

## Suggested order

1. O0.1, O0.2, O0.3, O0.4.
2. O1.1, then O1.2–O1.7 in parallel, then O1.8.
3. O3.1, O3.2, O2.1, O2.2, O2.3. This puts OfferMarket deals on the tab end to end with no browser.
4. O3.3, O3.4, O3.5, O3.7 (no account needed, or already set up).
5. O3.8, O3.9, O3.10 once the team confirms the accounts; O3.11–O3.13 with the post parser.
6. O1.9, O1.10, O4.1–O4.4.

## Open questions for the team

1. Oxylabs: keep both plans (username/password plus the API key with the Search API) or one? (O0.1)
2. A daily Oxylabs request cap to start with. (O0.4)

Settled 2026-12-17:
- New Western, Wadzoo and BiggerPockets (free) accounts exist on the deal-sourcing Gmail, which is also the inbox the server reads for buyers-list emails.
- No paid plans: no Wadzoo Pro and no BiggerPockets Pro. So Wadzoo (O3.10) stays parked, BiggerPockets Pocket Listings are read 7 days after Pro members see them (O3.6), and Filmore Holdings and Flip Indy can't be messaged on BiggerPockets (O3.11 for those two waits for another contact route).
