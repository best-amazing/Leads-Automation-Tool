# Browser scrape scripts

Scripts for filling each sheet by hand, from your own browser. Use them when
the automated pipelines can't run (for example while the Oxylabs quota is used
up). They use your normal browser session, not Oxylabs.

| Folder | Sheet |
|---|---|
| `tool-1-adu-listings/` | Tool 1: ADU listings |
| `tool-2-under-200k/` | Tool 2: listings under $200k |
| `list-5-creative-finance/` | List #5: Creative Finance Deals |
| `automated-deal-sourcing/` | Automated Deal Sourcing (Team JED deals tab) |

Each sheet folder holds numbered step folders. Run them in order; each has its
own README.

## Running a browser script

1. Open the site the script names (for example zillow.com) in a normal tab,
   signed in where the script says so.
2. Open DevTools (F12) → Console, paste the whole script file, press Enter.
3. Leave the tab open until the console prints "Done". Requests are spaced
   out on purpose. If the site shows a bot check, solve it in the tab and the
   script carries on.
4. The results are copied to the clipboard as tab-separated text. Paste them
   into a new text file (for example `tool1-zillow.tsv`) and import that file
   with the sheet's import step.

Every import checks each row against the server's own rules again and skips
anything already on the sheet, so importing the same file twice is safe. Add
`--dry-run` to an import to see what it would write without writing.

Other browser helpers (description fixes, backfills, request capture) stay in
`../console/`.
