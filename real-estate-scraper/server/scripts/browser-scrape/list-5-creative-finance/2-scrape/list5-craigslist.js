// scripts/browser-scrape/list-5-creative-finance/2-scrape/list5-craigslist.js
//
// LIST #5 VERSION, generated from ../../tool-1-adu-listings/2-scrape/tool1-craigslist.js:
// same Craigslist crawl, but it keeps homes whose description offers creative
// financing (owner financing, land contract, rent to own, assumable …) that
// are single family or duplex with 4+ beds and 2+ baths, at any price. Rows
// include the full description. Import them with: npm run list5:import -- "<file>"
// (see ../3-import/README.md), which applies List #5's full rules.
// ─────────────────────────────────────────────────────────────────────────────
// Browser-console script: collects Craigslist "real estate for sale" posts
// that meet the main spreadsheet's criteria ("Eddy Property Research Tool 1"):
// an ADU keyword in the title/description plus the property criteria.
//
// Usage:
//   1. Open https://www.craigslist.org (Craigslist moved every city there;
//      columbus.craigslist.org now redirects to www.craigslist.org/area/columbus).
//   2. DevTools → Console → paste this whole file → Enter.
//   3. One run covers every Craigslist area in SITES, in order, through the
//      search feed the site itself uses (sapi.craigslist.org).
//   4. It's finished when the console prints "[list5-craigslist] Done: N
//      listing(s)". Results print as a table, are copied to the clipboard as
//      CSV, and they're kept
//      on window.__list5CraigslistListings.
//   5. Import the CSV: npm run console:import -- "<CSV file>"
//
// Craigslist's own search does the keyword matching (one OR-query of the ADU
// keywords per site), so only matching posts are opened. Posts rarely carry a
// ZIP; the map pin's latitude/longitude go into the CSV and the importer looks
// the ZIP up from them. Lot size and year built come from the post text when
// the seller wrote them.
//
// Criteria mirror passesPropertyCriteria / ADU_KEYWORDS and the Craigslist
// sites in ADU_CRAIGSLIST_MARKETS (core/adu-markets.ts) — keep them in sync.
// ─────────────────────────────────────────────────────────────────────────────
(async () => {
  const out = console;
  if (location.hostname !== "www.craigslist.org") {
    out.error(`[list5-craigslist] Open https://www.craigslist.org and paste the script there (you're on ${location.hostname}).`);
    return;
  }

  const TARGET = 1000; // total listings to collect (capped at 1000)
  const ONLY_STATES = []; // limit a run to these states, e.g. ["OH"] (empty = all)
  const LOOKBACK_DAYS = 90; // CL_LOOKBACK_DAYS
  const DELAY_MS = [1500, 3000]; // random pause between requests
  const REQUEST_TIMEOUT_MS = 30_000;

  // ADU_CRAIGSLIST_MARKETS, in TARGET_STATES order: [site, state, ZIP prefixes]
  const SITES = [
    ["columbus", "OH", null], ["cleveland", "OH", null], ["toledo", "OH", null],
    ["cincinnati", "OH", null], ["dayton", "OH", null], ["akroncanton", "OH", null],
    ["youngstown", "OH", null], ["indianapolis", "IN", ["46"]], ["milwaukee", "WI", ["53"]],
    ["waterloo", "IA", ["50", "52"]], ["desmoines", "IA", ["50", "52"]], ["cedarrapids", "IA", ["50", "52"]],
    ["chicago", "IL", ["60"]], ["louisville", "KY", ["402", "405", "421"]], ["lexington", "KY", ["402", "405", "421"]],
    ["bgky", "KY", ["402", "405", "421"]], ["detroit", "MI", ["482", "490"]], ["kalamazoo", "MI", ["482", "490"]],
    ["pittsburgh", "PA", ["15"]], ["stlouis", "MO", ["63", "64"]], ["kansascity", "MO", ["63", "64"]],
    ["omaha", "NE", ["68"]], ["nashville", "TN", ["372"]], ["atlanta", "GA", ["303"]],
  ];

  const C = {
    maxPrice: 5_000_000, // List #5: no price cap
    minBeds: 4, // List #5: 4+ beds
    minBaths: 2,
    minYearBuilt: 1950,
    newConstructionMinYear: new Date().getFullYear() - 1,
  };

  // ADU_KEYWORDS — order matters: the first match is reported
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
    // Added 10/26/2026
    "living quarters", "quarter", "3 home", "3 structures", "3 house", "3 dwelling",
    "4 home", "4 structures", "4 house", "4 dwelling",
    "many home", "many structures", "many house", "many dwelling",
  ];
  // "quarter" alone would hit "quarter acre"/"quarter mile" — living space only
  const KEYWORD_OVERRIDES = {
    quarter: /(?<!\b(?:three|two|\d)[\s-]?)\bquarters\b(?!\s+(?:of\s+an?|acres?|miles?)\b)|\b(?:guest|living|separate|private|caretaker'?s?|servants?'?|staff|maid'?s?|nanny|in-?law|mother-in-law)\s+quarter\b/i,
  };
  const KEYWORD_PATTERNS = ADU_KEYWORDS.map((kw) => ({
    kw,
    re: KEYWORD_OVERRIDES[kw] ??
      new RegExp(`\\b${kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i"),
  }));
  // Craigslist's own search narrows to posts with a likely keyword; the exact
  // rules above are applied to each post afterwards.
  const SEARCH_QUERY = [
    "adu", '"in-law"', '"in law"', "inlaw", '"guest house"', '"guest home"', '"carriage house"',
    '"multi-generational"', '"multigenerational"', '"two homes"', '"two houses"', '"second home"',
    '"second house"', '"main house"', '"main home"', '"main residence"', '"private entrance"',
    '"private apartment"', '"private studio"', '"same lot"', '"one parcel"', '"living quarters"',
    "quarters", '"multiple structures"', "dwelling", '"both homes"',
  ].join(" | ");

  const PROPERTY_TYPE_TEXT =
    /\b(condo|townhouse|townhome|mobile home|manufactured|mobile|vacant land|bare land|lot only)\b/i;
  const NEW_CONSTRUCTION_RE =
    /\b(new[- ]construction|newly (?:constructed|built)|new[- ]build|to[- ]be[- ]built|under construction|pre[- ]?construction|proposed construction|spec home|est(?:\.|imated)? completion)\b/gi;
  const IMPROVEMENT_RE =
    /^[^.;!]{0,30}?\b(garage|barn|pole barn|shed|deck|porch|patio|addition|fence|driveway|roof|carport|workshop|outbuilding)s?\b/i;

  function newConstructionReason(l) {
    const year = Number(l.yearBuilt);
    if (year > 0) {
      return year >= C.newConstructionMinYear ? `new construction (built ${year})` : null;
    }
    const text = `${l.title ?? ""} ${l.description ?? ""}`;
    for (const m of text.matchAll(NEW_CONSTRUCTION_RE)) {
      if (IMPROVEMENT_RE.test(text.slice(m.index + m[0].length))) continue;
      return `new construction ("${m[0].toLowerCase()}")`;
    }
    return null;
  }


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

  // Tool 1's rules, unused here
  function tool1CriteriaFailure(l) {
    if (l.price != null && l.price > C.maxPrice) return `price ${l.price}`;
    if (l.beds != null && l.beds < C.minBeds) return `beds ${l.beds}`;
    if (l.baths != null && l.baths < C.minBaths) return `baths ${l.baths}`;
    if (l.yearBuilt != null && l.yearBuilt < C.minYearBuilt) return `built ${l.yearBuilt}`;
    const hay = [l.title, l.description, l.address].join(" ").toLowerCase();
    if (PROPERTY_TYPE_TEXT.test(hay) || /^(condo|townhouse|manufactured|land|apartment)/i.test(l.homeType ?? "")) return "property type";
    if (/\bhoa\b/.test(hay) || /home ?owner'?s? association/.test(hay)) return "HOA";
    if (/55\+|55 and older|active adult|senior community/.test(hay)) return "55+ community";
    const nc = newConstructionReason(l);
    if (nc) return nc;
    if (hay.includes("auction")) return "auction";
    if (hay.includes("foreclosure") || hay.includes("reo ") || hay.includes("bank owned")) return "foreclosure";
    if (hay.includes("short sale")) return "short sale";
    if (/\b(for rent|for lease|rent to own|lease to own|wanted to buy|we buy houses|cash for (your )?house)\b/i.test(hay)) return "not a sale";
    return null;
  }

  /**
   * Extracts the complete, natural sentence containing the matched keyword.
   * If the sentence is excessively long (>220 chars without punctuation), trims neatly at word boundaries.
   */
  function keywordContext(description, kw) {
    if (!description || !kw) return "";
    const clean = String(description).replace(/\r?\n+/g, " ").replace(/\s+/g, " ").trim();
    const lower = clean.toLowerCase();
    const kwLower = kw.toLowerCase();
    const idx = lower.indexOf(kwLower);
    if (idx < 0) {
      const firstDot = clean.search(/[.!?](?:\s|$)/);
      return firstDot > 0 ? clean.slice(0, firstDot + 1).trim() : clean.slice(0, 150).trim();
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

    // If the sentence is excessively long (>220 chars without punctuation),
    // neatly trim at nearest word boundaries around the keyword
    if (sentence.length > 220) {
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

  /** Lot size the seller wrote ("0.5 acre lot", "Lot: 8,712 sqft", "on 2 acres"), in sqft. */
  function lotFromText(text) {
    const unit = String.raw`(acres?|ac\b|sq\.?\s*f(?:ee)?t|sf\b|square\s+f(?:ee|oo)t)`;
    const m = text.match(new RegExp(String.raw`\blot(?:\s*size)?\s*[:\-]?\s*(?:of\s*)?(?:approx(?:imately|\.)?\s*|~\s*)?([\d,]*\.?\d+)\s*` + unit, "i")) ||
      text.match(new RegExp(String.raw`([\d,]*\.?\d+)\s*` + unit + String.raw`\s*(?:corner\s+|wooded\s+|fenced\s+)?lot\b`, "i")) ||
      text.match(new RegExp(String.raw`\bon\s+(?:approx(?:imately|\.)?\s*|nearly\s+|over\s+|almost\s+)?([\d,]*\.?\d+)\s*(acres?)\b`, "i"));
    if (!m) return undefined;
    const n = Number(m[1].replace(/,/g, ""));
    if (!(n > 0)) return undefined;
    return Math.round(/^ac/i.test(m[2]) ? n * 43_560 : n);
  }
  /** "built in 1978", "year built: 1978", "1978 ranch" is too loose — only explicit phrases. */
  const yearFromText = (text) => {
    const y = Number(text.match(/\b(?:built\s+(?:in\s+)?|year\s+built\s*[:\-]?\s*|constructed\s+in\s+)((?:18|19|20)\d\d)\b/i)?.[1]);
    return y > 0 ? y : undefined;
  };

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const pause = () => sleep(DELAY_MS[0] + Math.random() * (DELAY_MS[1] - DELAY_MS[0]));
  const parseDoc = (html) => new DOMParser().parseFromString(html, "text/html");
  const num = (s) => { const n = Number(String(s ?? "").replace(/[$,\s]/g, "")); return Number.isFinite(n) && n > 0 ? n : undefined; };

  class CrossSiteError extends Error {}
  async function getHtml(url) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
    let res;
    try {
      res = await fetch(url, { signal: ctrl.signal });
    } catch (err) {
      // A TypeError from fetch on another *.craigslist.org site = the browser refused it
      if (err.name === "TypeError" && new URL(url).hostname !== location.hostname) throw new CrossSiteError(url);
      throw err.name === "AbortError" ? new Error(`no answer after ${REQUEST_TIMEOUT_MS / 1000}s for ${url}`) : err;
    } finally {
      clearTimeout(timer);
    }
    const html = await res.text();
    if (res.status === 403 || /<title>blocked<\/title>/i.test(html)) throw new Error(`Craigslist blocked the request (HTTP ${res.status}) — wait a few minutes and run again.`);
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    return html;
  }

  /**
   * One area's search results from the feed www.craigslist.org itself uses.
   * The feed pads the results with nearby areas after the first
   * totalResultCount items; those areas get their own search, so they're cut.
   */
  async function searchSite(site) {
    const url = "https://sapi.craigslist.org/web/v8/postings/search/full?" + new URLSearchParams({
      batch: "0-0-360-0-0", cat: "rea", searchPath: `area/${site}`, lang: "en", cc: "us",
    query: SEARCH_QUERY,
    max_price: String(C.maxPrice),
    min_bedrooms: String(C.minBeds),
    min_bathrooms: String(C.minBaths),
    });
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
    let res;
    try {
      res = await fetch(url, { credentials: "include", signal: ctrl.signal });
    } finally {
      clearTimeout(timer);
    }
    if (res.status === 403) throw new Error("Craigslist blocked the search (HTTP 403). Wait a few minutes and run again.");
    if (!res.ok) throw new Error(`search HTTP ${res.status}`);
    const data = (await res.json())?.data;
    if (!data?.items) throw new Error("search returned no items list (Craigslist changed its feed?)");
    const { minPostingId = 0, minPostedDate = 0 } = data.decode ?? {};
    const items = Number.isFinite(data.totalResultCount) ? data.items.slice(0, data.totalResultCount) : data.items;
    return items.map((it) => {
      const token = it.find((x) => Array.isArray(x) && x[0] === 13)?.[1];
      const slug = it.find((x) => Array.isArray(x) && x[0] === 6)?.[1];
      const title = it.find((x, i) => i > 4 && typeof x === "string" && x.length > 8 && !/^[\w-]{6}$/.test(x)) ?? "";
      return {
        id: String(minPostingId + Number(it[0] ?? 0)),
        url: token && slug ? `https://www.craigslist.org/view/d/${slug}/${token}` : "",
        title: String(title).trim(),
        price: num(it[3]),
        posted: new Date((minPostedDate + Number(it[1] ?? 0)) * 1000),
      };
    }).filter((p) => p.url);
  }

  /** Post page: description, housing attributes, map pin, address. */
  function parsePost(html) {
    const doc = parseDoc(html);
    const body = doc.querySelector("#postingbody");
    body?.querySelectorAll(".print-qrcode-container, .printqrcode").forEach((n) => n.remove());
    const description = (body?.textContent ?? "").replace(/\s+/g, " ").trim();
    const attrs = [...doc.querySelectorAll(".attrgroup span, .attrgroup .attr, .attrgroup div")].map((s) => s.textContent.replace(/\s+/g, " ").trim()).filter(Boolean);
    const attrText = attrs.join(" | ");
    const map = doc.querySelector("#map[data-latitude]");
    const ld = (() => { try { return JSON.parse(doc.querySelector("#ld_posting_data")?.textContent ?? "null"); } catch { return null; } })();
    const ldAddr = ld?.address ?? {};
    // .mapaddress now ends with a "google map" link; a street needs a house number.
    // Some posts only give the street in the title ("4409 Newton Road").
    const STREET_RE = /\b\d{1,6}(?:\s*-\s*\d{1,6})?\s+(?:[NSEW]\.?\s+)?(?:[A-Za-z0-9'.]+\s+){0,3}?(?:st|street|ave|avenue|rd|road|dr|drive|blvd|boulevard|ln|lane|ct|court|pl|place|way|pkwy|parkway|cir|circle|ter|terrace|trl|trail|hwy|highway|pike)\b/i;
    const mapAddr = (doc.querySelector(".mapaddress")?.textContent ?? "").replace(/\(?\s*google map\s*\)?/gi, "").replace(/\s+/g, " ").trim();
    // Craigslist prefixes its street field with a short count: "5 - 1183 Lake Forest Dr"
    const street = [mapAddr, String(ldAddr.streetAddress ?? "").trim()].map((t) => t.replace(/^\d{1,2}\s+-\s+(?=\d)/, "")).find((t) => /^\d+\S*\s+\S/.test(t)) ||
      (doc.querySelector("#titletextonly")?.textContent ?? "").match(STREET_RE)?.[0]?.trim() || "";
    const zip = String(ldAddr.postalCode ?? "").match(/\d{5}/)?.[0] ||
      (doc.querySelector(".mapaddress")?.textContent ?? "").match(/\b\d{5}\b/)?.[0] || "";
    const city = ldAddr.addressLocality || doc.querySelector(".postingtitletext small, .postingtitle small")?.textContent?.replace(/[()]/g, "").trim() || "";
    const housing = attrs.find((t) => /^(house|duplex|triplex|fourplex|multi|condo|townhouse|manufactured|land|apartment|flat|in-law|cottage|loft)/i.test(t)) ?? "";
    return {
      title: doc.querySelector("#titletextonly")?.textContent?.trim(),
      description,
      price: num(doc.querySelector(".postingtitletext .price, .price")?.textContent),
      beds: num(attrText.match(/(\d+)\s*BR\b/i)?.[1]) ?? (ld?.numberOfBedrooms ? num(ld.numberOfBedrooms) : undefined),
      baths: num(attrText.match(/(\d+(?:\.\d+)?)\s*Ba\b/i)?.[1]) ?? (ld?.numberOfBathroomsTotal ? num(ld.numberOfBathroomsTotal) : undefined),
      sqft: num(attrText.match(/([\d,]+)\s*ft2/i)?.[1]),
      homeType: housing.toUpperCase().replace(/\s+/g, "_"),
      lat: map ? Number(map.getAttribute("data-latitude")) || undefined : (ld?.latitude ? Number(ld.latitude) : undefined),
      lng: map ? Number(map.getAttribute("data-longitude")) || undefined : (ld?.longitude ? Number(ld.longitude) : undefined),
      street, zip, city,
      posted: doc.querySelector(".postinginfos time, time.date")?.getAttribute("datetime"),
    };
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

  const found = [];
  const rejected = {};
  const seen = new Set();
  const reject = (reason) => {
    const k = reason.replace(/[\d$,.]+.*$/, "").trim() || reason;
    rejected[k] = (rejected[k] ?? 0) + 1;
  };
  const cutoff = new Date(Date.now() - LOOKBACK_DAYS * 86_400_000);

  const runSites = SITES.filter(([, st]) => !ONLY_STATES.length || ONLY_STATES.includes(st));
  out.log(`%c[list5-craigslist] Looking for ${TARGET} listings across ${runSites.length} Craigslist area(s)…`, "font-weight:bold");

  run: for (const [site, state, zipPrefixes] of runSites) {
    if (found.length >= TARGET) break;
    let posts;
    try {
      posts = await searchSite(site);
    } catch (err) {
      out.error(`[list5-craigslist] ${site}: ${err.message}`);
      continue;
    } finally {
      await pause();
    }
    out.log(`[list5-craigslist] ${site} (${state}): ${posts.length} post(s) match the keyword search`);

    for (const p of posts) {
      if (found.length >= TARGET) break run;
      if (seen.has(p.id)) continue;
      seen.add(p.id);
      if (typeof alreadyInSheet === "function" && alreadyInSheet("", "", p.url)) { reject("already in sheet"); continue; }
      if (p.posted && p.posted < cutoff) { reject(`older than ${LOOKBACK_DAYS} days`); continue; }
      if (p.price != null && p.price < 10_000) { reject("price too low (likely rent)"); continue; }
      const pre = criteriaFailure({ title: p.title, price: p.price });
      if (pre) { reject(pre); continue; }

      let d;
      try {
        d = parsePost(await getHtml(p.url));
      } catch (err) {
        out.warn(`[list5-craigslist] post failed (${p.url}): ${err.message}`);
        if (/blocked/i.test(err.message)) break run;
        reject("post unavailable");
        continue;
      } finally {
        await pause();
      }
      const l = {
        id: p.id,
        url: p.url,
        state,
        title: d.title || p.title,
        description: d.description,
        price: d.price ?? p.price,
        beds: d.beds, baths: d.baths, sqft: d.sqft,
        homeType: d.homeType,
        lotSqft: lotFromText(d.description),
        yearBuilt: yearFromText(d.description),
        lat: d.lat, lng: d.lng,
        zip: d.zip,
        posted: d.posted ? new Date(d.posted) : p.posted,
      };
      const city = d.city || site;
      l.address = d.street ? `${d.street}, ${city}, ${state}${l.zip ? ` ${l.zip}` : ""}` : `${city}, ${state}${l.zip ? ` ${l.zip}` : ""}`;
      l.daysOnMarket = l.posted ? Math.max(0, Math.floor((Date.now() - l.posted) / 86_400_000)) : "";

      if (typeof alreadyInSheet === "function" && alreadyInSheet(l.address, l.zip, l.url)) { reject("already in sheet"); continue; }
      if (l.zip && zipPrefixes && !zipPrefixes.some((z) => l.zip.startsWith(z))) { reject("zip"); continue; }
      if (!l.zip && !(l.lat && l.lng)) { reject("no ZIP or map pin"); continue; }
      const fail = criteriaFailure(l);
      if (fail) { reject(fail); continue; }
      const kw = findKeyword(`${l.title} ${l.description}`);
      if (!kw) { reject("no creative keyword"); continue; }

      l.matchedKeyword = kw;
      found.push(l);
      if (typeof markSeen === "function") markSeen(l.address, l.zip, l.url);
      out.log(`%c[list5-craigslist] ✓ ${found.length}/${TARGET} "${kw}" — ${l.address} — $${l.price?.toLocaleString()} — ${l.url}`, "color:green");
    }
  }

  const rows = found.map((l) => ({
    State: l.state,
    Address: l.address,
    Zip: l.zip ?? "",
    Price: l.price ?? "",
    Beds: l.beds ?? "",
    Baths: l.baths ?? "",
    SqFt: l.sqft ?? "",
    "Lot (acres)": l.lotSqft ? (l.lotSqft / 43560).toFixed(2) : "",
    "Year Built": l.yearBuilt ?? "Unknown",
    "Home Type": l.homeType ?? "",
    "Days on Market": l.daysOnMarket,
    "School Rating": "",
    Latitude: l.lat ?? "",
    Longitude: l.lng ?? "",
    "Matched Keyword": l.matchedKeyword,
    "Description Preview": keywordContext(l.description, l.matchedKeyword),
    "Market Status": "Off-Market",
    Description: String(l.description ?? "").replace(/\s+/g, " "),
    Link: l.url,
  }));
  window.__list5CraigslistListings = rows;

  out.log(`%c[list5-craigslist] Done: ${found.length} listing(s)`, "font-weight:bold");
  out.log("[list5-craigslist] Rejected by reason:", rejected);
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
      out.log(`%c✓ Untruncated table copied to clipboard! Paste directly into Google Sheets (Ctrl+V).`, "color:green;font-weight:bold");
    } catch {}
    // Also print untruncated TSV to console so copying from console never has "..." truncation
    out.log(`%cUntruncated Table (copy-safe, no ellipses):`, "font-weight:bold");
    out.log(tsv);
  }
})();
