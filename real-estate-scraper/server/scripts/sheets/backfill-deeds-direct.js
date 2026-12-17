const { google } = require('googleapis');
const path = require('path');
const axios = require('axios');
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });

const KEY_FILE = path.join(__dirname, '..', '..', 'amazing-properties-447020-b2f3946f4b3e.json');
const SPREADSHEET_ID = '160skIk8n50KCid-G_aFolge7sW9LWC3ZpY1lCmIkDWk';
const ATTOM_API_KEY = process.env.ATTOM_API_KEY;

function splitAddress(fullAddr) {
  if (!fullAddr) return null;
  const parts = fullAddr.split(',').map(s => s.trim());
  if (parts.length >= 3) {
    return { a1: parts[0], a2: parts.slice(1).join(', ') };
  }
  return null;
}

function colLetter(index) {
  let s = "";
  let i = index + 1;
  while (i > 0) {
    const rem = (i - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    i = Math.floor((i - 1) / 26);
  }
  return s;
}

async function backfillSheet(sheets, sheetName, maxToProcess = Infinity) {
  console.log(`\n============================================================`);
  console.log(`Starting Deed Backfill for: "${sheetName}"`);
  console.log(`============================================================`);

  const res = await sheets.spreadsheets.values.get({ spreadsheetId: SPREADSHEET_ID, range: `'${sheetName}'!A:Z` });
  const rows = res.data.values || [];

  let deedCol = -1;
  let addressCol = 5;
  for (let i = 0; i < Math.min(rows.length, 10); i++) {
    const r = rows[i];
    if (r.includes('Deed Transfer Date')) {
      deedCol = r.indexOf('Deed Transfer Date');
      addressCol = r.indexOf('Address');
      break;
    }
  }
  if (deedCol < 0) deedCol = 19; // Col T

  const missing = [];
  for (let i = rows.length - 1; i >= 1; i--) {
    const r = rows[i];
    const dateFound = (r[0] || '').toString().trim();
    if (!/^\d{1,2}\/\d{1,2}\/\d{4}/.test(dateFound)) continue;

    const addr = (r[addressCol] || '').toString().trim();
    if (!addr || !/^\s*\d+/.test(addr)) continue; // Must have street number

    const deed = (r[deedCol] || '').toString().trim();
    if (!deed) {
      missing.push({ sheetRow: i + 1, address: addr, deedCol });
    }
  }

  console.log(`Found ${missing.length} listings missing deed date with valid street addresses.`);
  const targetList = missing.slice(0, maxToProcess);
  console.log(`Processing ${targetList.length} listings (newest first)...`);

  const cache = new Map();
  const updates = [];
  let foundCount = 0;

  let stopError = null;
  for (let idx = 0; idx < targetList.length && !stopError; idx++) {
    const item = targetList[idx];
    const addrKey = item.address.toLowerCase().replace(/\s+/g, ' ');

    let saleDate = '';
    if (cache.has(addrKey)) {
      saleDate = cache.get(addrKey);
    } else {
      const split = splitAddress(item.address);
      if (split) {
        try {
          const url = `https://api.gateway.attomdata.com/propertyapi/v1.0.0/sale/detail?address1=${encodeURIComponent(split.a1)}&address2=${encodeURIComponent(split.a2)}`;
          const resp = await axios.get(url, {
            headers: { Accept: 'application/json', apikey: ATTOM_API_KEY },
            timeout: 10000
          });
          const prop = resp.data?.property?.[0];
          saleDate = prop?.sale?.saleTransDate || prop?.sale?.amount?.saleRecDate || '';
          if (saleDate && saleDate.length >= 10) saleDate = saleDate.slice(0, 10);
        } catch (e) {
          // "Not found" is normal; a rejected key, used-up credits or rate
          // limiting is not, so stop instead of silently skipping every row.
          const status = e.response?.status;
          if (status === 401 || status === 403 || status === 429) {
            stopError = new Error(`ATTOM returned HTTP ${status} (${JSON.stringify(e.response?.data?.status?.msg ?? e.response?.data ?? '')}) — stopping`);
            break;
          }
        }
      }
      cache.set(addrKey, saleDate);
      await new Promise(r => setTimeout(r, 150)); // small delay
    }

    if (saleDate) {
      foundCount++;
      const range = `'${sheetName}'!${colLetter(item.deedCol)}${item.sheetRow}`;
      updates.push({ range, value: saleDate });
      console.log(`[${idx + 1}/${targetList.length}] ✓ Row ${item.sheetRow}: ${saleDate} :: ${item.address}`);
    } else {
      if ((idx + 1) % 25 === 0 || idx === targetList.length - 1) {
        console.log(`[${idx + 1}/${targetList.length}] ... in progress (${foundCount} found so far)`);
      }
    }

    // Batch update every 50 found
    if (updates.length >= 50) {
      const batch = updates.splice(0, updates.length);
      await sheets.spreadsheets.values.batchUpdate({
        spreadsheetId: SPREADSHEET_ID,
        requestBody: {
          valueInputOption: 'USER_ENTERED',
          data: batch.map(u => ({ range: u.range, values: [[u.value]] }))
        }
      });
      console.log(`  --> Wrote batch of ${batch.length} deed dates to sheet.`);
    }
  }

  // Flush remaining updates
  if (updates.length > 0) {
    await sheets.spreadsheets.values.batchUpdate({
      spreadsheetId: SPREADSHEET_ID,
      requestBody: {
        valueInputOption: 'USER_ENTERED',
        data: updates.map(u => ({ range: u.range, values: [[u.value]] }))
      }
    });
    console.log(`  --> Wrote final batch of ${updates.length} deed dates to sheet.`);
  }

  console.log(`Completed "${sheetName}": Found and updated ${foundCount} deed dates.`);
  if (stopError) throw stopError;
}

(async () => {
  const auth = new google.auth.GoogleAuth({ keyFile: KEY_FILE, scopes: ['https://www.googleapis.com/auth/spreadsheets'] });
  const sheets = google.sheets({ version: 'v4', auth });

  // Which sheet(s): `node backfill-deeds-direct.js tool1` | `tab2` | (none = both)
  const which = (process.argv[2] || 'both').toLowerCase();

  // 1. Backfill Sheet 2 (Eddy Property under200k_Tool2) - all missing
  if (which === 'both' || which === 'tab2') await backfillSheet(sheets, 'Eddy Property under200k_Tool2');

  // 2. Backfill Sheet 1 (Eddy Property Research Tool 1) - newest 300 missing
  if (which === 'both' || which === 'tool1') await backfillSheet(sheets, 'Eddy Property Research Tool 1', 300);
})();

