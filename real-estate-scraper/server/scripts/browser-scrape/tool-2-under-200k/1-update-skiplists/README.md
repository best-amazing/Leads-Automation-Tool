# Step 1: Update the skip lists (recommended)

Run before each scraping session:

```
npm run console:skiplists
```

This writes every listing already on Tool 2 (under $200k) (and in the dedupe store) into
the scripts in `../2-scrape/`, so a run skips what the sheet already has.
It doesn't scrape anything or use Oxylabs.
