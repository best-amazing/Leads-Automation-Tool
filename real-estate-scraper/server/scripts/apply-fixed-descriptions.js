require("dotenv").config({ path: require("path").join(__dirname, "..", ".env") });
const path = require("path");
const fs = require("fs");
const { google } = require("googleapis");

const SPREADSHEET_ID = "160skIk8n50KCid-G_aFolge7sW9LWC3ZpY1lCmIkDWk";
const TAB_TITLE = "Eddy Property Research Tool 1";
const KEY_FILE = path.join(__dirname, "..", "amazing-properties-447020-b2f3946f4b3e.json");
const dataFile = path.join(__dirname, "parsed-user-descriptions.json");

function tabRange(title, range) {
  return `'${title.replace(/'/g, "''")}'!${range}`;
}

(async () => {
  if (!fs.existsSync(dataFile)) {
    console.error("Data file does not exist:", dataFile);
    process.exit(1);
  }

  const items = JSON.parse(fs.readFileSync(dataFile, "utf-8"));
  console.log(`Loaded ${items.length} descriptions to update in Google Sheet.`);

  const auth = new google.auth.GoogleAuth({
    keyFile: KEY_FILE,
    scopes: ["https://www.googleapis.com/auth/spreadsheets"],
  });
  const sheets = google.sheets({ version: "v4", auth });

  console.log(`Target Spreadsheet: ${SPREADSHEET_ID}`);
  console.log(`Target Tab: "${TAB_TITLE}"`);

  // Verify sheet access
  const meta = await sheets.spreadsheets.get({
    spreadsheetId: SPREADSHEET_ID,
    fields: "sheets.properties.title",
  });
  const titles = meta.data.sheets.map((s) => s.properties.title);
  console.log("Existing tabs:", titles);

  if (!titles.includes(TAB_TITLE)) {
    console.error(`Tab "${TAB_TITLE}" not found!`);
    process.exit(1);
  }

  const updates = items.map((it) => ({
    range: tabRange(TAB_TITLE, `W${it.row}`),
    values: [[it.sentence]],
  }));

  console.log(`Pushing ${updates.length} updates in chunks of 500...`);
  const chunkSize = 500;
  for (let c = 0; c < updates.length; c += chunkSize) {
    const chunk = updates.slice(c, c + chunkSize);
    await sheets.spreadsheets.values.batchUpdate({
      spreadsheetId: SPREADSHEET_ID,
      requestBody: {
        valueInputOption: "USER_ENTERED",
        data: chunk,
      },
    });
    console.log(`  ✓ Updated batch ${c + 1} to ${Math.min(c + chunkSize, updates.length)}`);
  }

  console.log(`\n🎉 SUCCESS! All ${updates.length} listing descriptions updated in Google Sheet Column W!`);
})().catch((err) => {
  console.error("Error applying updates:", err);
  process.exit(1);
});
