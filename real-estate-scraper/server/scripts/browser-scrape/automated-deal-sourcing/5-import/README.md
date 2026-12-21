# Step 5: Import into the deals tab

Save the final output of step 4 (or of step 3, if you skip the estimates) to
a file, then:

```
npm run deals:import -- "C:/path/to/deals-checked.tsv" --dry-run   # check first
npm run deals:import -- "C:/path/to/deals-checked.tsv"
```

Each row is run through the deal rules (`scripts/deals/deal-rules.ts`):

- **qualified**: added to the tab
- **needs review**: not added; the missing fields are listed
- **rejected**: not added; the broken rules are listed

Repairs are set at $50,000. ARV, equity, All-In/ARV and the ≤ 86% flag are
worked out here, and the tab is re-sorted by highest equity. Deals already on
the tab are skipped.

The importer is `scripts/deals/import-deals-csv.ts`, shared with the server
pipeline.

Each new deal gets its **Deed Transfer Date** from public records (ATTOM,
then Ohio's parcel service; no Oxylabs). The **Zillow, Redfin, Realtor and
Propwire Link** columns come from steps 3 and 4.

To fill those columns on deals already on the tab (cells already filled are
left alone):

```
npm run deals:import -- --backfill "C:/path/to/deals-checked.tsv" --dry-run
npm run deals:import -- --backfill "C:/path/to/deals-checked.tsv"
```

The file is optional: without it, only the deed dates and Realtor links are
looked up. With it, the links are taken from the rows whose address matches.
