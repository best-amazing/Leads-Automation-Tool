// scripts/browser-scrape/tool-2-under-200k/2-scrape/tool2-zillow.js
// ─────────────────────────────────────────────────────────────────────────────
// Browser-console script: collects listings from Zillow that meet the second
// spreadsheet's criteria ("Eddy Property Research Tool 2") across the target
// states. No ADU keyword is required.
//
// Usage:
//   1. Open https://www.zillow.com in a normal browser tab.
//   2. DevTools → Console → paste this whole file → Enter.
//   3. Wait (requests are paced ~2s apart). It's finished when the console
//      prints "[strict] Done: N listing(s)". Results print as a table, are
//      copied to the clipboard as CSV, and they're
//      kept on window.__strictListings.
//
// Criteria mirror STRICT_CRITERIA / strictCriteriaFailure in
// src/scrapers/property-purchase-research/filters/adu-research.scraper.ts and
// STATE_ZIP_PREFIXES / TARGET_STATES in core/adu-keywords.ts — keep in sync.
// Like the scraper, a value the listing genuinely doesn't have passes; a
// listing whose detail page can't be read is skipped (not passed).
// ─────────────────────────────────────────────────────────────────────────────
(async () => {
  const TARGET = 1000; // total listings to collect (capped at 1000)
  const MAX_PER_STATE = 80; // cap results at 80 per state
  const ONLY_STATES = []; // limit a run to these states, e.g. ["OH"] (empty = all)
  const MAX_PAGES = 20; // Zillow serves at most 20 pages (~41 results) per search
  const DELAY_MS = [4000, 8000]; // random pause between requests (slower = fewer anti-bot blocks)

  // Priority order and ZIP rules from TARGET_STATES / STATE_ZIP_PREFIXES.
  // null = any ZIP. Remove states here to narrow a run.
  const STATES = [
    ["OH", null], ["IN", ["46"]], ["WI", ["53"]], ["IA", ["50", "52"]],
    ["IL", ["60", "62"]], ["KY", ["402", "405", "421"]], ["MI", ["482", "481", "480", "483", "490"]], ["PA", ["15"]],
    ["MO", ["63", "64"]], ["NE", ["68"]], ["KS", ["66"]], ["TN", ["372"]],
    ["GA", ["303"]],
  ];

  // Already written to the second sheet — skipped (zpids)
  const SKIP_ZPIDS = new Set([
    "33127572", "465793328", "2064888996", "33853457", "34240326", "34262764",
    "33123800", "33118654", "33118011", "465032319", "33121729",
    "464586171", "86629931", "463679544", "123900453", "2070428702", "110996468",
    "341226954", "34240934", "35097601", "34242998", "456209232", "117952307",
    "76793688", "50158265", "123780969", "87003618", "86946100", "76840230",
    "789408", "50169536", "123778548", "4314721", "353736523", "441101322",
    "4287844", "463212405", "118155653", "463470528", "73540402", "466046795",
    "450896747", "55509104", "2085141582", "50167356", "126775799", "113863243",
    "246806338", "209561277", "76622448", "73456133", "73583619", "464629247",
    "115967869", "2087075477", "95263319", "113535962", "113537883", "106571347",
    "465948745", "465675291", "464893128", "53721843", "2096452174", "78541420",
    "10626434", "2079345634", "127066980", "465979385", "128524209", "463144879",
    "35079911", "202463477", "466142131", "441050323", "2965881", "194572542", "123807042", "194708493", "194135804", "127066363", "464778701", "2318055", "194830939", "2963109", "2098804547", "108951837", "91177624", "91255849", "113213517", "115509590", "91229705", "41643897", "71755379", "14948763", 
  ]);

  // Each band is its own search, so a state with more than 20 pages of
  // results is still covered end to end.
  // Narrow bands so each search fits under Zillow's ~820-result (MAX_PAGES) cap
  const PRICE_BANDS = [
    [0, 50_000], [50_000, 75_000], [75_000, 100_000], [100_000, 125_000],
    [125_000, 150_000], [150_000, 175_000], [175_000, 200_000],
  ];

  const C = {
    maxPrice: 200_000,
    minBeds: 4,
    minBaths: 2,
    minSqft: 1_500,
    minLotSqft: 0.5 * 43_560, // 0.5 acres
    minYearBuilt: 1950,
    newConstructionMinYear: new Date().getFullYear() - 1,
  };

  // Zillow-side narrowing — apply ALL criteria on URL to reduce result count
  // and avoid hitting the 20-page pagination ceiling. Client-side checks
  // remain as a safety net, but Zillow now pre-filters most non-qualifying
  // listings so pagination covers the full result space.
  const filterStateFor = ([min, max]) => ({
    price: { ...(min ? { min } : {}), max },
    beds: { min: C.minBeds },
    baths: { min: C.minBaths },
    sqft: { min: C.minSqft },
    lot: { min: C.minLotSqft },
    built: { min: C.minYearBuilt },
    hoa: { min: null, max: 0 },
    // Exclude non-qualifying home types server-side
    tow: { value: false },   // townhouses
    con: { value: false },   // condos
    land: { value: false },  // vacant land
    apa: { value: false },   // apartments
    manu: { value: false },  // manufactured/mobile
    apco: { value: false },  // co-ops
    // Exclude listing types
    nc: { value: false }, auc: { value: false },
    fore: { value: false }, cmsn: { value: false },
    sort: { value: "days" },
  });

  const EXCLUDED_HOME_TYPES =
    /^(condo|condominium|townhouse|townhome|co-?op|manufactured|mobile|lot|land|vacant land|timeshare)/i;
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

  /** Port of strictCriteriaFailure: first failing reason, or null. */
  function strictFailure(l) {
    if (known(l.price) && l.price > C.maxPrice) return `price ${l.price}`;
    if (known(l.beds) && l.beds < C.minBeds) return `beds ${l.beds}`;
    if (known(l.baths) && l.baths < C.minBaths) return `baths ${l.baths}`;
    if (known(l.sqft) && l.sqft < C.minSqft) return `sqft ${l.sqft}`;
    if (known(l.lotSqft) && l.lotSqft < C.minLotSqft) return `lot ${(l.lotSqft / 43560).toFixed(2)} ac`;
    if (known(l.yearBuilt) && l.yearBuilt < C.minYearBuilt) return `built ${l.yearBuilt}`;
    const nc = newConstructionReason(l);
    if (nc) return nc;
    if (known(l.hoaFee)) return `HOA $${l.hoaFee}/mo`;
    if (EXCLUDED_HOME_TYPES.test(l.homeType ?? "")) return `type ${l.homeType}`;
    const text = `${l.title ?? ""} ${l.description ?? ""}`;
    if (HOA_TEXT_RE.test(text) && !NO_HOA_TEXT_RE.test(text)) return "HOA (mentioned)";
    for (const [re, reason] of EXCLUDED_TEXT) if (re.test(text)) return reason;
    return null;
  }

  const MIN_HIGH_SCHOOL_RATING = 3; // management: skip areas whose high school is rated below 3 (unknown passes)
  const lowSchool = (rating) => { const n = parseFloat(rating ?? ""); return n > 0 && n < MIN_HIGH_SCHOOL_RATING; };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let requestCount = 0;
  const pause = async () => {
    requestCount++;
    const base = DELAY_MS[0] + Math.random() * (DELAY_MS[1] - DELAY_MS[0]);
    const cooldown = requestCount % 15 === 0 ? 20_000 + Math.random() * 20_000 : 0;
    if (cooldown) console.warn(`[zillow] Cooling down ${Math.round(cooldown / 1000)}s after ${requestCount} requests…`);
    await sleep(base + cooldown);
  };
  const toLotSqft = (value, unit) => {
    const v = Number(value);
    if (!(v > 0)) return undefined;
    if (/acre/i.test(unit ?? "")) return Math.round(v * 43560);
    if (/sq|ft|feet/i.test(unit ?? "")) return Math.round(v);
    // No unit: no house lot is under 100 sqft, so a value that small is acres
    return Math.round(v < 100 ? v * 43560 : v);
  };

  /**
   * The fullest property record in Zillow's page cache. The cache can hold a
   * short summary record next to the full one; taking the first hit lost the
   * year built and lot size.
   */
  function bestProperty(cache) {
    // The cache can hold a short summary record next to the full one. Start
    // from the fullest record and fill its gaps (schools, lot unit…) from the rest.
    const props = Object.values(cache ?? {}).map((v) => v?.property).filter(Boolean);
    const score = (p) => (p.yearBuilt || p.resoFacts?.yearBuilt ? 100 : 0) + Object.keys(p).length;
    props.sort((a, b) => score(b) - score(a));
    if (!props.length) return undefined;
    const merged = { ...props[0] };
    for (const p of props.slice(1)) {
      for (const [k, v] of Object.entries(p)) {
        if (merged[k] == null || (Array.isArray(merged[k]) && !merged[k].length)) merged[k] = v;
      }
    }
    // Keep a lot value and its unit from the same record
    const lotRec = props.find((p) => p.lotAreaValue && p.lotAreaUnit);
    if (lotRec) { merged.lotAreaValue = lotRec.lotAreaValue; merged.lotAreaUnit = lotRec.lotAreaUnit; }
    return merged;
  }
  /** Year built from the record, else from its listing facts. */
  function yearOf(p) {
    const y = Number(p.yearBuilt || p.resoFacts?.yearBuilt || String(p.resoFacts?.yearBuiltEffective ?? "").match(/\d{4}/)?.[0]);
    return y > 1700 ? y : undefined;
  }
  /** Lot size in sqft: lotAreaValue + unit, else resoFacts text ("0.08 Acres", "3,485 sqft"), else lotSize. */
  function lotOf(p) {
    const byUnit = toLotSqft(p.lotAreaValue, p.lotAreaUnit);
    if (byUnit) return byUnit;
    const text = String(p.resoFacts?.lotSize ?? p.resoFacts?.lotSizeDimensions ?? "");
    const m = text.match(/([\d,]*\.?\d+)\s*(acres?|ac\b|sq\.?\s*ft|sqft|square feet)/i);
    if (m) return toLotSqft(Number(m[1].replace(/,/g, "")), m[2]);
    const n = Number(p.lotSize);
    // lotSize is normally sqft; a value this small can only be acres
    return n > 0 ? Math.round(n < 100 ? n * 43560 : n) : undefined;
  }

  class CaptchaError extends Error {}

  const MAX_FETCH_ATTEMPTS = 3;
  const CAPTCHA_WAIT_MS = 45_000;

  async function getHtml(url, attempt = 1) {
    let res;
    try {
      res = await fetch(url, {
        credentials: "include",
        headers: {
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
          "Accept-Language": navigator.language || "en-US,en;q=0.9",
        },
      });
    } catch (err) {
      if (attempt < MAX_FETCH_ATTEMPTS) {
        const wait = 5_000 * attempt;
        console.warn(`[zillow] Network error (${err.message}); retrying in ${wait / 1000}s…`);
        await sleep(wait);
        return getHtml(url, attempt + 1);
      }
      throw err;
    }

    const html = await res.text();
    // Real pages mention their bot-protection scripts too, so only a page
    // without Zillow's data payload counts as a captcha.
    const blocked = !html.includes("__NEXT_DATA__") && !html.includes("gdpClientCache") &&
      (res.status === 403 || /captcha|press & hold|access to this page has been denied/i.test(html));
    if (blocked) {
      if (attempt < MAX_FETCH_ATTEMPTS) {
        console.warn(`[zillow] Anti-bot page hit. Solve the challenge in any Zillow tab and leave this run going — retrying in ${CAPTCHA_WAIT_MS / 1000}s (attempt ${attempt}/${MAX_FETCH_ATTEMPTS})…`);
        await sleep(CAPTCHA_WAIT_MS);
        return getHtml(url, attempt + 1);
      }
      throw new CaptchaError("Zillow is still showing its anti-bot page — solve it in the tab and re-run.");
    }

    if (res.status === 429 || res.status === 503) {
      const retryAfter = Number(res.headers.get("retry-after"));
      const wait = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 30_000 * attempt;
      if (attempt < MAX_FETCH_ATTEMPTS) {
        console.warn(`[zillow] HTTP ${res.status}; backing off ${Math.round(wait / 1000)}s (attempt ${attempt}/${MAX_FETCH_ATTEMPTS})…`);
        await sleep(wait);
        return getHtml(url, attempt + 1);
      }
    }
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    return html;
  }

  function nextData(html) {
    const el = new DOMParser().parseFromString(html, "text/html").getElementById("__NEXT_DATA__");
    try { return el ? JSON.parse(el.textContent) : null; } catch { return null; }
  }

  /** Zillow region for a state, read from its own state page. */
  async function resolveRegion(state) {
    const json = nextData(await getHtml(`https://www.zillow.com/${state.toLowerCase()}/`));
    const info = json?.props?.pageProps?.searchPageState?.regionState?.regionInfo?.[0];
    return info?.regionId ? { regionId: info.regionId, regionType: info.regionType ?? 2 } : null;
  }

  function searchUrl(state, region, band, page) {
    const qs = {
      pagination: page > 1 ? { currentPage: page } : {},
      usersSearchTerm: state,
      regionSelection: [region],
      isMapVisible: false,
      isListVisible: true,
      filterState: filterStateFor(band),
    };
    return `https://www.zillow.com/${state.toLowerCase()}/?searchQueryState=${encodeURIComponent(JSON.stringify(qs))}`;
  }

  /**
   * First string value of `key` in the page — as plain JSON or JSON embedded
   * in a JSON string (one extra level of escaping) — fully unescaped.
   */
  function stringField(html, key) {
    for (const [open, doubleEncoded] of [[`"${key}":"`, false], [`\\"${key}\\":\\"`, true]]) {
      const at = html.indexOf(open);
      if (at < 0) continue;
      let s = "";
      for (let i = at + open.length; i < html.length && s.length < 20_000; i++) {
        if (doubleEncoded && html[i] === "\\") i++; // drop the outer escape
        s += html[i];
        // closing quote = one not escaped by an odd run of backslashes
        if (html[i] === '"' && s.slice(0, -1).match(/\\*$/)[0].length % 2 === 0) {
          try { return JSON.parse(`"${s.slice(0, -1)}"`); } catch { return s.slice(0, -1); }
        }
      }
    }
    return undefined;
  }

  /**
   * Detail page → year built, HOA, description, lot, home type. Reads the
   * property cache in __NEXT_DATA__, falling back to the raw page JSON.
   * Returns null when the page carries no property data at all.
   */
  async function fetchDetail(url) {
    const html = await getHtml(url);
    const props = nextData(html)?.props?.pageProps;
    const raw = props?.gdpClientCache ?? props?.componentProps?.gdpClientCache;
    let p;
    try {
      const cache = typeof raw === "string" ? JSON.parse(raw) : raw;
      p = bestProperty(cache);
    } catch {}

    if (p) {
      const hoaRaw = p.monthlyHoaFee ?? p.resoFacts?.hoaFee ?? p.resoFacts?.associationFee;
      const hoaFee = hoaRaw == null ? undefined
        : typeof hoaRaw === "number" ? hoaRaw : Number(String(hoaRaw).replace(/[^\d.]/g, ""));
      return {
        yearBuilt: yearOf(p),
        hoaFee: Number.isFinite(hoaFee) ? hoaFee : undefined,
        description: props?.componentProps?.description ?? p.description ?? "",
        homeType: p.homeType,
        schoolRating: (() => {
          // Best-rated high school, else best school of any level ("7/10")
          const rated = (p.schools ?? []).filter((sc) => Number(sc?.rating) > 0);
          const high = rated.filter((sc) => /high/i.test(sc.level ?? "") || /12$/.test(sc.grades ?? ""));
          const best = Math.max(...(high.length ? high : rated).map((sc) => Number(sc.rating)));
          return Number.isFinite(best) ? `${best}/10` : undefined;
        })(),
        lotSqft: lotOf(p),
      };
    }

    // Fallback: first occurrence of each field anywhere in the page JSON
    // (quotes may be escaped inside an embedded JSON string).
    const field = (name, pattern) =>
      html.match(new RegExp(`\\\\?"${name}\\\\?"\\s*:\\s*${pattern}`))?.[1];
    const year = Number(field("yearBuilt", "(\\d{4})"));
    const lotValue = Number(field("lotAreaValue", "([\\d.]+)"));
    const lotUnit = field("lotAreaUnit", '\\\\?"([a-zA-Z]+)');
    const lotSize = Number(field("lotSize", "(\\d+)"));
    const hoa = Number(field("monthlyHoaFee", "([\\d.]+)"));
    const description = stringField(html, "description");
    // A description alone doesn't count: the page's SEO meta description
    // matches too, which let listings through with nothing verified.
    if (!year && !lotValue && !lotSize) {
      window.__strictLastFailedDetail = { url, html }; // for debugging the page shape
      return null;
    }
    return {
      yearBuilt: year || undefined,
      hoaFee: Number.isFinite(hoa) && hoa > 0 ? hoa : undefined,
      description: description ?? "",
      lotSqft: toLotSqft(lotValue, lotUnit) ?? (lotSize || undefined),
    };
  }

  // @skiplist-start — generated by `npm run console:skiplists`; don't edit by hand
  // Listings already in "Eddy Property under200k_Tool2" + dedupe store (2026-12-22 20:06 UTC) — skipped
  const SKIP_KEYS = new Set([
    "a:0 elfinwild|15101", "a:0 larimer|15137", "a:0 tin|15357", "a:00 160th|64620", "a:000 sf|43608", "a:03 51st|48210", "a:1 145th|60426", "a:1 holiday|62801",
    "a:1 malden|15417", "a:1 walter|62960", "a:10 oak|45780", "a:100 chaucer|44035", "a:100 van|50452", "a:1003 hemlock|15943", "a:1003 patricia|64744", "a:1005 pearl|45710",
    "a:1007 locke|30721", "a:101 kellys|50436", "a:101 kelly|50436", "a:1011 blueberry|62864", "a:1013 stone|68355", "a:1014 club|15905", "a:102 kellys|50436", "a:102 kelly|50436",
    "a:1020 court|60901", "a:1020 ct|60901", "a:1020 oak|50532", "a:1021 big|30650", "a:10220 indiana|60628", "a:1024 hickory|62832", "a:10258 aspen|52162", "a:1027 winfield|45205",
    "a:10270 route 550|45784", "a:10270 state|45784", "a:103 marion|44903", "a:103 smith|62924", "a:1031 1033|40208", "a:1031 euclid|40208", "a:1031 granby|66757", "a:1033 euclid|40208",
    "a:1034 stonybrook|62269", "a:104 106|15666", "a:104 depot|15666", "a:104 prospect|52060", "a:1045 peyton|30311", "a:10465 chalk|63841", "a:1048 arbor|44657", "a:105 elizabeth|45133",
    "a:105 kellys|50436", "a:105 kelly|50436", "a:105 pawn|30116", "a:105 spradlin|62601", "a:106 depot|15666", "a:106 pine|60918", "a:10640 brook|63023", "a:10694 route|43137",
    "a:10694 state|43137", "a:107 5th|50590", "a:107 king|64440", "a:107 redbud|15650", "a:108 bay|66716", "a:10801 hoxie|60617", "a:10828 massasoit|60415", "a:10882 chase|48653",
    "a:11 13|45780", "a:11 james|45780", "a:110 forestdale|60409", "a:110 hummel|15902", "a:110 plummer|66720", "a:1100 route highway|15701", "a:1100 route|15701", "a:1103 willow|62450",
    "a:1106 lynd|50543", "a:1107 sherman|68949", "a:1109 fox|30815", "a:111 chestnut|60611", "a:111 county rd 737|37309", "a:111 county|37309", "a:1119 schwamberger|43558", "a:112 13th|66534",
    "a:112 2nd|66523", "a:112 3rd|63943", "a:112 dawson|63862", "a:112 second|66523", "a:11270 ely|44667", "a:113 danko|15601", "a:113 meadowlawn|62842", "a:1136 water|62206",
    "a:114 central|62540", "a:114 clark|62946", "a:114 victory|30421", "a:1146 elm|52501", "a:115 belmont|30294", "a:115 ccc|40447", "a:115 panarama|15906", "a:115 st|62640",
    "a:116 haynes|52544", "a:116 quapaw|63877", "a:116 union|60518", "a:11635 laflin|60643", "a:1164 martin|15725", "a:117 main|64628", "a:117 pine|62634", "a:1170 goodfarm|60420",
    "a:11729 kevin|62918", "a:11749 union|60628", "a:1179 schuyler|60901", "a:118 school|64843", "a:1182 cleveland|30643", "a:120 chapin|15909", "a:12010 derby|44125", "a:1207 grove|50841",
    "a:1207 northwood|46952", "a:1208 roberta|62966", "a:121 maple|30471", "a:12145 old|63033", "a:1217 vaughn|30223", "a:1219 spring|45805", "a:122 chapin|15909", "a:1224 franklin|63501",
    "a:1228 74th|60636", "a:123 4th|66441", "a:1234 ridge|43952", "a:1242 new|60505", "a:12455 brown|40351", "a:1249 myrna|43512", "a:125 country|15229", "a:1250 park|62650",
    "a:12620 racine|60827", "a:127 mckinley|63940", "a:1282 comet|44216", "a:13 crawford|45044", "a:13 james|45780", "a:130 old|42141", "a:1302 7th|66720", "a:1303 meadows|30474",
    "a:1304 independence|68850", "a:1304 karlov|60623", "a:1304 monroe|62951", "a:13058 kevin|44024", "a:1307 park|49783", "a:1311 mcconnell|45662", "a:1328 19th|66607", "a:133 ambrose|30233",
    "a:1332 braden|50049", "a:134 reuben|63801", "a:135 washington|62681", "a:1357 230th|50247", "a:136 hatfield|15480", "a:137 brix|30248", "a:137 woodbrier|42164", "a:1370 225|46176",
    "a:13775 mesmer|48002", "a:139 peach|60466", "a:13936 locust|43144", "a:13982 cherrylawn|48238", "a:14 hillcrest|15330", "a:1401 ewing|46201", "a:14067 cherrylawn|48238", "a:141 whitethorne|43223",
    "a:14117 lincoln|60419", "a:1412 cherokee|66048", "a:1419 9th|62702", "a:14197 new|63841", "a:142 franklin|15061", "a:1425 stanley|60409", "a:145 chrisman|62665", "a:14505 minerva|60419",
    "a:14637 kenwood|60419", "a:1476 childress|30311", "a:1487 dutch|37716", "a:14882 hammansburg|45872", "a:149 burger|43605", "a:14910 wood|60426", "a:15 colchester|63135", "a:150 eighty|42130",
    "a:1503 washburn|66604", "a:15036 blackstone|60419", "a:1506 1508|62301", "a:1506 madison|62301", "a:1508 madison|62301", "a:1514 wilmington|45036", "a:1515 4th|45638", "a:1526 schrauder|15212",
    "a:1527 knights|45365", "a:1534 9th|50314", "a:1534 grant|15104", "a:1539 34th|44114", "a:15436 airport|48906", "a:1551 kings|64854", "a:1553 friendship|30458", "a:15531 woodlawn|60473",
    "a:15538 turlington|60426", "a:15597 norway|48161", "a:1567 bogie|44077", "a:157 mulberry|45601", "a:1571 homer|43608", "a:1575 walden|42101", "a:158 river|68850", "a:15827 mccauley|62864",
    "a:1589 fairview|48813", "a:159 county|63879", "a:16 hemphill|30747", "a:1604 national|15360", "a:1605 valley|68355", "a:16051 gauger|60426", "a:1609 mulberry|63755", "a:16210 laflin|60428",
    "a:16236 lathrop|60428", "a:1625 hudson|66503", "a:1629 hyder|37660", "a:163 ave|49017", "a:163 foster|44902", "a:1632 birch|48632", "a:1645 jackson|50525", "a:16581 chillicothe|44023",
    "a:1667 school|60411", "a:1699 new|30248", "a:17 james|45701", "a:1701 harrison|46001", "a:1703 ayodhya|52556", "a:1703 kosola|52556", "a:1705 5th|45402", "a:1705 ayodhya|52556",
    "a:171 ebensburg|15901", "a:17195 17197|48221", "a:17195 stoepel|48221", "a:17197 stoepel|48221", "a:1724 mercer|30223", "a:17318 walter|60438", "a:1733 bethsaida|30296", "a:1734 mills|44870",
    "a:1737 brook|30452", "a:1739 ansley|44460", "a:1742 127th|60827", "a:17607 stonebridge|60429", "a:1762 poplar|45662", "a:18024 highway 70|52739", "a:18024 highway|52739", "a:1806 william|15909",
    "a:1812 broadway|43609", "a:18351 anthony|60478", "a:18524 lyn|60430", "a:1883 greenbriar|45662", "a:18830 cedar|60478", "a:18879 streetcar|62974", "a:189 gentry|40759", "a:1893 lanark|49240",
    "a:1894 81st|44103", "a:19 summit|45732", "a:1909 front|66739", "a:1911 front|66739", "a:1915 green|63136", "a:1916 218th|60411", "a:1917 clinton|44870", "a:1921 hardy|62966",
    "a:1921 highway 1804|40769", "a:1921 state|40769", "a:193 greentree|43950", "a:1944 massieville|45601", "a:19548 county rd 414|63852", "a:19548 county|63852", "a:1958 county rd 1020|62837", "a:1958 county|62837",
    "a:1963 greenbush|45176", "a:1969 corners|30058", "a:1979 bloomfield|40069", "a:200 somers|45320", "a:201 court|48658", "a:201 ct|48658", "a:201 page|63382", "a:20120 keystone|60443",
    "a:2020 sagamore|44117", "a:203 1st|50529", "a:203 elm|68031", "a:203 main|15486", "a:203 poplar|46911", "a:2030 hillcrest|62960", "a:2034 jackson|52001", "a:204 5th|66771",
    "a:2041 lark|50475", "a:205 elm|68031", "a:205 hoffman|62848", "a:205 idalia|63825", "a:205 vardell|63857", "a:2052 stivers|45101", "a:206 benefield|30553", "a:206 benifield|30553",
    "a:206 muncie|42129", "a:2068 sitser|30349", "a:207 ash|62924", "a:207 tudor|15205", "a:208 witt|15545", "a:209 central|62420", "a:209 john|49868", "a:209 leonard|66743",
    "a:209 washington|60948", "a:2096 2500th|64783", "a:2096 2500|64783", "a:210 main|45807", "a:210 pittsburgh|15050", "a:2100 highway 1|62931", "a:2100 highway highway|62931", "a:2100 highway|62931",
    "a:211 colonial|44410", "a:21107 4th|64056", "a:2115 pine|30013", "a:2123 33rd|53208", "a:2123 grand|40210", "a:2133 central|52001", "a:2139 central|52001", "a:2145 browning|42141",
    "a:2149 morningside|66801", "a:215 church|50456", "a:2150 morning|62002", "a:2151 1700th|62325", "a:216 8th|52732", "a:218 doerzbach|44870", "a:2185 enon|30331", "a:2208 albemarle|30906",
    "a:221 park|30241", "a:221 washington|62351", "a:222 church|30401", "a:2224 howard|30421", "a:225 4th|46173", "a:225 orchard|60466", "a:227 early|60466", "a:22710 highway 80|53581",
    "a:22710 highway|53581", "a:22710 hwy|53581", "a:22710 state|53581", "a:2274 grant|63010", "a:2274 washington|52001", "a:2280 illinois|62901", "a:2282 baltimore|45225", "a:22911 bruce|60471",
    "a:22951 chippewa|48219", "a:23 grace|40140", "a:230 234|45805", "a:230 woodlawn|45805", "a:2308 logan|62864", "a:2313 dover|62703", "a:2315 maywood|64052", "a:2316 lake|46580",
    "a:2320 lombard|62704", "a:2329 melody|48509", "a:234 woodlawn|45805", "a:2418 wetters|48708", "a:2419 christiana|60623", "a:24207 hemlock|48118", "a:2431 ivydale|30311", "a:2432 grace|45840",
    "a:2451 roosevelt|52001", "a:247 glendale|44146", "a:25 27|50401", "a:25 6th|50401", "a:250 hammes|60901", "a:2510 morris|40380", "a:2512 concordia|53206", "a:2514 reid|44052",
    "a:2518 bellview|30582", "a:2518 whitemore|48602", "a:2531 14th|63901", "a:2570 f30|48745", "a:26 ebenezer|30401", "a:26 leanne|30643", "a:2601 delaware|62702", "a:2626 nordholme|46805",
    "a:2665 edgewood|52404", "a:26813 osage|64866", "a:26854 woodlawn|60417", "a:2689 roxie|63901", "a:269 pittsfield|62352", "a:269 pittsfield|62361", "a:27 6th|50401", "a:2703 mahoning|44705",
    "a:2709 michigan|66762", "a:2727 106th|49010", "a:275 normandy|49265", "a:2754 main|40212", "a:276 oak|37381", "a:2760 jerome|30349", "a:2800 bender|45750", "a:2815 deans|30906",
    "a:2820 river|50126", "a:2829 ganymedes|63020", "a:2845 macedonia|42120", "a:285 wilcox|62354", "a:28615 state|46031", "a:2876 mcguffey|43224", "a:2916 philadelphia|45405", "a:2919 market|40212",
    "a:2925 bronswood|46947", "a:2934 cromwell|44052", "a:29515 charles|48174", "a:2957 2959|43224", "a:2957 mcguffey|43224", "a:2959 mcguffey|43224", "a:3 desdemona|15232", "a:300 glenview|62901",
    "a:3012 keysville|30815", "a:302 jasper|63441", "a:3029 constitution|15010", "a:3038 223rd|60411", "a:304 adams|62938", "a:3041 sherwood|60428", "a:305 307|63873", "a:305 broadway|45887",
    "a:305 chestnut|50129", "a:307 mulberry|52585", "a:307 xenia|45410", "a:309 cosby|37821", "a:309 johnston|49783", "a:310 1/2|62558", "a:310 lavender|42171", "a:310 river|30274",
    "a:310 st|63545", "a:310 wick|66939", "a:3100 longwood|66104", "a:3105 harris|63628", "a:311 4th|43812", "a:311 harrison|63501", "a:3112 bibury|52402", "a:3126 jones|49738",
    "a:313 311|43812", "a:313 4th|43812", "a:313 old|52542", "a:3135 burr|46406", "a:314 main|46911", "a:314 university|45810", "a:316 bullock|48770", "a:318 11th|60115",
    "a:320 whyte|48650", "a:321 walnut|62901", "a:3220 mangum|30311", "a:3240 benjamin|30311", "a:32755 dexter|45775", "a:329 elm|66861", "a:329 main|48740", "a:330 jefferson|60450",
    "a:3302 44th|44109", "a:3304 quentin|44511", "a:3305 coville|48745", "a:332 rainbow|30741", "a:3321 tucker|68112", "a:33259 orchard|49043", "a:3341 spore|44820", "a:3345 old|49712",
    "a:335 14th|66439", "a:335 oakwood|60466", "a:3355 wedgewood|30909", "a:336 153rd|60409", "a:338 decatur|62522", "a:340 60th|60621", "a:340 ridge|49783", "a:3401 main|64030",
    "a:3412 truman|43551", "a:3415 copper|37814", "a:3451 155th|60428", "a:346 woodland|62881", "a:34600 route|64747", "a:34600 state|64747", "a:351 main|49795", "a:3583 austin|44041",
    "a:3590 108th|44105", "a:3591 route 131|45118", "a:3591 st route|45118", "a:3591 state|45118", "a:3591 st|45118", "a:3594 bennetts|30442", "a:361 chestnut|15641", "a:3616 morgan|30815",
    "a:3619 ave|52405", "a:3624 terrace|52402", "a:36257 cypress|48174", "a:363 braun|15010", "a:3644 three|48224", "a:369 371|60901", "a:369 3rd|60901", "a:37 ava|62966",
    "a:37 division|15601", "a:37054 millstone|48048", "a:371 3rd|60901", "a:371 jarvis|40906", "a:3738 kings|45406", "a:375 winona|60466", "a:3750 pebble|30349", "a:3751 3753|43228",
    "a:3751 briggs|43228", "a:3753 briggs|43228", "a:376 garfield|43203", "a:376 penn|15631", "a:3814 saint|45205", "a:3814 st lawrence|45205", "a:3819 sunnyside|52802", "a:389 2nd|45601",
    "a:389 391|45601", "a:389 spring|40229", "a:390 columbus|46992", "a:3900 wheeler|60958", "a:391 2nd|45601", "a:392 pine|30153", "a:3985 demooney|30349", "a:39973 770|60960",
    "a:4 house|45804", "a:40 2nd|44875", "a:401 wells|62515", "a:402 market|64482", "a:402 richmond|52501", "a:403 9th|66523", "a:403 dodge|50833", "a:4030 brydle|44048",
    "a:404 10th|52544", "a:404 3rd|50158", "a:404 oak|60962", "a:405 charles|62515", "a:407 8th|68758", "a:407 main|50258", "a:407 northside|30223", "a:407 ottawa|60518",
    "a:407 st|63537", "a:408 niagara|52049", "a:408 sauk|60466", "a:408 washington|60942", "a:409 8th|60444", "a:409 center|63468", "a:409 genoa|44646", "a:409 main|63537",
    "a:4095 kirk|44511", "a:41 spring|44890", "a:410 washington|62474", "a:4101 willow|30135", "a:412 corvair|30354", "a:412 main|52035", "a:412 main|60942", "a:416 1st|50585",
    "a:416 dodge|52240", "a:417 arbor|44108", "a:417 jefferson|60435", "a:417 washington|44870", "a:419 felch|48851", "a:4191 sun|30344", "a:4202 4206|68111", "a:4202 cyril|44109",
    "a:4202 kansas|68111", "a:4206 kansas|68111", "a:422 ash|60970", "a:4224 185th|60478", "a:424 426|15644", "a:424 cassett|15644", "a:425 broadway|62640", "a:425 king|62995",
    "a:425 maple|44827", "a:425 spring|15417", "a:425 st|62363", "a:4257 53rd|53216", "a:4259 cote|63113", "a:426 cassett|15644", "a:426 quail|30222", "a:427 dr|62257",
    "a:4272 reid|48473", "a:43 walnut|15717", "a:4304 greenway|52804", "a:4305 113th|64134", "a:43054 judd|48111", "a:431 bardstown|42160", "a:431 metcalf|45801", "a:4329 wood|60609",
    "a:433 wildwood|60466", "a:434 5th|62301", "a:434 dr|62257", "a:434 prospect|45804", "a:435 clay|63555", "a:4400 alaska|63111", "a:4401 03|48210", "a:4401 51st|48210",
    "a:44073 bell|44432", "a:4474 wilson|44410", "a:4500 dayton|45417", "a:4508 maypole|60624", "a:4525 broadbush|45426", "a:4531 185th|60478", "a:46 oakhill|63901", "a:46000 geddes|48188",
    "a:4625 lewis|43612", "a:4718 ky-1809|40906", "a:4718 ky|40906", "a:4736 labadie|63115", "a:475 dot|30349", "a:4779 huntsman|30034", "a:4815 winchester|60609", "a:4881 whipple|44706",
    "a:49 moore|40939", "a:490 grand|44833", "a:494 jeffery|60409", "a:4952 sioux|66054", "a:500 westridge|62901", "a:5006 shoals|37416", "a:5008 burt|48457", "a:501 left|40939",
    "a:502 4th|15963", "a:502 auglaize|45895", "a:502 eliza|52060", "a:503 stinson|62864", "a:504 main|66781", "a:505 6th|15140", "a:505 columbia|52537", "a:506 main|63561",
    "a:507 park|62884", "a:5071 little|45426", "a:5089 highway 72|63755", "a:509 8th|62960", "a:51 pine|60425", "a:514 main|60942", "a:515 hawk|45638", "a:515 madison|66860",
    "a:5183 sauls|49753", "a:520 7th|50441", "a:5260 townhall|48739", "a:5260 town|48739", "a:52680 summit|43950", "a:528 inman|44306", "a:530 main|62341", "a:5300 peoria|60609",
    "a:5331 ridge|63112", "a:5338 wood|60609", "a:5362 broadway|44127", "a:5380 charleston|45502", "a:53853 county rd 7|46514", "a:53853 county|46514", "a:54193 quince|46628", "a:548 highway p|63869",
    "a:548 state|63869", "a:551 bradford|30525", "a:552 township|45619", "a:5540 route 170|44413", "a:5540 state|44413", "a:5613 dibble|44103", "a:5614 verona|15147", "a:5647 tyler|48845",
    "a:56612 mcgee|43947", "a:568 loras|52001", "a:569 county rd 3|45619", "a:569 county|45619", "a:5702 angola|43615", "a:573 bank|15627", "a:577 county rd 68|43964", "a:577 county|43964",
    "a:5778 stormcroft|43081", "a:578 county|63867", "a:5840 90th|60453", "a:58970 vocational|43723", "a:592 dearborn|60901", "a:5923 galli|62234", "a:5929 barnes|15102", "a:5960 bluebonnet|30349",
    "a:600 15th|62960", "a:601 lincoln|62896", "a:602 hirsch|60409", "a:603 county rd 314|44811", "a:603 county|44811", "a:603 cr|44811", "a:604 adams|49783", "a:606 164th|60473",
    "a:606 8th|49093", "a:606 franklin|63501", "a:607 jackson|50616", "a:612 brown|40175", "a:612 kimball|49783", "a:6120 green|60621", "a:614 cedar|66948", "a:614 constitution|15068",
    "a:6160 rollways|48739", "a:618 12th|68466", "a:62 marathon|63901", "a:62 marquette|60466", "a:620 main|62803", "a:621 elm|45801", "a:6210 witherby|45224", "a:6217 carpenter|60621",
    "a:623 brookside|45661", "a:6230 1151st|64738", "a:624 16th|52803", "a:625 wisconsin|66436", "a:630 franklin|43326", "a:6321 rhodes|60637", "a:6353 junge|64804", "a:6359 bells|30102",
    "a:6361 lafayette|46278", "a:639 sullivan|60484", "a:6395 2nd|49715", "a:6398 berry|62670", "a:6414 gids|30058", "a:6520 500|46933", "a:6551 ann|49201", "a:667 virginia|62018",
    "a:669 41st|40211", "a:67 wolf|40729", "a:670 crooks|15747", "a:6744 us-422|15701", "a:6744 us|15701", "a:6744 u|15701", "a:6788 400|46360", "a:6800 old|30349",
    "a:6820 school|62910", "a:6825 maddox|30260", "a:6830 us-60|40351", "a:6830 us|40351", "a:6832 loomis|60636", "a:6853 new|30273", "a:6889 wayne|48174", "a:69 orchard|60466",
    "a:69 taft|44875", "a:6921 normal|60621", "a:6940 mayer|48023", "a:6944 saddler|49623", "a:6948 morningview|44003", "a:695 ripley|63953", "a:697 caledonia|52001", "a:7020 skyview|30102",
    "a:703 washington|63561", "a:705 charles|45067", "a:705 elm|45801", "a:71 oakwood|37388", "a:710 linn|48706", "a:711 721|68649", "a:711 birch|50401", "a:711 walnut|68649",
    "a:714 cedar|40212", "a:714 detroit|43326", "a:7144 camp|44235", "a:7144 shannon|15147", "a:71571 main|43950", "a:717 case|15905", "a:720 7th|68926", "a:7207 airport|49795",
    "a:7207 koester|62959", "a:721 walnut|68649", "a:7216 chicago|60619", "a:722 laramie|60644", "a:7237 stony|60649", "a:724 broad|15906", "a:73020 wildwood|43917", "a:736 broad|62626",
    "a:736 hopkins|30901", "a:741 zeandale|66502", "a:7521 ridgeland|60649", "a:754 mission|60484", "a:754 orchard|43609", "a:76 stivers|45101", "a:769 railroad|15963", "a:7690 county rd 303|64834",
    "a:7690 county|64834", "a:7770 winton|45224", "a:788 fenelon|52001", "a:7946 muskegon|60617", "a:7980 aber|15147", "a:8 forest|62650", "a:804 elm|49913", "a:807 fuller|68638",
    "a:809 liberty|66066", "a:810 dubois|62439", "a:810 minneapolis|49783", "a:812 st|62450", "a:8145 attleboro|30238", "a:815 blackhawk|60484", "a:816 burtschi|62471", "a:819 summit|45204",
    "a:820 oak|62341", "a:820 von|15902", "a:825 commonwealth|15122", "a:8255 st|45807", "a:8287 dylan|64804", "a:8318 manistee|60617", "a:835 littlefield|48893", "a:840 lake|60611",
    "a:842 wayne|45801", "a:846 bellview|62948", "a:8466 dr|63028", "a:8475 highway 146|62912", "a:8475 state|62912", "a:8507 may|60620", "a:8509 st rd|46932", "a:855 pleasant|40962",
    "a:861 mountain|30533", "a:866 cotton|40962", "a:8719 enon|30331", "a:8744 aspen|46055", "a:8995 100|46147", "a:900 clairmount|48202", "a:9000 edinburg|30187", "a:904 monroe|50854",
    "a:905 5th|52732", "a:9058 yates|60617", "a:906 908|63869", "a:906 mott|63869", "a:907 1st|68048", "a:908 mott|63869", "a:908 walnut|68787", "a:9105 route 550|45784",
    "a:9105 state|45784", "a:9133 dahna|49460", "a:915 crest|30707", "a:917 8th|66757", "a:918 cimarron|66030", "a:918 union|44830", "a:9254 burnside|60619", "a:930 booth|52001",
    "a:930 james|37914", "a:942 rice|45805", "a:95 private|45669", "a:9510 whittier|48224", "a:953 7th|15068", "a:957 orchard|15601", "a:9668 townsquare|48430", "a:9709 secretariat|40214",
    "a:971 al|49651", "a:9784 birmingham|48430", "a:9808 fishing|45144", "a:9957 route 93|43766", "a:9957 state|43766", "a:9994 hermann|62627", "c:0 elfinwild|shaler", "c:0 larimer|north versailles",
    "c:0 tin|rices landing boro", "c:00 160th|altamont", "c:03 51st|detroit", "c:1 145th|harvey", "c:1 holiday|centralia", "c:1 malden|brownsville", "c:1 walter|metropolis", "c:10 oak|the plains",
    "c:100 chaucer|elyria", "c:100 van|latimer", "c:1003 hemlock|nanty glo", "c:1003 patricia|el dorado spg", "c:1005 pearl|albany", "c:1007 locke|dalton", "c:101 kellys|forest city", "c:1011 blueberry|mount vernon",
    "c:1013 stone|falls city", "c:1014 club|johnstown", "c:102 kellys|forest city", "c:1020 court|kankakee", "c:1020 oak|duncombe", "c:1021 big|madison", "c:10220 indiana|chicago", "c:1024 hickory|du quoin",
    "c:10258 aspen|postville", "c:1027 winfield|cincinnati", "c:10270 route 550|vincent", "c:103 marion|mansfield", "c:103 smith|de soto", "c:1031 euclid|louisville", "c:1031 granby|neodesha", "c:1033 euclid|louisville",
    "c:1034 stonybrook|o fallon", "c:104 depot|mount pleasant", "c:104 prospect|maquoketa", "c:1045 peyton|atlanta", "c:10465 chalk|dexter", "c:1048 arbor|minerva", "c:105 elizabeth|hillsboro", "c:105 kellys|forest city",
    "c:105 pawn|carrollton", "c:105 spradlin|alexander", "c:106 depot|mount pleasant", "c:106 pine|buckley", "c:10640 brook|dittmer", "c:10694 route|lockbourne", "c:107 5th|swea city", "c:107 king|de kalb",
    "c:107 redbud|latrobe", "c:108 bay|bronson", "c:10801 hoxie|chicago", "c:10828 massasoit|chicago ridge", "c:10882 chase|roscommon", "c:11 james|the plains", "c:110 forestdale|calumet city", "c:110 hummel|johnstown",
    "c:110 plummer|chanute", "c:1100 route highway|indiana", "c:1103 willow|olney", "c:1106 lynd|gowrie", "c:1107 sherman|holdrege", "c:1109 fox|hephzibah", "c:111 county rd 737|calhoun", "c:1119 schwamberger|swanton",
    "c:112 13th|sabetha", "c:112 2nd|osage city", "c:112 3rd|grandin", "c:112 dawson|lilbourn", "c:113 danko|greensburg", "c:113 meadowlawn|geff", "c:1136 water|cahokia", "c:114 central|kincaid",
    "c:114 clark|harrisburg", "c:114 victory|collins", "c:1146 elm|ottumwa", "c:115 belmont|ellenwood", "c:115 ccc|mckee", "c:115 panarama|johnstown", "c:115 st|girard", "c:116 haynes|centerville",
    "c:116 quapaw|steele", "c:116 union|earlville", "c:11635 laflin|chicago", "c:1164 martin|clarksburg", "c:117 main|brookfield", "c:117 pine|broadwell", "c:11729 kevin|carterville", "c:11749 union|chicago",
    "c:1179 schuyler|kankakee", "c:118 school|goodman", "c:1182 cleveland|hartwell", "c:120 chapin|johnstown", "c:12010 derby|garfield heights", "c:1207 grove|corning", "c:1207 northwood|marion", "c:1208 roberta|murphysboro",
    "c:121 maple|twin city", "c:12145 old|black jack", "c:1217 vaughn|griffin", "c:1219 spring|lima", "c:122 chapin|johnstown", "c:1224 franklin|kirksville", "c:1228 74th|chicago", "c:123 4th|junction city",
    "c:1234 ridge|steubenville", "c:1242 new|aurora", "c:12455 brown|morehead", "c:1249 myrna|defiance", "c:125 country|pittsburgh", "c:1250 park|jacksonville", "c:12620 racine|calumet park", "c:127 mckinley|fisk",
    "c:1282 comet|clinton", "c:13 crawford|middletown", "c:13 james|the plains", "c:130 old|glasgow", "c:1302 7th|chanute", "c:1303 meadows|vidalia", "c:1304 independence|lexington", "c:1304 karlov|chicago",
    "c:1304 monroe|johnston city", "c:13058 kevin|chardon", "c:1307 park|sault sainte marie", "c:1311 mcconnell|portsmouth", "c:1328 19th|topeka", "c:133 ambrose|jackson", "c:1332 braden|chariton", "c:134 reuben|sikeston",
    "c:135 washington|rushville", "c:1357 230th|state center", "c:136 hatfield|smock", "c:137 brix|locust grove", "c:137 woodbrier|scottsville", "c:1370 225|shelbyville", "c:13775 mesmer|allenton", "c:139 peach|park forest",
    "c:13936 locust|murray city", "c:13982 cherrylawn|detroit", "c:14 hillcrest|eighty four", "c:1401 ewing|indianapolis", "c:14067 cherrylawn|detroit", "c:141 whitethorne|columbus", "c:14117 lincoln|dolton", "c:1412 cherokee|leavenworth",
    "c:1419 9th|springfield", "c:14197 new|dexter", "c:142 franklin|monaca", "c:1425 stanley|calumet city", "c:145 chrisman|meredosia", "c:14505 minerva|dolton", "c:14637 kenwood|dolton", "c:1476 childress|atlanta",
    "c:1487 dutch|clinton", "c:14882 hammansburg|north baltimore", "c:14910 wood|harvey", "c:15 colchester|saint louis", "c:150 eighty|eighty eight", "c:1503 washburn|topeka", "c:15036 blackstone|dolton", "c:1506 madison|quincy",
    "c:1508 madison|quincy", "c:1514 wilmington|lebanon", "c:1515 4th|ironton", "c:1526 schrauder|pittsburgh", "c:1527 knights|sidney", "c:1534 9th|des moines", "c:1534 grant|braddock", "c:1539 34th|cleveland",
    "c:15436 airport|lansing", "c:1551 kings|noel", "c:1553 friendship|statesboro", "c:15531 woodlawn|south holland", "c:15538 turlington|harvey", "c:15597 norway|monroe", "c:1567 bogie|painesville", "c:157 mulberry|chillicothe",
    "c:1575 walden|bowling green", "c:158 river|lexington", "c:15827 mccauley|mount vernon", "c:1589 fairview|charlotte", "c:159 county|wardell", "c:16 hemphill|summerville", "c:1604 national|scenery hill", "c:1605 valley|falls city",
    "c:16051 gauger|harvey", "c:1609 mulberry|jackson", "c:16210 laflin|markham", "c:16236 lathrop|markham", "c:1625 hudson|manhattan", "c:1629 hyder|kingsport", "c:163 ave|battle creek", "c:163 foster|mansfield",
    "c:1632 birch|lake", "c:1645 jackson|clarion", "c:16581 chillicothe|chagrin falls", "c:1667 school|chicago heights", "c:1699 new|locust grove", "c:17 james|the plains", "c:1701 harrison|alexandria", "c:1703 ayodhya|fairfield",
    "c:1703 kosola|fairfield", "c:1705 5th|dayton", "c:1705 ayodhya|fairfield", "c:171 ebensburg|johnstown", "c:17195 stoepel|detroit", "c:17197 stoepel|detroit", "c:1724 mercer|griffin", "c:17318 walter|lansing",
    "c:1733 bethsaida|riverdale", "c:1734 mills|sandusky", "c:1737 brook|register", "c:1742 127th|calumet park", "c:17607 stonebridge|hazel crest", "c:1762 poplar|portsmouth", "c:18024 highway 70|conesville", "c:1806 william|johnstown",
    "c:1812 broadway|toledo", "c:18351 anthony|country club hills", "c:18524 lyn|homewood", "c:1883 greenbriar|portsmouth", "c:18830 cedar|country club hills", "c:18879 streetcar|pittsburg", "c:189 gentry|rockholds", "c:1893 lanark|grass lake",
    "c:1894 81st|cleveland", "c:1909 front|galena", "c:1911 front|galena", "c:1915 green|saint louis", "c:1916 218th|sauk village", "c:1917 clinton|sandusky", "c:1921 hardy|murphysboro", "c:1921 highway 1804|williamsburg",
    "c:193 greentree|saint clairsville", "c:1944 massieville|chillicothe", "c:19548 county rd 414|holcomb", "c:1958 county rd 1020|fairfield", "c:1963 greenbush|williamsburg", "c:1969 corners|lithonia", "c:1979 bloomfield|springfield", "c:200 somers|eaton",
    "c:201 court|standish", "c:201 page|vandalia", "c:20120 keystone|matteson", "c:2020 sagamore|euclid", "c:203 1st|dakota city", "c:203 elm|hooper", "c:203 main|vanderbilt", "c:203 poplar|amboy",
    "c:2030 hillcrest|metropolis", "c:2034 jackson|dubuque", "c:204 5th|saint paul", "c:2041 lark|sheffield", "c:205 elm|hooper", "c:205 hoffman|irvington", "c:205 idalia|bloomfield", "c:205 vardell|kennett",
    "c:2052 stivers|aberdeen", "c:206 benefield|lavonia", "c:206 muncie|edmonton", "c:2068 sitser|atlanta", "c:207 ash|de soto", "c:207 tudor|pittsburgh", "c:208 witt|east-other area", "c:209 central|casey",
    "c:209 john|newberry", "c:209 leonard|girard", "c:209 washington|loda", "c:2096 2500th|schell city", "c:2096 2500|schell city", "c:210 main|lima", "c:210 pittsburgh|hookstown", "c:2100 highway 1|elizabethtown",
    "c:2100 highway highway|elizabethtown", "c:211 colonial|cortland", "c:21107 4th|independence", "c:2115 pine|conyers", "c:2123 33rd|milwaukee", "c:2123 grand|louisville", "c:2133 central|dubuque", "c:2139 central|dubuque",
    "c:2145 browning|glasgow", "c:2149 morningside|emporia", "c:215 church|manly", "c:2150 morning|alton", "c:2151 1700th|coatsburg", "c:216 8th|clinton", "c:218 doerzbach|sandusky", "c:2185 enon|atlanta",
    "c:2208 albemarle|augusta", "c:221 park|lagrange", "c:221 washington|mendon", "c:222 church|swainsboro", "c:2224 howard|collins", "c:225 4th|rushville", "c:225 orchard|park forest", "c:227 early|park forest",
    "c:22710 highway 80|richland center", "c:2274 grant|arnold", "c:2274 washington|dubuque", "c:2280 illinois|carbondale", "c:2282 baltimore|cincinnati", "c:22911 bruce|richton park", "c:22951 chippewa|detroit", "c:23 grace|garfield",
    "c:230 woodlawn|lima", "c:2308 logan|mount vernon", "c:2313 dover|springfield", "c:2315 maywood|independence", "c:2316 lake|warsaw", "c:2320 lombard|springfield", "c:2329 melody|burton", "c:234 woodlawn|lima",
    "c:2418 wetters|kawkawlin", "c:2419 christiana|chicago", "c:24207 hemlock|chelsea", "c:2431 ivydale|atlanta", "c:2432 grace|findlay", "c:2451 roosevelt|dubuque", "c:247 glendale|bedford", "c:25 6th|mason city",
    "c:250 hammes|kankakee", "c:2510 morris|stanton", "c:2512 concordia|milwaukee", "c:2514 reid|lorain", "c:2518 bellview|young harris", "c:2518 whitemore|saginaw", "c:2531 14th|poplar bluff", "c:2570 f30|mikado",
    "c:26 ebenezer|swainsboro", "c:26 leanne|hartwell", "c:2601 delaware|springfield", "c:2626 nordholme|fort wayne", "c:2665 edgewood|cedar rapids", "c:26813 osage|stark city", "c:26854 woodlawn|crete", "c:2689 roxie|poplar bluff",
    "c:269 pittsfield|milton", "c:269 pittsfield|pearl", "c:27 6th|mason city", "c:2703 mahoning|canton", "c:2709 michigan|pittsburg", "c:275 normandy|onsted", "c:2754 main|louisville", "c:276 oak|spring city",
    "c:2760 jerome|atlanta", "c:2800 bender|marietta", "c:2815 deans|augusta", "c:2820 river|iowa falls", "c:2829 ganymedes|de soto", "c:2845 macedonia|adolphus", "c:285 wilcox|nauvoo", "c:28615 state|atlanta",
    "c:2876 mcguffey|columbus", "c:2916 philadelphia|dayton", "c:2919 market|louisville", "c:2925 bronswood|logansport", "c:2934 cromwell|lorain", "c:29515 charles|romulus", "c:2957 mcguffey|columbus", "c:2959 mcguffey|columbus",
    "c:3 desdemona|pittsburgh", "c:300 glenview|carbondale", "c:3012 keysville|hephzibah", "c:302 jasper|frankford", "c:3029 constitution|beaver falls", "c:3038 223rd|sauk village", "c:304 adams|golconda", "c:3041 sherwood|markham",
    "c:305 broadway|spencerville", "c:305 chestnut|jefferson", "c:307 mulberry|richland", "c:307 xenia|dayton", "c:309 cosby|newport", "c:309 johnston|sault sainte marie", "c:310 1/2|pawnee", "c:310 lavender|smiths grove",
    "c:310 river|riverdale", "c:310 st|green city", "c:310 wick|courtland", "c:3100 longwood|kansas city", "c:3105 harris|bonne terre", "c:311 4th|coshocton", "c:311 harrison|kirksville", "c:3112 bibury|cedar rapids",
    "c:3126 jones|grayling", "c:313 4th|coshocton", "c:313 old|cantril", "c:3135 burr|gary", "c:314 main|amboy", "c:314 university|ada", "c:316 bullock|whittemore", "c:318 11th|dekalb",
    "c:320 whyte|pinconning", "c:321 walnut|carbondale", "c:3220 mangum|atlanta", "c:3240 benjamin|atlanta", "c:32755 dexter|rutland", "c:329 elm|marion", "c:329 main|harrisville", "c:330 jefferson|morris",
    "c:3302 44th|cleveland", "c:3304 quentin|youngstown", "c:3305 coville|mikado", "c:332 rainbow|rossville", "c:3321 tucker|omaha", "c:33259 orchard|covert", "c:3341 spore|bucyrus", "c:3345 old|boyne city",
    "c:335 14th|horton", "c:335 oakwood|park forest", "c:3355 wedgewood|augusta", "c:336 153rd|calumet city", "c:338 decatur|decatur", "c:340 60th|chicago", "c:340 ridge|sault sainte marie", "c:3401 main|grandview",
    "c:3412 truman|perrysburg", "c:3415 copper|morristown", "c:3451 155th|markham", "c:346 woodland|salem", "c:34600 route|garden city", "c:351 main|vanderbilt", "c:3583 austin|geneva", "c:3590 108th|cleveland",
    "c:3591 route 131|fayetteville", "c:3591 st route|fayetteville", "c:3594 bennetts|millen", "c:361 chestnut|hyde park", "c:3616 morgan|hephzibah", "c:3619 ave|cedar rapids", "c:3624 terrace|cedar rapids", "c:36257 cypress|romulus",
    "c:363 braun|beaver falls", "c:3644 three|detroit", "c:369 3rd|kankakee", "c:37 ava|murphysboro", "c:37 division|greensburg", "c:37054 millstone|lenox", "c:371 3rd|kankakee", "c:371 jarvis|barbourville",
    "c:3738 kings|dayton", "c:375 winona|park forest", "c:3750 pebble|atlanta", "c:3751 briggs|columbus", "c:3753 briggs|columbus", "c:376 penn|everson", "c:3814 st lawrence|cincinnati", "c:3819 sunnyside|davenport",
    "c:389 2nd|chillicothe", "c:389 spring|louisville", "c:390 columbus|wabash", "c:3900 wheeler|pembroke township", "c:391 2nd|chillicothe", "c:392 pine|rockmart", "c:3985 demooney|atlanta", "c:39973 770|rankin",
    "c:4 house|lima", "c:40 2nd|shelby", "c:401 wells|buffalo", "c:402 market|rock port", "c:402 richmond|ottumwa", "c:403 9th|osage city", "c:403 dodge|bedford", "c:4030 brydle|kingsville",
    "c:404 10th|centerville", "c:404 3rd|marshalltown", "c:404 oak|roberts", "c:405 charles|buffalo", "c:407 8th|newman grove", "c:407 main|union", "c:407 northside|griffin", "c:407 ottawa|earlville",
    "c:407 st|edina", "c:408 niagara|garnavillo", "c:408 sauk|park forest", "c:408 washington|hoopeston", "c:409 8th|mazon", "c:409 center|shelbina", "c:409 genoa|massillon", "c:409 main|edina",
    "c:4095 kirk|youngstown", "c:41 spring|willard", "c:410 washington|westfield", "c:4101 willow|douglasville", "c:412 corvair|atlanta", "c:412 main|colesburg", "c:412 main|hoopeston", "c:416 1st|sioux rapids",
    "c:416 dodge|iowa city", "c:417 arbor|cleveland", "c:417 jefferson|joliet", "c:417 washington|sandusky", "c:419 felch|lyons", "c:4191 sun|atlanta", "c:4202 cyril|cleveland", "c:4202 kansas|omaha",
    "c:4206 kansas|omaha", "c:422 ash|watseka", "c:4224 185th|country club hills", "c:424 cassett|jeannette", "c:425 broadway|standard city", "c:425 king|vienna", "c:425 maple|crestline", "c:425 spring|brownsville",
    "c:425 st|pittsfield", "c:4257 53rd|milwaukee", "c:4259 cote|saint louis", "c:426 cassett|jeannette", "c:426 quail|greenville", "c:427 dr|marissa", "c:4272 reid|swartz creek", "c:43 walnut|blairsville",
    "c:4304 greenway|davenport", "c:4305 113th|kansas city", "c:43054 judd|belleville", "c:431 bardstown|park city", "c:431 metcalf|lima", "c:4329 wood|chicago", "c:433 wildwood|park forest", "c:434 5th|quincy",
    "c:434 dr|marissa", "c:434 prospect|lima", "c:435 clay|memphis", "c:4400 alaska|st. louis", "c:4401 51st|detroit", "c:44073 bell|lisbon", "c:4474 wilson|cortland", "c:4500 dayton|jefferson twp",
    "c:4508 maypole|chicago", "c:4525 broadbush|dayton", "c:4531 185th|country club hills", "c:46 oakhill|poplar bluff", "c:46000 geddes|canton", "c:4625 lewis|toledo", "c:4718 ky-1809|barbourville", "c:4736 labadie|saint louis",
    "c:475 dot|atlanta", "c:4779 huntsman|decatur", "c:4815 winchester|chicago", "c:4881 whipple|canton", "c:49 moore|ivy grove", "c:490 grand|galion", "c:494 jeffery|calumet city", "c:4952 sioux|mclouth",
    "c:500 westridge|carbondale", "c:5006 shoals|chattanooga", "c:5008 burt|montrose", "c:501 left|ivy grove", "c:502 4th|windber", "c:502 auglaize|wapakoneta", "c:502 eliza|maquoketa", "c:503 stinson|mount vernon",
    "c:504 main|weir", "c:505 6th|pitcairn", "c:505 columbia|bloomfield", "c:506 main|queen city", "c:507 park|sesser", "c:5071 little|trotwood", "c:5089 highway 72|jackson", "c:509 8th|metropolis",
    "c:51 pine|glenwood", "c:514 main|hoopeston", "c:515 hawk|ironton", "c:515 madison|madison", "c:5183 sauls|lachine", "c:520 7th|hampton", "c:5260 town|hale", "c:52680 summit|saint clairsville",
    "c:528 inman|akron", "c:530 main|hamilton", "c:5300 peoria|chicago", "c:5331 ridge|saint louis", "c:5338 wood|chicago", "c:5362 broadway|cleveland", "c:5380 charleston|springfield", "c:53853 county rd 7|elkhart",
    "c:54193 quince|south bend", "c:548 highway p|new madrid", "c:551 bradford|clayton", "c:552 township|chesapeake", "c:5540 route 170|east palestine", "c:5613 dibble|cleveland", "c:5614 verona|verona", "c:5647 tyler|hubbardston",
    "c:56612 mcgee|shadyside", "c:568 loras|dubuque", "c:569 county rd 3|chesapeake", "c:573 bank|derry", "c:577 county rd 68|toronto", "c:5778 stormcroft|westerville", "c:578 county|matthews", "c:5840 90th|oak lawn",
    "c:58970 vocational|byesville", "c:592 dearborn|kankakee", "c:5923 galli|collinsville", "c:5929 barnes|bethel park", "c:5960 bluebonnet|south fulton", "c:600 15th|metropolis", "c:601 lincoln|west frankfort", "c:602 hirsch|calumet city",
    "c:603 county rd 314|bellevue", "c:604 adams|sault sainte marie", "c:606 164th|south holland", "c:606 8th|three rivers", "c:606 franklin|kirksville", "c:607 jackson|charles city", "c:612 brown|vine grove", "c:612 kimball|sault sainte marie",
    "c:6120 green|chicago", "c:614 cedar|jamestown", "c:614 constitution|new kensington", "c:6160 rollways|hale", "c:618 12th|wymore", "c:62 marathon|poplar bluff", "c:62 marquette|park forest", "c:620 main|hoyleton",
    "c:621 elm|lima", "c:6210 witherby|cincinnati", "c:6210 witherby|springfield township", "c:6217 carpenter|chicago", "c:623 brookside|piketon", "c:6230 1151st|collins", "c:624 16th|davenport", "c:625 wisconsin|holton",
    "c:630 franklin|kenton", "c:6321 rhodes|chicago", "c:6353 junge|joplin", "c:6359 bells|acworth", "c:6361 lafayette|indianapolis", "c:639 sullivan|university park", "c:6395 2nd|brimley", "c:6398 berry|curran",
    "c:6414 gids|lithonia", "c:6520 500|gas city", "c:6551 ann|jackson", "c:667 virginia|cottage hills", "c:669 41st|louisville", "c:67 wolf|east bernstadt", "c:670 crooks|home", "c:6744 us-422|indiana",
    "c:6744 u|indiana", "c:6788 400|michigan city", "c:6800 old|south fulton", "c:6820 school|brookport", "c:6825 maddox|morrow", "c:6830 us-60|morehead", "c:6830 us|morehead", "c:6832 loomis|chicago",
    "c:6853 new|rex", "c:6889 wayne|romulus", "c:69 orchard|park forest", "c:69 taft|shelby", "c:6921 normal|chicago", "c:6940 mayer|ira", "c:6944 saddler|chase", "c:6948 morningview|andover",
    "c:695 ripley|naylor", "c:697 caledonia|dubuque", "c:7020 skyview|acworth", "c:703 washington|queen city", "c:705 charles|trenton", "c:705 elm|lima", "c:71 oakwood|tullahoma", "c:710 linn|bay city",
    "c:711 birch|mason city", "c:711 walnut|north bend", "c:714 cedar|louisville", "c:7144 camp|homerville", "c:7144 shannon|verona", "c:71571 main|st clairsville", "c:717 case|johnstown", "c:720 7th|beaver city",
    "c:7207 airport|vanderbilt", "c:7207 koester|marion", "c:721 walnut|north bend", "c:7216 chicago|chicago", "c:722 laramie|chicago", "c:7237 stony|chicago", "c:724 broad|johnstown", "c:73020 wildwood|dillonvale",
    "c:736 broad|carlinville", "c:736 hopkins|augusta", "c:741 zeandale|manhattan", "c:7521 ridgeland|chicago", "c:754 mission|university park", "c:754 orchard|toledo", "c:76 stivers|aberdeen", "c:769 railroad|windber",
    "c:7690 county rd 303|carl junction", "c:7770 winton|cincinnati", "c:788 fenelon|dubuque", "c:7946 muskegon|chicago", "c:7980 aber|verona", "c:8 forest|jacksonville", "c:804 elm|calumet", "c:807 fuller|fullerton",
    "c:809 liberty|oskaloosa", "c:810 dubois|lawrenceville", "c:810 minneapolis|sault sainte marie", "c:812 st|olney", "c:8145 attleboro|jonesboro", "c:815 blackhawk|university park", "c:816 burtschi|vandalia", "c:819 summit|cincinnati",
    "c:820 oak|hamilton", "c:820 von|johnstown", "c:825 commonwealth|west mifflin", "c:8255 st|lima", "c:8287 dylan|joplin", "c:8318 manistee|chicago", "c:835 littlefield|weidman", "c:842 wayne|lima",
    "c:846 bellview|herrin", "c:8466 dr|festus", "c:8475 highway 146|vienna", "c:8507 may|chicago", "c:8509 st rd|galveston", "c:855 pleasant|manchester", "c:861 mountain|dahlonega", "c:866 cotton|manchester",
    "c:8719 enon|south fulton", "c:8744 aspen|mccordsville", "c:8995 100|jamestown", "c:900 clairmount|detroit", "c:9000 edinburg|winston", "c:904 monroe|mount ayr", "c:905 5th|clinton", "c:9058 yates|chicago",
    "c:906 mott|new madrid", "c:907 1st|plattsmouth", "c:908 mott|new madrid", "c:908 walnut|wayne", "c:9105 route 550|vincent", "c:9133 dahna|west olive", "c:915 crest|chickamauga", "c:917 8th|neodesha",
    "c:918 cimarron|gardner", "c:918 union|fostoria", "c:9254 burnside|chicago", "c:930 booth|dubuque", "c:930 james|knoxville", "c:942 rice|lima", "c:95 private|proctorville", "c:9510 whittier|detroit",
    "c:953 7th|new kensington", "c:957 orchard|greensburg", "c:9668 townsquare|fenton", "c:9709 secretariat|louisville", "c:971 al|lake city", "c:9784 birmingham|fenton", "c:9808 fishing|manchester", "c:9957 route 93|new straitsville",
    "c:9994 hermann|chandlerville", "cb:P00800000HFhOZfPnEtVemFlPF8cru0gTLCAYMlg", "cb:P00800000HH3IIzJTTlv13Wa0pUaQg11j9Owi2D4", "cb:P00800000HHS9sSyxs1VFNMdCkbskbOHUsbnpxSA", "cb:P00800000HIrW15aeqTdcnTRrjw4NPn0zMFE5iID", "cb:P00800000HItMbKNuZXWVvPLi0a2gPyJk0TBFgOx", "cb:P00800000HIuC9RzFX2Oh9Zesbu87erLK4MRGAhB", "cb:P00800000HIwZae8s5C8BRPYIUzkfuIMWWIwMKlK",
    "cb:P00800000HJ0Nv0umzXVxI7l4TUORQcBcFn28aZW", "cb:P00800000HJ1ZbBbU0sZLkpXolEKc40Pg9PLCs4Y", "cb:P00800000HJ69SgzYLzdzpRyhN4FXuPCm9dyuhzz", "cb:P00800000HJ9DveURKkwmyyt2nYkyUm75VdAHIBm", "cb:P00800000HJ9EtipSGdwOFsvP2QBv50RacXnVi6w", "cb:P00800000HJ9hc8LKb013zgrg6qik7UeT9k4sj3Q", "cb:P00800000HJAVaf04zM67ExlfAkWK9JaAWU98aYp", "cb:P00800000HJDwhm1kk9RoECDn3MbW8PDmV1TgbeR",
    "cb:P00800000HJMPtYao4bXqYIRufPTwT6V4dBJ8hE0", "cb:P00800000HJW2v51cgTnUHKB2DxFMiKBtEuQtiwl", "cb:P00800000HJWApU8glvZTs0MvZsYlFycHBuysHPs", "cb:P00800000HJaIoNGCja5Vcshml3LZni1o7EpBQmo", "cb:P00800000HJcZZ4am5B6lrcc0iDR4E6Iy7iuTCwm", "cb:P00800000HJd0XcDgPqpm9HWYOknwSFcozQWJjTe", "cb:P00800000HJd0YBbapR8utgVFc0Bc6D8GJxwi8un", "cb:P00800000HJfeK0jp3t8VaqMJN1T9cBwHlBh70fa",
    "cb:P00800000HJfnjIrioOeiUasdkZfcIkFG3NfxQqY", "cb:P00800000HJgDhCv1M2zz8XLgjdO1XqYNF2MYXxa", "cb:P00800000HJgRw8Vbl0bGxnpwIR27b6ckEiqBt3e", "cb:P00800000HJgRwQCYxnkqL0KHu3ixQ5R332O1v2S", "cb:P00800000HJgjHP3pEKF70qF4rqLZqhMl6khsrqL", "cb:P00800000HJk4tVALPi7zoLkkZinwF1Q8l3GPqJu", "cb:P00800000HJmLNDm5z8SoHbXEvFmhF7SwJCTGWrg", "cb:P00800000HJqcEjCAZWKDafLWV1fGpE7rRupeYO3",
    "cb:P00800000HJr9avv6UQZnE7wG4Iy2blJkGAGDlxu", "cb:P00800000HJsQVzszvNsGEg0lk1UosZEeJvCp3H2", "cb:P00800000HJwKZDgNuai0vNttp1GxNAgOpBjMlpk", "cb:P00800000HJzo4a89MFkbole4SKHN1EClDNALUlM", "cb:P00800000HM4v43QHuuCWfkISO4CE8YUXcMUYkdj", "cb:P00800000HM9rtP92GkyROy3AK5Mb7HIyJADi3mD", "cb:P00800000HMAeSke37uOgpCPgUq5pRnNFeYmJfBr", "cb:P00800000HMDkBTR9piGSS7hzmss1b8fJ9vw36iX",
    "cb:P00800000HMFonVx4TGeOC3a3hchypVoI14CTTmE", "cx:2309078", "cx:2431276", "cx:2431277", "cx:2477640", "cx:2518678", "cx:2529455", "cx:2558367",
    "cx:2614984", "cx:2639143", "cx:2642446", "cx:2644921", "cx:2656092", "cx:2667021", "cx:2668702", "cx:2669829",
    "cx:2673328", "cx:2673329", "cx:2677154", "cx:2688426", "cx:2695200", "cx:2722080", "cx:2724106", "cx:2726307",
    "cx:2727023", "cx:2733593", "cx:2744644", "cx:2745161", "cx:2747280", "cx:2750126", "cx:2755812", "cx:2758061",
    "cx:2759586", "cx:2759597", "cx:2759667", "cx:2762384", "cx:2762568", "cx:2762601", "cx:2763178", "cx:2764782",
    "cx:2765823", "cx:2766573", "d:0 elfinwild rd|15101", "d:0 larimer ave|15137", "d:0 tin can hollow rd|15357", "d:00 160th st|64620", "d:000 sf former rite aid down the st|43608", "d:1 e 145th st|60426",
    "d:1 holiday ter|62801", "d:1 malden rd|15417", "d:1 walter dr|62960", "d:10 oak st|45780", "d:100 chaucer 116|44035", "d:100 chaucer ct 116|44035", "d:100 chaucer ct|44035", "d:100 chaucer|44035",
    "d:100 n van kirk st|50452", "d:1003 e patricia st|64744", "d:1003 hemlock st|15943", "d:1005 pearl wood rd|45710", "d:1007 locke dr dr|30721", "d:101 kelly s ct|50436", "d:101 kellys ct|50436", "d:1011 blueberry hill ave|62864",
    "d:1013 stone st|68355", "d:1014 club dr|15905", "d:102 kelly s ct|50436", "d:102 kellys ct|50436", "d:1020 e ct st|60901", "d:1020 oak st|50532", "d:1021 big sandy creek ln|30650", "d:10220 s indiana ave|60628",
    "d:1024 n hickory st|62832", "d:10258 aspen ave|52162", "d:1027 winfield ave|45205", "d:10270 route 550|45784", "d:10270 state route 550|45784", "d:103 marion ave|44903", "d:103 smith dr|62924", "d:1031 1033 euclid ave|40208",
    "d:1031 w granby st|66757", "d:1034 stonybrook dr|62269", "d:104 106 s depot st|15666", "d:104 s prospect st|52060", "d:1045 peyton rd sw|30311", "d:10465 chalk bluff way|63841", "d:1048 arbor rd ne|44657", "d:105 elizabeth dr|45133",
    "d:105 kelly s ct|50436", "d:105 kellys ct|50436", "d:105 pawn dr|30116", "d:105 spradlin ave|62601", "d:106 s pine st|60918", "d:10640 e brook rd|63023", "d:10694 e route 762|43137", "d:10694 e state route 762|43137",
    "d:107 king st|64440", "d:107 redbud ln|15650", "d:107 s 5th st|50590", "d:108 bay st|66716", "d:10801 s hoxie ave|60617", "d:10828 massasoit ave|60415", "d:10882 chase bridge rd|48653", "d:11 13 james ln 15|45780",
    "d:11 13 james ln|45780", "d:110 forestdale park|60409", "d:110 hummel st|15902", "d:110 s plummer ave|66720", "d:1100 route 119 hwy n|15701", "d:1100 route highway 119 n|15701", "d:1103 willow dr|62450", "d:1106 lynd st|50543",
    "d:1107 sherman st|68949", "d:1109 fox den rd|30815", "d:111 county rd 737|37309", "d:111 e chestnut st 2b 8|60611", "d:1119 s schwamberger rd|43558", "d:112 dawson ave|63862", "d:112 e 3rd st|63943", "d:112 n 13th st|66534",
    "d:112 n 2nd st|66523", "d:112 n second st|66523", "d:11270 ely rd|44667", "d:113 danko ln|15601", "d:113 meadowlawn dr|62842", "d:1136 water st|62206", "d:114 central ave|62540", "d:114 clark st|62946",
    "d:114 victory dr|30421", "d:1146 n elm st|52501", "d:115 belmont farms dr|30294", "d:115 ccc bottom rd|40447", "d:115 panarama dr|15906", "d:115 w n st|62640", "d:115 w north st|62640", "d:116 n haynes ave|52544",
    "d:116 quapaw st|63877", "d:116 w union st|60518", "d:11635 s laflin st|60643", "d:1164 martin rd|15725", "d:117 n main st|64628", "d:117 w pine st|62634", "d:1170 w goodfarm rd|60420", "d:11729 kevin ln|62918",
    "d:11749 s union ave|60628", "d:1179 s schuyler ave|60901", "d:118 n school st unit a|64843", "d:118 n school st|64843", "d:1182 cleveland mill rd|30643", "d:120 122 chapin st|15909", "d:12010 derby ave|44125", "d:1207 grove ave|50841",
    "d:1207 northwood ct|46952", "d:1208 roberta dr|62966", "d:121 maple st|30471", "d:12145 old halls ferry rd|63033", "d:1217 vaughn rd|30223", "d:1219 w spring st|45805", "d:1224 n franklin st|63501", "d:1228 w 74th pl|60636",
    "d:123 w 4th st|66441", "d:1234 ridge ave|43952", "d:1242 e new york st|60505", "d:12455 brown ridge rd|40351", "d:1249 myrna st|43512", "d:125 country ln|15229", "d:1250 park pl|62650", "d:12620 s racine ave|60827",
    "d:127 mckinley ave|63940", "d:1282 w comet rd|44216", "d:13 crawford st|45044", "d:130 old franks mill rd|42141", "d:1302 w 7th st|66720", "d:1303 meadows ln|30474", "d:1304 independence ave|68850", "d:1304 monroe ave|62951",
    "d:1304 s karlov ave|60623", "d:13058 kevin ln|44024", "d:1307 park st|49783", "d:1311 mcconnell ave|45662", "d:1328 se 19th st|66607", "d:133 ambrose cir|30233", "d:1332 braden ave|50049", "d:134 reuben ave|63801",
    "d:135 e washington st|62681", "d:1357 230th st|50247", "d:136 hatfield rd|15480", "d:137 brix dr|30248", "d:137 woodbrier dr|42164", "d:1370 e 225 s|46176", "d:13775 mesmer rd|48002", "d:139 peach st|60466",
    "d:13936 locust st|43144", "d:13982 cherrylawn st|48238", "d:14 w hillcrest rd|15330", "d:1401 n ewing st|46201", "d:14067 cherrylawn st|48238", "d:141 whitethorne ave|43223", "d:14117 lincoln ave|60419", "d:1412 cherokee st|66048",
    "d:1419 n 9th st|62702", "d:14197 new quest ln|63841", "d:142 franklin ave|15061", "d:1425 stanley blvd|60409", "d:145 w chrisman dr|62665", "d:14505 minerva ave|60419", "d:14637 kenwood ave|60419", "d:1476 childress dr sw|30311",
    "d:1487 dutch valley rd|37716", "d:14882 hammansburg rd|45872", "d:149 burger st near seaman st near hecklingers pond|43605", "d:14910 s wood st|60426", "d:15 colchester dr|63135", "d:150 eighty eight rd|42130", "d:1503 sw washburn ave|66604", "d:15036 blackstone ave|60419",
    "d:1506 1508 madison st|62301", "d:1514 wilmington rd|45036", "d:1515 s 4th st|45638", "d:1515 south 4th st|45638", "d:1526 schrauder rd|15212", "d:1527 knights way|45365", "d:1534 9th st|50314", "d:1534 grant st|15104",
    "d:1539 e 34th st|44114", "d:1539 east 34th st|44114", "d:15436 s airport rd|48906", "d:1551 s kings highway|64854", "d:1551 s kings hwy|64854", "d:1553 friendship church rd|30458", "d:15531 woodlawn e ave|60473", "d:15538 turlington ave|60426",
    "d:15597 norway st|48161", "d:1567 bogie ln|44077", "d:157 s mulberry st|45601", "d:1571 homer st|43608", "d:1575 walden rd|42101", "d:158 w river rd|68850", "d:15827 n mccauley ln|62864", "d:1589 fairview highway|48813",
    "d:1589 fairview hwy|48813", "d:159 county highway 227|63879", "d:16 hemphill rd|30747", "d:1604 e national pike|15360", "d:1605 valley ave|68355", "d:16051 gauger ave|60426", "d:1609 mulberry st|63755", "d:16210 laflin ave|60428",
    "d:16236 s lathrop ave|60428", "d:1625 hudson ave|66503", "d:1629 hyder ave|37660", "d:163 n ave|49017", "d:163 north ave|49017", "d:163 s foster|44902", "d:1632 birch dr|48632", "d:1645 jackson ave|50525",
    "d:16581 chillicothe rd|44023", "d:1667 school st|60411", "d:1699 new hope rd|30248", "d:17 james ln|45701", "d:1701 s harrison st|46001", "d:1703 ayodhya ave|52556", "d:1703d kosola 2 ave|52556", "d:1703d kosola ave|52556",
    "d:1705 ayodhya 2 upper two apts ave|52556", "d:1705 ayodhya two ave|52556", "d:1705 w 5th st|45402", "d:171 ebensburg rd|15901", "d:17195 17197 stoepel st|48221", "d:1724 e mercer dr|30223", "d:17318 walter st|60438", "d:1733 bethsaida rd|30296",
    "d:1734 mills st|44870", "d:1737 brook run dr|30452", "d:1739 ansley way|44460", "d:1742 w 127th st|60827", "d:17607 stonebridge dr|60429", "d:1762 poplar st|45662", "d:18024 highway 70|52739", "d:1806 william penn ave|15909",
    "d:1812 s broadway st|43609", "d:18351 anthony ave|60478", "d:18524 lyn ct|60430", "d:18830 cedar ave|60478", "d:1883a greenbriar rd|45662", "d:18879 streetcar rd|62974", "d:189 gentry ln|40759", "d:1893 lanark ct|49240",
    "d:1894 e 81st st|44103", "d:19 summit st|45732", "d:1909 and 1911 front st|66739", "d:1915 green valley dr|63136", "d:1916 218th st|60411", "d:1917 clinton st|44870", "d:1921 hardy st|62966", "d:1921 highway 1804|40769",
    "d:1921 state highway 1804|40769", "d:193 greentree dr|43950", "d:1944 massieville rd|45601", "d:19548 county rd 414|63852", "d:1958 county rd 1020 n|62837", "d:1963 greenbush w rd|45176", "d:1963 greenbush west rd|45176", "d:1969 corners cir|30058",
    "d:1979 bloomfield rd|40069", "d:200 w somers st|45320", "d:201 ct st n|48658", "d:201 w page st|63382", "d:20120 keystone ave|60443", "d:2020 sagamore dr|44117", "d:203 1st ave s|50529", "d:203 205 n elm st|68031",
    "d:203 main st 3|15486", "d:203 main st|15486", "d:203 n poplar st|46911", "d:2030 hillcrest st|62960", "d:2034 jackson st|52001", "d:204 s 5th st|66771", "d:2041 lark ave|50475", "d:205 e idalia rd|63825",
    "d:205 vardell pl|63857", "d:205 w hoffman st|62848", "d:2052 stivers ave|45101", "d:206 benefield dr|30553", "d:206 benifield dr|30553", "d:206 muncie ct|42129", "d:2068 sitser ln|30349", "d:207 n ash st|62924",
    "d:207 tudor ln|15205", "d:208 witt rd|15545", "d:209 e washington st|60948", "d:209 n leonard st|66743", "d:209 s central ave|62420", "d:209 w john st|49868", "d:2096 s 2500 rd|64783", "d:2096 s 2500th rd|64783",
    "d:210 pittsburgh grade rd|15050", "d:210 w main st|45807", "d:2100 highway 1|62931", "d:2100 highway highway 1|62931", "d:211 n colonial dr|44410", "d:21107 e 4th st s|64056", "d:2115 pine knoll cir ne|30013", "d:2123 grand ave|40210",
    "d:2123 n 33rd st|53208", "d:2133 central ave|52001", "d:2139 central ave|52001", "d:2145 browning school rd|42141", "d:2149 morningside dr|66801", "d:215 church st|50456", "d:2150 morning star dr|62002", "d:2151 e 1700th st|62325",
    "d:216 8th ave s|52732", "d:218 doerzbach ave|44870", "d:2185 enon rd sw|30331", "d:2208 albemarle dr|30906", "d:221 park hill dr|30241", "d:221 w washington st|62351", "d:222 w church st|30401", "d:2224 howard alexander rd|30421",
    "d:225 s orchard dr|60466", "d:225 w 4th st|46173", "d:227 early st|60466", "d:22710 highway 80|53581", "d:22710 hwy 80|53581", "d:22710 state hwy 80|53581", "d:2274 grant dr|63010", "d:2274 washington st|52001",
    "d:2280 s illinois ave|62901", "d:2282 baltimore ave|45225", "d:22911 bruce dr|60471", "d:22951 chippewa st|48219", "d:23 grace ln|40140", "d:230 234 n woodlawn ave|45805", "d:2308 logan st|62864", "d:2313 dover dr|62703",
    "d:2315 s maywood ave|64052", "d:2316 s lake sharon rd|46580", "d:2320 lombard ave|62704", "d:2329 melody ln|48509", "d:2418 wetters rd|48708", "d:2419 s christiana ave|60623", "d:24207 hemlock cir|48118", "d:2431 ivydale dr sw|30311",
    "d:2432 grace blvd|45840", "d:2451 roosevelt st|52001", "d:247 w glendale st|44146", "d:25 27 6th st nw|50401", "d:250 n hammes ave|60901", "d:2510 morris creek rd|40380", "d:2512 w concordia ave|53206", "d:2514 reid ave|44052",
    "d:2518 bellview ln|30582", "d:2518 whitemore pl|48602", "d:2531 n 14th st|63901", "d:2570 e f30 rd|48745", "d:26 ebenezer church rd|30401", "d:26 leanne dr|30643", "d:2601 delaware dr|62702", "d:2626 nordholme ave|46805",
    "d:2665 edgewood pkwy|52404", "d:26813 osage dr|64866", "d:26854 s woodlawn ave|60417", "d:2689 roxie rd|63901", "d:269 pittsfield st|62352", "d:269 pittsfield st|62361", "d:2703 mahoning rd ne|44705", "d:2709 n michigan st|66762",
    "d:2727 106th ave|49010", "d:275 normandy dr|49265", "d:2754 w main st|40212", "d:276 oak dr|37381", "d:2760 jerome rd|30349", "d:2800 bender rd|45750", "d:2815 deans bridge rd|30906", "d:2820 river rd|50126",
    "d:2829 ganymedes ct|63020", "d:2845 macedonia rd|42120", "d:285 s wilcox st|62354", "d:28615 n state rd 19|46031", "d:2876 mcguffey rd|43224", "d:2916 philadelphia dr|45405", "d:2916 philadelphia|45405", "d:2919 w market st|40212",
    "d:2925 e bronswood dr|46947", "d:2934 cromwell dr|44052", "d:29515 charles st|48174", "d:2957 2959 mcguffey rd|43224", "d:3 desdemona|15232", "d:300 s glenview dr|62901", "d:3012 keysville rd|30815", "d:302 jasper st|63441",
    "d:3029 constitution blvd 51|15010", "d:3029 constitution blvd lot rt 51|15010", "d:3038 223rd st|60411", "d:304 s adams st|62938", "d:3041 sherwood ave|60428", "d:305 307 w 4th st|63873", "d:305 n broadway st|45887", "d:305 s chestnut st|50129",
    "d:307 s mulberry st|52585", "d:307 xenia ave|45410", "d:309 cosby highway|37821", "d:309 cosby hwy|37821", "d:309 johnston st|49783", "d:310 1 2 carroll st|62558", "d:310 lavender rd|42171", "d:310 river oak dr|30274",
    "d:310 w s st|63545", "d:310 w south st|63545", "d:310 wick st|66939", "d:3100 longwood ave|66104", "d:3105 harris rd|63628", "d:311 e harrison st|63501", "d:3112 bibury ct ne|52402", "d:3126 w jones lake rd|49738",
    "d:313 311 n 4th st|43812", "d:313 old highway 2|52542", "d:313 old hwy 2|52542", "d:3135 burr st|46406", "d:3135 s burr st|46406", "d:314 e university ave|45810", "d:314 s main st|46911", "d:316 s bullock st|48770",
    "d:318 s 11th st|60115", "d:320 whyte st|48650", "d:321 w walnut st|62901", "d:3220 mangum ln sw|30311", "d:3240 benjamin e mays dr sw|30311", "d:32755 dexter rd 10 rd unit county|45775", "d:32755 dexter rd 10 rd|45775", "d:32755 dexter rd|45775",
    "d:329 elm st|66861", "d:329 w main st|48740", "d:330 e jefferson st|60450", "d:3302 w 44th st|44109", "d:3304 quentin dr|44511", "d:3305 s coville rd|48745", "d:332 rainbow dr|30741", "d:3321 tucker st|68112",
    "d:33259 orchard st|49043", "d:3341 spore brandywine rd|44820", "d:3345 old horton bay rd|49712", "d:335 e 14th st|66439", "d:335 oakwood st|60466", "d:3355 wedgewood dr|30909", "d:336 153rd pl|60409", "d:338 w decatur st|62522",
    "d:340 ridge st|49783", "d:340 w 60th pl|60621", "d:3401 main st|64030", "d:3412 truman rd|43551", "d:3415 copper ridge rd|37814", "d:3451 w 155th st|60428", "d:346 woodland dr|62881", "d:34600 s route f highway|64747",
    "d:34600 s state route f hwy|64747", "d:351 w main st|49795", "d:3583 austin rd 9|44041", "d:3583 austin rd|44041", "d:3590 e 108th st|44105", "d:3591 route 131|45118", "d:3591 st route 131|45118", "d:3591 st rt 131|45118",
    "d:3591 state route 131|45118", "d:3594 bennetts landing rd|30442", "d:361 chestnut st|15641", "d:3616 morgan rd|30815", "d:3619 e ave ave nw|52405", "d:3624 terrace hill dr ne|52402", "d:36257 cypress st|48174", "d:363 braun rd|15010",
    "d:3644 three mile dr|48224", "d:369 371 s 3rd ave s|60901", "d:37 ava rd|62966", "d:37 division st|15601", "d:37054 millstone trl|48048", "d:371 jarvis branch rd|40906", "d:3738 kings highway|45406", "d:3738 kings hwy|45406",
    "d:375 winona st|60466", "d:3750 pebble beach dr|30349", "d:3751 3753 briggs rd|43228", "d:376 n garfield ave|43203", "d:376 penn ave|15631", "d:3814 saint lawrence ave|45205", "d:3814 st lawrence ave|45205", "d:3819 sunnyside ave|52802",
    "d:389 391 e 2nd st|45601", "d:389 spring house ln|40229", "d:390 columbus st|46992", "d:3900 s wheeler rd|60958", "d:392 pine mountain rd|30153", "d:3985 demooney rd|30349", "d:39973 n 770 e rd|60960", "d:39973 n 770 east rd|60960",
    "d:4 house package|45804", "d:40 2nd st|44875", "d:401 s wells st|62515", "d:402 richmond st|52501", "d:402 s market st|64482", "d:403 dodge st|50833", "d:403 s 9th st|66523", "d:4030 brydle rd|44048",
    "d:404 n 10th st|52544", "d:404 oak dr|60962", "d:404 s 3rd st|50158", "d:405 w charles st|62515", "d:407 e n st|63537", "d:407 e north st|63537", "d:407 main st|50258", "d:407 n 8th st|68758",
    "d:407 northside dr|30223", "d:407 s ottawa st|60518", "d:408 e niagara st|52049", "d:408 e washington st|60942", "d:408 sauk trl|60466", "d:409 8th st|60444", "d:409 genoa ave nw|44646", "d:409 n main st|63537",
    "d:409 s center st|63468", "d:4095 kirk rd|44511", "d:41 spring st|44890", "d:410 s washington st|62474", "d:4101 willow ridge rd|30135", "d:412 corvair dr se|30354", "d:412 e main st|60942", "d:412 main st|52035",
    "d:416 1st st|50585", "d:416 s dodge st|52240", "d:417 arbor rd|44108", "d:417 e washington st|44870", "d:417 w jefferson st|60435", "d:419 felch st|48851", "d:4191 sun valley blvd|30344", "d:4202 4206 kansas ave|68111",
    "d:4202 cyril ave|44109", "d:422 e ash st|60970", "d:4224 185th pl|60478", "d:424 426 cassett ave|15644", "d:425 broadway st|62640", "d:425 e n st|62363", "d:425 e north st|62363", "d:425 king hill ln|62995",
    "d:425 maple dr|44827", "d:425 spring rd|15417", "d:4257 n 53rd st|53216", "d:4259 w cote brilliante ave|63113", "d:426 quail dr|30222", "d:427 e dr|62257", "d:4272 reid rd|48473", "d:43 s walnut st|15717",
    "d:4304 greenway dr|52804", "d:4305 e 113th st|64134", "d:4305 east 113th st|64134", "d:43054 judd rd|48111", "d:431 bardstown rd|42160", "d:431 n metcalf st|45801", "d:4329 s wood st|60609", "d:433 wildwood dr|60466",
    "d:434 e dr|62257", "d:434 n 5th st|62301", "d:434 prospect ave|45804", "d:435 n clay st|63555", "d:4400 alaska ave|63111", "d:4401 03 51st st 2|48210", "d:4401 03 51st st|48210", "d:44073 bell rd|44432",
    "d:4474 wilson sharpsville rd|44410", "d:4500 dayton liberty rd|45417", "d:4508 w maypole ave|60624", "d:4525 broadbush dr|45426", "d:4531 185th pl|60478", "d:46 oakhill rd|63901", "d:46000 geddes rd trlr 424|48188", "d:4625 lewis ave|43612",
    "d:4718 ky 1809|40906", "d:4736 labadie ave|63115", "d:475 dot dr|30349", "d:4779 huntsman bnd|30034", "d:4815 s winchester ave|60609", "d:4881 whipple ave sw|44706", "d:49 moore creek rd|40939", "d:490 grand st|44833",
    "d:494 jeffery ave|60409", "d:4952 sioux ct|66054", "d:500 n westridge dr|62901", "d:5006 shoals ln|37416", "d:5008 w burt rd|48457", "d:501 left fork moore creek rd|40939", "d:502 4th st|15963", "d:502 e auglaize st|45895",
    "d:502 s eliza st|52060", "d:503 stinson dr|62864", "d:504 e main st|66781", "d:505 6th st|15140", "d:505 n columbia st|52537", "d:506 main st|63561", "d:507 n park st|62884", "d:5071 little richmond rd|45426",
    "d:5089 highway 72|63755", "d:509 w 8th st|62960", "d:51 n pine ln|60425", "d:514 e main st|60942", "d:515 hawk st st|45638", "d:515 hawk st|45638", "d:515 w madison st|66860", "d:5183 sauls rd|49753",
    "d:520 7th ave ne|50441", "d:5260 town hall rd|48739", "d:5260 townhall rd|48739", "d:52680 summit ave|43950", "d:528 inman st|44306", "d:530 main st|62341", "d:5300 s peoria st|60609", "d:5331 ridge ave|63112",
    "d:5338 s wood st|60609", "d:5362 broadway ave|44127", "d:5380 s charleston pike|45502", "d:53853 county rd 7|46514", "d:54193 quince rd|46628", "d:548 highway p|63869", "d:548 state highway p|63869", "d:551 bradford rd|30525",
    "d:552 township rd 158|45619", "d:5540 route 170|44413", "d:5540 state route 170|44413", "d:5613 dibble ave|44103", "d:5614 verona rd|15147", "d:5647 tyler|48845", "d:56612 mcgee rd|43947", "d:568 loras blvd|52001",
    "d:569 county rd 3|45619", "d:5702 angola rd near holland sylvania|43615", "d:573 s bank st|15627", "d:577 county rd 68|43964", "d:5778 stormcroft ave|43081", "d:578 county highway 610|63867", "d:5840 w 90th st|60453", "d:58970 vocational rd|43723",
    "d:592 n dearborn ave|60901", "d:5923 galli ln|62234", "d:5929 barnes ave|15102", "d:5960 bluebonnet cir|30349", "d:600 e 15th st|62960", "d:601 s lincoln st|62896", "d:602 hirsch ave|60409", "d:603 county rd 314|44811",
    "d:603 cr 314|44811", "d:604 adams ave|49783", "d:606 8th st|49093", "d:606 e 164th pl|60473", "d:606 s franklin st|63501", "d:607 n jackson st|50616", "d:612 brown st|40175", "d:612 kimball st|49783",
    "d:6120 s green st|60621", "d:614 cedar st|66948", "d:614 constitution blvd|15068", "d:6160 rollways rd|48739", "d:618 s 12th st|68466", "d:62 marathon ln|63901", "d:62 marquette st|60466", "d:620 n main st|62803",
    "d:621 w elm st|45801", "d:6210 witherby ave|45224", "d:6217 s carpenter st|60621", "d:623 brookside dr|45661", "d:6230 se 1151st rd|64738", "d:624 w 16th st|52803", "d:625 wisconsin st|66436", "d:630 e franklin st|43326",
    "d:6321 s rhodes ave|60637", "d:6353 w junge blvd|64804", "d:6359 bells ferry rd|30102", "d:6361 nw lafayette rd|46278", "d:639 sullivan ln|60484", "d:6395 s 2nd st|49715", "d:6398 berry st|62670", "d:6414 gids ct|30058",
    "d:6520 s 500 e|46933", "d:6551 ann arbor rd|49201", "d:667 virginia ave|62018", "d:669 s 41st st|40211", "d:67 wolf bnd|40729", "d:670 crooks rd|15747", "d:6744 u s 422|15701", "d:6744 u s|15701",
    "d:6744 us 422|15701", "d:6788 n 400 w|46360", "d:6800 old national highway|30349", "d:6800 old national hwy|30349", "d:6820 school rd|62910", "d:6825 maddox rd|30260", "d:6830 us 60|40351", "d:6830 us highway 60 w|40351",
    "d:6832 s loomis blvd|60636", "d:6853 new dale rd|30273", "d:6889 wayne rd|48174", "d:6889 wayne|48174", "d:69 s orchard dr|60466", "d:69 taft st|44875", "d:6921 s normal blvd|60621", "d:6940 mayer rd|48023",
    "d:6944 s saddler rd|49623", "d:6948 morningview dr|44003", "d:695 ripley route b|63953", "d:697 caledonia pl|52001", "d:7020 skyview ct se|30102", "d:703 washington st|63561", "d:705 charles st|45067", "d:705 w elm st|45801",
    "d:71 oakwood ln|37388", "d:710 n linn st|48706", "d:711 721 walnut st|68649", "d:711 birch dr|50401", "d:714 cedar grove ct 1 4|40212", "d:714 cedar grove ct|40212", "d:714 s detroit st|43326", "d:7144 camp rd|44235",
    "d:7144 shannon rd|15147", "d:71571 main st|43950", "d:717 case ave|15905", "d:720 7th st|68926", "d:7207 airport rd|49795", "d:7207 koester rd|62959", "d:7216 s s chicago ave|60619", "d:7216 s south chicago ave|60619",
    "d:722 n laramie ave|60644", "d:7237 s stony island ave|60649", "d:724 broad st|15906", "d:73020 wildwood dr|43917", "d:736 hopkins st|30901", "d:736 n broad st|62626", "d:741 zeandale rd|66502", "d:7521 s ridgeland ave|60649",
    "d:754 mission ave|60484", "d:754 orchard st|43609", "d:76 stivers rd|45101", "d:769 railroad st|15963", "d:7690 county rd 303|64834", "d:7770 winton rd|45224", "d:788 fenelon pl|52001", "d:7946 s muskegon ave|60617",
    "d:7980 aber rd|15147", "d:8 forest park st n|62650", "d:804 elm st|49913", "d:807 fuller st|68638", "d:809 liberty st|66066", "d:810 dubois st|62439", "d:810 minneapolis st|49783", "d:812 n w st|62450",
    "d:812 n west st|62450", "d:8145 attleboro dr|30238", "d:815 blackhawk dr|60484", "d:816 n burtschi|62471", "d:819 summit ave|45204", "d:820 oak st|62341", "d:820 von lunen rd|15902", "d:825 commonwealth ave|15122",
    "d:8255 n w st|45807", "d:8255 n west st|45807", "d:8287 dylan ln|64804", "d:8318 s manistee ave|60617", "d:835 n littlefield rd|48893", "d:840 n lake shore dr unit p 085t|60611", "d:842 w wayne st|45801", "d:846 bellview pl|62948",
    "d:8466 s dr|63028", "d:8466 south dr|63028", "d:8475 highway 146|62912", "d:8475 state highway 146|62912", "d:8507 s may st|60620", "d:8509 e st rd 18 rd|46932", "d:855 pleasant grove loop|40962", "d:861 mountain ridge dr|30533",
    "d:866 cotton bend rd|40962", "d:8719 enon rd|30331", "d:8744 n aspen way|46055", "d:8995 w 100 s|46147", "d:900 clairmount|48202", "d:9000 edinburg dr|30187", "d:904 e monroe|50854", "d:905 s 5th st|52732",
    "d:9058 s yates blvd|60617", "d:906 908 mott st|63869", "d:906 908 mott|63869", "d:907 s 1st st|68048", "d:908 walnut dr|68787", "d:9105 route 550|45784", "d:9105 state route 550|45784", "d:9133 dahna dr|49460",
    "d:915 crest dr|30707", "d:917 n 8th st|66757", "d:918 cimarron trl|66030", "d:918 n union st|44830", "d:9254 s burnside ave|60619", "d:930 james rd|37914", "d:930 n booth st|52001", "d:942 rice ave|45805",
    "d:95 private dr 64|45669", "d:9510 whittier st|48224", "d:953 7th st ext|15068", "d:957 orchard ave|15601", "d:9668 townsquare blvd|48430", "d:9709 secretariat dr|40214", "d:971 n al moses rd|49651", "d:971 n al moses|49651",
    "d:9784 birmingham dr|48430", "d:9808 fishing gut rd|45144", "d:9957 route 93 se|43766", "d:9957 state route 93 se|43766", "d:9994 hermann rd|62627", "d:address withheld by seller|44851", "d:applewood dr|15068", "d:arcade ave|16210",
    "d:calla rd|16318", "d:chicago|60623", "d:clear run rd peninsula estates|15926", "d:cleveland|44103", "d:egypt rd|44460", "d:euclid|44123", "d:indianapolis|46220", "d:lincoln st e near baumford ave se|44707",
    "d:lot 254 clear run rd peninsula estates|15926", "d:lot 9 applewood dr|15068", "d:ne 232 st|64493", "d:new richmond|45157", "d:ohio blvd|44460", "d:parcel a beighley rd|15613", "d:paw paw|49079", "d:perry highway|10889",
    "d:pippin rd|11825", "d:pontiac st columbus oh near weber rd|43211", "d:raymond rd|19340", "d:ridge near 48th|44707", "d:shady ln|44432", "d:springfield|62702", "d:stivers ave|45101", "d:tbd nickel ave|64620",
    "d:woodworth rd|13760", "il:319153", "il:340419", "il:346828", "il:352278", "il:354719", "il:355179", "pw:103728",
    "pw:1046168", "pw:14477821", "pw:148103", "pw:161778", "pw:161784", "pw:18845400", "pw:19188496", "pw:243936",
    "pw:257242", "pw:270869", "pw:275526", "pw:280684", "pw:285960", "pw:291683", "pw:432572", "pw:505655",
    "pw:613935", "pw:62305", "pw:760630", "pw:9204287", "pw:9274079", "rf:100778814", "rf:100927702", "rf:101144470",
    "rf:102195386", "rf:102216473", "rf:102674417", "rf:102680432", "rf:102688156", "rf:102766640", "rf:103210275", "rf:103368016",
    "rf:107106854", "rf:107544609", "rf:110953391", "rf:111032688", "rf:111878020", "rf:113016270", "rf:114355553", "rf:116445366",
    "rf:116643144", "rf:116755421", "rf:117362670", "rf:117581410", "rf:117919944", "rf:118239472", "rf:118269177", "rf:118966042",
    "rf:119040051", "rf:119068376", "rf:119302093", "rf:119993256", "rf:121601492", "rf:123513552", "rf:124242478", "rf:124757353",
    "rf:126125487", "rf:12690442", "rf:127501797", "rf:127504624", "rf:127777907", "rf:128087729", "rf:128111938", "rf:128316857",
    "rf:128541053", "rf:12854941", "rf:128588716", "rf:128598308", "rf:12861029", "rf:12863507", "rf:12873637", "rf:12878726",
    "rf:12897040", "rf:12897602", "rf:128996653", "rf:12915299", "rf:12917884", "rf:12927706", "rf:129296374", "rf:129302136",
    "rf:12940833", "rf:12952732", "rf:12967494", "rf:130324427", "rf:130494703", "rf:13065847", "rf:130790580", "rf:131057966",
    "rf:13109472", "rf:131138590", "rf:131432652", "rf:13178847", "rf:131930953", "rf:13215380", "rf:132595932", "rf:132970198",
    "rf:133688749", "rf:133899094", "rf:133920317", "rf:133928923", "rf:134014462", "rf:134130391", "rf:134794027", "rf:135181225",
    "rf:135910433", "rf:135993139", "rf:136023326", "rf:136177900", "rf:136187707", "rf:137191293", "rf:137780686", "rf:138131222",
    "rf:139048334", "rf:139076316", "rf:13929860", "rf:13955371", "rf:141688425", "rf:141798045", "rf:141900376", "rf:141990281",
    "rf:142010107", "rf:142093712", "rf:142108471", "rf:142115502", "rf:142143211", "rf:142487673", "rf:142490509", "rf:142655690",
    "rf:142684584", "rf:162277755", "rf:162830065", "rf:163115922", "rf:163152095", "rf:163358154", "rf:176194353", "rf:180454232",
    "rf:181269291", "rf:182858396", "rf:183856652", "rf:188492695", "rf:18930443", "rf:189808308", "rf:190973899", "rf:191592378",
    "rf:192515892", "rf:193047294", "rf:194567110", "rf:195645877", "rf:196725648", "rf:198528110", "rf:199615392", "rf:199863140",
    "rf:199873269", "rf:200517542", "rf:200690627", "rf:201268441", "rf:201418633", "rf:201782128", "rf:202569264", "rf:202669424",
    "rf:202670900", "rf:203174577", "rf:203188245", "rf:203373359", "rf:204590450", "rf:204597472", "rf:204636904", "rf:205329040",
    "rf:205333560", "rf:205540845", "rf:205970207", "rf:205994598", "rf:206197765", "rf:206232637", "rf:206610826", "rf:206634897",
    "rf:206691035", "rf:206691036", "rf:206723488", "rf:206757896", "rf:206897186", "rf:207030427", "rf:207134195", "rf:207158724",
    "rf:207208919", "rf:207369282", "rf:207374702", "rf:207446593", "rf:23299335", "rf:23691045", "rf:23710687", "rf:23731753",
    "rf:23803986", "rf:23945507", "rf:24105509", "rf:24132539", "rf:24147965", "rf:24224097", "rf:24227179", "rf:24234260",
    "rf:24383264", "rf:24410208", "rf:24415170", "rf:24687010", "rf:24687373", "rf:24834102", "rf:24852124", "rf:25157482",
    "rf:25182893", "rf:25184388", "rf:25188306", "rf:25191743", "rf:25207286", "rf:25224839", "rf:25256065", "rf:26851723",
    "rf:57762506", "rf:60551289", "rf:61145389", "rf:62933820", "rf:63180920", "rf:63196124", "rf:63305211", "rf:63391083",
    "rf:63726287", "rf:63982078", "rf:64145660", "rf:64300236", "rf:66194373", "rf:66213410", "rf:66564708", "rf:66653320",
    "rf:67035376", "rf:67036983", "rf:69195112", "rf:69197318", "rf:69245508", "rf:69251868", "rf:69280203", "rf:69996004",
    "rf:70075055", "rf:70123831", "rf:70215635", "rf:70412783", "rf:70418648", "rf:70506713", "rf:70568211", "rf:70575238",
    "rf:70577045", "rf:70726427", "rf:70756915", "rf:70767392", "rf:70790144", "rf:71916576", "rf:72099166", "rf:72112111",
    "rf:72161218", "rf:73458883", "rf:74633720", "rf:74730301", "rf:75347326", "rf:75948212", "rf:76170026", "rf:76316827",
    "rf:76926322", "rf:77049358", "rf:77068999", "rf:77105449", "rf:77117582", "rf:77135171", "rf:77791408", "rf:77798240",
    "rf:78036027", "rf:78152804", "rf:79768364", "rf:79946729", "rf:79967133", "rf:80120042", "rf:81588652", "rf:81594207",
    "rf:81661584", "rf:82048589", "rf:82539550", "rf:82646319", "rf:82692727", "rf:82692920", "rf:82698865", "rf:83101712",
    "rf:83507904", "rf:83623904", "rf:83629760", "rf:83677500", "rf:83678511", "rf:83710518", "rf:84360829", "rf:84469553",
    "rf:84525087", "rf:84537936", "rf:87240114", "rf:90692659", "rf:90838495", "rf:90890498", "rf:90916586", "rf:90966665",
    "rf:93354679", "rf:93825562", "rf:95686468", "rf:96138528", "rf:96880602", "rf:96960509", "rf:97036120", "rf:97120756",
    "rf:97158553", "rf:97165443", "rf:97473816", "rf:97752539", "rf:97784542", "rf:97803943", "rf:97891646", "rf:97912700",
    "rf:97916886", "rf:98067698", "rf:98577257", "rf:98922655", "rf:98929122", "rf:99809762", "rl:M30572-93043", "rl:M30691-50432",
    "rl:M30852-82426", "rl:M31528-53833", "rl:M31741-83099", "rl:M31753-47056", "rl:M32215-17664", "rl:M32912-48539", "rl:M33117-21298", "rl:M33205-92396",
    "rl:M33293-29962", "rl:M33478-28359", "rl:M33582-01132", "rl:M33624-27956", "rl:M33964-90711", "rl:M34569-81190", "rl:M34850-61276", "rl:M35726-95061",
    "rl:M37359-94695", "rl:M37557-23849", "rl:M37757-24900", "rl:M38332-41443", "rl:M39260-89217", "rl:M39594-33859", "rl:M40424-75709", "rl:M40556-52689",
    "rl:M40670-09170", "rl:M41234-16633", "rl:M41399-51612", "rl:M41891-90103", "rl:M42606-63033", "rl:M42849-47495", "rl:M42888-98236", "rl:M43330-44254",
    "rl:M43330-65531", "rl:M46169-61852", "rl:M46894-03267", "rl:M47790-67752", "rl:M48900-35396", "rl:M49107-00570", "rl:M49254-41985", "rl:M65709-31962",
    "rl:M67399-10267", "rl:M69264-73725", "rl:M70470-20055", "rl:M70700-01434", "rl:M70926-20118", "rl:M71033-56746", "rl:M71120-66827", "rl:M71182-15707",
    "rl:M71978-86500", "rl:M72023-32427", "rl:M72050-68065", "rl:M72126-47084", "rl:M72406-58448", "rl:M72558-52465", "rl:M72878-57765", "rl:M73141-53399",
    "rl:M73175-55175", "rl:M73254-69404", "rl:M73305-91132", "rl:M74055-47436", "rl:M74161-21025", "rl:M74213-94508", "rl:M74482-01776", "rl:M74493-45615",
    "rl:M74574-95117", "rl:M74710-79916", "rl:M75045-82701", "rl:M75113-42358", "rl:M75175-19914", "rl:M75203-92174", "rl:M75343-99857", "rl:M75371-50596",
    "rl:M75437-94144", "rl:M75740-52685", "rl:M75968-76255", "rl:M76217-09343", "rl:M77022-42451", "rl:M77103-51478", "rl:M77286-24201", "rl:M77286-76019",
    "rl:M77404-78011", "rl:M77409-38501", "rl:M77421-26273", "rl:M77744-17107", "rl:M77866-91632", "rl:M77898-36768", "rl:M77930-61540", "rl:M77986-62225",
    "rl:M78028-31301", "rl:M78144-18045", "rl:M78163-89959", "rl:M78218-66126", "rl:M78259-32669", "rl:M78354-36524", "rl:M78619-03750", "rl:M78696-26452",
    "rl:M78720-69832", "rl:M79140-78548", "rl:M79682-14038", "rl:M79889-57138", "rl:M79904-71252", "rl:M79908-81269", "rl:M79920-51462", "rl:M80114-41860",
    "rl:M80158-72410", "rl:M80656-32838", "rl:M80674-21604", "rl:M80940-19304", "rl:M80969-90585", "rl:M80998-61347", "rl:M81367-40076", "rl:M81575-36062",
    "rl:M81682-26283", "rl:M81734-50881", "rl:M81756-58315", "rl:M81912-55564", "rl:M81960-81091", "rl:M82469-39320", "rl:M82809-92720", "rl:M82884-53948",
    "rl:M83618-13103", "rl:M84246-66714", "rl:M84317-91296", "rl:M84401-29666", "rl:M84747-07203", "rl:M85114-01071", "rl:M85174-13451", "rl:M85576-57857",
    "rl:M85606-83980", "rl:M86105-24780", "rl:M86293-23260", "rl:M86547-46519", "rl:M86614-94040", "rl:M86740-78253", "rl:M86920-81219", "rl:M86995-90442",
    "rl:M87004-87178", "rl:M87092-81237", "rl:M87203-49958", "rl:M87411-60249", "rl:M87525-21806", "rl:M87695-92268", "rl:M87830-81990", "rl:M87842-28858",
    "rl:M87894-17749", "rl:M87966-69873", "rl:M88058-16659", "rl:M88289-55141", "rl:M88373-35455", "rl:M88436-23250", "rl:M88519-72776", "rl:M88591-87970",
    "rl:M88606-20218", "rl:M88872-77870", "rl:M89556-09057", "rl:M90938-93274", "rl:M91000-34289", "rl:M91536-21444", "rl:M91826-69918", "rl:M92160-32937",
    "rl:M92169-87479", "rl:M92381-11175", "rl:M92931-61129", "rl:M93279-97398", "rl:M94522-65503", "rl:M94819-01414", "rl:M95039-31791", "rl:M95265-84328",
    "rl:M95464-17614", "rl:M95727-67015", "rl:M95852-79953", "rl:M96115-94938", "rl:M96907-10555", "rl:M97273-13893", "rl:M97386-22857", "rl:M97418-58436",
    "rl:M97495-75191", "rl:M97621-45977", "rl:M98104-32200", "rl:M98331-80651", "rl:M99942-97550", "z:103980607", "z:105674531", "z:105811563",
    "z:105966115", "z:10626434", "z:106289587", "z:106307785", "z:106307811", "z:106309851", "z:106571347", "z:108947343",
    "z:108951837", "z:110996468", "z:112025377", "z:113535962", "z:113537883", "z:113863243", "z:11415468", "z:115509590",
    "z:115967869", "z:117952307", "z:117967100", "z:118155653", "z:118638604", "z:120202868", "z:120204142", "z:121199781",
    "z:123778548", "z:123780969", "z:123807042", "z:123900453", "z:124613598", "z:125600467", "z:126775799", "z:127066363",
    "z:127066980", "z:127142188", "z:128524209", "z:128524641", "z:140961613", "z:14948763", "z:194135804", "z:194572542",
    "z:194830939", "z:194881660", "z:2059931300", "z:2060971602", "z:2064888996", "z:2065745993", "z:2065878615", "z:2070428702",
    "z:2079345634", "z:2085141582", "z:2087075477", "z:209561277", "z:2096452174", "z:2098804547", "z:2130069365", "z:226780600",
    "z:2318055", "z:234366093", "z:235277742", "z:246806338", "z:2963109", "z:2965881", "z:2980675", "z:33118011",
    "z:33118654", "z:33121729", "z:33123800", "z:33127572", "z:33777333", "z:33781966", "z:33853457", "z:341226954",
    "z:34240326", "z:34240934", "z:34242998", "z:34262764", "z:34363607", "z:35079911", "z:35097601", "z:35209014",
    "z:353736523", "z:35430637", "z:35875612", "z:40438105", "z:40462588", "z:41643897", "z:4287844", "z:4297532",
    "z:4314721", "z:4331947", "z:440597499", "z:441050323", "z:441101322", "z:450896747", "z:456209232", "z:456222934",
    "z:463144879", "z:463212405", "z:463470528", "z:463679544", "z:464414586", "z:464586171", "z:464629247", "z:464770331",
    "z:464778701", "z:464893128", "z:465032319", "z:465675291", "z:465793328", "z:465948745", "z:465979385", "z:466005663",
    "z:466046795", "z:466142131", "z:466222247", "z:466493454", "z:50158265", "z:50167356", "z:50168214", "z:50169536",
    "z:51300813", "z:53721843", "z:55509104", "z:73456133", "z:73540402", "z:73583619", "z:75074599", "z:76622448",
    "z:76793688", "z:76840230", "z:77182205", "z:77878330", "z:78462449", "z:78541420", "z:789408", "z:85697261",
    "z:86629931", "z:86946100", "z:87003618", "z:88482945", "z:91100882", "z:91177624", "z:91229705", "z:91255849",
    "z:91320908", "z:92372419", "z:95263319",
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
    const _prevSeen = JSON.parse(sessionStorage.getItem("__antigravity_seen_listings:Eddy Property under200k_Tool2") || "[]");
    if (Array.isArray(_prevSeen)) _prevSeen.forEach((k) => SKIP_KEYS.add(k));
  } catch {}
  const markSeen = (address, zip, url) => {
    try {
      const ks = sheetKeys(address, zip, url);
      ks.forEach((k) => SKIP_KEYS.add(k));
      const _prev = JSON.parse(sessionStorage.getItem("__antigravity_seen_listings:Eddy Property under200k_Tool2") || "[]");
      const _merged = [...new Set([..._prev, ...ks])].slice(-5000);
      sessionStorage.setItem("__antigravity_seen_listings:Eddy Property under200k_Tool2", JSON.stringify(_merged));
    } catch {}
  };
  // @skiplist-end

  const found = [];
  const seen = new Set(SKIP_ZPIDS);
  const rejected = {};
  const reject = (reason) => {
    const k = reason.replace(/[\d$,.]+.*$/, "").trim() || reason;
    rejected[k] = (rejected[k] ?? 0) + 1;
  };

  const STATE_ZIP_MAP = Object.fromEntries(STATES);

  async function processResult(r, expectedState) {
    const info = r.hdpData?.homeInfo ?? {};
    const zpid = String(r.zpid ?? info.zpid ?? r.detailUrl);
    if (seen.has(zpid)) return false;
    seen.add(zpid);
    if (typeof alreadyInSheet === "function" && alreadyInSheet(r.address, r.addressZipcode ?? info.zipcode, r.detailUrl)) {
      reject("already in sheet");
      return false;
    }

    const listingState = (r.addressState ?? info.state ?? expectedState ?? "").toUpperCase();
    const zip = String(r.addressZipcode ?? info.zipcode ?? "");

    if (expectedState && listingState && listingState !== expectedState) {
      reject("outside state");
      return false;
    }
    const zipPrefixes = STATE_ZIP_MAP[listingState];
    if (zipPrefixes === undefined && !ONLY_STATES.includes(listingState)) {
      reject("outside state");
      return false;
    }
    if (zipPrefixes && !zipPrefixes.some((p) => zip.startsWith(p))) {
      reject("zip");
      return false;
    }

    const sub = info.listing_sub_type ?? {};
    if (sub.is_foreclosure || sub.is_bankOwned || sub.is_forAuction || sub.is_newHome) {
      reject("listing type");
      return false;
    }

    const listing = {
      zpid,
      address: r.address,
      state: listingState,
      zip,
      price: info.price ?? r.unformattedPrice,
      beds: info.bedrooms ?? r.beds,
      baths: info.bathrooms ?? r.baths,
      sqft: info.livingArea ?? r.area,
      lotSqft: toLotSqft(info.lotAreaValue, info.lotAreaUnit),
      homeType: info.homeType,
      daysOnZillow: info.daysOnZillow,
      url: r.detailUrl?.startsWith("http") ? r.detailUrl : `https://www.zillow.com${r.detailUrl}`,
    };

    // Cheap check on search data before spending a detail fetch
    const pre = strictFailure(listing);
    if (pre) { reject(pre); return false; }

    let detail;
    try {
      detail = await fetchDetail(listing.url);
    } catch (err) {
      console.warn(`[strict] detail failed (${listing.address}): ${err.message}`);
      if (err instanceof CaptchaError) throw err;
      reject("detail unavailable");
      return false;
    } finally {
      await pause();
    }
    if (!detail) {
      console.warn(`[strict] no property data on detail page, skipped: ${listing.url}`);
      reject("detail unavailable");
      return false;
    }
    for (const [k, v] of Object.entries(detail)) if (v != null && v !== "" && !(k === "lotSqft" && listing.lotSqft > 0)) listing[k] = v;

    const fail = strictFailure(listing);
    if (fail) { reject(fail); return false; }
    if (lowSchool(listing.schoolRating)) { reject("high school rating < 3"); return false; }

    found.push(listing);
    if (typeof markSeen === "function") markSeen(listing.address, listing.zip, listing.url);
    console.log(`%c[strict] ✓ ${found.length}/${TARGET} ${listing.address} (${listing.state} ${listing.zip}) — $${listing.price?.toLocaleString()}`, "color:green");
    return true;
  }

  // Detect whether script is run on an active search results page (e.g. Zillow AI search)
  const currentUrl = new URL(location.href);
  const currentQsRaw = currentUrl.searchParams.get("searchQueryState");

  if (currentQsRaw) {
    console.log("%c[strict] Active search detected! Scanning listings directly from current search results…", "color:#3b82f6;font-size:14px;font-weight:bold");
    let baseQs;
    try { baseQs = JSON.parse(currentQsRaw); } catch {}
    if (baseQs) {
      // Always search with the second sheet's filters (price, beds, baths,
      // sqft, lot, year, no HOA, home types) on top of the page's own search
      // area — a page searched without them returns mostly listings that can
      // never pass. Other filters on the page (keywords, sort…) are kept.
      baseQs = { ...baseQs, filterState: { ...(baseQs.filterState ?? {}), ...filterStateFor([0, C.maxPrice]) } };
      // Zillow updates results without reloading, so the page's own embedded
      // data can be an older search: fetch page 1 fresh like the others.
      let initTotalPages = MAX_PAGES;

      activeSearch: for (let page = 1; page <= Math.min(MAX_PAGES, initTotalPages); page++) {
        if (found.length >= TARGET) break;
        let results = [];
        {
          const qs = { ...baseQs, pagination: page > 1 ? { currentPage: page } : {} };
          const pUrl = `${location.origin}${location.pathname}?searchQueryState=${encodeURIComponent(JSON.stringify(qs))}`;
          let json;
          try {
            json = nextData(await getHtml(pUrl));
          } catch (err) {
            console.error(`[strict] ${err.message}`);
            if (err instanceof CaptchaError) break;
            break;
          }
          const cat1 = json?.props?.pageProps?.searchPageState?.cat1;
          results = cat1?.searchResults?.listResults ?? [];
          const totalPages = cat1?.searchList?.totalPages ?? initTotalPages;
          if (page === 1) {
            initTotalPages = totalPages;
            const total = cat1?.searchList?.totalResultCount;
            console.log(`[strict] Search (second-sheet filters applied): ${total ?? "?"} result(s) over ${totalPages} page(s)`);
            if (total > MAX_PAGES * 41) {
              console.warn(`[strict] Zillow only serves ${MAX_PAGES} pages (~${MAX_PAGES * 41} listings) per search — ${total - MAX_PAGES * 41} won't be reached. Zoom the map in or narrow the price range, then run again for the rest.`);
            }
          }
          console.log(`[strict] Search p${page}/${totalPages}: ${results.length} result(s) — ${found.length}/${TARGET} found`);
          await pause();
        }

        for (const r of results) {
          if (found.length >= TARGET) break activeSearch;
          try {
            await processResult(r);
          } catch (err) {
            if (err instanceof CaptchaError) break activeSearch;
          }
        }
      }
    }
  } else {
    // Multi-state autonomous search run
    const RUN_STATES = ONLY_STATES.length ? STATES.filter(([abbr]) => ONLY_STATES.includes(abbr)) : STATES;
    console.log(`%c[strict] Looking for ${TARGET} listings across ${RUN_STATES.map(([s]) => s).join(", ")}…`, "font-weight:bold");

    run: for (const [state, zipPrefixes] of RUN_STATES) {
      if (found.length >= TARGET) break;
      let region;
      try {
        region = await resolveRegion(state);
      } catch (err) {
        console.error(`[strict] ${err.message}`);
        if (err instanceof CaptchaError) break;
        continue;
      }
      await pause();
      if (!region) { console.warn(`[strict] ${state}: couldn't resolve Zillow region, skipping`); continue; }

      let stateFound = 0;
      bands: for (const band of PRICE_BANDS) {
        for (let page = 1; page <= MAX_PAGES; page++) {
          let json;
          try {
            json = nextData(await getHtml(searchUrl(state, region, band, page)));
          } catch (err) {
            console.error(`[strict] ${err.message}`);
            if (err instanceof CaptchaError) break run;
            break;
          }
          const cat1 = json?.props?.pageProps?.searchPageState?.cat1;
          results = cat1?.searchResults?.listResults ?? [];
          const totalPages = cat1?.searchList?.totalPages ?? 1;
          const total = cat1?.searchList?.totalResultCount;
          const bandLabel = `$${band[0] / 1000}k–$${band[1] / 1000}k`;
          console.log(`[strict] ${state} ${bandLabel} p${page}/${totalPages}${total != null ? ` (${total} total)` : ""}: ${results.length} result(s) — ${found.length}/${TARGET} found`);
          await pause();

          for (const r of results) {
            if (found.length >= TARGET) break run;
            if (stateFound >= MAX_PER_STATE) break bands;
            try {
              const ok = await processResult(r, state);
              if (ok) stateFound++;
            } catch (err) {
              if (err instanceof CaptchaError) break run;
            }
          }
          if (page >= totalPages) break;
        }
      }
    }
  }

  const rows = found.map((l) => ({
    State: l.state,
    Address: l.address,
    Zip: l.zip,
    Price: l.price,
    Beds: l.beds,
    Baths: l.baths,
    SqFt: l.sqft ?? "",
    "Lot (acres)": l.lotSqft ? (l.lotSqft / 43560).toFixed(2) : "",
    "Year Built": l.yearBuilt ?? "Unknown",
    "Home Type": l.homeType ?? "",
    "Days on Zillow": l.daysOnZillow ?? "",
    "School Rating": l.schoolRating ?? "",
    Link: l.url,
  }));
  window.__strictListings = rows;

  console.log(`%c[strict] Done: ${found.length} listing(s)`, "font-weight:bold");
  console.log("[strict] Rejected by reason:", rejected);
  console.table(rows);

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
      console.log(`%c✓ Untruncated table copied to clipboard! Paste directly into Google Sheets (Ctrl+V).`, "color:green;font-weight:bold");
    } catch {}
    // Also print untruncated TSV to console so copying from console never has "..." truncation
    console.log(`%cUntruncated Table (copy-safe, no ellipses):`, "font-weight:bold");
    console.log(tsv);
  }
})();
