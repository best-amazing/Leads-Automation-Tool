// Fills empty "Deed Transfer Date" cells in any tab of the leads spreadsheet,
// picked by tab id (gid), using ATTOM's sale detail (falling back to sales
// history). Only empty cells are written, and each row's address is re-read
// right before writing so a row that moved or changed is never overwritten.
//
//   node -r ts-node/register scripts/sheets/backfill-deeds-by-gid.js <gid> [<gid>...] [--today | --date MM/DD/YYYY] [--dry-run] [--limit N]
//   (ts-node because the fallback pipeline is TypeScript; npm run sheet:backfill-deeds does this)
const { google } = require("googleapis");
const path = require("path");
const axios = require("axios");
require("dotenv").config({ path: path.join(__dirname, "..", "..", ".env") });

const KEY_FILE = path.join(__dirname, "..", "..", "amazing-properties-447020-b2f3946f4b3e.json");
const SPREADSHEET_ID = "160skIk8n50KCid-G_aFolge7sW9LWC3ZpY1lCmIkDWk";
const ATTOM = "https://api.gateway.attomdata.com/propertyapi/v1.0.0";
const args = process.argv.slice(2);
const DRY = args.includes("--dry-run");
const LIMIT = args.includes("--limit") ? Number(args[args.indexOf("--limit") + 1]) : Infinity;
const GIDS = args.filter((a, i) => /^\d+$/.test(a) && args[i - 1] !== "--limit").map(Number);
// --today, or --date MM/DD/YYYY: only rows whose "Date Found" (or "Date Added") is that day
const ONLY_DATE = args.includes("--today") ? new Date()
  : args.includes("--date") ? new Date(args[args.indexOf("--date") + 1]) : null;
const sameDay = (cell, day) => {
  const s = String(cell ?? "").trim();
  if (!s) return false;
  const d = /^\d{4}-\d{2}-\d{2}/.test(s) ? new Date(`${s.slice(0, 10)}T12:00:00`) : new Date(s);
  return !isNaN(d) && d.getFullYear() === day.getFullYear() && d.getMonth() === day.getMonth() && d.getDate() === day.getDate();
};

const col = (i) => {
  let s = "";
  for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s;
  return s;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function split(addr) {
  const parts = addr.split(",").map((s) => s.trim()).filter(Boolean);
  if (parts.length < 2) return null;
  return { a1: parts[0], a2: parts.slice(1).join(", ") };
}

async function attom(endpoint, a) {
  try {
    const r = await axios.get(`${ATTOM}/${endpoint}`, {
      params: { address1: a.a1, address2: a.a2 },
      headers: { Accept: "application/json", apikey: process.env.ATTOM_API_KEY },
      timeout: 15000,
    });
    return r.data?.property?.[0] ?? null;
  } catch (e) {
    const st = e.response?.status;
    if (st === 401 || st === 403) throw new Error(`ATTOM rejected the API key (HTTP ${st})`);
    if (st === 429) { await sleep(5000); return attom(endpoint, a); }
    return null; // 400 "SuccessWithoutResult" etc. = not found
  }
}

// Clean up sheet-entered addresses: "1282-1284 E 141st St" → "1282 E 141st St",
// unicode dashes / bullets / non-breaking hyphens, and unit suffixes.
function clean(addr) {
  return addr
    .replace(/[‐-―−]/g, "-")
    .replace(/\s*[•|]\s*/g, ", ")
    .replace(/^(\d+)\s*-\s*\d+\b/, "$1")
    .replace(/\s+/g, " ")
    .trim();
}
const noUnit = (addr) => addr.replace(/\s*(#|apt\.?|unit|ste\.?|suite)\s*[\w-]+\s*(?=,)/i, "");

// The repo's own pipeline: Census geocode → ATTOM → OGRIP (Ohio county records).
const { enrichOneListing } = require("../../src/lib/deed-data/enrich-listings");
async function pipeline(addr) {
  const r = await enrichOneListing({ address: addr });
  const d = String(r.latestDeedTransferDate || "");
  return /^\d{4}-\d{2}-\d{2}/.test(d) ? d.slice(0, 10) : "";
}

async function deedDate(addr) {
  const c = clean(addr);
  const tries = [...new Set([c, noUnit(c)])];
  for (const t of tries) {
    const a = split(t);
    if (a) {
      const p = await attom("sale/detail", a);
      let d = p?.sale?.saleTransDate || p?.sale?.amount?.saleRecDate || p?.sale?.amount?.salerecdate || p?.sale?.salesearchdate || "";
      if (!d) {
        const h = await attom("saleshistory/detail", a);
        d = ((h?.salehistory ?? h?.saleHistory ?? [])
          .map((x) => x.saleTransDate || x.amount?.saleRecDate || x.amount?.salerecdate)
          .filter(Boolean).sort().reverse()[0]) || "";
      }
      if (/^\d{4}-\d{2}-\d{2}/.test(d)) return d.slice(0, 10);
    }
    try {
      const d = await pipeline(t);
      if (d) return d;
    } catch (e) {
      if (/API key/i.test(e.message)) throw e;
    }
  }
  return "";
}

(async () => {
  if (!GIDS.length) {
    console.error("Usage: node scripts/backfill-deeds-by-gid.js <gid> [<gid>...] [--dry-run] [--limit N]");
    process.exit(1);
  }
  const auth = new google.auth.GoogleAuth({ keyFile: KEY_FILE, scopes: ["https://www.googleapis.com/auth/spreadsheets"] });
  const sheets = google.sheets({ version: "v4", auth });
  const meta = await sheets.spreadsheets.get({ spreadsheetId: SPREADSHEET_ID });
  const cache = new Map();

  for (const gid of GIDS) {
    const tab = meta.data.sheets.find((s) => s.properties.sheetId === gid)?.properties.title;
    if (!tab) { console.log(`gid ${gid}: no such tab`); continue; }
    const read = async () =>
      (await sheets.spreadsheets.values.get({ spreadsheetId: SPREADSHEET_ID, range: `'${tab}'!A:BZ` })).data.values || [];
    const rows = await read();
    // The header row isn't always row 1 (Tool 1 has notes above it): use the first row naming the deed column.
    const hi = rows.slice(0, 6).findIndex((r) => (r || []).some((h) => /deed transfer date/i.test(h || "")));
    const hdr = rows[hi] || [];
    const find = (re) => hdr.findIndex((h) => re.test(String(h || "").trim()));
    const dc = find(/^deed transfer date$/i);
    const ac = find(/^(property )?address$/i);
    if (hi < 0 || dc < 0 || ac < 0) { console.log(`${tab}: no Deed Transfer Date / Address column`); continue; }
    const cityC = find(/^city$/i), stateC = find(/^state$/i), zipC = find(/^zip$/i), dateC = find(/^date (found|added)$/i);
    if (ONLY_DATE && dateC < 0) { console.log(`${tab}: no Date Found column, so --today/--date can't be used`); continue; }

    const todo = [];
    rows.forEach((r, i) => {
      if (i <= hi) return;
      const addr = (r[ac] || "").trim();
      if (!addr || !/^\d/.test(addr) || (r[dc] || "").trim()) return;
      if (ONLY_DATE && !sameDay(r[dateC], ONLY_DATE)) return;
      // Address alone ("30 W 2nd St") when City / State / Zip have their own columns
      const full = addr.includes(",") ? addr
        : [addr, cityC >= 0 ? r[cityC] : "", [stateC >= 0 ? r[stateC] : "", zipC >= 0 ? r[zipC] : ""].filter(Boolean).join(" ")].filter(Boolean).join(", ");
      todo.push({ row: i + 1, addr, full });
    });
    const list = todo.slice(0, LIMIT);
    console.log(`\n${tab}: ${todo.length} rows missing a deed date (column ${col(dc)}) — looking up ${list.length}`);

    const found = [];
    for (const [k, t] of list.entries()) {
      const key = t.full.toLowerCase().replace(/\s+/g, " ");
      if (!cache.has(key)) { cache.set(key, await deedDate(t.full)); await sleep(200); }
      const d = cache.get(key);
      if (d) found.push({ ...t, date: d });
      console.log(`  [${k + 1}/${list.length}] row ${t.row} ${d ? "✓ " + d : "✗ none"} :: ${t.full}`);
    }

    if (DRY || !found.length) { console.log(`${tab}: ${found.length} found${DRY ? " — dry run, nothing written" : ""}`); continue; }

    // Re-read so a row that was inserted, moved or filled meanwhile is not overwritten.
    const now = await read();
    const safe = found.filter((f) => {
      const r = now[f.row - 1] || [];
      return (r[ac] || "").trim() === f.addr && !(r[dc] || "").trim();
    });
    for (let i = 0; i < safe.length; i += 100) {
      await sheets.spreadsheets.values.batchUpdate({
        spreadsheetId: SPREADSHEET_ID,
        requestBody: {
          valueInputOption: "USER_ENTERED",
          data: safe.slice(i, i + 100).map((f) => ({ range: `'${tab}'!${col(dc)}${f.row}`, values: [[f.date]] })),
        },
      });
    }
    console.log(`${tab}: wrote ${safe.length} deed dates (${found.length - safe.length} skipped because the row changed)`);
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
