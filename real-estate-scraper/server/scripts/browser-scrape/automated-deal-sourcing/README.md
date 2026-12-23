# Automated Deal Sourcing (Team JED deals tab)

Deals need more than scraping: each candidate is checked on Zillow, then
valued on other sites, before the import works out ARV and equity.

| Step | Folder | What it does |
|---|---|---|
| 1 | `1-update-skiplists/` | Writes the deals already on the tab into the scripts (a command) |
| 2 | `2-scrape/` | Browser scripts that collect multi-unit candidates under $300k |
| 3 | `3-zillow-check/` | Checks each candidate on Zillow: status, Zestimate, high school rating |
| 4 | `4-estimates/` | Adds the Redfin, Realtor.com and Propwire estimates; run on greatschools.org it fills a missing high school rating from the zoned school |
| 5 | `5-import/` | Applies the deal rules and adds qualified deals (a command) |

Scripts in `2-scrape/`:

| Script | Open |
|---|---|
| `deals-biggerpockets.js` | biggerpockets.com (Marketplace listings) |
| `deals-bp-classifieds.js` | biggerpockets.com (Classifieds forum) |
| `deals-craigslist.js` | craigslist.org |
| `deals-creativelisting.js` | creativelisting.com (signed in) |
| `deals-dealdepot.js` | dealdepot.biz |
| `deals-investorlift.js` | investorlift.com (signed in) |
| `deals-offermarket.js` | offermarket.us |

These are the same seven sources the server pipeline scrapes. Each script
copies its rows to the clipboard in the candidates format. Put the rows from
all of them into one file (keep a single header row) for step 3.
