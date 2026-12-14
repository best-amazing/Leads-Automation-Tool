import "dotenv/config";
import * as path from "path";
import * as fs from "fs";
import { google } from "googleapis";
import { resolveAduTab, tabRange } from "../src/utils/google-sheets";

const KEY_FILE = path.join(__dirname, "..", "amazing-properties-447020-b2f3946f4b3e.json");
const dataFile = path.join(__dirname, "parsed-user-descriptions.json");

interface FixedDesc {
  row: number;
  kw: string;
  sentence: string;
}

(async () => {
  if (!fs.existsSync(dataFile)) {
    console.error("Data file does not exist:", dataFile);
    process.exit(1);
  }

  const items: FixedDesc[] = JSON.parse(fs.readFileSync(dataFile, "utf-8"));
  console.log(`Loaded ${items.length} descriptions to update in Google Sheet.`);

  const auth = new google.auth.GoogleAuth({ keyFile: KEY_FILE, scopes: ["https://www.googleapis.com/auth/spreadsheets"] });
  const sheets = google.sheets({ version: "v4", auth });
  const tab = await resolveAduTab(sheets, "main");

  console.log(`Target Spreadsheet: ${tab.spreadsheetId}`);
  console.log(`Target Tab: "${tab.title}"`);

  const updates = items.map((it) => ({
    range: tabRange(tab.title, `W${it.row}`),
    values: [[it.sentence]],
  }));

  console.log(`Pushing ${updates.length} updates in chunks of 500...`);
  const chunkSize = 500;
  for (let c = 0; c < updates.length; c += chunkSize) {
    const chunk = updates.slice(c, c + chunkSize);
    await sheets.spreadsheets.values.batchUpdate({
      spreadsheetId: tab.spreadsheetId,
      requestBody: {
        valueInputOption: "USER_ENTERED",
        data: chunk,
      },
    });
    console.log(`  ✓ Updated batch ${c + 1} to ${Math.min(c + chunkSize, updates.length)}`);
  }

  console.log(`\nSUCCESS! All ${updates.length} listing descriptions updated in Google Sheet Column W!`);
})().catch((err) => {
  console.error("Error applying updates:", err);
  process.exit(1);
});

