// fix-zillow-descriptions.js — paste on https://www.zillow.com
// 25 listings that were blocked on first attempt.
// Uses the same block detection as tool1-zillow: checks for __NEXT_DATA__
// and gdpClientCache in the response. If blocked, waits and retries.
//
// HOW TO USE:
//   1. Open https://www.zillow.com in Chrome (browse any listing once so cookies are set)
//   2. F12 → Console → paste this → Enter
//   3. If Zillow blocks: solve the captcha in the browser tab, the script auto-retries
//   4. When done, JSON is auto-copied to clipboard — paste into the chat

(async () => {
  if (!location.hostname.includes("zillow.com")) { console.error("Open zillow.com first!"); return; }

  const ADU_KW = [
    "accessory dwelling","adu","mother-in-law","mother in law","in-law","in law",
    "guest house","guesthouse","casita","carriage house","garage apartment",
    "separate entrance","private entrance","second kitchen","2nd kitchen","kitchenette",
    "two homes","2 homes","two houses","2 houses","living quarters","quarters",
    "quarter","multi-generational living","multigenerational living","multi-generational",
    "multigenerational","multi generational","additional living","basement apartment",
    "granny flat","tiny home","detached suite","rental income","income potential",
    "side unit","rear unit","separate living","duplex","triplex","quadplex",
    "fourplex","multi-family","multifamily","main house","4 house","main residence",
    "both homes"
  ];

  function clean(t) {
    if (!t) return "";
    return String(t).replace(/<[^>]+>/g," ").replace(/&amp;/g,"&").replace(/&lt;/g,"<")
      .replace(/&gt;/g,">").replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&nbsp;/g," ")
      .replace(/&mdash;/g,"—").replace(/&rsquo;/g,"'").replace(/&ldquo;/g,'"').replace(/&rdquo;/g,'"')
      .replace(/\\u[0-9a-fA-F]{4}/g," ").replace(/\\n|\\r|\\t/g," ")
      .replace(/\r?\n+/g," ").replace(/\s+/g," ").trim();
  }

  function sentence(desc, kw) {
    if (!desc) return "";
    const c = clean(desc); if (!c) return "";
    let tgt = kw?.trim() || "";
    const lo = c.toLowerCase();
    let idx = tgt ? lo.indexOf(tgt.toLowerCase()) : -1;
    if (idx < 0) { for (const a of ADU_KW) { const ai = lo.indexOf(a.toLowerCase()); if (ai >= 0) { tgt = a; idx = ai; break; } } }
    if (idx < 0) { const d = c.search(/[.!?](?:\s|$)/); return d > 0 ? c.slice(0, d+1).trim() : c.slice(0,160).trim(); }
    let s = 0;
    for (let i = idx-1; i >= 0; i--) {
      const ch = c[i];
      if (".!?;".includes(ch)) {
        if (ch==="." && /\d/.test(c[i-1]??"") && /\d/.test(c[i+1]??"")) continue;
        if (/\s/.test(c[i+1]??"")) { s = i+1; while (s < idx && /\s/.test(c[s])) s++; break; }
      }
    }
    let e = c.length;
    for (let i = idx+tgt.length; i < c.length; i++) {
      const ch = c[i];
      if (".!?;".includes(ch)) {
        if (ch==="." && /\d/.test(c[i-1]??"") && /\d/.test(c[i+1]??"")) continue;
        e = i+1; break;
      }
    }
    let r = c.slice(s, e).trim();
    if (r.length > 220) {
      const rlo = r.toLowerCase(), ri = rlo.indexOf(tgt.toLowerCase());
      let rs = Math.max(0, ri-60), re = Math.min(r.length, ri+tgt.length+80);
      while (rs > 0 && !/\s/.test(r[rs])) rs--;
      while (re < r.length && !/\s/.test(r[re])) re++;
      r = (rs > 0 ? "... " : "") + r.slice(rs,re).trim() + (re < r.length ? " ..." : "");
    }
    return r;
  }

  const sleep = ms => new Promise(r => setTimeout(r, ms));

  const DELAY = 3000;
  const MAX_ATTEMPTS = 4;
  const CAPTCHA_WAIT = 45000; // 45s — gives you time to solve the captcha in the tab
  const START = 0;
  const LIMIT = Infinity;

  const ALL = [
  { "row": 2195, "kw": "multi-generational living", "url": "https://www.zillow.com/homedetails/8312-Garfield-Blvd-Garfield-Heights-OH-44125/33593248_zpid/" },
  { "row": 2197, "kw": "two homes", "url": "https://www.zillow.com/homedetails/3283-W-54th-St-Cleveland-OH-44102/33353899_zpid/" },
  { "row": 2198, "kw": "two homes", "url": "https://www.zillow.com/homedetails/3707-Newark-Ave-Cleveland-OH-44109/33337202_zpid/" },
  { "row": 2199, "kw": "two homes", "url": "https://www.zillow.com/homedetails/4678-E-147th-St-Cleveland-OH-44128/33444401_zpid/" },
  { "row": 2200, "kw": "multi generational living", "url": "https://www.zillow.com/homedetails/167-E-Tallmadge-Ave-Akron-OH-44310/35466737_zpid/" },
  { "row": 2201, "kw": "ADU", "url": "https://www.zillow.com/homedetails/132-Centre-St-Dayton-OH-45403/35080317_zpid/" },
  { "row": 2258, "kw": "in-law", "url": "https://www.zillow.com/homedetails/4581-E-49th-St-Cuyahoga-Heights-OH-44125/33592503_zpid/" },
  { "row": 2261, "kw": "in-law", "url": "https://www.zillow.com/homedetails/132-Cliff-St-Dayton-OH-45405/35101522_zpid/" },
  { "row": 2262, "kw": "private entrance", "url": "https://www.zillow.com/homedetails/430-E-Streicher-St-Toledo-OH-43608/34671141_zpid/" },
  { "row": 2263, "kw": "multi-generational living", "url": "https://www.zillow.com/homedetails/1603-Sherbrook-Dr-New-Haven-IN-46774/73132016_zpid/" },
  { "row": 2264, "kw": "main residence", "url": "https://www.zillow.com/homedetails/407-Wooster-Rd-Winona-Lake-IN-46590/85486621_zpid/" },
  { "row": 2265, "kw": "in-law", "url": "https://www.zillow.com/homedetails/W10004-County-Road-Tc-Waupun-WI-53963/71321542_zpid/" },
  { "row": 2266, "kw": "main house", "url": "https://www.zillow.com/homedetails/2220-E-Vollmer-Ave-2222-Milwaukee-WI-53207/465997958_zpid/" },
  { "row": 2267, "kw": "in-law", "url": "https://www.zillow.com/homedetails/24320-77th-St-Salem-WI-53168/40332187_zpid/" },
  { "row": 2282, "kw": "in-law", "url": "https://www.zillow.com/homedetails/56-Center-St-Seville-OH-44273/63017621_zpid/" },
  { "row": 2920, "kw": "quarter", "url": "https://www.zillow.com/homedetails/894-Sioux-Ln-Macedonia-OH-44056/35364798_zpid/" },
  { "row": 2921, "kw": "in-law", "url": "https://www.zillow.com/homedetails/4166-Groveland-Ave-SW-Navarre-OH-44662/35277689_zpid/" },
  { "row": 2922, "kw": "in-law", "url": "https://www.zillow.com/homedetails/30485-Rose-Valley-Rd-Syracuse-OH-45779/233684936_zpid/" },
  { "row": 2923, "kw": "in-law", "url": "https://www.zillow.com/homedetails/300-Mill-Morr-Dr-Painesville-OH-44077/34468969_zpid/" },
  { "row": 2924, "kw": "in-law", "url": "https://www.zillow.com/homedetails/51890-Route-20-Wakeman-OH-44889/104358060_zpid/" },
  { "row": 2925, "kw": "in-law", "url": "https://www.zillow.com/homedetails/570-Wellesley-Ave-Cincinnati-OH-45224/34362686_zpid/" },
  { "row": 2926, "kw": "in-law", "url": "https://www.zillow.com/homedetails/1270-Northridge-Rd-Circleville-OH-43113/86591054_zpid/" },
  { "row": 2927, "kw": "in-law", "url": "https://www.zillow.com/homedetails/51-Cosmos-Ln-SW-Etna-OH-43062/74333545_zpid/" },
  { "row": 2928, "kw": "quarter", "url": "https://www.zillow.com/homedetails/332-Fairway-Dr-Fairborn-OH-45324/34164506_zpid/" },
  { "row": 2929, "kw": "in-laws", "url": "https://www.zillow.com/homedetails/54-Summit-Glen-Rd-Pataskala-OH-43062/74374308_zpid/" }
  ];

  const items = ALL.slice(START, Math.min(ALL.length, START + (LIMIT === Infinity ? ALL.length : LIMIT)));
  const total = items.length;
  console.log(`%c[zillow] ${total} listings to process`, "color:#3b82f6;font-size:14px");

  // ── Fetch with block detection (same logic as tool1-zillow.js) ──
  async function getHtml(url) {
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      try {
        const res = await fetch(url, {
          credentials: "include",
          headers: {
            Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
            "Accept-Language": navigator.language || "en-US,en;q=0.9",
          },
        });

        const html = await res.text();

        // Detect Zillow's anti-bot page: real listing pages contain __NEXT_DATA__ or gdpClientCache
        const isBlocked = !html.includes("__NEXT_DATA__") && !html.includes("gdpClientCache") &&
          (res.status === 403 || /captcha|press & hold|access to this page has been denied|search apartments/i.test(html));

        if (isBlocked) {
          if (attempt < MAX_ATTEMPTS) {
            console.warn(`%c  ⚠ Zillow anti-bot page! Solve the captcha in the Zillow tab, then wait — retrying in ${CAPTCHA_WAIT/1000}s (attempt ${attempt}/${MAX_ATTEMPTS})…`, "color:#f59e0b;font-weight:bold");
            await sleep(CAPTCHA_WAIT);
            continue;
          }
          console.error(`  ✗ Still blocked after ${MAX_ATTEMPTS} attempts.`);
          return "";
        }

        if (res.status === 429 || res.status === 503) {
          const wait = 30000 * attempt;
          if (attempt < MAX_ATTEMPTS) {
            console.warn(`  ⏳ HTTP ${res.status}, backing off ${wait/1000}s…`);
            await sleep(wait);
            continue;
          }
        }

        if (!res.ok) return "";
        return html;
      } catch (err) {
        if (attempt < MAX_ATTEMPTS) {
          console.warn(`  Network error (${err.message}); retrying in ${5000*attempt/1000}s…`);
          await sleep(5000 * attempt);
          continue;
        }
        return "";
      }
    }
    return "";
  }

  // ── Extract description from Zillow page (same strategy as tool1-zillow) ──
  function extractDesc(html) {
    if (!html) return "";

    const doc = new DOMParser().parseFromString(html, "text/html");

    // Strategy 1: __NEXT_DATA__ → gdpClientCache → property → description
    const nextEl = doc.getElementById("__NEXT_DATA__");
    if (nextEl) {
      try {
        const nd = JSON.parse(nextEl.textContent);
        const pp = nd?.props?.pageProps;

        // Direct description field
        const directDesc = pp?.componentProps?.description;
        if (directDesc && directDesc.length > 25) return clean(directDesc);

        // gdpClientCache contains property objects keyed by zpid
        const cacheRaw = pp?.gdpClientCache ?? pp?.componentProps?.gdpClientCache;
        if (cacheRaw) {
          const cache = typeof cacheRaw === "string" ? JSON.parse(cacheRaw) : cacheRaw;
          for (const key of Object.keys(cache)) {
            const prop = cache[key]?.property;
            if (prop?.description && prop.description.length > 25) {
              return clean(prop.description);
            }
          }
        }
      } catch {}
    }

    // Strategy 2: regex on raw HTML for embedded JSON description
    const patterns = [
      /"description"\s*:\s*"((?:\\.|[^"\\]){25,})"/,
      /"homeDescription"\s*:\s*"((?:\\.|[^"\\]){25,})"/,
      /"text"\s*:\s*"((?:\\.|[^"\\]){25,})"/
    ];
    for (const re of patterns) {
      const m = html.match(re);
      if (m) {
        try { return clean(JSON.parse('"' + m[1] + '"')); } catch {}
        return clean(m[1]);
      }
    }

    // Strategy 3: DOM element
    const el = doc.querySelector('[data-testid="description"]')
      || doc.querySelector(".ds-overview-section")
      || doc.querySelector('[class*="Description"]');
    if (el?.textContent?.trim().length > 30) return clean(el.textContent);

    // Strategy 4: og:description
    const og = doc.querySelector('meta[property="og:description"]')?.getAttribute("content");
    if (og?.length > 40) return clean(og);

    return "";
  }

  const results = [];
  const failed = [];

  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    try {
      const html = await getHtml(it.url);
      const desc = extractDesc(html);
      if (!desc) {
        console.warn(`[${i+1}/${total}] Row ${it.row} ✗ no description`);
        failed.push(it);
      } else {
        const s = sentence(desc, it.kw);
        results.push({ row: it.row, kw: it.kw, sentence: s, url: it.url });
        console.log(`%c[${i+1}/${total}] Row ${it.row} ✓ "${s.slice(0,80)}…"`, "color:#10b981");
      }
    } catch (err) {
      console.error(`[${i+1}/${total}] Row ${it.row} Error: ${err.message}`);
      failed.push(it);
    }
    if (i < items.length - 1) await sleep(DELAY);
  }

  console.log(`%c[DONE] Got ${results.length} / ${total} descriptions.`, "color:#3b82f6;font-size:14px;font-weight:bold");
  if (failed.length) {
    console.log(`%c${failed.length} rows still failed: ${failed.map(f=>f.row).join(", ")}`, "color:#ef4444");
    window.__zillowFailed = failed;
  }

  const json = JSON.stringify(results, null, 2);
  window.__fixed = results; window.__json = json;
  try { await navigator.clipboard.writeText(json);
    console.log("%c[COPIED] JSON on clipboard — paste into the chat!", "color:#10b981;font-size:14px;font-weight:bold");
  } catch { console.log("Run: copy(window.__json)"); }
  window.dl = () => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([json],{type:"application/json"})); a.download = "fixed-zillow.json"; a.click(); };
  console.log("Tip: dl() to download as file.");
  console.table(results.map(r => ({ Row:r.row, Kw:r.kw, Sentence:r.sentence.slice(0,90)+(r.sentence.length>90?"…":"") })));
})();
