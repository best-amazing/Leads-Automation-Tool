const path = require('path');
const { google } = require('googleapis');
const KEY_FILE = path.join(__dirname, '..', 'amazing-properties-447020-b2f3946f4b3e.json');
const SPREADSHEET_ID = '160skIk8n50KCid-G_aFolge7sW9LWC3ZpY1lCmIkDWk';

(async () => {
  const auth = new google.auth.GoogleAuth({ keyFile: KEY_FILE, scopes: ['https://www.googleapis.com/auth/spreadsheets'] });
  const sheets = google.sheets({ version: 'v4', auth });

  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: "'Eddy Property under200k_Tool2'!A547:Z588"
  });

  const rows = res.data.values || [];
  console.log(`Fetched ${rows.length} rows.`);

  const list = rows.map((r, i) => ({
    row: 547 + i,
    source: r[2] || '',
    address: r[5] || '',
    zip: r[6] || '',
    price: r[7] || '',
    beds: r[8] || '',
    baths: r[9] || '',
    sqft: r[10] || '',
    lot: r[11] || '',
    year: r[17] || '',
    school: r[18] || '',
    link: r[21] || '',
    desc: r[22] || '',
    type: r[23] || ''
  }));

  console.log('Sample rows with any description text:');
  const withDesc = list.filter(l => l.desc && l.desc.trim().length > 0);
  console.log(`Rows with description in Tab 2: ${withDesc.length} / ${list.length}`);
})();

