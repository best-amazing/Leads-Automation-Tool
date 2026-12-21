# Tool 1 (ADU listings)

| Step | Folder | What it does |
|---|---|---|
| 1 | `1-update-skiplists/` | Writes the listings already on the sheet into the scripts (a command) |
| 2 | `2-scrape/` | One browser script per site: collects listings that meet Tool 1's criteria (an ADU keyword plus the property criteria) |
| 3 | `3-import/` | Adds the collected rows to the sheet (a command) |

Scripts in `2-scrape/`, with the site to open:

| Script | Open |
|---|---|
| `tool1-coldwellbanker.js` | coldwellbanker.com |
| `tool1-craigslist.js` | craigslist.org |
| `tool1-creativelisting.js` | creativelisting.com (signed in) |
| `tool1-crexi.js` | crexi.com |
| `tool1-investorlift.js` | investorlift.com (signed in) |
| `tool1-propwire.js` | propwire.com (signed in) |
| `tool1-realtor-ohio.js` | realtor.com (Ohio only) |
| `tool1-realtor.js` | realtor.com |
| `tool1-redfin-ohio.js` | redfin.com (Ohio only) |
| `tool1-redfin.js` | redfin.com |
| `tool1-zillow-ohio.js` | zillow.com (Ohio only) |
| `tool1-zillow.js` | zillow.com |

Each script's header has its own notes and settings.
