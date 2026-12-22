import "dotenv/config";
import * as path from "path";
import { google } from "googleapis";
import { resolveAduTab, tabRange } from "../../src/utils/google-sheets";
(async () => {
  const auth = new google.auth.GoogleAuth({ keyFile: path.join(__dirname, "..", "..", "amazing-properties-447020-b2f3946f4b3e.json"), scopes: ["https://www.googleapis.com/auth/spreadsheets.readonly"] });
  const sheets = google.sheets({ version: "v4", auth });
  for (const t of ["main", "strict", "creative"] as const) {
    const tab = await resolveAduTab(sheets, t);
    const v = (await sheets.spreadsheets.values.get({ spreadsheetId: tab.spreadsheetId, range: tabRange(tab.title, "A:C") })).data.values ?? [];
    console.log(tab.title, "today:", v.filter((r) => ["12/22/2026", "2026-12-22"].includes(String(r[0]).trim())).length);
  }
  process.exit(0);
})();
