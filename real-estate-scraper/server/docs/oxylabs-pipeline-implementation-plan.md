# One Oxylabs pipeline: Tool 1, $200k Tool 2 and Automated Deal Sourcing

Task sheet: [task-sheet.md](task-sheet.md). The deal rules, columns, importer and ranking are covered in [deal-sourcing-implementation-plan.md](deal-sourcing-implementation-plan.md); this plan doesn't repeat them.

## Goal

All three sheets are filled by one server worker, with no browser console runs:

| Sheet | Tab | Fed by |
|---|---|---|
| Sheet 1 | Eddy Property Research Tool 1 | ADU keyword leads from listing sites |
| Sheet 2 | Eddy Property under200k_Tool2 | Leads under $200k that meet the strict criteria |
| Deals | Automated Deal Sourcing | Off-market duplex+ deals from wholesaler marketplaces, checked on Zillow and valued on 2+ sites |

Each site is reached the cheapest way that works:
1. **Direct**, when a plain server request returns the data.
2. **Oxylabs**, when the site blocks servers.
3. **A saved login token**, when the data sits behind an account. Oxylabs can't log in for us.

Facebook groups, Facebook Marketplace and WhatsApp stay manual: paste or export, then parse (T4.1, T4.2).

## What's there today

### Sheets 1 and 2 already run on the server

`npm run scrape:adu-research` (`src/scrapers/property-purchase-research/scripts/run-adu-research.ts`) runs one source after another. Each source finds candidates and queues them on the BullMQ `descriptionQueue` (Redis). `description-worker.ts` fetches each listing's description and school data. Then `core/lead-router.ts` writes the lead to Tool 1 (ADU keyword) and/or Tool 2 (strict criteria). `run-adu-research-cron.ts` is the long-running worker: it starts a run whenever the last one has finished (every 10 minutes by default) and sends failure alerts to ntfy or a webhook.

How each source gets its pages:

| Source (`sources/*-adu.scraper.ts`) | Base scraper | Access today | Works now? |
|---|---|---|---|
| Zillow | `zillow/zillow.scraper.ts` | Oxylabs: search pages and detail pages | Yes. The probe saw 41 listings |
| Redfin | `redfin/redfin.scraper.ts` | Oxylabs: `stingray/api/gis`, AVM, `belowTheFold` (schools), detail page, CSV | Yes. The probe saw 41 listings |
| Craigslist | `oxylabsFetch` from the Zillow scraper | Oxylabs | Page loads but finds nothing; probably the www/area URL change |
| Coldwell Banker | `coldwellbanker.scraper.ts` | Oxylabs (`shared/oxylabs.ts`) | Not re-tested |
| Realtor.com | `realtor/realtor.scraper.ts` | Playwright solves Kasada, then a `PROXY_URLS` tunnel. No Oxylabs | Oxylabs is blocked on its HTML, but the GraphQL API works directly (see below) |
| Crexi | `crexi.scraper.ts` | Playwright + proxy | Not re-tested |
| Creativelisting | `creative-listing.scraper.ts` | Its `/api/deals` with Cognito tokens (`CL_*` in `.env`) | Not re-tested |
| Offmarket | `offmarket.scraper.ts` | Playwright + proxy | Not re-tested |
| Propwire | `propwire/propwire.scraper.ts` (registry only) | `api.propwire.com` + `PROPWIRE_BEARER_TOKEN`, Oxylabs for HTML | **Not in the Tool 1 run.** Tool 1 Propwire leads only come from the browser script |

The browser scripts in `scripts/browser-scrape/tool-1-adu-listings/2-scrape/` and `scripts/browser-scrape/tool-2-under-200k/2-scrape/` copy the same criteria. They're the fallback whenever a server source is down.

### Seven separate Oxylabs clients

| Where | Auth | Notes |
|---|---|---|
| `src/scrapers/shared/oxylabs.ts` | Basic | Retries, per-scope cooldown, rate-limit test. Used by the Zillow scraper and Coldwell Banker |
| `src/scrapers/zillow/zillow.scraper.ts` `oxylabsFetch` | via the shared client | Exported; also used by Craigslist ADU and the description worker |
| `src/scrapers/redfin/redfin.scraper.ts` | Basic, own copy | Adds a render on/off switch |
| `src/scrapers/zillow/zillow.address.enricher.ts` | Basic, own copy | Address → Zillow property |
| `src/scrapers/redfin/redfin.address.enricher.ts` | Basic, own copy | Address → Redfin property, AVM, schools |
| `src/scrapers/propwire/propwire.scraper.ts` `oxylabsFetchHtml` | own copy | |
| `src/scrapers/loopnet/loopnet.scraper.ts` | own copy | Not part of these sheets |
| `scripts/deals/oxylabs-client.ts` | Bearer key, then Basic | Disk cache, request counters, Search API. Switches to Basic when the key's quota runs out (added 2026-12-17) |

**Account state (2026-12-17):** `OXYLABS_USERNAME`/`OXYLABS_PASSWORD` work. `OXYLABS_API_KEY` is on a plan whose quota is used up, and that plan is also the only way into the Search API. Every `src/` client uses Basic auth, so the sheet 1 and 2 pipeline can run today.

### Deal sourcing today

| Stage | Built as | Where |
|---|---|---|
| 1. Sources → candidates CSV | Browser scripts for Craigslist, InvestorLift and OfferMarket. OfferMarket also runs from Node | `scripts/browser-scrape/automated-deal-sourcing/` |
| 2a. Zillow check (off market, schools, Zestimate) | Browser script | `deals-zillow-checker.js` |
| 2b. Estimates (Zillow → Redfin → Realtor → Propwire) | Browser script | `deals-estimates.js` |
| 3. Import, rules, ranking | Server | `npm run deals:import` (`scripts/deals/import-deals-csv.ts`) |
| Reachability probe | Server | `npm run deals:probe` |

## Access per site

The probe and direct tests were run on 2026-12-16 and 2026-12-17.

### Listing sites used for sheets 1 and 2 and for estimates

| Site | Direct (no proxy) | Through Oxylabs | Use |
|---|---|---|---|
| Zillow | 403 (PerimeterX) | OK | Oxylabs |
| Redfin | `gis` search OK. Details, schools and region lookup 403 | OK | `gis` direct, the rest through Oxylabs. Either way works for `gis`; going direct saves requests |
| Realtor.com | GraphQL `frontdoor/graphql` OK: search (`ConsumerSearchQuery`), full descriptions, and schools from the detail query (`home(property_id){ nearby_schools }`). HTML pages 429 | HTML blocked | Direct GraphQL. Replaces Playwright and Kasada |
| Propwire | API 403 without a token | Page loads, no listings without a login | `PROPWIRE_BEARER_TOKEN`, with Oxylabs only if the API blocks the server |

### Deal sources

| Source | Markets | Direct | Through Oxylabs | Use |
|---|---|---|---|---|
| OfferMarket (offermarket.us) | All | OK: directory + `/_next/data/<buildId>/listings/<slug>.json` | OK | Direct. Ohio test: 488 listings, 1 candidate. All markets: 1,463 listings, 5 candidates |
| Craigslist ("wholesale", "off market", "investor special", "cash only") | All | Blocked | Loads, 0 results with the old URL | Oxylabs, after fixing the URL |
| Deal Depot (dealdepot.biz) | Louisville | OK: WordPress with `/available-deals/` and one page per property | Not tested | Direct |
| BiggerPockets Classifieds (`/forums/517-classifieds`) | All | 403 (Cloudflare) | OK: 25 topics | Oxylabs. Posts are forum text, so keyword and address parsing is needed |
| BiggerPockets Pocket Listings | All | 403 | Not found at `/pocket_listings` | Find the URL; probably a Pro/login feature |
| InvestorLift | All | Marketplace API needs a login | No listings without a login | Saved session or the existing Playwright scraper. "Get address" is limited and notifies the seller; keep it off |
| Creativelisting | All | 403 anonymous | No listings | The existing Cognito API scraper |
| New Western (marketplace.newwestern.com, incl. the Indianapolis office) | All, Indianapolis | API `marketplace-v3-api.newwestern.com` 403 without a session. The office page only shows past case studies | No listings | Login token (account needed) |
| Wadzoo (app.wadzoo.com) | All | API answers 401 | No listings | Login token (account needed) |
| Louisville Wholesale Houses | Louisville | Buyers-list signup only | Blocked | Email intake |
| Filmore Holdings (Ohio: Cleveland, Akron, Columbus, Dayton, Cincinnati) | OH | Buyers list via BiggerPockets | n/a | Email intake |
| Flip Indy Investments | Indianapolis | Website not known yet | n/a | Find the site; probably email intake |
| BuyBox LLC (Pittsburgh) | PA | Phone (412) 347-7456 | n/a | Manual; enter deals through the post parser |
| Facebook groups and Marketplace | All | Never scraped | n/a | Paste into the post parser (T4.2) |

## Design

### One Oxylabs client

Merge the seven copies into `src/scrapers/shared/oxylabs.ts` and have every scraper and deals script import it. It keeps the existing retries and per-scope cooldown, and adds the following from `scripts/deals/oxylabs-client.ts`:
- Both auth methods: the key first, then username/password when the key's quota is used up.
- The `render` switch: HTML vs JavaScript rendering, which costs more.
- An optional disk cache by URL and day, for detail pages that are read again within a day.
- Request counters per source, printed after each run, plus a daily cap (`OXYLABS_DAILY_BUDGET`). Once the cap is reached, sources pause instead of failing.
- A `direct-first` mode: try a plain fetch, and use Oxylabs only on 403/429 or a bot page.

The Search API wrapper stays in the deals client, because only the key's plan includes it.

### Sheets 1 and 2

The pipeline shape stays: sources → description queue → lead router. The changes:
1. Realtor switches to direct GraphQL: search with descriptions, then a detail query for schools. This drops Playwright, Kasada and `PROXY_URLS` from the run.
2. Redfin calls `gis` directly and falls back to Oxylabs. Details and schools stay on Oxylabs, so every Redfin lead gets its school rating, which the Node console runs couldn't.
3. Propwire joins the Tool 1 run as `sources/propwire-adu.scraper.ts`, using the token.
4. Craigslist gets the new URL scheme.
5. A parity check runs the server sources and the browser scripts on the same market, and compares counts and rejects. This catches criteria that have drifted apart; the browser scripts copy the rules by hand.
6. After a week of clean runs, the browser scripts become the documented fallback only.

### Deal sourcing on the server

```
scripts/deals/sources/<source>.ts   → candidates CSV per source, market order, skips the deals tab
npm run deals:scrape -- <source|all> → merges them into deals-candidates.csv           (T4.0)
npm run deals:lookup                 → Zillow check, then Zillow / Redfin / Realtor / Propwire estimates
                                       (scripts/deals/lookup-estimates.ts, T1.5 + T2.4; replaces
                                        deals-zillow-checker.js and deals-estimates.js)
npm run deals:import                 → rules, ARV, equity, ranking, sheet               (exists)
npm run deals:run                    → all three in order
```

- The lookup reuses `zillow.address.enricher.ts` and `redfin.address.enricher.ts`. They already turn an address into a property page, Zestimate, Redfin AVM and schools through Oxylabs, using each site's own search. The Oxylabs Search API, which the earlier plan used to find addresses, isn't needed. Realtor's estimate comes from the GraphQL detail query (direct). Propwire's comes from its API with the token.
- The rules stay in `scripts/deals/deal-rules.ts`, and the importer re-checks everything.
- Login sources (InvestorLift, New Western, Wadzoo, Creativelisting, Propwire) read tokens from `.env`. Each source reports "token expired" in the run summary rather than failing the whole run. Refreshing a token is one documented step: capture it from a logged-in browser. Creativelisting refreshes itself with `CL_REFRESH_TOKEN`.
- Email-only wholesalers (Louisville WH, Filmore Holdings, Flip Indy, Deal Depot's list if used) go to one inbox. Their emails are pasted, or later forwarded, into the T4.2 post parser.

### Scheduling

One worker process (the existing `run-adu-research-cron.ts`, extended) runs:
- The Tool 1/Tool 2 loop, as today.
- `deals:run` once a day, before the team starts, so the daily target of 30 is reported in the morning.

Both share the Oxylabs budget and the ntfy/webhook alerts. The run summary lists, per source: requests used, candidates, rows written, and any blocked or expired-token sources.

## Order of work

1. Shared client, auth and counters (O0). Everything else depends on it.
2. Re-run sheets 1 and 2 on the server and fix what fails: Craigslist URL, Realtor switch, Propwire source, parity check (O1).
3. Zillow check and estimates on the server (O2). This takes the browser out of the deals flow for every source.
4. Deal sources, public ones first: OfferMarket, Deal Depot, Craigslist, BiggerPockets Classifieds. Then login sources as accounts allow (O3).
5. Daily schedule, alerts and the budget (O4).

## Risks and limits

- **Cost.** Zillow is the expensive one. Tool 1 reads a detail page per candidate, and most candidates are already in the 18,000-row sheet. Skip known listings before the detail fetch (the dedupe store already holds the keys), cache detail pages, and enforce the daily cap.
- **Two Oxylabs plans.** The key's plan (with the Search API) is out of quota; page fetches run on the username/password plan. Decide whether to keep both. The Search API is only needed to find unknown URLs, such as Flip Indy's site.
- **Login tokens expire.** Expect a few minutes of token refresh per site per month. Sites may also object to automated use of logged-in accounts; check each site's terms before automating it.
- **Direct access can stop working.** Realtor GraphQL, Redfin `gis`, OfferMarket and Deal Depot work without a proxy today. `direct-first` falls back to Oxylabs automatically when they start blocking.
- **InvestorLift "Get address"** is limited to 5 a day and notifies the seller. It stays off unless the team asks for it.
- **Secrets** (Oxylabs, proxy, tokens) stay in `.env`, which git ignores. Never put them in docs or commit them.
