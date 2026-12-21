# Step 3: Import into Tool 1 (ADU listings)

Save what a script copied to a file (.tsv or .csv), then:

```
npm run console:import -- "C:/path/to/tool1-zillow.tsv" --dry-run   # check first
npm run console:import -- "C:/path/to/tool1-zillow.tsv"
```

Each row passes the server's criteria, ZIP and school-rating rules again
before it is written. Rows already on the sheet are skipped. A Tool 1 row
that also meets Tool 2's criteria is added to Tool 2 as well. The skip
lists are refreshed automatically after each import.

The importer is `scripts/sheets/import-console-csv.ts` (shared by Tool 1 and
Tool 2).
