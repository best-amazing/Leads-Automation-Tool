import * as fs from "fs";
import * as path from "path";

interface MissingRow {
  rowNum: number;
  kw: string;
  link: string;
  currentPreview?: string;
}

const missingRowsPath = path.join(__dirname, "missing-keyword-rows.json");
const missingRows: MissingRow[] = JSON.parse(fs.readFileSync(missingRowsPath, "utf-8"));

console.log(`Loaded ${missingRows.length} missing rows.`);

const realtorRows = missingRows.filter((r) => r.link.includes("realtor.com"));
const redfinRows = missingRows.filter((r) => r.link.includes("redfin.com"));
const zillowRows = missingRows.filter((r) => r.link.includes("zillow.com"));

console.log(`Realtor: ${realtorRows.length}, Redfin: ${redfinRows.length}, Zillow: ${zillowRows.length}`);

function generateScriptContent(listings: MissingRow[], siteLabel: string, siteFilter: string): string {
  const listingsJson = JSON.stringify(
    listings.map((l) => ({
      row: l.rowNum,
      kw: l.kw,
      url: l.link,
    })),
    null,
    2,
  );

  return `// scripts/console/description-fix/fix-${siteLabel}-descriptions.js
// ─────────────────────────────────────────────────────────────────────────────
// Browser DevTools Console Script to fetch and repair listing descriptions
// Site: ${siteLabel.toUpperCase()}
// Target Listings: ${listings.length}
//
// HOW TO USE:
//   1. Open ${siteFilter} in your Chrome browser tab.
//   2. Press F12 (or Cmd+Option+I on Mac) to open DevTools -> Console tab.
//   3. Paste this entire script into the console and press Enter.
//   4. The script fetches listings directly using your browser's session,
//      extracts the full description, isolates the complete sentence with the keyword,
//      and automatically copies the clean TSV results to your clipboard.
//   5. Paste the output into the chat or save the JSON so the Google Sheet
//      can be updated instantly!
// ─────────────────────────────────────────────────────────────────────────────

(async () => {
  const SITE_FILTER = "${siteFilter}";
  const LABEL = "${siteLabel.toUpperCase()}";
  const DELAY_MS = 600; // pause between requests in ms to avoid throttling
  const START_INDEX = 0; // change if resuming a partial run
  const LIMIT = Infinity; // set e.g. 50 to process in batches, or Infinity for all

  const ALL_LISTINGS = ${listingsJson};

  const ADU_FALLBACK_KEYWORDS = [
    "accessory dwelling", "adu", "mother-in-law", "mother in law", "in-law", "in law",
    "guest house", "guesthouse", "casita", "carriage house", "garage apartment",
    "separate entrance", "private entrance", "second kitchen", "2nd kitchen", "kitchenette",
    "two homes", "2 homes", "two houses", "2 houses", "living quarters", "quarters",
    "quarter", "multi-generational living", "multigenerational living", "multi-generational",
    "multigenerational", "multi generational", "additional living", "basement apartment",
    "granny flat", "tiny home", "detached suite", "rental income", "income potential",
    "side unit", "rear unit", "separate living", "duplex", "triplex", "quadplex",
    "fourplex", "multi-family", "multifamily"
  ];

  function cleanHtml(text) {
    if (!text) return "";
    return String(text)
      .replace(/<[^>]+>/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&nbsp;/g, " ")
      .replace(/\\\\n/g, " ")
      .replace(/\\\\r/g, " ")
      .replace(/\\\\t/g, " ")
      .replace(/\\r?\\n+/g, " ")
      .replace(/\\s+/g, " ")
      .trim();
  }

  function extractKeywordSentence(description, keyword) {
    if (!description) return "";
    const clean = cleanHtml(description);
    if (!clean) return "";

    let targetKw = keyword ? keyword.trim() : "";
    let lower = clean.toLowerCase();
    let idx = targetKw ? lower.indexOf(targetKw.toLowerCase()) : -1;

    // If target keyword is not found in description, look for another ADU keyword
    if (idx < 0) {
      for (const alt of ADU_FALLBACK_KEYWORDS) {
        const altIdx = lower.indexOf(alt.toLowerCase());
        if (altIdx >= 0) {
          targetKw = alt;
          idx = altIdx;
          break;
        }
      }
    }

    // If still no keyword found, return first sentence or first 160 characters
    if (idx < 0) {
      const firstDot = clean.search(/[.!?](?:\\s|$)/);
      return firstDot > 0 ? clean.slice(0, firstDot + 1).trim() : clean.slice(0, 160).trim();
    }

    // Look backward from keyword to find sentence start
    let start = 0;
    for (let i = idx - 1; i >= 0; i--) {
      const ch = clean[i];
      if (ch === "." || ch === "!" || ch === "?" || ch === ";") {
        if (ch === "." && /\\d/.test(clean[i - 1] ?? "") && /\\d/.test(clean[i + 1] ?? "")) {
          continue;
        }
        if (/\\s/.test(clean[i + 1] ?? "")) {
          start = i + 1;
          while (start < idx && /\\s/.test(clean[start])) start++;
          break;
        }
      }
    }

    // Look forward from keyword to find sentence end
    let end = clean.length;
    for (let i = idx + targetKw.length; i < clean.length; i++) {
      const ch = clean[i];
      if (ch === "." || ch === "!" || ch === "?" || ch === ";") {
        if (ch === "." && /\\d/.test(clean[i - 1] ?? "") && /\\d/.test(clean[i + 1] ?? "")) {
          continue;
        }
        end = i + 1;
        break;
      }
    }

    let sentence = clean.slice(start, end).trim();

    // If sentence is unusually long (> 220 chars), center on keyword with words intact
    if (sentence.length > 220) {
      const sLower = sentence.toLowerCase();
      const sIdx = sLower.indexOf(targetKw.toLowerCase());
      let sStart = Math.max(0, sIdx - 60);
      let sEnd = Math.min(sentence.length, sIdx + targetKw.length + 80);

      while (sStart > 0 && !/\\s/.test(sentence[sStart])) sStart--;
      while (sEnd < sentence.length && !/\\s/.test(sentence[sEnd])) sEnd++;

      const prefix = sStart > 0 ? "... " : "";
      const suffix = sEnd < sentence.length ? " ..." : "";
      sentence = prefix + sentence.slice(sStart, sEnd).trim() + suffix;
    }

    return sentence;
  }

  function extractDescriptionFromHtml(html) {
    if (!html) return "";
    const doc = new DOMParser().parseFromString(html, "text/html");

    // 1. JSON-LD scripts
    const ldScripts = doc.querySelectorAll('script[type="application/ld+json"]');
    for (const s of ldScripts) {
      try {
        const text = s.textContent.trim();
        if (!text) continue;
        const data = JSON.parse(text);
        const items = Array.isArray(data) ? data : [data];
        for (const item of items) {
          if (item?.description && typeof item.description === "string" && item.description.length > 25) {
            return cleanHtml(item.description);
          }
        }
      } catch {}
    }

    // 2. Next.js __NEXT_DATA__
    const nextDataEl = doc.getElementById("__NEXT_DATA__");
    if (nextDataEl) {
      try {
        const raw = nextDataEl.textContent;
        const m = raw.match(/"(?:text|description|remarks|homeDescription)":\\s*"((?:\\\\.|[^"\\\\]){25,})"/);
        if (m) {
          try {
            return cleanHtml(JSON.parse(\`"\${m[1]}"\`));
          } catch {
            return cleanHtml(m[1]);
          }
        }
      } catch {}
    }

    // 3. React Server State / Redfin specific JSON
    const reactStateEl = doc.getElementById("__reactServerState");
    if (reactStateEl) {
      try {
        const raw = reactStateEl.textContent;
        const m = raw.match(/"(?:remarks|description|text)":\\s*"((?:\\\\.|[^"\\\\]){25,})"/);
        if (m) {
          try {
            return cleanHtml(JSON.parse(\`"\${m[1]}"\`));
          } catch {
            return cleanHtml(m[1]);
          }
        }
      } catch {}
    }

    // 4. Meta og:description
    const ogDesc = doc.querySelector('meta[property="og:description"]')?.getAttribute("content");
    if (ogDesc && ogDesc.length > 40) {
      return cleanHtml(ogDesc);
    }

    // 5. Common DOM description selectors
    const domSelectors = [
      '[data-testid="description"]',
      '[data-rf-test-id="listing-remarks"]',
      ".remarks",
      ".property-description",
      ".ds-overview-section"
    ];
    for (const sel of domSelectors) {
      const el = doc.querySelector(sel);
      if (el && el.textContent.trim().length > 30) {
        return cleanHtml(el.textContent);
      }
    }

    // 6. Fallback regex on raw HTML string
    const fallbackRegexes = [
      /"description":\\s*"((?:\\\\.|[^"\\\\]){25,})"/,
      /"text":\\s*"((?:\\\\.|[^"\\\\]){25,})"/,
      /"remarks":\\s*"((?:\\\\.|[^"\\\\]){25,})"/,
      /"homeDescription":\\s*"((?:\\\\.|[^"\\\\]){25,})"/
    ];
    for (const re of fallbackRegexes) {
      const m = html.match(re);
      if (m) {
        try {
          return cleanHtml(JSON.parse(\`"\${m[1]}"\`));
        } catch {
          return cleanHtml(m[1]);
        }
      }
    }

    return "";
  }

  const itemsToProcess = ALL_LISTINGS.slice(START_INDEX, START_INDEX + LIMIT);
  console.log(\`[\${LABEL}] Starting description repair for \${itemsToProcess.length} listings...\`);

  const results = [];
  window.__fixedDescriptions = results;

  for (let i = 0; i < itemsToProcess.length; i++) {
    const item = itemsToProcess[i];
    const num = i + 1;
    const total = itemsToProcess.length;

    try {
      const res = await fetch(item.url, {
        headers: {
          "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"
        }
      });

      if (!res.ok) {
        console.warn(\`[\${num}/\${total}] Row \${item.row} HTTP \${res.status} for \${item.url}\`);
        continue;
      }

      const html = await res.text();
      const fullDesc = extractDescriptionFromHtml(html);

      if (!fullDesc) {
        console.warn(\`[\${num}/\${total}] Row \${item.row}: Could not find description in page HTML\`);
        continue;
      }

      const sentence = extractKeywordSentence(fullDesc, item.kw);
      const resItem = {
        row: item.row,
        kw: item.kw,
        sentence: sentence,
        url: item.url
      };

      results.push(resItem);
      console.log(\`%c[\${num}/\${total}] Row \${item.row} -> "\${sentence}"\`, "color: #10b981; font-weight: bold;");

    } catch (err) {
      console.error(\`[\${num}/\${total}] Row \${item.row} Error:\`, err.message);
    }

    if (i < itemsToProcess.length - 1 && DELAY_MS > 0) {
      await new Promise(r => setTimeout(r, DELAY_MS));
    }
  }

  console.log(\`%c[\${LABEL}] Completed \${results.length} / \${itemsToProcess.length} listings! Generating output...\`, "color: #3b82f6; font-size: 14px; font-weight: bold;");

  // Format as TSV
  const tsvHeaders = ["Row Number", "Matched Keyword", "Clean Description Sentence", "Link"];
  const tsvRows = results.map(r => [
    r.row,
    r.kw,
    r.sentence.replace(/\\t/g, " ").replace(/\\r?\\n+/g, " "),
    r.url
  ].join("\\t"));
  const tsv = [tsvHeaders.join("\\t"), ...tsvRows].join("\\n");

  window.__tsv = tsv;
  try {
    await navigator.clipboard.writeText(tsv);
    console.log("%c[SUCCESS] Results automatically copied to your clipboard as TSV!", "color: #10b981; font-size: 14px; font-weight: bold;");
  } catch {
    console.log("Could not auto-copy to clipboard. You can run copy(window.__tsv) to copy.");
  }

  window.downloadJson = () => {
    const blob = new Blob([JSON.stringify(results, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = \`fixed-\${LABEL.toLowerCase()}-descriptions.json\`;
    a.click();
    console.log("Downloaded JSON file!");
  };

  console.log("To download results as a JSON file, type: downloadJson()");
  console.table(results.map(r => ({
    Row: r.row,
    Keyword: r.kw,
    Sentence: r.sentence.slice(0, 80) + (r.sentence.length > 80 ? "..." : ""),
    Link: r.url
  })));
})();
`;
}

function generateUnifiedScript(allListings: MissingRow[]): string {
  const listingsJson = JSON.stringify(
    allListings.map((l) => ({
      row: l.rowNum,
      kw: l.kw,
      url: l.link,
    })),
    null,
    2,
  );

  return `// scripts/console/description-fix/fix-descriptions.js
// ─────────────────────────────────────────────────────────────────────────────
// Unified Browser DevTools Console Script to repair truncated descriptions
// Supports: Realtor.com (346 listings), Redfin.com (157 listings), Zillow.com (37 listings)
//
// HOW TO USE:
//   1. Open Realtor.com, Redfin.com, or Zillow.com in your browser.
//   2. Press F12 -> Console.
//   3. Paste this script and press Enter.
//   4. It auto-detects which website you're on, filters to those listings,
//      and fetches the full descriptions and complete sentences directly!
//   5. When done, TSV is automatically copied to your clipboard.
// ─────────────────────────────────────────────────────────────────────────────

(async () => {
  const host = location.hostname.toLowerCase();
  let siteKey = "";
  if (host.includes("realtor.com")) siteKey = "realtor";
  else if (host.includes("redfin.com")) siteKey = "redfin";
  else if (host.includes("zillow.com")) siteKey = "zillow";

  if (!siteKey) {
    console.error("%c[fix-descriptions] Please open https://www.realtor.com, https://www.redfin.com, or https://www.zillow.com before running this script.", "color: red; font-size: 14px; font-weight: bold;");
    return;
  }

  const DELAY_MS = 600; // pause between requests in ms
  const START_INDEX = 0;
  const LIMIT = Infinity;

  const ALL_LISTINGS = ${listingsJson};

  const siteListings = ALL_LISTINGS.filter(l => l.url.toLowerCase().includes(siteKey));
  console.log(\`%c[fix-descriptions] Detected \${siteKey.toUpperCase()}! Found \${siteListings.length} listings to repair.\`, "color: #3b82f6; font-size: 14px; font-weight: bold;");

  if (siteListings.length === 0) {
    console.log(\`No listings found for \${siteKey}.\`);
    return;
  }

  const ADU_FALLBACK_KEYWORDS = [
    "accessory dwelling", "adu", "mother-in-law", "mother in law", "in-law", "in law",
    "guest house", "guesthouse", "casita", "carriage house", "garage apartment",
    "separate entrance", "private entrance", "second kitchen", "2nd kitchen", "kitchenette",
    "two homes", "2 homes", "two houses", "2 houses", "living quarters", "quarters",
    "quarter", "multi-generational living", "multigenerational living", "multi-generational",
    "multigenerational", "multi generational", "additional living", "basement apartment",
    "granny flat", "tiny home", "detached suite", "rental income", "income potential",
    "side unit", "rear unit", "separate living", "duplex", "triplex", "quadplex",
    "fourplex", "multi-family", "multifamily"
  ];

  function cleanHtml(text) {
    if (!text) return "";
    return String(text)
      .replace(/<[^>]+>/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&nbsp;/g, " ")
      .replace(/\\\\n/g, " ")
      .replace(/\\\\r/g, " ")
      .replace(/\\\\t/g, " ")
      .replace(/\\r?\\n+/g, " ")
      .replace(/\\s+/g, " ")
      .trim();
  }

  function extractKeywordSentence(description, keyword) {
    if (!description) return "";
    const clean = cleanHtml(description);
    if (!clean) return "";

    let targetKw = keyword ? keyword.trim() : "";
    let lower = clean.toLowerCase();
    let idx = targetKw ? lower.indexOf(targetKw.toLowerCase()) : -1;

    if (idx < 0) {
      for (const alt of ADU_FALLBACK_KEYWORDS) {
        const altIdx = lower.indexOf(alt.toLowerCase());
        if (altIdx >= 0) {
          targetKw = alt;
          idx = altIdx;
          break;
        }
      }
    }

    if (idx < 0) {
      const firstDot = clean.search(/[.!?](?:\\s|$)/);
      return firstDot > 0 ? clean.slice(0, firstDot + 1).trim() : clean.slice(0, 160).trim();
    }

    let start = 0;
    for (let i = idx - 1; i >= 0; i--) {
      const ch = clean[i];
      if (ch === "." || ch === "!" || ch === "?" || ch === ";") {
        if (ch === "." && /\\d/.test(clean[i - 1] ?? "") && /\\d/.test(clean[i + 1] ?? "")) {
          continue;
        }
        if (/\\s/.test(clean[i + 1] ?? "")) {
          start = i + 1;
          while (start < idx && /\\s/.test(clean[start])) start++;
          break;
        }
      }
    }

    let end = clean.length;
    for (let i = idx + targetKw.length; i < clean.length; i++) {
      const ch = clean[i];
      if (ch === "." || ch === "!" || ch === "?" || ch === ";") {
        if (ch === "." && /\\d/.test(clean[i - 1] ?? "") && /\\d/.test(clean[i + 1] ?? "")) {
          continue;
        }
        end = i + 1;
        break;
      }
    }

    let sentence = clean.slice(start, end).trim();

    if (sentence.length > 220) {
      const sLower = sentence.toLowerCase();
      const sIdx = sLower.indexOf(targetKw.toLowerCase());
      let sStart = Math.max(0, sIdx - 60);
      let sEnd = Math.min(sentence.length, sIdx + targetKw.length + 80);

      while (sStart > 0 && !/\\s/.test(sentence[sStart])) sStart--;
      while (sEnd < sentence.length && !/\\s/.test(sentence[sEnd])) sEnd++;

      const prefix = sStart > 0 ? "... " : "";
      const suffix = sEnd < sentence.length ? " ..." : "";
      sentence = prefix + sentence.slice(sStart, sEnd).trim() + suffix;
    }

    return sentence;
  }

  function extractDescriptionFromHtml(html) {
    if (!html) return "";
    const doc = new DOMParser().parseFromString(html, "text/html");

    // 1. JSON-LD scripts
    const ldScripts = doc.querySelectorAll('script[type="application/ld+json"]');
    for (const s of ldScripts) {
      try {
        const text = s.textContent.trim();
        if (!text) continue;
        const data = JSON.parse(text);
        const items = Array.isArray(data) ? data : [data];
        for (const item of items) {
          if (item?.description && typeof item.description === "string" && item.description.length > 25) {
            return cleanHtml(item.description);
          }
        }
      } catch {}
    }

    // 2. Next.js __NEXT_DATA__
    const nextDataEl = doc.getElementById("__NEXT_DATA__");
    if (nextDataEl) {
      try {
        const raw = nextDataEl.textContent;
        const m = raw.match(/"(?:text|description|remarks|homeDescription)":\\s*"((?:\\\\.|[^"\\\\]){25,})"/);
        if (m) {
          try {
            return cleanHtml(JSON.parse(\`"\${m[1]}"\`));
          } catch {
            return cleanHtml(m[1]);
          }
        }
      } catch {}
    }

    // 3. React Server State / Redfin specific JSON
    const reactStateEl = doc.getElementById("__reactServerState");
    if (reactStateEl) {
      try {
        const raw = reactStateEl.textContent;
        const m = raw.match(/"(?:remarks|description|text)":\\s*"((?:\\\\.|[^"\\\\]){25,})"/);
        if (m) {
          try {
            return cleanHtml(JSON.parse(\`"\${m[1]}"\`));
          } catch {
            return cleanHtml(m[1]);
          }
        }
      } catch {}
    }

    // 4. Meta og:description
    const ogDesc = doc.querySelector('meta[property="og:description"]')?.getAttribute("content");
    if (ogDesc && ogDesc.length > 40) {
      return cleanHtml(ogDesc);
    }

    // 5. Common DOM description selectors
    const domSelectors = [
      '[data-testid="description"]',
      '[data-rf-test-id="listing-remarks"]',
      ".remarks",
      ".property-description",
      ".ds-overview-section"
    ];
    for (const sel of domSelectors) {
      const el = doc.querySelector(sel);
      if (el && el.textContent.trim().length > 30) {
        return cleanHtml(el.textContent);
      }
    }

    // 6. Fallback regex on raw HTML string
    const fallbackRegexes = [
      /"description":\\s*"((?:\\\\.|[^"\\\\]){25,})"/,
      /"text":\\s*"((?:\\\\.|[^"\\\\]){25,})"/,
      /"remarks":\\s*"((?:\\\\.|[^"\\\\]){25,})"/,
      /"homeDescription":\\s*"((?:\\\\.|[^"\\\\]){25,})"/
    ];
    for (const re of fallbackRegexes) {
      const m = html.match(re);
      if (m) {
        try {
          return cleanHtml(JSON.parse(\`"\${m[1]}"\`));
        } catch {
          return cleanHtml(m[1]);
        }
      }
    }

    return "";
  }

  const itemsToProcess = siteListings.slice(START_INDEX, START_INDEX + LIMIT);
  console.log(\`Starting description repair for \${itemsToProcess.length} \${siteKey.toUpperCase()} listings...\`);

  const results = [];
  window.__fixedDescriptions = results;

  for (let i = 0; i < itemsToProcess.length; i++) {
    const item = itemsToProcess[i];
    const num = i + 1;
    const total = itemsToProcess.length;

    try {
      const res = await fetch(item.url, {
        headers: {
          "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"
        }
      });

      if (!res.ok) {
        console.warn(\`[\${num}/\${total}] Row \${item.row} HTTP \${res.status} for \${item.url}\`);
        continue;
      }

      const html = await res.text();
      const fullDesc = extractDescriptionFromHtml(html);

      if (!fullDesc) {
        console.warn(\`[\${num}/\${total}] Row \${item.row}: Could not find description in page HTML\`);
        continue;
      }

      const sentence = extractKeywordSentence(fullDesc, item.kw);
      const resItem = {
        row: item.row,
        kw: item.kw,
        sentence: sentence,
        url: item.url
      };

      results.push(resItem);
      console.log(\`%c[\${num}/\${total}] Row \${item.row} -> "\${sentence}"\`, "color: #10b981; font-weight: bold;");

    } catch (err) {
      console.error(\`[\${num}/\${total}] Row \${item.row} Error:\`, err.message);
    }

    if (i < itemsToProcess.length - 1 && DELAY_MS > 0) {
      await new Promise(r => setTimeout(r, DELAY_MS));
    }
  }

  console.log(\`%cCompleted \${results.length} / \${itemsToProcess.length} listings! Generating output...\`, "color: #3b82f6; font-size: 14px; font-weight: bold;");

  const tsvHeaders = ["Row Number", "Matched Keyword", "Clean Description Sentence", "Link"];
  const tsvRows = results.map(r => [
    r.row,
    r.kw,
    r.sentence.replace(/\\t/g, " ").replace(/\\r?\\n+/g, " "),
    r.url
  ].join("\\t"));
  const tsv = [tsvHeaders.join("\\t"), ...tsvRows].join("\\n");

  window.__tsv = tsv;
  try {
    await navigator.clipboard.writeText(tsv);
    console.log("%c[SUCCESS] Results automatically copied to your clipboard as TSV!", "color: #10b981; font-size: 14px; font-weight: bold;");
  } catch {
    console.log("Could not auto-copy to clipboard. You can run copy(window.__tsv) to copy.");
  }

  window.downloadJson = () => {
    const blob = new Blob([JSON.stringify(results, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = \`fixed-\${siteKey}-descriptions.json\`;
    a.click();
    console.log("Downloaded JSON file!");
  };

  console.log("To download results as a JSON file, type: downloadJson()");
  console.table(results.map(r => ({
    Row: r.row,
    Keyword: r.kw,
    Sentence: r.sentence.slice(0, 80) + (r.sentence.length > 80 ? "..." : ""),
    Link: r.url
  })));
})();
`;
}

// Ensure target directory exists
const outDir = path.join(__dirname, "console", "description-fix");
fs.mkdirSync(outDir, { recursive: true });

// Generate files
fs.writeFileSync(path.join(outDir, "fix-descriptions.js"), generateUnifiedScript(missingRows), "utf-8");
fs.writeFileSync(path.join(outDir, "fix-realtor-descriptions.js"), generateScriptContent(realtorRows, "realtor", "https://www.realtor.com"), "utf-8");
fs.writeFileSync(path.join(outDir, "fix-redfin-descriptions.js"), generateScriptContent(redfinRows, "redfin", "https://www.redfin.com"), "utf-8");
fs.writeFileSync(path.join(outDir, "fix-zillow-descriptions.js"), generateScriptContent(zillowRows, "zillow", "https://www.zillow.com"), "utf-8");

console.log("Generated console scripts successfully in server/scripts/console/description-fix/!");

