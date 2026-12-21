# List #5: Creative Finance Deals

| Step | Folder | What it does |
|---|---|---|
| 1 | `1-update-skiplists/` | Writes the homes already on List #5 into the scripts (a command) |
| 2 | `2-scrape/` | Browser scripts that collect creative-finance candidates |
| 3 | `3-import/` | Checks every row against List #5's rules and adds the ones that pass |

Scripts in `2-scrape/`:

| Script | Open | Finds |
|---|---|---|
| `list5-coldwellbanker.js` | coldwellbanker.com | Same as Zillow |
| `list5-craigslist.js` | craigslist.org (one city site at a time) | Same as Zillow |
| `list5-crexi.js` | crexi.com | Same as Zillow |
| `list5-propwire.js` | propwire.com (signed in) | Same as Zillow |
| `list5-redfin.js` | redfin.com | Same as Zillow |
| `list5-zillow.js` | zillow.com | Homes whose description offers owner financing, land contract, rent to own, assumable loans and similar, 4+ beds, 2+ baths |
| `list5-creativelisting.js` | creativelisting.com (signed in) | Subject-to and seller-finance deals |

These are the same seven sites the server pipeline uses for List #5. The scripts
only gather candidates. The import applies the full rules.
