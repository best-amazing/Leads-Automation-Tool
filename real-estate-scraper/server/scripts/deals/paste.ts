// scripts/deals/paste.ts
// ─────────────────────────────────────────────────────────────────────────────
// Deals that arrive by email, text or phone (Louisville Wholesale Houses,
// Flip Indy, Filmore, BuyBox LLC, Facebook/WhatsApp posts; tasks O3.11–O3.13,
// T4.1, T4.2): paste the email or post into a text file and run
//
//   npm run deals:paste -- data/deals/pasted.txt --source "Flip Indy"
//   npm run deals:paste -- data/deals/pasted.txt --source "Flip Indy" --write
//
// Options:
//   --source "<name>"   Source column (default "Pasted email")
//   --city / --state    Market to assume when an address has no city/state
//                       (e.g. --city Louisville --state KY)
//   --link "<url>"      Link column (e.g. the email's "view online" link)
//   --write             write the deals tab (otherwise the import is a dry run)
//
// Several emails can go in one file. Each deal is found by its street address;
// the text up to the next address is read for price, ARV, beds, baths and
// units. The contact (phone, email) is the first one in the pasted text. Then
// it is the same as deals:run: same rules, Zillow check and estimates, import.
// ─────────────────────────────────────────────────────────────────────────────
import "dotenv/config";
import "../../src/utils/env-files-init";
import * as fs from "fs";
import * as path from "path";
import { spawnSync } from "child_process";
import { CANDIDATE_COLUMNS, DealRow, writeDealCsv } from "./deal-columns";
import { lookupDeals } from "./lookup";
import { todayEastern } from "./deal-sheet";
import { dealsDataDir } from "./scrape";
import { logOxylabsUsage } from "../../src/scrapers/shared/oxylabs";
import { nodeScriptArgs } from "../../src/utils/node-script";
import {
  MAX_ASKING_PRICE, MIN_PRICE, MIN_TOTAL_BEDS, emailOf, marketGroup, phoneOf, typeOf, unitsOf,
} from "./sources/common";

const STATE_NAMES: Record<string, string> = {
  ohio: "OH", indiana: "IN", wisconsin: "WI", kentucky: "KY", pennsylvania: "PA", michigan: "MI", iowa: "IA",
};
const STREET = String.raw`(?:st|street|ave|avenue|rd|road|dr|drive|blvd|boulevard|ln|lane|ct|court|pl|place|way|pkwy|parkway|cir|circle|ter|terrace|trl|trail|hwy|highway|pike|sq|square|row|run|xing|crossing)`;
/** A street address, then optionally ", City, ST 12345" (commas optional). */
const ADDRESS_RE = new RegExp(
  String.raw`\b(\d{1,6}(?:\s?-\s?\d{1,6})?\s+(?:[NSEW]\.?\s+)?(?:[A-Za-z0-9'.]+\s+){0,3}?${STREET})\b\.?` +
    String.raw`(?:(?:\s*,\s*|\s+)([A-Za-z][A-Za-z .'-]{1,28}?))?` +
    String.raw`(?:\s*,\s*|\s+)?\b(OH|IN|WI|KY|PA|MI|IA|Ohio|Indiana|Wisconsin|Kentucky|Pennsylvania|Michigan|Iowa|[A-Z]{2}(?=\s*,?\s*\d{5}\b))?\b\.?` +
    String.raw`(?:\s*,?\s*(\d{5})(?:-\d{4})?)?`,
  "gi",
);
const NOT_A_STREET = /^\d+\s+(?:sq|square|ft|acre|units?|beds?|baths?|bedroom|bathroom|doors?|plex|days?|years?|yrs?|months?)\b/i;

/** "$185,000", "$185k", "185k" → number. */
function money(s: string | undefined): number | undefined {
  if (!s) return undefined;
  const m = s.match(/\$?\s?(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*([kKmM])?/);
  if (!m) return undefined;
  const n = Number(m[1].replace(/,/g, "")) * (m[2] ? (/k/i.test(m[2]) ? 1_000 : 1_000_000) : 1);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : undefined;
}

const AMOUNT = String.raw`(\$\s?\d[\d,]*(?:\.\d+)?\s*[kKmM]?\b|\d[\d,]*(?:\.\d+)?\s*[kK]\b)`;
const labelled = (seg: string, label: string) =>
  money(seg.match(new RegExp(String.raw`(?:${label})\s*(?:price)?\s*(?:is|of|at|:|-|=)?\s*` + AMOUNT, "i"))?.[1]);

/** Total beds: "3/1 + 2/1", "3 bed … 2 bed", "5 beds total". */
function bedsIn(seg: string, units: number): number | undefined {
  const total = seg.match(/(\d{1,2})\s*(?:beds?|br|bd|bedrooms?)\s*(?:total|combined)/i)?.[1];
  if (total) return Number(total);
  const each = [...seg.matchAll(/\b(\d{1,2})\s*(?:beds?|br|bd|bedrooms?)\b|\b(\d)\s*\/\s*\d(?:\.\d)?\b(?!\s*\/)/gi)]
    .map((m) => Number(m[1] ?? m[2]))
    .filter((n) => n > 0 && n < 20);
  if (!each.length) return undefined;
  if (/\beach\b/i.test(seg) && each.length === 1 && units > 1) return each[0] * units;
  return units > 1 && each.length > 1 ? each.reduce((a, b) => a + b, 0) : each[0];
}

interface Found { street: string; city: string; state: string; zip: string; at: number }

function findAddresses(text: string, fallback: { city: string; state: string }): Found[] {
  const out: Found[] = [];
  for (const m of text.matchAll(ADDRESS_RE)) {
    const street = m[1].replace(/\s+/g, " ").replace(/\s?-\s?/, "-").trim();
    if (NOT_A_STREET.test(street)) continue;
    const st = m[3] ? (STATE_NAMES[m[3].toLowerCase()] ?? m[3].toUpperCase()) : "";
    // A "city" picked up without a state after it is usually just the next words
    const city = st ? (m[2] ?? "").trim() : "";
    out.push({ street, city: city || fallback.city, state: st || fallback.state, zip: m[4] ?? "", at: m.index! });
  }
  // The same deal mentioned twice (subject line and body): keep the fuller one
  const best = new Map<string, Found>();
  for (const f of out) {
    const key = f.street.toLowerCase().replace(/\W+/g, " ");
    const had = best.get(key);
    if (!had || (!had.zip && f.zip) || (!had.city && f.city)) best.set(key, had ? { ...f, at: had.at } : f);
  }
  return [...best.values()].sort((a, b) => a.at - b.at);
}

export function parsePasted(
  text: string,
  o: { source: string; city?: string; state?: string; link?: string },
): { rows: DealRow[]; skipped: Array<[string, string]> } {
  const clean = text.replace(/\r/g, "").replace(/[ \t]+/g, " ");
  const found = findAddresses(clean, { city: o.city ?? "", state: (o.state ?? "").toUpperCase() });
  const phone = phoneOf(clean);
  const email = emailOf(clean);
  const rows: DealRow[] = [];
  const skipped: Array<[string, string]> = [];
  found.forEach((f, i) => {
    // From the start of the address's line ("Fourplex at 812 Oak St") to the next address
    const lineStart = clean.lastIndexOf("\n", f.at) + 1;
    const start = Math.max(lineStart, i > 0 ? found[i - 1].at + 1 : 0);
    const seg = clean.slice(start, found[i + 1]?.at ?? clean.length);
    const label = [f.street, f.city, [f.state, f.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ");
    if (!f.state) return void skipped.push([label, "no state (add --state)"]);
    if (f.zip && !marketGroup(f.state, f.zip, f.city)) return void skipped.push([label, "outside the target markets"]);
    const price =
      labelled(seg, "asking|price|purchase|buy(?:\\s*it\\s*now)?|contract|offer|list(?:ed)?|sale") ??
      money(seg.match(/\$\s?\d[\d,]*(?:\.\d+)?\s*[kKmM]?\b/)?.[0]);
    if (price == null) return void skipped.push([label, "no price found"]);
    if (price >= MAX_ASKING_PRICE || price < MIN_PRICE) return void skipped.push([label, `price $${price.toLocaleString()} out of range`]);
    const units = unitsOf(seg);
    if (!units) return void skipped.push([label, "not multi-unit"]);
    const beds = bedsIn(seg, units);
    if (beds != null && beds < MIN_TOTAL_BEDS) return void skipped.push([label, `${beds} beds`]);
    const arv = labelled(seg, "arv|after repair value");
    const repairs = labelled(seg, "repairs?|rehab|reno(?:vation)?s?(?:\\s*budget)?|est\\.?\\s*repairs?");
    const rent = labelled(seg, "rents?|rent roll|gross rents?|income");
    rows.push({
      Source: o.source,
      Address: f.street,
      City: f.city,
      State: f.state,
      Zip: f.zip,
      "Seller Name": o.source,
      "Seller Phone": phone,
      "Seller Email": email,
      "Property Type": typeOf(units),
      Units: String(units),
      Beds: beds != null ? String(beds) : "",
      Baths: seg.match(/(\d(?:\.\d)?)\s*(?:baths?|ba)\b/i)?.[1] ?? "",
      "Asking Price": String(price),
      "Seller ARV": arv ? String(arv) : "",
      Link: o.link ?? "",
      Notes: ["pasted", repairs && `repairs $${repairs.toLocaleString()}`, rent && `rents $${rent.toLocaleString()}`]
        .filter(Boolean).join("; "),
    });
  });
  return { rows, skipped };
}

function arg(argv: string[], name: string): string | undefined {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : undefined;
}

if (require.main === module) {
  (async () => {
    const argv = process.argv.slice(2);
    const flagValues = new Set(["--source", "--city", "--state", "--link"].map((f) => arg(argv, f.slice(2))).filter(Boolean));
    const file = argv.find((a) => !a.startsWith("--") && !flagValues.has(a)) ?? path.join(dealsDataDir(), "pasted.txt");
    if (!fs.existsSync(file)) {
      console.error(`No file at ${file}. Paste the email(s) into it, then run again.`);
      process.exitCode = 1;
      return;
    }
    const write = argv.includes("--write");
    const source = arg(argv, "source") ?? "Pasted email";
    const { rows, skipped } = parsePasted(fs.readFileSync(file, "utf8"), {
      source, city: arg(argv, "city"), state: arg(argv, "state"), link: arg(argv, "link"),
    });
    console.log(`[paste] ${rows.length} candidate(s), ${skipped.length} skipped`);
    for (const r of rows) console.log(`  ✓ ${r.Address}, ${r.City}, ${r.State} ${r.Zip} — $${Number(r["Asking Price"]).toLocaleString()}, ${r.Units} units, ${r.Beds || "?"} beds`);
    for (const [a, why] of skipped) console.log(`  – ${a}: ${why}`);
    if (!rows.length) return;

    const dir = dealsDataDir();
    const day = todayEastern();
    const stamp = `${day}-${Date.now().toString(36)}`;
    fs.writeFileSync(path.join(dir, `pasted-candidates-${stamp}.csv`), writeDealCsv(rows, CANDIDATE_COLUMNS));
    const checked = await lookupDeals(rows);
    const checkedFile = path.join(dir, `pasted-checked-${stamp}.csv`);
    fs.writeFileSync(checkedFile, writeDealCsv(checked));
    const count = (v: string) => checked.filter((r) => r["Check Result"] === v).length;
    console.log(`\n${count("pass")} pass, ${count("fail")} fail, ${count("manual lookup")} manual lookup → ${checkedFile}`);
    logOxylabsUsage();

    console.log(`\n── Import${write ? "" : " (dry run; add --write to write the deals tab)"} ──`);
    const res = spawnSync(
      process.execPath,
      nodeScriptArgs("scripts/deals/import-deals-csv", [checkedFile, ...(write ? [] : ["--dry-run"])]),
      { stdio: "inherit" },
    );
    process.exitCode = res.status ?? 1;
  })().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}
