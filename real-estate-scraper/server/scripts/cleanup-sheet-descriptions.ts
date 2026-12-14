import "dotenv/config";
import * as path from "path";
import { google } from "googleapis";
import { resolveAduTab, tabRange } from "../src/utils/google-sheets";

const KEY_FILE = path.join(__dirname, "..", "amazing-properties-447020-b2f3946f4b3e.json");

function extractKeywordSentence(description: string, kw: string): string {
  if (!description || !kw) return description || "";
  const clean = String(description).replace(/\r?\n+/g, " ").replace(/\s+/g, " ").trim();
  const lower = clean.toLowerCase();
  const kwLower = kw.toLowerCase();
  const idx = lower.indexOf(kwLower);
  if (idx < 0) {
    return clean;
  }

  // Look backward from keyword to find sentence start (. ! ? ; or start of text)
  let start = 0;
  for (let i = idx - 1; i >= 0; i--) {
    const ch = clean[i];
    if (ch === "." || ch === "!" || ch === "?" || ch === ";") {
      // Skip decimal numbers (e.g. 2.5 baths, 1.5 acres)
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
  for (let i = idx + kw.length; i < clean.length; i++) {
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

  // Strip leading punctuation/fragment artifacts
  sentence = sentence.replace(/^[.,;:!?\s…]+/, "").trim();

  // If excessively long (>240 chars without punctuation), trim neatly at word boundaries
  if (sentence.length > 240) {
    const sLower = sentence.toLowerCase();
    const sIdx = sLower.indexOf(kwLower);
    let sStart = Math.max(0, sIdx - 60);
    let sEnd = Math.min(sentence.length, sIdx + kw.length + 80);

    while (sStart > 0 && !/\s/.test(sentence[sStart])) sStart--;
    while (sEnd < sentence.length && !/\s/.test(sentence[sEnd])) sEnd++;

    const prefix = sStart > 0 ? "... " : "";
    const suffix = sEnd < sentence.length ? " ..." : "";
    sentence = prefix + sentence.slice(sStart, sEnd).trim() + suffix;
  }

  return sentence;
}

(async () => {
  const auth = new google.auth.GoogleAuth({ keyFile: KEY_FILE, scopes: ["https://www.googleapis.com/auth/spreadsheets"] });
  const sheets = google.sheets({ version: "v4", auth });
  const tab = await resolveAduTab(sheets, "main");
  
  console.log(`Reading sheet rows from "${tab.title}"...`);
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: tab.spreadsheetId,
    range: tabRange(tab.title, "U2:W4000")
  });
  
  const rows = res.data.values || [];
  console.log(`Found ${rows.length} rows to evaluate.`);

  const updates: Array<{ range: string; values: string[][] }> = [];
  let updatedCount = 0;
  let missingKwCount = 0;
  const missingRows: Array<{ rowNum: number; kw: string; link: string; currentPreview: string }> = [];

  for (let i = 0; i < rows.length; i++) {
    const rowNum = i + 2; // Sheet rows start at 1, header is row 1
    const kw = (rows[i][0] || "").trim();
    const link = (rows[i][1] || "").trim();
    const currentPreview = (rows[i][2] || "").trim();

    if (!currentPreview || !kw) continue;

    const cleanedSentence = extractKeywordSentence(currentPreview, kw);
    
    // Check if keyword was found in the preview
    if (!currentPreview.toLowerCase().includes(kw.toLowerCase())) {
      missingKwCount++;
      if (link && (link.includes("realtor.com") || link.includes("redfin.com") || link.includes("zillow.com"))) {
        missingRows.push({ rowNum, kw, link, currentPreview });
      }
      continue;
    }

    if (cleanedSentence && cleanedSentence !== currentPreview) {
      updates.push({
        range: tabRange(tab.title, `W${rowNum}`),
        values: [[cleanedSentence]]
      });
      updatedCount++;
    }
  }

  console.log(`\nStep 1 Analysis:`);
  console.log(`  Rows ready for sentence cleanup: ${updatedCount}`);
  console.log(`  Rows where preview was truncated & keyword was cut: ${missingKwCount}`);

  if (updates.length > 0) {
    console.log(`\nApplying ${updates.length} updates to Google Sheets in batches...`);
    // Batch in chunks of 500
    const chunkSize = 500;
    for (let c = 0; c < updates.length; c += chunkSize) {
      const chunk = updates.slice(c, c + chunkSize);
      await sheets.spreadsheets.values.batchUpdate({
        spreadsheetId: tab.spreadsheetId,
        requestBody: {
          valueInputOption: "USER_ENTERED",
          data: chunk
        }
      });
      console.log(`  ✓ Updated rows ${c + 1} to ${Math.min(c + chunkSize, updates.length)}`);
    }
    console.log(`Step 1 complete! Successfully updated ${updatedCount} descriptions to full sentences.`);
  } else {
    console.log("No rows needed Step 1 update.");
  }

  // Save the missing rows to a JSON file for Step 2
  const missingPath = path.join(__dirname, "missing-keyword-rows.json");
  const fs = require("fs");
  fs.writeFileSync(missingPath, JSON.stringify(missingRows, null, 2), "utf8");
  console.log(`\nSaved ${missingRows.length} rows needing Step 2 URL fetch to: ${missingPath}`);

  process.exit(0);
})().catch((err) => {
  console.error("Error during cleanup:", err);
  process.exit(1);
});

