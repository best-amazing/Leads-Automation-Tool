const path = require('path');
const fs = require('fs');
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
  const realtorListings = [];
  const zillowListings = [];

  rows.forEach((r, i) => {
    const item = {
      tab2Row: 547 + i,
      dateFound: r[0] || '11/12/2026',
      owner: r[1] || 'Eddy Ephraim',
      source: r[2] || '',
      status: r[3] || 'Active',
      dom: r[4] || '',
      address: r[5] || '',
      zip: r[6] || '',
      price: r[7] || '',
      beds: r[8] || '',
      baths: r[9] || '',
      sqft: r[10] || '',
      lot: r[11] || '',
      ownerName: r[12] || '',
      phone: r[13] || '',
      email: r[14] || '',
      units: r[15] || '',
      totalBedrooms: r[16] || r[8] || '',
      yearBuilt: r[17] || '',
      schoolRating: r[18] || '',
      deedDate: r[19] || '',
      link: r[21] || '',
      type: r[23] || 'Single Family'
    };

    if (item.link.includes('realtor.com')) {
      realtorListings.push(item);
    } else if (item.link.includes('zillow.com')) {
      zillowListings.push(item);
    }
  });

  console.log(`Realtor listings: ${realtorListings.length}, Zillow listings: ${zillowListings.length}`);

  function buildScript(listings, siteName, domain) {
    return `// scan-tab2-${siteName}.js — paste on ${domain}
// Checks ${listings.length} listings from Tab 2 for ADU keyword matches and Tool 1 criteria.
//
// HOW TO USE:
//   1. Open ${domain} in Chrome.
//   2. F12 -> Console -> paste this script -> Enter.
//   3. It scans descriptions, finds ADU keyword matches, and isolates sentences.
//   4. When done, qualifying listings are automatically copied to clipboard and saved!
//   5. Type dl() to download qualified-listings-${siteName}.json!

(async () => {
  if (!location.hostname.includes("${siteName}")) {
    console.error("Open ${domain} first!");
    return;
  }

  const DELAY_MS = 2500;
  const RETRY_WAITS = [10000, 25000, 60000];

  const ADU_KEYWORDS = [
    "ADU", "add-on unit", "add on unit", "add on units", "in-law", "in-laws",
    "in law", "in laws", "guest house", "guest home", "guest residence",
    "multi-generational living", "multi generational living",
    "multi-generation", "multi generation", "two homes", "two houses",
    "both homes", "both house", "multiple structures",
    "main residence", "main house", "main home", "second home", "second house",
    "both residence", "multiple house", "multiple home",
    "private entrance", "private studio", "private apartment", "same lot",
    "in one lot", "in one parcel", "carriage house", "carriage home",
    "living quarters", "quarter", "separate living", "separate entrance",
    "second kitchen", "2nd kitchen", "kitchenette", "casita", "granny flat", "tiny home",
    "detached suite", "rental income", "income potential",
    "3 home", "3 structures", "3 house", "3 dwelling",
    "4 home", "4 structures", "4 house", "4 dwelling"
  ];

  const KEYWORD_OVERRIDES = {
    quarter: /(?<!\\b(?:three|two|\\d)[\\s-]?)\\bquarters\\b(?!\\s+(?:of\\s+an?|acres?|miles?)\\b)|\\b(?:guest|living|separate|private|caretaker'?s?|servants?'?|staff|maid'?s?|nanny|in-?law|mother-in-law)\\s+quarter\\b/i,
  };

  const KEYWORD_PATTERNS = ADU_KEYWORDS.map((kw) => ({
    kw,
    re: KEYWORD_OVERRIDES[kw] ?? new RegExp(\`\\\\b\${kw.replace(/[.*+?^\${}()|[\\]\\\\]/g, "\\\\$&")}\\\\b\`, "i"),
  }));

  function findKeyword(text) {
    if (!text) return null;
    return KEYWORD_PATTERNS.find(({ re }) => re.test(text))?.kw;
  }

  function cleanText(t) {
    if (!t) return "";
    return String(t)
      .replace(/<[^>]+>/g, " ")
      .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, " ")
      .replace(/&mdash;/g, "—").replace(/&rsquo;/g, "'").replace(/&ldquo;/g, '"').replace(/&rdquo;/g, '"')
      .replace(/\\\\u[0-9a-fA-F]{4}/g, " ").replace(/\\\\n|\\\\r|\\\\t/g, " ")
      .replace(/\\r?\\n+/g, " ").replace(/\\s+/g, " ").trim();
  }

  function sentence(desc, targetKw) {
    if (!desc || !targetKw) return "";
    const c = cleanText(desc);
    if (!c) return "";
    const lo = c.toLowerCase();
    const idx = lo.indexOf(targetKw.toLowerCase());
    if (idx < 0) return c.slice(0, 160).trim();

    let s = 0;
    for (let i = idx - 1; i >= 0; i--) {
      const ch = c[i];
      if (".!?;".includes(ch)) {
        if (ch === "." && /\\d/.test(c[i - 1] ?? "") && /\\d/.test(c[i + 1] ?? "")) continue;
        if (/\\s/.test(c[i + 1] ?? "")) {
          s = i + 1;
          while (s < idx && /\\s/.test(c[s])) s++;
          break;
        }
      }
    }
    let e = c.length;
    for (let i = idx + targetKw.length; i < c.length; i++) {
      const ch = c[i];
      if (".!?;".includes(ch)) {
        if (ch === "." && /\\d/.test(c[i - 1] ?? "") && /\\d/.test(c[i + 1] ?? "")) continue;
        e = i + 1;
        break;
      }
    }
    let r = c.slice(s, e).trim();
    if (r.length > 220) {
      const rlo = r.toLowerCase(), ri = rlo.indexOf(targetKw.toLowerCase());
      let rs = Math.max(0, ri - 60), re = Math.min(r.length, ri + targetKw.length + 80);
      while (rs > 0 && !/\\s/.test(r[rs])) rs--;
      while (re < r.length && !/\\s/.test(r[re])) re++;
      r = (rs > 0 ? "... " : "") + r.slice(rs, re).trim() + (re < r.length ? " ..." : "");
    }
    return r;
  }

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const ITEMS = ${JSON.stringify(listings, null, 2)};
  const total = ITEMS.length;

  console.log(\`%c[scan-${siteName}] Scanning \${total} listings for ADU keywords...\`, "color:#3b82f6;font-size:14px;font-weight:bold");

  async function fetchPage(url) {
    for (let attempt = 0; attempt <= RETRY_WAITS.length; attempt++) {
      try {
        const res = await fetch(url, {
          credentials: "include",
          headers: {
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": navigator.language || "en-US,en;q=0.9"
          }
        });
        if (res.status === 429) {
          const wait = RETRY_WAITS[attempt] ?? 60000;
          console.warn(\`  ⏳ 429 rate limit hit. Pausing \${wait/1000}s before retrying...\`);
          await sleep(wait);
          continue;
        }
        if (!res.ok) return "";
        return await res.text();
      } catch (err) {
        if (attempt < RETRY_WAITS.length) {
          await sleep(5000);
          continue;
        }
        return "";
      }
    }
    return "";
  }

  function extractDesc(html) {
    if (!html) return "";
    try {
      const doc = new DOMParser().parseFromString(html, "text/html");
      const nextEl = doc.getElementById("__NEXT_DATA__");
      if (nextEl) {
        const nd = JSON.parse(nextEl.textContent);
        const pp = nd?.props?.pageProps;
        const text = pp?.initialReduxState?.propertyDetails?.description?.text
          ?? pp?.propertyDetails?.description?.text
          ?? pp?.componentProps?.description;
        if (text && text.length > 25) return cleanText(text);

        // Zillow cache check
        const cache = pp?.gdpClientCache ?? pp?.componentProps?.gdpClientCache;
        if (cache) {
          const parsedCache = typeof cache === "string" ? JSON.parse(cache) : cache;
          for (const k of Object.keys(parsedCache)) {
            const desc = parsedCache[k]?.property?.description;
            if (desc && desc.length > 25) return cleanText(desc);
          }
        }
      }
      for (const s of doc.querySelectorAll('script[type="application/ld+json"]')) {
        try {
          const d = JSON.parse(s.textContent);
          const arr = Array.isArray(d) ? d : [d];
          for (const item of arr) {
            if (item?.description && typeof item.description === "string" && item.description.length > 25) {
              return cleanText(item.description);
            }
          }
        } catch {}
      }
      const og = doc.querySelector('meta[property="og:description"]')?.getAttribute("content");
      if (og && og.length > 40 && !og.includes("Search apartments")) return cleanText(og);
    } catch {}

    const patterns = [
      /"text"\\s*:\\s*"((?:\\\\.|[^"\\\\]){30,})"/,
      /"description"\\s*:\\s*"((?:\\\\.|[^"\\\\]){30,})"/,
      /"homeDescription"\\s*:\\s*"((?:\\\\.|[^"\\\\]){30,})"/
    ];
    for (const re of patterns) {
      const m = html.match(re);
      if (m) {
        try { return cleanText(JSON.parse('"' + m[1] + '"')); } catch {}
        return cleanText(m[1]);
      }
    }
    return "";
  }

  const qualified = [];
  const unqualified = [];

  for (let i = 0; i < ITEMS.length; i++) {
    const it = ITEMS[i];
    const num = i + 1;
    try {
      const html = await fetchPage(it.link);
      const desc = extractDesc(html);

      // Check for ADU keyword in description, title, or type
      const fullText = (desc + " " + it.address + " " + it.type).toLowerCase();
      let matchedKw = findKeyword(desc);

      // If multi-family without explicit keyword, mark as multi-dwelling
      if (!matchedKw && it.type.toLowerCase().includes("multi")) {
        matchedKw = "multi-family";
      }

      if (matchedKw) {
        const cleanSentence = sentence(desc || it.address, matchedKw);
        const itemForSheet1 = {
          ...it,
          matchedKeyword: matchedKw,
          descriptionPreview: cleanSentence
        };
        qualified.push(itemForSheet1);
        console.log(\`%c[\${num}/\${total}] ✓ MATCHED "\${matchedKw}": \${it.address}\`, "color:#10b981;font-weight:bold");
        console.log(\`   Preview: "\${cleanSentence}"\`);
      } else {
        unqualified.push(it);
        console.log(\`[\${num}/\${total}] - No ADU match: \${it.address}\`);
      }
    } catch (err) {
      console.error(\`[\${num}/\${total}] Error on \${it.address}:\`, err.message);
    }
    if (i < ITEMS.length - 1) await sleep(DELAY_MS);
  }

  console.log(\`%c[scan-${siteName}] Complete! \${qualified.length} / \${total} matched ADU criteria.\`, "color:#3b82f6;font-size:14px;font-weight:bold");

  const json = JSON.stringify(qualified, null, 2);
  window.__qualified = qualified;
  window.__json = json;

  try {
    await navigator.clipboard.writeText(json);
    console.log("%c[COPIED] Qualifying listings JSON copied to clipboard!", "color:#10b981;font-size:14px;font-weight:bold");
  } catch {
    console.log("Run copy(window.__json) to copy.");
  }

  window.dl = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([json], { type: "application/json" }));
    a.download = "qualified-listings-${siteName}.json";
    a.click();
  };
  console.log("Tip: type dl() to download JSON file!");
  console.table(qualified.map(q => ({
    Address: q.address,
    Price: q.price,
    Beds: q.beds,
    Baths: q.baths,
    Keyword: q.matchedKeyword,
    Preview: q.descriptionPreview.slice(0, 75) + "…"
  })));
})();
`;
  }

  const outDir = path.join(__dirname, 'console', 'tab2-scanner');
  fs.mkdirSync(outDir, { recursive: true });

  fs.writeFileSync(path.join(outDir, 'scan-tab2-realtor.js'), buildScript(realtorListings, 'realtor', 'https://www.realtor.com'), 'utf8');
  fs.writeFileSync(path.join(outDir, 'scan-tab2-zillow.js'), buildScript(zillowListings, 'zillow', 'https://www.zillow.com'), 'utf8');

  console.log(`Generated scan-tab2-realtor.js (${realtorListings.length} listings)`);
  console.log(`Generated scan-tab2-zillow.js (${zillowListings.length} listings)`);
})();

