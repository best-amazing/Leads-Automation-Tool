// scripts/browser-scrape/list-5-creative-finance/2-scrape/list5-propwire.js
//
// LIST #5 VERSION, generated from ../../tool-1-adu-listings/2-scrape/tool1-propwire.js:
// same Propwire search, but it keeps homes whose description offers creative
// financing, single family or duplex, 4+ beds and 2+ baths, at any price.
// Import with: npm run list5:import -- "<file>" (see ../3-import/README.md).
// ─────────────────────────────────────────────────────────────────────────────
// Browser-console script: collects Propwire deals that meet the main
// spreadsheet's criteria ("Eddy Property Research Tool 1"): an ADU keyword
// in the title/description plus the property criteria.
//
// Usage:
//   1. Open https://propwire.com in a normal browser tab and log in.
//   2. DevTools → Console → paste this whole file → Enter.
//   3. It's finished when the console prints "[propwire-list5] Done: N listing(s)".
//      Results print as a table, are copied to clipboard as CSV, and rows
//      are stored on window.__propwireList5Listings.
//   4. Import: npm run console:import -- "<CSV file>"
// ─────────────────────────────────────────────────────────────────────────────

(async () => {
  const out = (() => {
    try {
      const f = document.createElement("iframe");
      f.style.display = "none";
      document.documentElement.appendChild(f);
      return f.contentWindow?.console ?? console;
    } catch {
      return console;
    }
  })();

  if (!/(^|\.)propwire\.com$/.test(location.hostname)) {
    out.error(`This script only works on propwire.com — you ran it on ${location.hostname}. Open https://propwire.com and paste it again.`);
    return;
  }

  const T = "[propwire-list5]";
  // A second paste in the same tab would double the request rate and make
  // both copies hit Propwire's 429 limit no matter how far each backs off.
  if (window.__propwireList5Running) {
    out.error(`${T} A copy of this script is already running in this tab. Reload the page to stop it, then paste once.`);
    return;
  }
  window.__propwireList5Running = true;
  const TARGET = 1000; // total listings to collect (capped at 1000)
  const ONLY_STATES = [];
  const MAX_PER_STATE = 80;
  const PAGE_SIZE = 50;
  const MAX_PAGES_PER_STATE = 60; // pull up to 60 pages (3,000 listings) per state
  const DELAY_MS = [3000, 6000]; // slower pacing = fewer anti-bot blocks
  const DETAIL_DELAY_MS = [2500, 4500]; // 0.8–1.6s tripped Propwire's 429 limit
  const DETAIL_COOLDOWN_EVERY = 12;

  const C = {
    maxPrice: 5_000_000, // List #5: no price cap
    minBeds: 4, // List #5: 4+ beds
    minBaths: 2,
    minYearBuilt: 1950,
    newConstructionMinYear: new Date().getFullYear() - 1,
    minSchoolRating: 3,
  };

  const STATES = [
    { code: "OH", name: "Ohio", zips: null },
    { code: "IN", name: "Indiana", zips: ["46"] },
    { code: "WI", name: "Wisconsin", zips: ["53"] },
    { code: "IA", name: "Iowa", zips: ["50", "52"] },
    { code: "IL", name: "Illinois", zips: ["60"] },
    { code: "KY", name: "Kentucky", zips: ["402", "405", "421"] },
    { code: "MI", name: "Michigan", zips: ["482", "490"] },
    { code: "PA", name: "Pennsylvania", zips: ["15"] },
    { code: "MO", name: "Missouri", zips: ["63", "64"] },
    { code: "NE", name: "Nebraska", zips: ["68"] },
    { code: "KS", name: "Kansas", zips: ["66"] },
    { code: "TN", name: "Tennessee", zips: ["372"] },
    { code: "GA", name: "Georgia", zips: ["303"] },
  ];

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
    "kitchenette",
    "living quarters", "quarter", "3 home", "3 structures", "3 house", "3 dwelling",
    "4 home", "4 structures", "4 house", "4 dwelling",
    "many home", "many structures", "many house", "many dwelling",
  ];

  const KEYWORD_OVERRIDES = {
    quarter: /(?<!\b(?:three|two|\d)[\s-]?)\bquarters\b(?!\s+(?:of\s+an?|acres?|miles?)\b)|\b(?:guest|living|separate|private|caretaker'?s?|servants?'?|staff|maid'?s?|nanny|in-?law|mother-in-law)\s+quarter\b/i,
  };

  const KEYWORD_PATTERNS = ADU_KEYWORDS.map((kw) => ({
    name: kw,
    regex: KEYWORD_OVERRIDES[kw] ?? new RegExp(`\\b${kw.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&").replace(/\s+/g, "\\s+")}\\b`, "i"),
  }));


  // List #5 rules (core/creative-financing.ts: creativeCriteriaFailure and the
  // approved keywords). A first check only: the import re-checks every row.
  const KEYWORDS = [
    ["owner financing", /\bowner[- ]?financ(?:e|ed|ing)\b|\bowner (?:will|can|may|to) finance\b/i],
    ["seller financing", /\bseller[- ]?financ(?:e|ed|ing)\b|\bseller (?:will|can|may|to) finance\b/i],
    ["seller carry back", /\b(?:seller|owner) carry[- ]?backs?\b/i],
    ["owner will carry", /\bowner (?:will |may |can |to )?carry\b|\bOWC\b/i],
    ["seller will carry", /\bseller (?:will |may |can |to )?carry\b/i],
    ["owner terms", /\bowner terms\b/i],
    ["terms available", /\bterms (?:are )?available\b/i],
    ["flexible terms", /\bflexible terms\b/i],
    ["creative financing", /\bcreative (?:financing|finance|terms)\b/i],
    ["land contract", /\bland contracts?\b/i],
    ["contract for deed", /\bcontract for deed\b/i],
    ["installment sale", /\binstall?ment (?:sale|contract|land contract)\b/i],
    ["lease option", /\blease[- ]options?\b|\blease with (?:an )?option\b/i],
    ["lease purchase", /\blease[- ]purchase\b/i],
    ["rent to own", /\brent[- ]to[- ]own\b/i],
    ["no bank needed", /\bno banks? (?:needed|required|qualifying|financing|approval)\b/i],
    ["seller held mortgage", /\b(?:seller|owner)[- ]held (?:mortgage|note|financing|loan)\b/i],
    ["assumable", /\bassumable\b/i],
    ["loan assumption", /\bloan assumption\b/i],
    ["take over payments", /\btake over (?:the |their |my )?(?:monthly )?payments\b/i],
    ["subject to", /\bsubject[- ]to (?:deal|(?:the )?(?:existing|current|underlying) (?:loans?|mortgages?|financing))\b/i],
    ["motivated seller", /\bmotivated (?:seller|owner)s?\b/i],
  ];
  const findKeyword = (text) => KEYWORDS.find(([, re]) => re.test(text))?.[0];
  const L5_EXCLUDED_TYPE = /^(condo|condominium|townhouse|townhome|co-?op|manufactured|mobile|lot|land|vacant land|farm|timeshare|commercial)/i;
  const L5_MULTI_3PLUS = /\b(?:tri-?plex|four-?plex|quad-?plex|quadruplex|fiveplex|[3-9]\s*-?\s*(?:units?|unit building|family|plex)|three[- ]unit|four[- ]unit|apartment (?:building|complex))\b/i;
  const L5_EXCLUDED_TEXT = /\b(?:condo(?:minium)?|townho(?:use|me)|co-?op|manufactured|mobile(?: home)?|vacant land|bare land|land only|lot only)\b/i;
  /** Single family or duplex, 4+ beds, 2+ baths, any price, high school 3+ when known. */
  function criteriaFailure(l) {
    const type = String(l.homeType ?? "");
    if (L5_EXCLUDED_TYPE.test(type)) return `property type (${type})`;
    const headline = `${l.title ?? ""} ${type}`;
    if (L5_MULTI_3PLUS.test(headline) || /\b(?:tri-?plex|four-?plex|quad-?plex)\b/i.test(l.description ?? "")) return "3+ units";
    if (L5_EXCLUDED_TEXT.test(headline)) return "property type";
    if (l.beds != null && l.beds < 4) return `beds < 4 (${l.beds})`;
    if (l.baths != null && l.baths < 2) return `baths < 2 (${l.baths})`;
    const r = parseFloat(l.schoolRating ?? "");
    if (r > 0 && r < 3) return `high school rating < 3 (${l.schoolRating})`;
    return null;
  }

  function findAduKeyword(text) {
    return text ? findKeyword(text) ?? null : null;
  }
  // Tool 1's ADU keyword finder, unused here
  function toolAduKeyword(text) {
    if (!text) return null;
    for (const { name, regex } of KEYWORD_PATTERNS) {
      if (regex.test(text)) return name;
    }
    return null;
  }

  const EXCLUDED_TEXT = [
    [/\b(condo|condominium|townhouse|townhome|mobile home|manufactured home)\b/i, "property type"],
    [/\b(vacant land|bare land|land only|lot only)\b/i, "land only"],
    [/\bbungalows?\b/i, "bungalow"],
    [/\b(55\+|55 and older|55 and over|active adult|senior community)/i, "55+ community"],
    [/\bauctions?\b/i, "auction"],
    [/\b(foreclosures?|bank[- ]owned|reo)\b/i, "foreclosure"],
    [/\bshort sale\b/i, "short sale"],
  ];
  const HOA_TEXT_RE = /\b(hoa|home ?owners?'? association|home owner'?s? association)\b/i;
  const NO_HOA_TEXT_RE =
    /\b(no|without|zero|free of)\s+(an?\s+)?(hoa|home ?owners?'? association)\b|\bhoa\s*(fees?)?\s*[:\-]?\s*(none|no|n\/a|\$?0\b)/i;
  const NEW_CONSTRUCTION_RE =
    /\b(new[- ]construction|newly (?:constructed|built)|new[- ]build|to[- ]be[- ]built|under construction|pre[- ]?construction|proposed construction|spec home|est(?:\.|imated)? completion)\b/gi;
  const IMPROVEMENT_RE =
    /^[^.;!]{0,30}?\b(garage|barn|pole barn|shed|deck|porch|patio|addition|fence|driveway|roof|carport|workshop|outbuilding)s?\b/i;

  const known = (v) => typeof v === "number" && Number.isFinite(v) && v > 0;

  function newConstructionReason(l) {
    if (known(l.yearBuilt)) {
      return l.yearBuilt >= C.newConstructionMinYear ? `new construction (built ${l.yearBuilt})` : null;
    }
    const text = `${l.title ?? ""} ${l.description ?? ""}`;
    for (const m of text.matchAll(NEW_CONSTRUCTION_RE)) {
      if (IMPROVEMENT_RE.test(text.slice(m.index + m[0].length))) continue;
      return `new construction ("${m[0].toLowerCase()}")`;
    }
    return null;
  }

  function tool1CriteriaFailure(l) {
    if (known(l.price) && l.price > C.maxPrice) return `price ${l.price}`;
    if (known(l.beds) && l.beds < C.minBeds) return `beds ${l.beds}`;
    if (known(l.baths) && l.baths < C.minBaths) return `baths ${l.baths}`;
    if (known(l.yearBuilt) && l.yearBuilt < C.minYearBuilt) return `built ${l.yearBuilt}`;
    const nc = newConstructionReason(l);
    if (nc) return nc;
    if (l.homeType && /CONDO|TOWN|MOBILE|MANUF/i.test(l.homeType)) return `type ${l.homeType}`;
    const text = `${l.title ?? ""} ${l.description ?? ""}`;
    if (HOA_TEXT_RE.test(text) && !NO_HOA_TEXT_RE.test(text)) return "HOA (mentioned)";
    for (const [re, reason] of EXCLUDED_TEXT) {
      if (re.test(text)) return reason;
    }
    return null;
  }

  // A JWT whose exp claim is in the past is useless: every request 401s.
  function jwtExpired(t) {
    try {
      const parts = String(t).split(".");
      if (parts.length !== 3) return false; // not a JWT — can't tell, assume usable
      const payload = JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/")));
      return typeof payload.exp === "number" && payload.exp * 1000 < Date.now() + 30_000;
    } catch {
      return false;
    }
  }

  function findToken() {
    const t = findTokenAny();
    return t && !jwtExpired(t) ? t : null;
  }

  function findTokenAny() {
    try {
      const appEl = document.getElementById("app");
      if (appEl?.dataset?.page) {
        const page = JSON.parse(appEl.dataset.page);
        const t = page?.props?.token || page?.props?.auth?.token || page?.token;
        if (t && typeof t === "string" && t.length > 30) return t;
      }
    } catch {}

    const storageKeys = ["token", "auth_token", "jwt", "propwire_token", "authToken", "access_token"];
    for (const store of [sessionStorage, localStorage]) {
      for (const k of storageKeys) {
        try {
          const v = store.getItem(k);
          if (v) {
            const clean = v.replace(/^"|"$/g, "").replace(/^Bearer\s+/i, "");
            if (clean.length > 30) return clean;
          }
        } catch {}
      }
      try {
        for (let i = 0; i < store.length; i++) {
          const k = store.key(i);
          const v = store.getItem(k);
          if (typeof v === "string" && v.startsWith("eyJ") && v.length > 50) return v;
          if (typeof v === "string" && v.includes("Bearer eyJ")) {
            const m = v.match(/Bearer\s+(eyJ[\w\.-]+)/i);
            if (m) return m[1];
          }
        }
      } catch {}
    }
    return null;
  }

  // A token pasted on an earlier run is kept in sessionStorage; drop it once it expires
  try {
    const saved = sessionStorage.getItem("propwire_token");
    if (saved && jwtExpired(saved)) sessionStorage.removeItem("propwire_token");
  } catch {}

  let token = findToken();
  if (!token) {
    token = prompt(`${T} Please paste your Propwire Bearer Token (found in DevTools Network tab -> property_search -> Authorization header):`);
    if (token) {
      token = token.replace(/^Bearer\s+/i, "").trim();
      sessionStorage.setItem("propwire_token", token);
    }
  }

  if (!token) {
    out.error(`${T} No Bearer token found. Please perform one search on Propwire, then paste this script again.`);
    window.__propwireList5Running = false;
    return;
  }

  out.log(`${T} Starting search across target states...`);

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let requestCount = 0;
  const pause = async () => {
    requestCount++;
    const base = DELAY_MS[0] + Math.random() * (DELAY_MS[1] - DELAY_MS[0]);
    const cooldown = requestCount % 12 === 0 ? 20_000 + Math.random() * 20_000 : 0;
    if (cooldown) out.warn(`${T} Cooling down ${Math.round(cooldown / 1000)}s after ${requestCount} requests…`);
    await sleep(base + cooldown);
  };

  const MAX_FETCH_ATTEMPTS = 4;
  let askedForFreshToken = false;
  async function propwireSearch(body) {
    for (let attempt = 1; ; attempt++) {
      let resp;
      try {
        resp = await fetch("https://api.propwire.com/api/property_search", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json, text/plain, */*",
            "Accept-Language": navigator.language || "en-US,en;q=0.9",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(body),
        });
      } catch (err) {
        if (attempt < MAX_FETCH_ATTEMPTS) {
          const wait = 8_000 * attempt;
          out.warn(`${T} Request failed (${err.message}); retrying in ${wait / 1000}s…`);
          await sleep(wait);
          continue;
        }
        throw err;
      }

      if (resp.status === 401) {
        const fresh = findToken();
        if (fresh && fresh !== token && attempt < MAX_FETCH_ATTEMPTS) {
          token = fresh;
          out.warn(`${T} Token expired — refreshed it from the page; retrying…`);
          await sleep(2_000);
          continue;
        }
        if (!askedForFreshToken) {
          askedForFreshToken = true;
          try { sessionStorage.removeItem("propwire_token"); } catch {}
          const pasted = prompt(`${T} Propwire rejected the login token (401 — it has expired). Paste a fresh Bearer token from DevTools → Network → property_search → Authorization header, or Cancel to stop:`);
          const clean = (pasted || "").replace(/^Bearer\s+/i, "").trim();
          if (clean) {
            token = clean;
            try { sessionStorage.setItem("propwire_token", token); } catch {}
            out.warn(`${T} Using the new token; retrying…`);
            continue;
          }
        }
        throw new Error("401 Unauthorized");
      }

      if (resp.status === 403 || resp.status === 429 || resp.status >= 500) {
        const retryAfter = Number(resp.headers.get("retry-after"));
        const wait = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 30_000 * attempt;
        if (attempt < MAX_FETCH_ATTEMPTS) {
          out.warn(`${T} HTTP ${resp.status} (anti-bot/rate limit); backing off ${Math.round(wait / 1000)}s (attempt ${attempt}/${MAX_FETCH_ATTEMPTS})…`);
          await sleep(wait);
          continue;
        }
        throw new Error(`HTTP ${resp.status} after ${MAX_FETCH_ATTEMPTS} attempts`);
      }

      return resp;
    }
  }

  let detailRequestCount = 0;
  let detailConsecutiveFailures = 0;
  let detailDisabled = false;
  // Grows on every 429 and shrinks slowly on success, so pacing adapts to
  // Propwire's rate limit instead of hammering it with fixed short delays.
  let detailSlowdown = 1;

  const detailPause = async () => {
    detailRequestCount++;
    const base = (DETAIL_DELAY_MS[0] + Math.random() * (DETAIL_DELAY_MS[1] - DETAIL_DELAY_MS[0])) * detailSlowdown;
    const cooldown = detailRequestCount % DETAIL_COOLDOWN_EVERY === 0 ? 8_000 + Math.random() * 7_000 : 0;
    if (cooldown) out.warn(`${T} Detail cooldown ${Math.round(cooldown / 1000)}s after ${detailRequestCount} requests…`);
    await sleep(base + cooldown);
  };

  function cookieValue(name) {
    return document.cookie.split("; ").reduce((acc, part) => {
      const [k, ...rest] = part.split("=");
      return k === name ? decodeURIComponent(rest.join("=")) : acc;
    }, "");
  }

  async function propwireDetail(propertyId) {
    const MAX_DETAIL_ATTEMPTS = 5;
    for (let attempt = 1; attempt <= MAX_DETAIL_ATTEMPTS; attempt++) {
      const xsrf = cookieValue("XSRF-TOKEN");
      let resp;
      try {
        resp = await fetch("https://propwire.com/pw_property_detail", {
          method: "POST",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json, text/plain, */*",
            "Accept-Language": navigator.language || "en-US,en;q=0.9",
            Origin: "https://propwire.com",
            Referer: "https://propwire.com/",
            "x-requested-with": "XMLHttpRequest",
            ...(xsrf ? { "x-xsrf-token": xsrf } : {}),
            ...(attempt === 1 ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ id: /^\d+$/.test(propertyId) ? Number(propertyId) : propertyId }),
        });
      } catch (err) {
        if (attempt < MAX_DETAIL_ATTEMPTS) {
          await sleep(5_000 * attempt);
          continue;
        }
        return null;
      }

      if (resp.status === 401 && attempt === 1) {
        const fresh = findToken();
        if (fresh && fresh !== token) {
          token = fresh;
          continue;
        }
      }
      if ((resp.status === 401 || resp.status === 403) && attempt === 1) continue;
      if (resp.status === 429) detailSlowdown = Math.min(detailSlowdown * 2, 8);
      if ((resp.status === 429 || resp.status >= 500) && attempt < MAX_DETAIL_ATTEMPTS) {
        const retryAfter = Number(resp.headers.get("retry-after"));
        const wait = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 20_000 * attempt + Math.random() * 10_000;
        out.warn(`${T} Detail HTTP ${resp.status}; waiting ${Math.round(wait / 1000)}s (attempt ${attempt}/${MAX_DETAIL_ATTEMPTS}, pacing x${detailSlowdown})…`);
        await sleep(wait);
        continue;
      }
      if (!resp.ok) return null;
      detailSlowdown = Math.max(1, detailSlowdown * 0.9);

      try {
        const json = await resp.json();
        const records = json?.response ?? json?.data?.properties ?? json?.properties ?? [];
        if (!Array.isArray(records) || !records.length) return null;
        return records.find((r) => String(r.id ?? r.property_id ?? "") === String(propertyId)) ?? records[0];
      } catch {
        return null;
      }
    }
    return null;
  }

  function extractDetailDescription(record, depth = 0) {
    if (record == null || depth > 5) return "";
    if (typeof record === "string") {
      const s = record.trim();
      return s.length > 20 && !/^https?:\/\//i.test(s) ? s : "";
    }
    if (Array.isArray(record)) {
      for (const v of record) {
        const s = extractDetailDescription(v, depth + 1);
        if (s) return s;
      }
      return "";
    }
    if (typeof record !== "object") return "";

    for (const [k, v] of Object.entries(record)) {
      if (typeof v === "string" && /(description|remarks?|comments?|narrative|marketing|overview|summary)/i.test(k)) {
        const s = v.trim();
        if (s.length > 20 && !/^https?:\/\//i.test(s)) return s;
      }
    }
    for (const v of Object.values(record)) {
      if (v && typeof v === "object") {
        const s = extractDetailDescription(v, depth + 1);
        if (s) return s;
      }
    }
    return "";
  }

  // @skiplist-start — generated by `npm run console:skiplists`; don't edit by hand
  // Listings already in "Creative Finance Deals - Sheet 5" + dedupe store (2026-12-23 20:11 UTC) — skipped
  const SKIP_KEYS = new Set([
    "a:1 the|15210", "a:1005 haverhill|45373", "a:1015 cutter|45202", "a:1017 sherwood|43311", "a:10210 pierpont|44108", "a:10269 lakota|46310", "a:103 junction|45157", "a:105 market|43014",
    "a:1091 vernon|43207", "a:1145 rose|68502", "a:117 cooper|43950", "a:117 court|44024", "a:117 ct|44024", "a:11818 dorcas|68144", "a:121 meadowcrest|62221", "a:1239 schiller|40204",
    "a:125 fawn|45030", "a:130 burgess|45415", "a:1304 73rd|44102", "a:1309 saint|48001", "a:1309 st clair|48001", "a:1328 le|43235", "a:13405 svec|44120", "a:1346 prayview|45140",
    "a:14131 sylvia|44110", "a:15309 kishwaukee|60098", "a:154 main|43130", "a:1547 clairtonica|15205", "a:15610 holmes|44110", "a:1586 rich|43205", "a:1623 norcol|45231", "a:166 ohio|43907",
    "a:1725 ashland|60608", "a:1758 algonac|44112", "a:1812 broadway|43609", "a:1821 tall|60002", "a:184 circle|44442", "a:1909 bosart|46218", "a:1924 chestnut|40203", "a:1934 midlothian|44502",
    "a:1984 cruden|45342", "a:2005 riverside|45405", "a:201 broadway|62476", "a:2019 route 772|45612", "a:2019 state|45612", "a:202 washington|45331", "a:2024 rustling|45431", "a:210 main|45334",
    "a:210 sycamore|66866", "a:2266 woodson|45414", "a:241 oak|60901", "a:2457 paul|30318", "a:2521 10th|46201", "a:2523 tecumseh|45503", "a:2524 muirfield|45431", "a:2536 indianapolis|46208",
    "a:260 broadway|45142", "a:2636 springwells|48209", "a:2662 2678|45405", "a:2730 4th|45403", "a:2757 broadway|52001", "a:27870 marquette|44070", "a:2802 seymour|45503", "a:2820 pointe|46229",
    "a:2899 horsham|43123", "a:2904 2908|43209", "a:2904 bellwood|43209", "a:2908 bellwood|43209", "a:2993 mcintosh|44641", "a:30 2nd|45005", "a:30 second|45005", "a:300 eastlawn|43701",
    "a:303 booth|52157", "a:3058 penrose|45211", "a:308 1st|50163", "a:3183 elora|45011", "a:3201 drake|43125", "a:3222 market|40212", "a:331 chase|50461", "a:3564 67th|44102",
    "a:3616 cooper|45241", "a:364 wing|48167", "a:38 elinor|44305", "a:3875 mystic|43123", "a:3904 bakers|30331", "a:4 itawamba|45171", "a:400 buckingham|45385", "a:402 morrison|43205",
    "a:414 mitchell|45217", "a:4146 silver|45424", "a:428 postle|43228", "a:437 48th|60615", "a:44 centre|45403", "a:4517 justine|60609", "a:4702 71st|64151", "a:4702 northwest|64151",
    "a:4824 appaloosa|45040", "a:4829 lougean|15207", "a:486 melissa|43064", "a:4863 brixston|43026", "a:506 depot|43469", "a:5083 devonshire|48224", "a:5160 sweetleaf|45424", "a:5307 greenview|45036",
    "a:5353 sherman|53209", "a:53532 high|43912", "a:540 grand|45205", "a:5483 long|45011", "a:5525 brushy|45103", "a:567 shepherd|45385", "a:58085 aspen|46561", "a:5818 columbus|44870",
    "a:5911 peridot|43123", "a:5922 melvina|60646", "a:5931 gander|45424", "a:6025 outlook|45152", "a:607 main|44811", "a:6071 landsbury|43017", "a:6312 union|66054", "a:6381 darby|43228",
    "a:6401 furnas|46221", "a:6690 mccurdy|43015", "a:6730 jennifer|45248", "a:677 timberlake|43081", "a:6770 elbrook|45237", "a:7068 v|49097", "a:707 kammer|45417", "a:7134 langham|46259",
    "a:7143 marissa|43537", "a:767 valley|45690", "a:7840 linder|60053", "a:7865 newbury|45371", "a:7909 goodman|44105", "a:7914 dorver|44105", "a:8019 francisco|60652", "a:867 blvd|44108",
    "a:8860 shenandoah|43147", "a:9058 winfield|44039", "a:9155 brehm|45252", "a:926 harmon|43223", "a:95 m|64086", "a:9686 arrowwood|43064", "a:n4723 ridgeview|53901", "cb:P00800000HMAN2LcdwJya2XCH0CLKOZHU5ByO52W",
    "cb:P00800000HMAmdhwVBL7m7Yzn2xThgH1hl679AXp", "cb:P00800000HMBB8rg86sNblRo13ZUJRp40gtFqv49", "cb:P00800000HMCGJoPUZyJoSVwKsXBRErkfrv7xq29", "cb:P00800000HMCGLNikDKfS17dFiSz2GFp4X1LqjN1", "cb:P00800000HMD1FHZam5dNHpYRPVGH1cbqrfKHrBC", "cx:2585265", "cx:2818854", "cx:2825333",
    "d:1 the blvd|15210", "d:1005 haverhill dr|45373", "d:1015 cutter st|45202", "d:1017 sherwood loop|43311", "d:10210 pierpont ave|44108", "d:10269 lakota ct|46310", "d:103 junction pt|45157", "d:105 market st|43014",
    "d:1091 vernon dr|43207", "d:1145 rose st|68502", "d:117 cooper dr|43950", "d:117 ct st|44024", "d:11818 dorcas st|68144", "d:121 meadowcrest dr|62221", "d:1239 schiller ave|40204", "d:125 fawn dr|45030",
    "d:130 burgess ave|45415", "d:1304 w 73rd st|44102", "d:1309 saint clair|48001", "d:1309 st clair|48001", "d:1328 le anne marie cir|43235", "d:13405 svec ave|44120", "d:1346 prayview ct|45140", "d:14131 sylvia ave|44110",
    "d:15309 kishwaukee valley rd|60098", "d:154 e main st|43130", "d:1547 clairtonica st|15205", "d:15610 holmes ave|44110", "d:1586 e rich st|43205", "d:1623 norcol ln|45231", "d:166 s ohio st|43907", "d:1725 s ashland ave|60608",
    "d:1725 south ashland ave|60608", "d:1758 algonac rd|44112", "d:1812 s broadway st|43609", "d:1821 tall oaks dr|60002", "d:184 circle view dr|44442", "d:1909 n bosart ave|46218", "d:1909 north bosart ave|46218", "d:1924 w chestnut st|40203",
    "d:1924 west chestnut st|40203", "d:1934 e midlothian blvd|44502", "d:1984 cruden bay way|45342", "d:2005 riverside dr|45405", "d:201 s broadway st|62476", "d:2019 route 772|45612", "d:2019 state route 772|45612", "d:202 washington ave|45331",
    "d:2024 rustling oak ct|45431", "d:210 n main st|45334", "d:210 n sycamore st|66866", "d:2266 woodson dr|45414", "d:241 w oak st|60901", "d:241 west oak st|60901", "d:2457 paul ave northwest|30318", "d:2457 paul ave nw|30318",
    "d:2521 e 10th st|46201", "d:2521 east 10th st|46201", "d:2523 tecumseh ave|45503", "d:2524 muirfield dr|45431", "d:2536 indianapolis ave|46208", "d:260 n broadway st|45142", "d:260 north broadway st|45142", "d:2636 springwells st|48209",
    "d:2636 springwells|48209", "d:2662 2678 n main st|45405", "d:2730 e 4th st|45403", "d:2730 east 4th st|45403", "d:2757 broadway st|52001", "d:27870 marquette blvd|44070", "d:2802 seymour ln|45503", "d:2820 pointe harbour dr|46229",
    "d:2899 horsham dr|43123", "d:2904 2908 bellwood ave|43209", "d:2993 mcintosh dr ne|44641", "d:30 w 2nd st|45005", "d:30 w second st|45005", "d:300 eastlawn cir|43701", "d:303 booth ln|52157", "d:3058 penrose pl|45211",
    "d:308 se 1st st|50163", "d:3183 elora ln|45011", "d:3201 drake ave|43125", "d:3222 w market st|40212", "d:3222 west market st|40212", "d:331 chase st|50461", "d:3564 w 67th st|44102", "d:3616 cooper rd|45241",
    "d:364 s wing|48167", "d:38 elinor ave|44305", "d:3875 mystic way|43123", "d:3904 bakers ferry rd sw|30331", "d:4 itawamba cv|45171", "d:400 buckingham pl|45385", "d:402 morrison ave|43205", "d:414 e mitchell ave|45217",
    "d:4146 silver oak way|45424", "d:428 postle blvd|43228", "d:437 e 48th st|60615", "d:44 centre st|45403", "d:4517 s justine st|60609", "d:4702 northwest 71st st|64151", "d:4702 nw 71st st|64151", "d:4824 appaloosa trl|45040",
    "d:4829 lougean ave|15207", "d:486 melissa dr|43064", "d:4863 brixston dr|43026", "d:506 depot st|43469", "d:5083 devonshire rd|48224", "d:5160 sweetleaf dr|45424", "d:5307 greenview ln|45036", "d:5353 n sherman blvd|53209",
    "d:5353 north sherman blvd|53209", "d:53532 high ridge rd|43912", "d:540 grand ave|45205", "d:5483 long trail ct|45011", "d:5525 brushy fork rd|45103", "d:567 shepherd rd|45385", "d:58085 aspen dr|46561", "d:5818 columbus ave|44870",
    "d:5911 peridot st|43123", "d:5922 n melvina ave|60646", "d:5931 gander rd e|45424", "d:6025 outlook ct|45152", "d:607 w main st|44811", "d:6071 landsbury ct|43017", "d:6312 union rd|66054", "d:6381 darby plains st|43228",
    "d:6401 furnas rd|46221", "d:6690 mccurdy rd|43015", "d:6730 jennifer lynn dr|45248", "d:677 timberlake dr|43081", "d:6770 elbrook ave|45237", "d:7068 e v ave|49097", "d:707 kammer ave|45417", "d:7134 langham ct|46259",
    "d:7143 marissa ct|43537", "d:767 valley rd|45690", "d:7840 linder ave|60053", "d:7865 newbury rd|45371", "d:7909 goodman ave|44105", "d:7914 dorver ave|44105", "d:8019 s francisco ave|60652", "d:867 e blvd|44108",
    "d:867 east blvd|44108", "d:8860 shenandoah dr nw|43147", "d:9058 winfield ln|44039", "d:9155 brehm rd|45252", "d:926 harmon ave|43223", "d:95 m st|64086", "d:9686 arrowwood dr|43064", "d:hazel crest|60429",
    "d:n4723 ridgeview dr|53901", "d:svec ave|44120", "d:toledo|43612", "rf:100599032", "rf:100605019", "rf:100758673", "rf:100971100", "rf:101052406",
    "rf:112799828", "rf:116715161", "rf:120850683", "rf:123813679", "rf:127227695", "rf:127447985", "rf:128221105", "rf:174647308",
    "rf:174856591", "rf:181264403", "rf:184797696", "rf:185061121", "rf:185066597", "rf:185598730", "rf:190182630", "rf:63717401",
    "rf:66191635", "rf:66572708", "rf:66584863", "rf:70298059", "rf:70304827", "rf:70415557", "rf:70609386", "rf:70671865",
    "rf:71325961", "rf:71424774", "rf:71832661", "rf:75658343", "rf:75664796", "rf:75864955", "rf:76018584", "rf:76148828",
    "rf:76271317", "rf:76309522", "rf:78755197", "rf:78892494", "rf:78897671", "rf:78917682", "rf:78965460", "rf:79543267",
    "rf:79616326", "z:102306747", "z:111622118", "z:118120371", "z:2054866503", "z:2092825626", "z:218264549", "z:305950095",
    "z:33346996", "z:33388845", "z:33389321", "z:338776749", "z:33979802", "z:34031940", "z:34045926", "z:34137795",
    "z:34848691", "z:34985098", "z:35078885", "z:35091660", "z:35127053", "z:3548332", "z:35611333", "z:3977437",
    "z:446022911", "z:449573526", "z:465730322", "z:466493454", "z:51267859", "z:6578446", "z:75877024", "z:77009288",
    "z:79996551", "z:82326417", "z:84488216", "z:88048653", "z:88310297", "z:88314066", "z:89185336", "z:91179013",
    "z:91219266", "z:92556565", "z:97147388",
  ]);
  const sheetKeys = function sheetKeys(address, zip, url) {
    const keys = [];
    const addr = String(address ?? "");
    const firstPart = addr.split(",")[0].toLowerCase().replace(/['’]/g, "");
  
    // Strip unit/apt/ste/suite/#/lot/space from street line for base address matching
    let cleanStreet = firstPart
      .replace(/\b(?:apt|unit|ste|suite|lot|space|spc)\s*#?[\w-]+/gi, "")
      .replace(/#\s*[\w-]+/g, "")
      .replace(/[.#]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  
    // Canonicalize rural routes and directionals so the same property matches
    // no matter how a site spells it:
    //   "CR 653" / "County Road 653"            → "county rd 653"
    //   "20006 59 Hwy" / "20006 Highway 59"     → "20006 highway 59"
    //   "Saint Andrews Walk" / "St Andrews Walk" → "st andrews walk"
    cleanStreet = cleanStreet
      .replace(/\bsaint\b/gi, "st")
      .replace(/\bcounty\s+(?:road|rd)\b/gi, "county rd")
      .replace(/\bcty\s+(?:road|rd)\b/gi, "county rd")
      .replace(/\bcr\b/gi, "county rd")
      .replace(/\bstate\s+(?:route|rte|rt)\b/gi, "route")
      .replace(/\bstate\s+(?:hwy|highway)\b/gi, "highway")
      .replace(/\b(?:sr|rte|rt)\b/gi, "route")
      .replace(/\bhwy\b/gi, "highway")
      // Put the route number after the word ("59 Hwy" → "Highway 59"), but
      // leave a leading house number alone ("100 Route 66" stays intact).
      .replace(/(\s)(\d+)\s+(highway|route)\b/gi, "$1$3 $2")
      .replace(/\b(?:northeast|north-east)\b/gi, "ne")
      .replace(/\b(?:northwest|north-west)\b/gi, "nw")
      .replace(/\b(?:southeast|south-east)\b/gi, "se")
      .replace(/\b(?:southwest|south-west)\b/gi, "sw")
      .replace(/\bnorth\b/gi, "n")
      .replace(/\bsouth\b/gi, "s")
      .replace(/\beast\b/gi, "e")
      .replace(/\bwest\b/gi, "w")
      .replace(/\s+/g, " ")
      .trim();
  
    // House number (including Wisconsin grid "W10004", ranges "230-234", "906 & 908")
    const m = cleanStreet.match(/^\s*([a-z]?\d+)[a-z]?(?:\s*(?:-|&|and)\s*([a-z]?\d+)[a-z]?)?\s+(.*)$/);
    const z = (String(zip ?? "").match(/\d{5}/) || addr.match(/\b(\d{5})(?:-\d{4})?\s*$/) || [])[0];
    let word = m && m[3].split(/\s+/).find((w) => w && !/^(n|s|e|w|ne|nw|se|sw|north|south|east|west)$/.test(w));
    // Route addresses must keep the designator in the loose key, otherwise every
    // county road / highway with the same house number in a ZIP would collide.
    const route = m && m[3].match(/^((?:county\s+rd)|highway|route)\s+([a-z0-9]+)/i);
    if (route) {
      const designator = route[2].toLowerCase()
        .replace(/^(?:street|st)$/, "st")
        .replace(/^(?:avenue|ave)$/, "ave")
        .replace(/^(?:road|rd)$/, "rd")
        .replace(/^(?:boulevard|blvd)$/, "blvd")
        .replace(/^(?:drive|dr)$/, "dr")
        .replace(/^(?:lane|ln)$/, "ln")
        .replace(/^(?:court|ct)$/, "ct")
        .replace(/^(?:place|pl)$/, "pl");
      word = `${route[1].toLowerCase().replace(/\s+/g, " ")} ${designator}`;
    } else if (word === "st") {
      // "St Andrews" (Saint) needs the next word, or every St* street with the
      // same house number would share one key.
      const parts = m[3].split(/\s+/).filter(Boolean);
      const next = parts[parts.indexOf("st") + 1];
      if (next) word = `st ${next}`;
    }
    // Both ends of a range, so "7032-7034 NW Winter Ave" matches "7034 NW Winter Ave".
    const houses = m ? [m[1], m[2]].filter(Boolean) : [];
    if (word && z) for (const h of houses) keys.push(`a:${h} ${word}|${z}`);
  
    // Same house + street + city: catches sheet rows saved with a wrong/missing ZIP
    const city = (addr.split(",")[1] || "").trim().toLowerCase();
    if (word && city) for (const h of houses) keys.push(`c:${h} ${word}|${city}`);
  
    // Normalized street token (matches AduDedupeKey format: e.g. "17191 sagamore rd|44146")
    if (z && cleanStreet) {
      const normStreet = cleanStreet
        .replace(/\b(?:street|st)\.?\b/gi, "st")
        .replace(/\b(?:avenue|ave)\.?\b/gi, "ave")
        .replace(/\b(?:road|rd)\.?\b/gi, "rd")
        .replace(/\b(?:boulevard|blvd)\.?\b/gi, "blvd")
        .replace(/\b(?:drive|dr)\.?\b/gi, "dr")
        .replace(/\b(?:lane|ln)\.?\b/gi, "ln")
        .replace(/\b(?:court|ct)\.?\b/gi, "ct")
        .replace(/\b(?:place|pl)\.?\b/gi, "pl")
        .replace(/\b(?:way)\.?\b/gi, "way")
        .replace(/[^a-z0-9\s]/gi, " ")
        .replace(/\s+/g, " ")
        .trim();
      if (normStreet) keys.push(`d:${normStreet}|${z}`);
    }
  
    // Listing platform URL IDs
    const u = String(url ?? "");
    const rf = u.match(/redfin\.com\/.*\/home\/(\d+)/);
    if (rf) keys.push(`rf:${rf[1]}`);
    const zp = u.match(/(\d+)_zpid/);
    if (zp) keys.push(`z:${zp[1]}`);
    const rl = u.match(/realtor\.com\/.*_(M[\d-]+)/);
    if (rl) keys.push(`rl:${rl[1]}`);
    const il = u.match(/investorlift\.com\/(?:marketplace\/(?:deal|p)\/(\d+)|buy\/deals\/([A-Za-z0-9]+))/);
    if (il) keys.push(`il:${il[1] ?? il[2]}`);
    const cx = u.match(/crexi\.com\/properties\/(\d+)/);
    if (cx) keys.push(`cx:${cx[1]}`);
    const cl = u.match(/craigslist\.org\/.*\/(\d+)\.html/);
    if (cl) keys.push(`cl:${cl[1]}`);
    const cb = u.match(/coldwellbanker\.com\/.*\/lid-([A-Za-z0-9]+)/);
    if (cb) keys.push(`cb:${cb[1]}`);
    const pw = u.match(/propwire\.com\/(?:realestate\/[^/]+\/|property\/)(\d+)/);
    if (pw) keys.push(`pw:${pw[1]}`);
  
    return keys;
  };
  const alreadyInSheet = (address, zip, url) => sheetKeys(address, zip, url).some((k) => SKIP_KEYS.has(k));
  // Also load any listings already seen in this browser tab/session
  try {
    const _prevSeen = JSON.parse(sessionStorage.getItem("__antigravity_seen_listings:Creative Finance Deals - Sheet 5") || "[]");
    if (Array.isArray(_prevSeen)) _prevSeen.forEach((k) => SKIP_KEYS.add(k));
  } catch {}
  const markSeen = (address, zip, url) => {
    try {
      const ks = sheetKeys(address, zip, url);
      ks.forEach((k) => SKIP_KEYS.add(k));
      const _prev = JSON.parse(sessionStorage.getItem("__antigravity_seen_listings:Creative Finance Deals - Sheet 5") || "[]");
      const _merged = [...new Set([..._prev, ...ks])].slice(-5000);
      sessionStorage.setItem("__antigravity_seen_listings:Creative Finance Deals - Sheet 5", JSON.stringify(_merged));
    } catch {}
  };
  // @skiplist-end

  const rejected = {};
  const reject = (r) => { rejected[r] = (rejected[r] || 0) + 1; };
  const found = [];

  const targetStates = ONLY_STATES.length
    ? STATES.filter((s) => ONLY_STATES.includes(s.code))
    : STATES;

  for (const st of targetStates) {
    if (found.length >= TARGET) break;
    let stateFound = 0;
    out.log(`${T} Searching ${st.name} (${st.code})...`);

    for (let page = 0; page < MAX_PAGES_PER_STATE; page++) {
      if (found.length >= TARGET || stateFound >= MAX_PER_STATE) break;
      const offset = page * PAGE_SIZE;

      const body = {
        size: PAGE_SIZE,
        result_index: offset,
        house: true,
        locations: [
          {
            searchType: "T",
            state: st.code,
            stateName: st.name,
            title: `${st.name}, USA`,
          },
        ],
        lead_type_filters: ["mls_active"],
        estimated_value: { max: C.maxPrice },
      };

      let res;
      try {
        const resp = await propwireSearch(body);

        if (resp.status === 401) {
          out.error(`${T} API returned 401 Unauthorized — Bearer token has expired. Log in again or refresh.`);
          sessionStorage.removeItem("propwire_token");
          return;
        }

        if (!resp.ok) {
          out.warn(`${T} API error HTTP ${resp.status} on ${st.code} page ${page}`);
          break;
        }

        res = await resp.json();
      } catch (err) {
        if (/^401/.test(err.message)) {
          out.error(`${T} Stopped: Propwire login token expired (401). Reload propwire.com, log in, run one search, then paste this script again.`);
          try { sessionStorage.removeItem("propwire_token"); } catch {}
          window.__propwireList5Running = false;
          return;
        }
        out.warn(`${T} Request failed on ${st.code} page ${page}: ${err.message}`);
        break;
      }

      const items = res?.response ?? res?.data?.properties ?? res?.properties ?? [];
      if (!Array.isArray(items) || items.length === 0) break;

      for (const item of items) {
        const addrObj = item.address ?? {};
        const street = (typeof addrObj === "string" ? addrObj : addrObj.address ?? addrObj.street_address ?? item.street_address ?? "").trim();
        const city = (addrObj.city ?? item.city ?? "").trim();
        const state = (addrObj.state ?? item.state ?? st.code).trim().toUpperCase();
        const zip = String(addrObj.zip ?? item.zip ?? addrObj.postal_code ?? "").trim();
        const fullAddress = [street, city, state, zip].filter(Boolean).join(", ");

        if (!street || !city) { reject("missing address"); continue; }
        if (st.zips && !st.zips.some((p) => zip.startsWith(p))) { reject("zip"); continue; }

        const propId = String(item.id ?? item.property_id ?? "");
        const addrSlug = street.replace(/\s+/g, "-").replace(/[^a-zA-Z0-9-]/g, "");
        const url = `https://propwire.com/realestate/${addrSlug}/${propId}/property-details`;

        if (typeof alreadyInSheet === "function" && alreadyInSheet(fullAddress, zip, url)) {
          reject("already in sheet");
          continue;
        }

        const price = Number(item.list_price ?? item.listing_price ?? item.estimated_value) || 0;
        const beds = Number(item.bedrooms) || 0;
        const baths = Number(item.bathrooms) || 0;
        const sqft = Number(item.building_area_sf) || 0;
        const yearBuilt = Number(item.year_built) || 0;

        let lotSqft = Number(item.lot_area_sf) || 0;
        if (!lotSqft && Number(item.lot_size_acres)) lotSqft = Number(item.lot_size_acres) * 43560;

        const leadDescription = Object.entries(item.lead_type || {}).filter(([, v]) => v === true).map(([k]) => k).join(", ");
        const baseType = String(item.property_type ?? item.propertyType ?? "SFR");

        if (known(price) && price > C.maxPrice) { reject(`price ${price}`); continue; }
        if (known(beds) && beds < C.minBeds) { reject(`beds ${beds}`); continue; }
        if (known(baths) && baths < C.minBaths) { reject(`baths ${baths}`); continue; }
        if (known(yearBuilt) && yearBuilt < C.minYearBuilt) { reject(`built ${yearBuilt}`); continue; }
        if (/CONDO|TOWN|MOBILE|MANUF/i.test(baseType)) { reject(`type ${baseType}`); continue; }

        let detail = null;
        if (propId && !detailDisabled) {
          await detailPause();
          detail = await propwireDetail(propId);
          if (detail) {
            detailConsecutiveFailures = 0;
          } else {
            detailConsecutiveFailures++;
            if (detailConsecutiveFailures >= 10) {
              detailDisabled = true;
              out.warn(`${T} Detail endpoint failed ${detailConsecutiveFailures} times — falling back to lead_type flags for remaining listings.`);
            }
          }
        }

        const detailDescription = detail ? extractDetailDescription(detail) : "";
        const description = [detailDescription, leadDescription].filter(Boolean).join(" | ");
        const textToSearch = `${street} ${description}`;
        const aduKeyword = findAduKeyword(textToSearch);
        if (!aduKeyword) {
          reject("no creative keyword");
          continue;
        }

        const l = {
          id: propId,
          url,
          title: street,
          address: fullAddress,
          state,
          zip,
          price,
          beds,
          baths,
          sqft,
          lotSqft,
          yearBuilt,
          homeType: baseType,
          daysOnMarket: item.days_on_market != null ? Number(item.days_on_market) : "",
          aduKeyword,
          description,
        };

        const fail = criteriaFailure(l);
        if (fail) { reject(fail); continue; }

        found.push(l);
        if (typeof markSeen === "function") markSeen(l.address, l.zip, l.url);
        stateFound++;
        out.log(`%c${T} ✓ ${found.length}/${TARGET} [${st.code}] [${aduKeyword}] ${l.address} — $${l.price.toLocaleString()} — ${l.url}`, "color:green");
        if (found.length >= TARGET || stateFound >= MAX_PER_STATE) break;
      }

      await pause();
    }
  }

  const rows = found.map((l) => ({
    State: l.state,
    Address: l.address,
    Zip: l.zip,
    Price: l.price,
    Beds: l.beds,
    Baths: l.baths,
    SqFt: l.sqft || "",
    "Lot (acres)": l.lotSqft ? (l.lotSqft / 43560).toFixed(2) : "",
    "Year Built": l.yearBuilt || "Unknown",
    "Home Type": l.homeType,
    "Days on Market": l.daysOnMarket,
    "School Rating": "",
    "Matched Keyword": l.aduKeyword,
    "Market Status": "On-Market (MLS/Portal)",
    Description: String(l.description ?? "").replace(/\s+/g, " "),
    Link: l.url,
  }));

  window.__propwireList5Listings = rows;

  out.log(`%c${T} Done: ${found.length} listing(s)`, "font-weight:bold");
  out.log(`${T} Rejected by reason:`, rejected);
  out.table(rows);

  if (rows.length) {
    const headers = Object.keys(rows[0]);
    // Untruncated tab-separated format: paste directly into Google Sheets (Ctrl+V) without any truncation
    const tsv = [
      headers.join("\t"),
      ...rows.map((r) => headers.map((h) => String(r[h] ?? "").replace(/[\t\r\n]+/g, " ")).join("\t"))
    ].join("\n");
    try {
      if (typeof copy === "function") copy(tsv);
      else await navigator.clipboard.writeText(tsv);
      out.log(`%c${T} ✓ Untruncated table copied to clipboard! Paste directly into Google Sheets (Ctrl+V).`, "color:green;font-weight:bold");
    } catch {}
    // Also print untruncated TSV to console so copying from console never has "..." truncation
    out.log(`%c${T} Untruncated Table (copy-safe, no ellipses):`, "font-weight:bold");
    out.log(tsv);
  }
})();
