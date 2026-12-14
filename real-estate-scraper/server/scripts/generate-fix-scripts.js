const fs = require("fs");
const path = require("path");

const missingRows = JSON.parse(fs.readFileSync(path.join(__dirname, "missing-keyword-rows.json"), "utf-8"));
const realtorRows = missingRows.filter(r => r.link.includes("realtor.com"));
const redfinRows  = missingRows.filter(r => r.link.includes("redfin.com"));
const zillowRows  = missingRows.filter(r => r.link.includes("zillow.com"));

console.log(`Realtor: ${realtorRows.length}, Redfin: ${redfinRows.length}, Zillow: ${zillowRows.length}`);

// ── Shared sentence-extraction code (identical in every script) ───────────
const SHARED = `
  const ADU_KW = [
    "accessory dwelling","adu","mother-in-law","mother in law","in-law","in law",
    "guest house","guesthouse","casita","carriage house","garage apartment",
    "separate entrance","private entrance","second kitchen","2nd kitchen","kitchenette",
    "two homes","2 homes","two houses","2 houses","living quarters","quarters",
    "quarter","multi-generational living","multigenerational living","multi-generational",
    "multigenerational","multi generational","additional living","basement apartment",
    "granny flat","tiny home","detached suite","rental income","income potential",
    "side unit","rear unit","separate living","duplex","triplex","quadplex",
    "fourplex","multi-family","multifamily","main house","4 house"
  ];

  function clean(t) {
    if (!t) return "";
    return String(t).replace(/<[^>]+>/g," ").replace(/&amp;/g,"&").replace(/&lt;/g,"<")
      .replace(/&gt;/g,">").replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&nbsp;/g," ")
      .replace(/\\\\u[0-9a-fA-F]{4}/g," ").replace(/\\\\n|\\\\r|\\\\t/g," ")
      .replace(/\\r?\\n+/g," ").replace(/\\s+/g," ").trim();
  }

  function sentence(desc, kw) {
    if (!desc) return "";
    const c = clean(desc); if (!c) return "";
    let tgt = kw?.trim() || "";
    const lo = c.toLowerCase();
    let idx = tgt ? lo.indexOf(tgt.toLowerCase()) : -1;
    if (idx < 0) { for (const a of ADU_KW) { const ai = lo.indexOf(a.toLowerCase()); if (ai >= 0) { tgt = a; idx = ai; break; } } }
    if (idx < 0) { const d = c.search(/[.!?](?:\\s|$)/); return d > 0 ? c.slice(0, d+1).trim() : c.slice(0,160).trim(); }
    let s = 0;
    for (let i = idx-1; i >= 0; i--) {
      const ch = c[i];
      if (".!?;".includes(ch)) {
        if (ch==="." && /\\d/.test(c[i-1]??"") && /\\d/.test(c[i+1]??"")) continue;
        if (/\\s/.test(c[i+1]??"")) { s = i+1; while (s < idx && /\\s/.test(c[s])) s++; break; }
      }
    }
    let e = c.length;
    for (let i = idx+tgt.length; i < c.length; i++) {
      const ch = c[i];
      if (".!?;".includes(ch)) {
        if (ch==="." && /\\d/.test(c[i-1]??"") && /\\d/.test(c[i+1]??"")) continue;
        e = i+1; break;
      }
    }
    let r = c.slice(s, e).trim();
    if (r.length > 220) {
      const rlo = r.toLowerCase(), ri = rlo.indexOf(tgt.toLowerCase());
      let rs = Math.max(0, ri-60), re = Math.min(r.length, ri+tgt.length+80);
      while (rs > 0 && !/\\s/.test(r[rs])) rs--;
      while (re < r.length && !/\\s/.test(r[re])) re++;
      r = (rs > 0 ? "... " : "") + r.slice(rs,re).trim() + (re < r.length ? " ..." : "");
    }
    return r;
  }

  const sleep = ms => new Promise(r => setTimeout(r, ms));
`;

const OUTPUT = `
  console.log(\`%c[DONE] Got \${results.length} / \${total} descriptions.\`, "color:#3b82f6;font-size:14px;font-weight:bold");
  const json = JSON.stringify(results, null, 2);
  window.__fixed = results; window.__json = json;
  try { await navigator.clipboard.writeText(json);
    console.log("%c[COPIED] JSON on clipboard — paste into the chat!", "color:#10b981;font-size:14px;font-weight:bold");
  } catch { console.log("Run: copy(window.__json)"); }
  window.dl = () => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([json],{type:"application/json"})); a.download = "fixed.json"; a.click(); };
  console.log("Tip: dl() to download as file.");
  console.table(results.map(r => ({ Row:r.row, Kw:r.kw, Sentence:r.sentence.slice(0,90)+(r.sentence.length>90?"…":"") })));
`;

// ═══════════════════════════════════════════════════════════════════════════
// REALTOR — uses the `home(property_id)` GraphQL query (same as school lookups)
// with `description { text }`, plus HTML page fallback with 429 retry/backoff.
// ═══════════════════════════════════════════════════════════════════════════
function genRealtor(rows) {
  const data = JSON.stringify(rows.map(r => {
    // Extract property_id: URL ends with _M12345-67890 → "1234567890"
    const m = r.link.match(/_M(\d+)-(\d+)/);
    return { row: r.rowNum, kw: r.kw, url: r.link, pid: m ? m[1]+m[2] : "" };
  }), null, 2);

  return `// fix-realtor-descriptions.js — paste on https://www.realtor.com
// ${rows.length} listings. Uses home(property_id) GraphQL + HTML fallback.
(async () => {
  if (!location.hostname.includes("realtor.com")) { console.error("Open realtor.com first!"); return; }
  ${SHARED}

  const DELAY = 2000;          // ms between requests
  const RETRY_WAITS = [8000, 20000, 60000]; // backoff on 429
  const START = 0;
  const LIMIT = Infinity;

  const ALL = ${data};
  const items = ALL.slice(START, Math.min(ALL.length, START + (LIMIT === Infinity ? ALL.length : LIMIT)));
  const total = items.length;
  console.log(\`%c[realtor] \${total} listings to process\`, "color:#3b82f6;font-size:14px");

  // ── GraphQL setup (copy the approach from tool1-realtor.js) ──
  const seenEP = performance.getEntriesByType("resource")
    .map(e => e.name).filter(u => u.startsWith(location.origin) && /graphql/i.test(u))
    .map(u => u.slice(location.origin.length));
  const EPS = [...new Set([...seenEP, "/frontdoor/graphql"])];
  const HDR_SETS = [
    { "x-is-bot":"false", "Rdc-Client-Name":"WEB_SRP_ORACLE", "Rdc-Client-Version":"0.0.1",
      "rdc-ab-test-client":"rdc-search-for-sale", "srp-consumer-triggered-request":"rdc-search-for-sale" },
    { "x-is-bot":"false", "Rdc-Client-Name":"WEB_SRP_ORACLE", "Rdc-Client-Version":"0.0.1" }
  ];
  let cachedEP = null, cachedHdr = {};

  // The home(property_id) query — same root as the school query that works
  const HOME_Q = \`query HomeDescription($propertyId: ID!) {
    home(property_id: $propertyId) {
      property_id
      description { text }
    }
  }\`;

  async function gqlOnce(ep, hdrs, body) {
    const res = await fetch(ep, {
      method: "POST", credentials: "include",
      headers: { "content-type": "application/json", accept: "application/json", ...hdrs },
      body: JSON.stringify(body)
    });
    if (!res.ok) return null;
    const j = await res.json();
    return j?.data ?? null;
  }

  async function gql(body) {
    if (cachedEP) {
      const d = await gqlOnce(cachedEP, cachedHdr, body);
      if (d) return d;
    }
    for (const ep of EPS) {
      for (const h of HDR_SETS) {
        const d = await gqlOnce(ep, h, body);
        if (d) { cachedEP = ep; cachedHdr = h; return d; }
      }
    }
    return null;
  }

  // HTML page fallback with retry on 429
  async function fetchHtml(url) {
    for (let attempt = 0; attempt <= RETRY_WAITS.length; attempt++) {
      try {
        const res = await fetch(url, { headers: { Accept: "text/html" }, credentials: "include" });
        if (res.status === 429) {
          const wait = RETRY_WAITS[attempt] ?? 60000;
          console.log(\`  ⏳ 429 rate-limited, waiting \${wait/1000}s before retry…\`);
          await sleep(wait);
          continue;
        }
        if (!res.ok) return "";
        return await res.text();
      } catch { return ""; }
    }
    return "";
  }

  function descFromHtml(html) {
    if (!html) return "";
    // Try embedded JSON patterns (Next.js data, JSON-LD, inline scripts)
    const patterns = [
      /"text":\\s*"((?:\\\\\\\\.|[^"\\\\\\\\]){30,})"/,
      /"description":\\s*"((?:\\\\\\\\.|[^"\\\\\\\\]){30,})"/,
      /"homeDescription":\\s*"((?:\\\\\\\\.|[^"\\\\\\\\]){30,})"/
    ];
    for (const re of patterns) {
      const m = html.match(re);
      if (m) {
        try { return clean(JSON.parse('"' + m[1] + '"')); } catch {}
        return clean(m[1]);
      }
    }
    return "";
  }

  const results = [];

  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    let desc = "";

    // Strategy 1: GraphQL home(property_id) → description.text
    if (it.pid) {
      try {
        const d = await gql({
          operationName: "HomeDescription",
          query: HOME_Q,
          variables: { propertyId: it.pid }
        });
        desc = clean(d?.home?.description?.text ?? "");
      } catch {}
    }

    // Strategy 2: Fetch HTML page
    if (!desc) {
      const html = await fetchHtml(it.url);
      desc = descFromHtml(html);
    }

    if (desc) {
      const s = sentence(desc, it.kw);
      results.push({ row: it.row, kw: it.kw, sentence: s, url: it.url });
      console.log(\`%c[\${i+1}/\${total}] Row \${it.row} ✓ "\${s.slice(0,80)}…"\`, "color:#10b981");
    } else {
      console.warn(\`[\${i+1}/\${total}] Row \${it.row} ✗ no description\`);
    }

    if (i < items.length - 1) await sleep(DELAY);
  }
  ${OUTPUT}
})();
`;
}

// ═══════════════════════════════════════════════════════════════════════════
// REDFIN — same-origin HTML fetch with retry on 429
// ═══════════════════════════════════════════════════════════════════════════
function genRedfin(rows) {
  const data = JSON.stringify(rows.map(r => ({ row: r.rowNum, kw: r.kw, url: r.link })), null, 2);

  return `// fix-redfin-descriptions.js — paste on https://www.redfin.com
// ${rows.length} listings.
(async () => {
  if (!location.hostname.includes("redfin.com")) { console.error("Open redfin.com first!"); return; }
  ${SHARED}

  const DELAY = 2500;
  const RETRY_WAITS = [10000, 30000, 60000];
  const START = 0;
  const LIMIT = Infinity;

  const ALL = ${data};
  const items = ALL.slice(START, Math.min(ALL.length, START + (LIMIT === Infinity ? ALL.length : LIMIT)));
  const total = items.length;
  console.log(\`%c[redfin] \${total} listings to process\`, "color:#3b82f6;font-size:14px");

  async function fetchWithRetry(url) {
    for (let attempt = 0; attempt <= RETRY_WAITS.length; attempt++) {
      try {
        const res = await fetch(url, { headers: { Accept: "text/html" }, credentials: "include" });
        if (res.status === 429) {
          const wait = RETRY_WAITS[attempt] ?? 60000;
          console.log(\`  ⏳ 429, waiting \${wait/1000}s…\`);
          await sleep(wait); continue;
        }
        if (!res.ok) return "";
        return await res.text();
      } catch { return ""; }
    }
    return "";
  }

  function extractDesc(html) {
    if (!html) return "";
    const pats = [
      /"listingRemarks":\\s*"((?:\\\\\\\\.|[^"\\\\\\\\]){25,})"/,
      /"remarks":\\s*"((?:\\\\\\\\.|[^"\\\\\\\\]){25,})"/,
      /"description":\\s*"((?:\\\\\\\\.|[^"\\\\\\\\]){25,})"/,
      /"text":\\s*"((?:\\\\\\\\.|[^"\\\\\\\\]){25,})"/
    ];
    for (const re of pats) {
      const m = html.match(re);
      if (m) { try { return clean(JSON.parse('"'+m[1]+'"')); } catch {} return clean(m[1]); }
    }
    // DOM fallback
    try {
      const doc = new DOMParser().parseFromString(html, "text/html");
      const el = doc.querySelector('[data-rf-test-id="listing-remarks"]')
        || doc.querySelector("#marketing-remarks-scroll") || doc.querySelector(".remarks");
      if (el?.textContent?.trim().length > 30) return clean(el.textContent);
      for (const s of doc.querySelectorAll('script[type="application/ld+json"]')) {
        try { const d = JSON.parse(s.textContent); const arr = Array.isArray(d)?d:[d];
          for (const x of arr) if (x?.description?.length > 25) return clean(x.description);
        } catch {}
      }
    } catch {}
    return "";
  }

  const results = [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    try {
      const html = await fetchWithRetry(it.url);
      const desc = extractDesc(html);
      if (!desc) { console.warn(\`[\${i+1}/\${total}] Row \${it.row} ✗ no description\`); }
      else {
        const s = sentence(desc, it.kw);
        results.push({ row: it.row, kw: it.kw, sentence: s, url: it.url });
        console.log(\`%c[\${i+1}/\${total}] Row \${it.row} ✓ "\${s.slice(0,80)}…"\`, "color:#10b981");
      }
    } catch (err) { console.error(\`[\${i+1}/\${total}] Row \${it.row} Error: \${err.message}\`); }
    if (i < items.length - 1) await sleep(DELAY);
  }
  ${OUTPUT}
})();
`;
}

// ═══════════════════════════════════════════════════════════════════════════
// ZILLOW — same-origin HTML fetch with retry on 429
// ═══════════════════════════════════════════════════════════════════════════
function genZillow(rows) {
  const data = JSON.stringify(rows.map(r => ({ row: r.rowNum, kw: r.kw, url: r.link })), null, 2);

  return `// fix-zillow-descriptions.js — paste on https://www.zillow.com
// ${rows.length} listings.
(async () => {
  if (!location.hostname.includes("zillow.com")) { console.error("Open zillow.com first!"); return; }
  ${SHARED}

  const DELAY = 3000;
  const RETRY_WAITS = [10000, 30000, 60000];
  const START = 0;
  const LIMIT = Infinity;

  const ALL = ${data};
  const items = ALL.slice(START, Math.min(ALL.length, START + (LIMIT === Infinity ? ALL.length : LIMIT)));
  const total = items.length;
  console.log(\`%c[zillow] \${total} listings to process\`, "color:#3b82f6;font-size:14px");

  async function fetchWithRetry(url) {
    for (let attempt = 0; attempt <= RETRY_WAITS.length; attempt++) {
      try {
        const res = await fetch(url, { headers: { Accept: "text/html" }, credentials: "include" });
        if (res.status === 429) {
          const wait = RETRY_WAITS[attempt] ?? 60000;
          console.log(\`  ⏳ 429, waiting \${wait/1000}s…\`);
          await sleep(wait); continue;
        }
        if (!res.ok) return "";
        return await res.text();
      } catch { return ""; }
    }
    return "";
  }

  function extractDesc(html) {
    if (!html) return "";
    const pats = [
      /"description":\\s*"((?:\\\\\\\\.|[^"\\\\\\\\]){25,})"/,
      /"homeDescription":\\s*"((?:\\\\\\\\.|[^"\\\\\\\\]){25,})"/,
      /"text":\\s*"((?:\\\\\\\\.|[^"\\\\\\\\]){25,})"/
    ];
    for (const re of pats) {
      const m = html.match(re);
      if (m) { try { return clean(JSON.parse('"'+m[1]+'"')); } catch {} return clean(m[1]); }
    }
    try {
      const doc = new DOMParser().parseFromString(html, "text/html");
      const el = doc.querySelector('[data-testid="description"]')
        || doc.querySelector(".ds-overview-section") || doc.querySelector('[class*="Description"]');
      if (el?.textContent?.trim().length > 30) return clean(el.textContent);
      const og = doc.querySelector('meta[property="og:description"]')?.getAttribute("content");
      if (og?.length > 40) return clean(og);
    } catch {}
    return "";
  }

  const results = [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    try {
      const html = await fetchWithRetry(it.url);
      const desc = extractDesc(html);
      if (!desc) { console.warn(\`[\${i+1}/\${total}] Row \${it.row} ✗ no description\`); }
      else {
        const s = sentence(desc, it.kw);
        results.push({ row: it.row, kw: it.kw, sentence: s, url: it.url });
        console.log(\`%c[\${i+1}/\${total}] Row \${it.row} ✓ "\${s.slice(0,80)}…"\`, "color:#10b981");
      }
    } catch (err) { console.error(\`[\${i+1}/\${total}] Row \${it.row} Error: \${err.message}\`); }
    if (i < items.length - 1) await sleep(DELAY);
  }
  ${OUTPUT}
})();
`;
}

// ── Write ─────────────────────────────────────────────────────────────────
const out = path.join(__dirname, "console", "description-fix");
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, "fix-realtor-descriptions.js"), genRealtor(realtorRows), "utf-8");
fs.writeFileSync(path.join(out, "fix-redfin-descriptions.js"),  genRedfin(redfinRows),  "utf-8");
fs.writeFileSync(path.join(out, "fix-zillow-descriptions.js"),  genZillow(zillowRows),  "utf-8");
console.log("Done! Scripts in server/scripts/console/description-fix/");
