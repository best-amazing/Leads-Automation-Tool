# Tool 2 (under $200k)

| Step | Folder | What it does |
|---|---|---|
| 1 | `1-update-skiplists/` | Writes the listings already on the sheet into the scripts (a command) |
| 2 | `2-scrape/` | One browser script per site: collects listings that meet Tool 2's criteria (under $200k) |
| 3 | `3-import/` | Adds the collected rows to the sheet (a command) |

Scripts in `2-scrape/`, with the site to open:

| Script | Open |
|---|---|
| `tool2-coldwellbanker.js` | coldwellbanker.com |
| `tool2-craigslist.js` | craigslist.org |
| `tool2-creativelisting.js` | creativelisting.com (signed in) |
| `tool2-crexi.js` | crexi.com |
| `tool2-investorlift.js` | investorlift.com (signed in) |
| `tool2-propwire.js` | propwire.com (signed in) |
| `tool2-realtor-ohio.js` | realtor.com (Ohio only) |
| `tool2-realtor.js` | realtor.com |
| `tool2-redfin-ohio.js` | redfin.com (Ohio only) |
| `tool2-redfin.js` | redfin.com |
| `tool2-zillow-ohio.js` | zillow.com (Ohio only) |
| `tool2-zillow.js` | zillow.com |

Each script's header has its own notes and settings.
