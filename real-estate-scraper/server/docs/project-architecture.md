# Real Estate Scraper Project Architecture

This project is an automated system for scraping off-market real estate leads from various sources, enriching them with Zillow data, scoring potential deals, and storing results in a PostgreSQL database.

## High-Level Architecture

The system follows a modular architecture with clear separation of concerns:

1. **CLI Entry Point** (`index.ts`) - Parses command-line arguments and orchestrates scraping or enrichment runs
2. **Configuration** (`src/config/index.ts`) - Centralized configuration for browser settings, scraping limits, filters, and source URLs
3. **Runner** (`src/runner.ts`) - Main orchestration logic that runs scrapers, applies enrichment, scores deals, and saves to database
4. **Scrapers** - Modular scrapers for different real estate websites
5. **Enrichment** - Address lookups on Zillow, Redfin and Realtor.com for estimates
6. **Database Layer** - Prisma-based data persistence
7. **Utilities** - Browser management, logging, and shared helpers

## Where things live

```
server/
├── index.ts                     CLI entry (npm run scrape:*)
├── src/
│   ├── server.ts, app.ts, api/  HTTP API (Docker entry: src/server.ts)
│   ├── jobs/, scrape/           scheduled scrape job and its status
│   ├── runner.ts                runs scrapers, scores deals, saves to the database
│   ├── config/  db/  types/  utils/  lib/deed-data/
│   ├── scrapers/
│   │   ├── shared/oxylabs.ts    the one Oxylabs client every scraper uses
│   │   ├── <site>/              one folder per site: <site>.scraper.ts, <site>.parser.ts,
│   │   │                        and <site>.address.enricher.ts for estimate lookups
│   │   └── property-purchase-research/   sheets 1 and 2 (Tool 1 / Tool 2) pipeline:
│   │       core/ filters/ sources/ tests/ and scripts/ (runners, cron, worker, sheet maintenance)
│   └── services/
│       ├── *-enrichment.service.ts
│       └── enrichment/          address normaliser and estimate matcher,
│                                with the per-site normalisers in site-normalizers/
├── scripts/
│   ├── console/                 browser console scripts (tool1, tool2, deals, tools …)
│   ├── sheets/                  CSV/JSON imports into the sheets, skiplists, backfills
│   ├── deals/                   deal-sourcing pipeline (rules, import, Oxylabs probe)
│   ├── checks/                  smoke checks (Oxylabs, Redis queue, inventory)
│   ├── facebook/  sessions/  misc/
├── docs/                        plans, task sheets and this file
├── prisma/                      database schema
├── data/                        git-ignored: imported batch CSVs, debug captures
└── logs/                        git-ignored: run logs and CSV/JSON outputs
```

Every runnable script has an npm script in package.json. `npm run typecheck` type-checks
`src/`, `index.ts` and `scripts/` together (tsconfig.scripts.json).

## Folder Structure and File Descriptions

### Root Level Files

- **`index.ts`** - CLI entry point that handles command-line arguments for scraping specific sources or running enrichers. Uses yargs for argument parsing and supports options like `--source`, `--max-pages`, `--max-listings`. Imports scrapers from registry and runs them via the runner.

- **`package.json`** - Node.js project configuration with scripts for different scraping sources (craigslist, facebook, crexi, etc.), database operations, and enrichment tasks. Uses TypeScript, Playwright for browser automation, Prisma for database, and various utilities.

- **`tsconfig.json`** - TypeScript configuration targeting ES2022, with strict mode enabled and includes for src/ and index.ts. `tsconfig.scripts.json` adds `scripts/` for type checking.

- **`docker-compose.yaml`** - Defines services for PostgreSQL database, Adminer (database UI), and Redis. Used for local development environment.

- **`polyfill-file.js`** - Provides a polyfill for the global `File` constructor, which is needed for some browser automation libraries. Dynamically imports fetch-blob for full implementation.

- **`facebook-session.json`** - Stores Facebook session cookies for authentication (git-ignored; create it with `npm run session:facebook`).

- **`prisma/schema.prisma`** - Prisma database schema defining the `Listing` model with fields for property details, enrichment data, and deal scoring.

### `src/` Directory

#### `config/index.ts`
Central configuration file containing all runtime settings:
- Browser configuration (user agent, viewport, stealth settings)
- Proxy settings
- Scraping limits (max pages, max listings, request delays)
- Filtering criteria (price ranges, property types, keywords, locations)
- Source URLs for different scraping targets (Craigslist cities, Crexi, LoopNet, etc.)

#### `db/`
- **`client.ts`** - Singleton Prisma client instance with global caching for development. Handles database connection pooling.

- **`repository.ts`** - Database operations layer. Provides `upsertListing` and `upsertMany` functions for saving scraped listings. Handles deduplication by URL and preserves enrichment data on updates.

#### Estimate lookups
Address → estimate lookups live next to each scraper: `src/scrapers/zillow/zillow.address.enricher.ts`, `src/scrapers/redfin/redfin.address.enricher.ts` and `src/scrapers/realtor/realtor.address.enricher.ts`. All Oxylabs traffic goes through `src/scrapers/shared/oxylabs.ts`.

#### `scrapers/`
- **`base.scraper.ts`** - Abstract base class for all scrapers. Provides common functionality like pagination, deduplication, filtering, browser management, and result limits. Subclasses implement `scrapePage` method.

- **`registry.ts`** - Registry mapping source names to scraper factory functions. Supports aliases like "craigslist" (runs all CL cities) and "all" (runs all scrapers). Used by CLI to resolve which scrapers to run.

#### Individual Scraper Modules
Each scraper module follows the same pattern with two files:

- **`<source>.scraper.ts`** - Extends `BaseScraper`, implements site-specific scraping logic including URL construction, page navigation, and retry handling.

- **`<source>.parser.ts`** - Contains parsing logic using Cheerio to extract structured data from HTML. Handles different page layouts and normalizes data to `RawListing` format.

Available scrapers:
- **`craigslist/`** - Scrapes Craigslist real estate sections for multiple cities (Milwaukee, Columbus, Cleveland, Toledo)
- **`crexi/`** - Scrapes Crexi commercial real estate listings
- **`facebook/`** - Scrapes Facebook real estate groups
- **`investorlift/`** - Scrapes InvestorLift platform
- **`loopnet/`** - Scrapes LoopNet commercial listings
- **`marketplace/`** - Scrapes Facebook Marketplace
- **`offmarket/`** - Scrapes off-market listings using AJAX "Load More" and detail page for date extraction. Applies a 30-day date filter, prioritizing the detail page date, and includes listings with missing/unparseable dates (fail-open).
- **`redfin/`** - Scrapes Redfin using the internal GIS JSON API (not HTML). Applies strict location filtering by state and a 30-day date filter. Uses AVM JSON APIs for estimate enrichment, with HTML fallback only for debugging. Handles Oxylabs proxy and XSSI guard. Location mismatches are rejected based on state code in the URL.
- **`zillow/`** - Scrapes Zillow search pages (parser + scraper). The registry exposes `zillow` so you can run it via the CLI (`--source zillow`) or with the npm script `scrape:zillow`.

#### `types/listing.ts`
TypeScript type definitions:
- `PropertyType` enum for property classifications
- `DealScore` enum for deal quality assessment
- `RawListing` interface for scraper output
- `UnderwritingResult` for scoring results
- `ListingUpsertPayload` for database operations

#### `utils/`
- **`browser.ts`** - Browser automation utilities. Creates Playwright browser instances with stealth settings, proxy support, and user agent configuration. Provides helper functions for delays and jitter.

- **`logger.ts`** - Winston-based logging configuration. Logs to console with colors and to rotating files in the `logs/` directory.

### `logs/` Directory
Contains output files from scraping runs:
- HTML snapshots for debugging (e.g., `facebook_login_error.html`)
- JSON data dumps (e.g., `craigslist_milwaukee.json`)
- Parser debug logs (e.g., `crexi_parser_debug.txt`)
- Error logs with timestamps

### `prisma/` Directory
- **`schema.prisma`** - Database schema as described above

## Data Flow

1. **CLI Execution**: `index.ts` parses arguments and calls `runScrapers` in `runner.ts`. Supports `--enrich` flag for optional enrichment runs.
2. **Scraper Orchestration**: `runner.ts` iterates through selected scrapers from `registry.ts`.
3. **Scraping**: Each scraper extends `BaseScraper` and implements `scrapePage` to extract raw listings. Redfin and Offmarket scrapers use JSON APIs and AJAX, not HTML scraping.
4. **Parsing**: Site-specific parsers convert HTML or JSON to structured `RawListing` objects. Redfin parser handles XSSI guard and enveloped fields.
5. **Filtering**: `BaseScraper` applies relevance filters based on keywords, price, location, and recency (30-day window for Redfin/Offmarket).
6. **Enrichment**: Zillow enrichment is available as a separate step via the `--enrich zillow` CLI flag. It is not run automatically after scraping.
7. **Scoring**: `runner.ts` calculates deal scores based on price vs. zestimate ratios.
8. **Storage**: `repository.ts` upserts listings to PostgreSQL via Prisma. Prisma validation is enforced (e.g., squareFeet must be a number or null).

## Key Design Patterns & Improvements

- **Factory Pattern**: `registry.ts` provides scraper factories for runtime instantiation
- **Template Method**: `BaseScraper` defines the scraping workflow with extensible `scrapePage`
- **Repository Pattern**: `repository.ts` abstracts database operations
- **Singleton**: Prisma client in `client.ts`
- **Strategy Pattern**: Different parsers for different site layouts and data sources (HTML, JSON, AJAX)
- **Observer Pattern**: Logger utility for consistent logging across modules
- **Strict Validation**: Parsers now ensure only valid data types (e.g., numbers for squareFeet) are passed to the database, preventing Prisma errors
- **Fail-Open Filtering**: Offmarket and Redfin scrapers include listings with missing/unparseable dates to avoid silent data loss

## Dependencies

- **Playwright**: Browser automation for JavaScript-heavy sites
- **Cheerio**: HTML parsing and DOM manipulation
- **Prisma**: Database ORM and migration tool
- **Winston**: Structured logging
- **Yargs**: CLI argument parsing
- **Axios**: HTTP requests for enrichment APIs
- **Puppeteer Extra**: Stealth plugins for anti-bot evasion
- **Oxylabs Proxy**: Used for Redfin GIS/AVM API access and bypassing WAF