import * as fs from "fs";
import * as path from "path";
import { logger } from "../../../utils/logger";
import { AduResearchListing } from "./adu-research.parser";

const CSV_COLUMNS = [
  { header: "Date Found", field: "dateFound" },
  { header: "Owner", field: "owner" },
  { header: "Source", field: "source" },
  { header: "Listing Status", field: "status" },
  { header: "Days on Market", field: "daysOnMarket" },
  { header: "Address", field: "address" },
  { header: "Zip", field: "zip" },
  { header: "Price", field: "price" },
  { header: "Beds", field: "bedrooms" },
  { header: "Baths", field: "bathrooms" },
  { header: "SqFt", field: "squareFeet" },
  { header: "Lot Size (acres)", field: "lotSqft" },
  { header: "Property Owner", field: "ownerName" },
  { header: "Phone Number", field: "ownerPhone" },
  { header: "Email address", field: "ownerEmail" },
  { header: "Units", field: "units" },
  { header: "Total Bedrooms", field: "totalBedrooms" },
  { header: "Year Built", field: "yearBuilt" },
  { header: "School Rating", field: "schoolRating" },
  { header: "Deed Transfer Date", field: "deedTransferDate" },
  { header: "Matched Keyword", field: "matchedKeyword" },
  { header: "Link", field: "url" },
  { header: "Description Preview", field: "description" },
] as const;

// ── Helpers ────────────────────────────────────────────────────────────────

function csvEscape(val: unknown): string {
  if (val == null || val === "") return "";
  const str = String(val);
  if (str.includes(",") || str.includes('"') || str.includes("\n")) {
    return '"' + str.replace(/"/g, '""') + '"';
  }
  return str;
}

/**
 * Address shown in CSV / sheet output. When the source exposes no street
 * address (craigslist hides them behind .mapaddress), fall back to the
 * listing title so every row carries human-readable context. Map-pin
 * coordinates are the last resort only (no title either). This is purely a
 * display transform — listing.address stays untouched internally, so dedup
 * keys remain URL-based and deed lookups don't fire on headline text.
 */
export function displayAddress(
  listing: Pick<
    AduResearchListing,
    "address" | "latitude" | "longitude" | "title"
  >,
): string {
  if (listing.address) return listing.address;
  const title = listing.title?.trim();
  if (title) return title;
  if (listing.latitude != null && listing.longitude != null) {
    return `${listing.latitude.toFixed(6)}, ${listing.longitude.toFixed(6)}`;
  }
  return "";
}

function mapRow(listing: AduResearchListing): string {
  return CSV_COLUMNS.map((col) => {
    if (col.field === "description") {
      const context = extractKeywordContext(
        listing.description,
        listing.matchedKeyword,
      );
      return csvEscape(context.replace(/\n/g, " "));
    }
    if (col.field === "price") {
      return listing.price != null ? `$${listing.price.toLocaleString()}` : "";
    }
    if (col.field === "address") {
      return csvEscape(displayAddress(listing));
    }
    if (col.field === "dateFound") {
      return new Date().toLocaleDateString();
    }
    if (col.field === "owner") {
      return "Eddy Ephraim";
    }
    if (col.field === "matchedKeyword") {
      const kw = listing.matchedKeyword;
      return csvEscape(typeof kw === "string" ? kw : (kw as any)?.name || "");
    }
    if (col.field === "lotSqft") {
      const acres =
        listing.lotSqft != null ? listing.lotSqft / 43560 : undefined;
      return acres != null ? acres.toFixed(2) : "";
    }
    const value = (listing as any)[col.field];
    return csvEscape(value);
  }).join(",");
}

export function extractKeywordContext(
  description: string | undefined,
  keyword: string | undefined,
): string {
  if (!description || !keyword) return "";
  const clean = String(description).replace(/\r?\n+/g, " ").replace(/\s+/g, " ").trim();
  const lower = clean.toLowerCase();
  const kwLower = keyword.toLowerCase();
  const idx = lower.indexOf(kwLower);
  if (idx < 0) {
    const firstDot = clean.search(/[.!?](?:\s|$)/);
    return firstDot > 0 ? clean.slice(0, firstDot + 1).trim() : clean.slice(0, 150).trim();
  }

  // Look backward from keyword to find sentence start (. ! ? ; or start of text)
  let start = 0;
  for (let i = idx - 1; i >= 0; i--) {
    const ch = clean[i];
    if (ch === "." || ch === "!" || ch === "?" || ch === ";") {
      if (ch === "." && /\d/.test(clean[i - 1] ?? "") && /\d/.test(clean[i + 1] ?? "")) {
        continue;
      }
      if (/\s/.test(clean[i + 1] ?? "")) {
        start = i + 1;
        while (start < idx && /\s/.test(clean[start])) start++;
        break;
      }
    }
  }

  // Look forward from keyword to find sentence end (. ! ? ; or end of text)
  let end = clean.length;
  for (let i = idx + keyword.length; i < clean.length; i++) {
    const ch = clean[i];
    if (ch === "." || ch === "!" || ch === "?" || ch === ";") {
      if (ch === "." && /\d/.test(clean[i - 1] ?? "") && /\d/.test(clean[i + 1] ?? "")) {
        continue;
      }
      end = i + 1;
      break;
    }
  }

  let sentence = clean.slice(start, end).trim();

  if (sentence.length > 220) {
    const sLower = sentence.toLowerCase();
    const sIdx = sLower.indexOf(kwLower);
    let sStart = Math.max(0, sIdx - 60);
    let sEnd = Math.min(sentence.length, sIdx + keyword.length + 80);

    while (sStart > 0 && !/\s/.test(sentence[sStart])) sStart--;
    while (sEnd < sentence.length && !/\s/.test(sentence[sEnd])) sEnd++;

    const prefix = sStart > 0 ? "... " : "";
    const suffix = sEnd < sentence.length ? " ..." : "";
    sentence = prefix + sentence.slice(sStart, sEnd).trim() + suffix;
  }

  return sentence;
}

function today(): string {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

export function writeAduResults(
  listings: AduResearchListing[],
  outputDir: string = path.join(process.cwd(), "logs"),
): { csvPath: string; jsonPath: string } {
  fs.mkdirSync(outputDir, { recursive: true });

  const dateStr = today();
  const csvPath = path.join(outputDir, `adu-research-${dateStr}.csv`);
  const jsonPath = path.join(outputDir, `adu-research-${dateStr}.json`);

  const headerRow = CSV_COLUMNS.map((c) => c.header).join(",");
  const dataRows = listings.map((l) => mapRow(l));

  const csvContent = [headerRow, ...dataRows].join("\n");
  fs.writeFileSync(csvPath, csvContent, "utf-8");
  logger.info(
    `[adu-research] CSV written: ${csvPath} (${listings.length} rows)`,
  );

  const jsonPayload = {
    generatedAt: new Date().toISOString(),
    totalMatches: listings.length,
    listings: listings.map((l) => ({
      address: displayAddress(l),
      price: l.price,
      units: l.units,
      bedrooms: l.bedrooms,
      totalBedrooms: l.totalBedrooms,
      yearBuilt: l.yearBuilt,
      schoolRating: l.schoolRating,
      deedTransferDate: l.deedTransferDate,
      matchedKeyword: l.matchedKeyword,
      url: l.url,
      description: extractKeywordContext(l.description, l.matchedKeyword),
      city: l.city,
      state: l.state,
    })),
  };

  fs.writeFileSync(jsonPath, JSON.stringify(jsonPayload, null, 2), "utf-8");
  // This full rewrite supersedes any in-memory append cache for the same file
  if (jsonCache?.path === jsonPath) jsonCache = null;
  logger.info(
    `[adu-research] JSON written: ${jsonPath} (${listings.length} items)`,
  );

  return { csvPath, jsonPath };
}

export function writeCsvOnly(
  listings: AduResearchListing[],
  csvPath: string,
): void {
  const headerRow = CSV_COLUMNS.map((c) => c.header).join(",");
  const dataRows = listings.map((listing) => mapRow(listing));
  const csvContent = [headerRow, ...dataRows].join("\n");
  fs.writeFileSync(csvPath, csvContent, "utf-8");
  logger.info(
    `[adu-research] CSV written: ${csvPath} (${listings.length} rows)`,
  );
}

export function appendAduResult(
  listing: AduResearchListing,
  outputDir: string = path.join(process.cwd(), "logs"),
): void {
  fs.mkdirSync(outputDir, { recursive: true });

  const dateStr = today();
  const csvPath = path.join(outputDir, `adu-research-${dateStr}.csv`);
  const jsonPath = path.join(outputDir, `adu-research-${dateStr}.json`);

  if (!fs.existsSync(csvPath)) {
    const headerRow = CSV_COLUMNS.map((c) => c.header).join(",");
    fs.writeFileSync(csvPath, headerRow + "\n", "utf-8");
  }

  const dataRow = mapRow(listing);
  fs.appendFileSync(csvPath, dataRow + "\n", "utf-8");

  // Load the day's JSON once per process, then keep it in memory — re-reading
  // and re-parsing the whole file on every match made each append slower.
  if (!jsonCache || jsonCache.path !== jsonPath) {
    flushJsonCache();
    let payload = {
      generatedAt: new Date().toISOString(),
      totalMatches: 0,
      listings: [] as any[],
    };
    if (fs.existsSync(jsonPath)) {
      try {
        payload = JSON.parse(fs.readFileSync(jsonPath, "utf-8"));
      } catch {}
    }
    jsonCache = { path: jsonPath, payload };
  }
  const jsonPayload = jsonCache.payload;

  jsonPayload.listings.push({
    address: displayAddress(listing),
    price: listing.price,
    units: listing.units,
    bedrooms: listing.bedrooms,
    totalBedrooms: listing.totalBedrooms,
    yearBuilt: listing.yearBuilt,
    schoolRating: listing.schoolRating,
    deedTransferDate: listing.deedTransferDate,
    matchedKeyword: listing.matchedKeyword,
    url: listing.url,
    description: extractKeywordContext(
      listing.description,
      listing.matchedKeyword,
    ),
    city: listing.city,
    state: listing.state,
  });
  jsonPayload.totalMatches = jsonPayload.listings.length;
  jsonPayload.generatedAt = new Date().toISOString();

  // Debounced write: a burst of matches costs one serialization, not one each.
  if (!jsonFlushTimer) {
    jsonFlushTimer = setTimeout(flushJsonCache, JSON_FLUSH_MS);
    jsonFlushTimer.unref();
  }
}

const JSON_FLUSH_MS = 5_000;
let jsonCache: { path: string; payload: any } | null = null;
let jsonFlushTimer: NodeJS.Timeout | null = null;

function flushJsonCache(): void {
  if (jsonFlushTimer) {
    clearTimeout(jsonFlushTimer);
    jsonFlushTimer = null;
  }
  if (!jsonCache) return;
  try {
    fs.writeFileSync(
      jsonCache.path,
      JSON.stringify(jsonCache.payload, null, 2),
      "utf-8",
    );
  } catch (err) {
    logger.warn(`[adu-research] JSON write failed: ${err}`);
  }
}

// Synchronous write on exit so a pending debounce never drops matches.
process.on("exit", flushJsonCache);
