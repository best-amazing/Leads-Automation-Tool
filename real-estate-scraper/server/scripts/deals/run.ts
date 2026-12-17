// scripts/deals/run.ts
// ─────────────────────────────────────────────────────────────────────────────
// The whole deal-sourcing pipeline in one command (task O2.3):
// sources → Zillow check and estimates → import into the deals tab.
//
//   npm run deals:run                          # every source, imports dry-run
//   npm run deals:run -- all --write           # every source, writes the tab
//   npm run deals:run -- craigslist --states OH --max 100
//
// Same options as deals:scrape. Without --write the import is a dry run: it
// prints what would be imported and writes nothing to the sheet.
// Files land in data/deals/: candidates-<date>.csv and checked-<date>.csv.
// ─────────────────────────────────────────────────────────────────────────────
import "dotenv/config";
import "../../src/utils/env-files-init";
import * as fs from "fs";
import * as path from "path";
import { spawnSync } from "child_process";
import { CANDIDATE_COLUMNS, writeDealCsv } from "./deal-columns";
import { scrapeDeals, parseSourceArgs, dealsDataDir } from "./scrape";
import { lookupDeals } from "./lookup";
import { todayEastern } from "./deal-sheet";
import { logOxylabsUsage } from "../../src/scrapers/shared/oxylabs";

(async () => {
  const argv = process.argv.slice(2);
  const { names, opts } = parseSourceArgs(argv);
  const write = argv.includes("--write");
  const dir = dealsDataDir();
  const day = todayEastern();

  // Hard stop: once today's cap of qualified deals is on the tab, don't scrape
  if (write) {
    const cap = spawnSync(
      process.execPath,
      ["-r", "ts-node/register/transpile-only", path.join(__dirname, "import-deals-csv.ts"), "--check-cap"],
      { stdio: "inherit" },
    );
    if (cap.status === 3) {
      console.log("Daily cap reached — skipping this run until tomorrow.");
      return;
    }
  }

  const candidates = await scrapeDeals(names, opts);
  const candFile = path.join(dir, `candidates-${day}.csv`);
  fs.writeFileSync(candFile, writeDealCsv(candidates, CANDIDATE_COLUMNS));
  console.log(`\n${candidates.length} candidate(s) → ${candFile}`);
  if (!candidates.length) { logOxylabsUsage(); return; }

  const checked = await lookupDeals(candidates);
  const checkedFile = path.join(dir, `checked-${day}.csv`);
  fs.writeFileSync(checkedFile, writeDealCsv(checked));
  const count = (v: string) => checked.filter((r) => r["Check Result"] === v).length;
  console.log(`\n${count("pass")} pass, ${count("fail")} fail, ${count("manual lookup")} manual lookup → ${checkedFile}`);
  logOxylabsUsage();

  console.log(`\n── Import${write ? "" : " (dry run; add --write to write the deals tab)"} ──`);
  const res = spawnSync(
    process.execPath,
    ["-r", "ts-node/register/transpile-only", path.join(__dirname, "import-deals-csv.ts"), checkedFile, ...(write ? [] : ["--dry-run"])],
    { stdio: "inherit" },
  );
  process.exitCode = res.status ?? 1;
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
