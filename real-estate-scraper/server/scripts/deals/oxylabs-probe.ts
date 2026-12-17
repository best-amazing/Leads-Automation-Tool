// Reachability test (task T0.7): can Oxylabs read each deal source and see listings?
//
//   npm run deals:probe                     # every site
//   npm run deals:probe -- zillow redfin    # chosen sites
//   npm run deals:probe -- --no-render      # cheaper, no JS rendering
//   npm run deals:probe -- --no-cache       # ignore today's cache
//
// For each site it fetches one Columbus/Ohio listings page (or, where the
// listings URL isn't confirmed yet, finds it with the Search API first), counts
// the listings it can see, and saves the HTML to .oxylabs-cache/probe/<site>.html
// so the parsers can be written against real pages.
//
// Result per site:
//   OK       listings found
//   EMPTY    the page loaded but no listings matched (login wall, or a new layout)
//   BLOCKED  the site returned 403/429 or a captcha page
//   ERROR    the request failed
// It stops at once if the Oxylabs quota is used up.

import * as fs from "fs";
import * as path from "path";
import {
  fetchPage,
  search,
  stats,
  OxylabsAuthError,
  OxylabsQuotaError,
} from "./oxylabs-client";
import { logOxylabsUsage } from "../../src/scrapers/shared/oxylabs";

interface Site {
  name: string;
  /** Listings page to fetch. */
  url?: string;
  /** Used when url is missing: the first result on this domain is fetched. */
  discover?: { query: string; domain: string };
  /** Each unique match counts as one listing. */
  listing: RegExp;
  note?: string;
}

const SITES: Site[] = [
  {
    name: "zillow",
    url: "https://www.zillow.com/columbus-oh/duplex/",
    listing: /"zpid":"?(\d{5,})/g,
  },
  {
    name: "redfin",
    url: "https://www.redfin.com/city/4664/OH/Columbus/filter/property-type=multifamily,max-price=300k",
    listing: /\/OH\/[A-Za-z-]+\/[^"'\s]+\/home\/(\d+)/g,
  },
  {
    name: "realtor",
    url: "https://www.realtor.com/realestateandhomes-search/Columbus_OH/type-multi-family-home/price-na-300000",
    listing: /"property_id":"(\d+)"/g,
  },
  {
    name: "propwire",
    url: "https://propwire.com/search?filters=%7B%22state%22%3A%22OH%22%2C%22city%22%3A%22Columbus%22%7D",
    listing: /\/realestate\/([^"'\s?#]+)/g,
    note: "may need a login",
  },
  {
    name: "craigslist",
    url: "https://columbus.craigslist.org/search/rea?query=duplex&max_price=300000",
    listing: /\/rea\/d\/[^"'\s]+\/(\d{9,})\.html/g,
  },
  {
    name: "investorlift",
    url: "https://investorlift.com/marketplace/",
    listing: /marketplace\/deal\/(\d+)/g,
    note: "contacts need a login",
  },
  {
    name: "creativelisting",
    url: "https://www.creativelisting.com/listings?state=OH",
    listing: /\/listing\/([a-z0-9-]{8,})/g,
  },
  {
    name: "offermarket",
    // The full /listings-directory is 9.6 MB; one state page is enough to count listings
    url: "https://www.offermarket.us/listings-directory",
    listing: /\/listings\/([A-Za-z0-9-]+-OH-\d{5}-USA)/g,
    note: "also readable without a proxy",
  },
  {
    name: "newwestern",
    url: "https://marketplace.newwestern.com/",
    listing: /\/deal\/([A-Za-z0-9-]{6,})/g,
  },
  {
    name: "biggerpockets",
    // Classifieds is a forum; its topics are the listings
    url: "https://www.biggerpockets.com/forums/517-classifieds",
    listing: /\/forums\/517[^"'\s]*\/topics\/(\d+[A-Za-z0-9-]*)/g,
  },
  {
    name: "wadzoo",
    url: "https://app.wadzoo.com/",
    listing: /\/(?:property|properties|listing|deal)s?\/([A-Za-z0-9-]{4,})/g,
  },
  {
    name: "louisvillewh",
    url: "https://www.louisvillewholesalehouses.com/go/investment-properties/",
    listing: /\/(?:property|properties|listing|deal)s?\/([A-Za-z0-9-]{4,})/g,
  },
  {
    // dealdepot.com is a parked domain; the real Deal Depot site isn't known yet
    name: "dealdepot",
    discover: { query: "Deal Depot Louisville wholesale properties", domain: "dealdepot" },
    listing: /\/(?:property|properties|listing|deal)s?\/([A-Za-z0-9-]{4,})/g,
  },
];

const OUT_DIR = path.resolve(__dirname, "../../.oxylabs-cache/probe");
const BLOCK_SIGNS = /captcha|px-captcha|access denied|are you a human|perimeterx|cf-challenge/i;

interface Row {
  site: string;
  status: "OK" | "EMPTY" | "BLOCKED" | "ERROR" | "SKIPPED";
  http: number | "";
  listings: number;
  bytes: number;
  url: string;
  detail: string;
}

async function probe(site: Site, render: boolean, noCache: boolean): Promise<Row> {
  const row: Row = { site: site.name, status: "ERROR", http: "", listings: 0, bytes: 0, url: site.url ?? "", detail: site.note ?? "" };

  let url = site.url;
  if (!url && site.discover) {
    const hits = await search(site.discover.query, 10, { noCache });
    url = hits.find((h) => h.url.includes(site.discover!.domain))?.url;
    if (!url) {
      row.status = "SKIPPED";
      row.detail = `Search API found no ${site.discover.domain} page`;
      return row;
    }
    row.url = url;
  }

  const page = await fetchPage(url!, { render, noCache });
  row.http = page.statusCode;
  row.bytes = page.html.length;
  fs.writeFileSync(path.join(OUT_DIR, `${site.name}.html`), page.html);

  const ids = new Set<string>();
  for (const m of page.html.matchAll(site.listing)) ids.add(m[1]);
  row.listings = ids.size;

  if (page.statusCode === 403 || page.statusCode === 429 || (ids.size === 0 && BLOCK_SIGNS.test(page.html))) {
    row.status = "BLOCKED";
  } else if (ids.size > 0) {
    row.status = "OK";
  } else {
    row.status = "EMPTY";
  }
  return row;
}

async function main() {
  const args = process.argv.slice(2);
  const render = !args.includes("--no-render");
  const noCache = args.includes("--no-cache");
  const wanted = args.filter((a) => !a.startsWith("--"));
  const sites = wanted.length ? SITES.filter((s) => wanted.includes(s.name)) : SITES;
  if (!sites.length) {
    console.error(`Unknown site. Choose from: ${SITES.map((s) => s.name).join(", ")}`);
    process.exit(1);
  }
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const rows: Row[] = [];
  for (const site of sites) {
    process.stdout.write(`${site.name.padEnd(16)} … `);
    try {
      const row = await probe(site, render, noCache);
      rows.push(row);
      console.log(`${row.status} (${row.listings} listings, HTTP ${row.http || "-"})`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      rows.push({ site: site.name, status: "ERROR", http: "", listings: 0, bytes: 0, url: site.url ?? "", detail: msg });
      console.log(`ERROR ${msg}`);
      if (err instanceof OxylabsQuotaError || err instanceof OxylabsAuthError) {
        console.error("\nStopping: fix the Oxylabs account before probing further.");
        break;
      }
    }
  }

  console.log("\n| Site | Result | Listings | HTTP | Size | Note |\n|---|---|---|---|---|---|");
  for (const r of rows)
    console.log(`| ${r.site} | ${r.status} | ${r.listings} | ${r.http} | ${Math.round(r.bytes / 1024)} KB | ${r.detail.slice(0, 80)} |`);
  console.log(`\nOxylabs requests: ${JSON.stringify(stats())}`);
  logOxylabsUsage();
  console.log(`Saved HTML: ${OUT_DIR}`);
  fs.writeFileSync(path.join(OUT_DIR, "report.json"), JSON.stringify(rows, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
