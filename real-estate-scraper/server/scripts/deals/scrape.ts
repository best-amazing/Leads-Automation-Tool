// scripts/deals/scrape.ts
// ─────────────────────────────────────────────────────────────────────────────
// Stage 1 on the server (task O3.1 / T4.0): runs the deal sources and writes
// one candidates CSV for `npm run deals:lookup`.
//
//   npm run deals:scrape -- all
//   npm run deals:scrape -- offermarket --states OH --max 200
//   npm run deals:scrape -- offermarket,craigslist --out data/deals/today.csv
//
// Options:
//   --states OH,IN   only these states (default: every target market)
//   --max N          most listings each source reads (default 2000)
//   --no-cache       ignore the day's page cache
//   --out FILE       output path (default data/deals/candidates-<date>.csv)
//
// Every request goes through src/scrapers/shared/oxylabs.ts (plain first
// where the site allows it, Oxylabs when it refuses). Rows from different
// sources that point at the same property are kept once.
// ─────────────────────────────────────────────────────────────────────────────
import "dotenv/config";
import "../../src/utils/env-files-init";
import * as fs from "fs";
import * as path from "path";
import { CANDIDATE_COLUMNS, DealRow, writeDealCsv } from "./deal-columns";
import { DealSource, SourceOptions } from "./sources/common";
import { offermarket } from "./sources/offermarket";
import { craigslist } from "./sources/craigslist";
import { investorlift } from "./sources/investorlift";
import { biggerpockets } from "./sources/biggerpockets";
import { dealdepot } from "./sources/dealdepot";
import { bpClassifieds } from "./sources/bp-classifieds";
import { creativelisting } from "./sources/creativelisting";
import { logOxylabsUsage } from "../../src/scrapers/shared/oxylabs";
import { todayEastern } from "./deal-sheet";
import { SERVER_ROOT } from "../../src/utils/server-root";
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { sheetKeys } = require(path.join(SERVER_ROOT, "scripts/sheets/console-sheet-keys"));

// OfferMarket runs last: it reads the most pages, so the faster sources
// finish first even when a run is cut short.
export const SOURCES: DealSource[] = [craigslist, investorlift, biggerpockets, bpClassifieds, dealdepot, creativelisting, offermarket];

export function dealsDataDir(): string {
  const dir = path.join(SERVER_ROOT, "data/deals");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

const fullAddress = (r: DealRow) =>
  [r.Address, r.City, [r.State, r.Zip].filter(Boolean).join(" ")].filter(Boolean).join(", ");

/** Runs the sources and returns their rows, one per property. */
export async function scrapeDeals(names: string[], opts: SourceOptions): Promise<DealRow[]> {
  const chosen = names.includes("all") ? SOURCES : SOURCES.filter((s) => names.includes(s.name));
  const unknown = names.filter((n) => n !== "all" && !SOURCES.some((s) => s.name === n));
  if (unknown.length) throw new Error(`unknown source(s): ${unknown.join(", ")}. Built: ${SOURCES.map((s) => s.name).join(", ")}`);

  const rows: DealRow[] = [];
  const seen = new Set<string>();
  for (const source of chosen) {
    console.log(`\n── ${source.label} ──`);
    try {
      const result = await source.run(opts);
      let dupes = 0;
      for (const r of result.rows) {
        // Without a street the address keys would be just "city|zip" and match
        // every other street-less listing in that ZIP, so go by the link alone.
        const keys: string[] = /\d/.test(r.Address ?? "") ? sheetKeys(fullAddress(r), r.Zip, r.Link) : [`link:${r.Link}`];
        if (keys.some((k) => seen.has(k))) { dupes++; continue; }
        keys.forEach((k) => seen.add(k));
        rows.push(r);
      }
      console.log(`[${source.name}] ${result.rows.length} candidate(s)${dupes ? `, ${dupes} duplicates of rows already kept` : ""}`);
      if (Object.keys(result.skipped).length) console.log(`[${source.name}] skipped:`, result.skipped);
    } catch (err: any) {
      console.error(`[${source.name}] failed: ${err.message}`);
    }
  }
  return rows;
}

export function parseSourceArgs(argv: string[]): { names: string[]; opts: SourceOptions; out?: string } {
  const flag = (name: string) => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const positional = argv.filter((a, i) => !a.startsWith("--") && !["--states", "--max", "--out"].includes(argv[i - 1]));
  return {
    names: (positional[0] ?? "all").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean),
    opts: {
      states: (flag("--states") ?? "").split(",").map((s) => s.trim().toUpperCase()).filter(Boolean),
      maxListings: Number(flag("--max") ?? 2000),
      noCache: argv.includes("--no-cache"),
    },
    out: flag("--out"),
  };
}

if (require.main === module) {
  (async () => {
    const { names, opts, out } = parseSourceArgs(process.argv.slice(2));
    const rows = await scrapeDeals(names, opts);
    const file = out ? path.resolve(out) : path.join(dealsDataDir(), `candidates-${todayEastern()}.csv`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, writeDealCsv(rows, CANDIDATE_COLUMNS));
    console.log(`\n${rows.length} candidate(s) → ${file}`);
    console.log(`Next: npm run deals:lookup -- "${file}"`);
    logOxylabsUsage();
  })().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}
