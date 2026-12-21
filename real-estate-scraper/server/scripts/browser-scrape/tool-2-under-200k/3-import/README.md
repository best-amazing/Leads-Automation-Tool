# Step 3: Import into Tool 2 (under $200k)

Save what a script copied to a file (.tsv or .csv), then:

```
npm run console:import -- "C:/path/to/tool2-zillow.tsv" --dry-run   # check first
npm run console:import -- "C:/path/to/tool2-zillow.tsv"
```

Each row passes the server's criteria, ZIP and school-rating rules again
before it is written. Rows already on the sheet are skipped. The skip
lists are refreshed automatically after each import.

The importer is `scripts/sheets/import-console-csv.ts` (shared by Tool 1 and
Tool 2).
