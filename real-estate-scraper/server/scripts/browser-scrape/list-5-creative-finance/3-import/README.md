# Step 3: Import into List #5

Save what a script copied to a file (.tsv or .csv), then:

```
npm run list5:import -- "C:/path/to/list5-zillow.tsv" --dry-run   # check first
npm run list5:import -- "C:/path/to/list5-zillow.tsv"
```

`import-list5.ts` (in this folder) runs each row through the same List #5
routing the server uses:

- a creative financing keyword that isn't negated ("no owner financing" fails)
- in the target states and ZIPs
- single family or duplex, never 3+ units
- 4+ beds and 2+ baths
- a high school rating of 3 or more. It's looked up on Redfin when the row has
  none; an unknown rating still passes.

Rows already on List #5 are skipped. The school lookup uses Oxylabs; when the
daily budget or quota is used up, the rating stays unknown and the row is
still added.
