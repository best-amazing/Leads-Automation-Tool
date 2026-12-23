// scripts/browser-scrape/automated-deal-sourcing/2-scrape/deals-investorlift.js
// ─────────────────────────────────────────────────────────────────────────────
// Off-market deals, Stage 1 source (task T4.4): finds multi-unit InvestorLift
// deals under $300k in the target markets and writes candidate rows for
// deals-zillow-checker.js.
//
// Rewritten 12/22/2026 for InvestorLift's new site (investorlift.com/buy/deals,
// map search). The old /marketplace API now answers 405.
//
// Usage:
//   1. Open https://investorlift.com/buy/deals and log in.
//   2. DevTools → Console → paste this whole file → Enter.
//   3. It's finished when the console prints "[deals-investorlift] Done".
//      Rows print as a table, are copied to the clipboard as CSV in the
//      candidates format, and are kept on window.__dealsInvestorLift.
//
// How it reads deals: /api/buy/viewport/deals, one map box per target state,
// filtered to duplexes + multifamily under MAX_PRICE, 12 deals a page. Each deal
// carries the description, city/state/ZIP, beds/baths, the map pin and the
// seller company, so no per-deal requests are needed.
//
// Street addresses: InvestorLift hides the street ("CLEVELAND, OH 44103").
// Many wholesalers write it in the description, and the script takes it from
// there. Once a seller shares an address, the deal itself carries it, so later
// runs pick it up on their own.
//
// Address requests (ADDRESS_REQUESTS, 0–5, turned on 12/22 at the owner's
// request): for the top-ranked deals that pass every filter and have no
// street, the script sends InvestorLift's "Request Property Address", the same
// request as the button on the deal page. Each one goes to the seller from
// your account. What comes back:
//   • shared  → the street is read from the deal straight away
//   • pending → the seller has to share it; it arrives in your InvestorLift
//               inbox and by email, and a later run picks it up from the deal
//   • limit / held → InvestorLift's daily cap (or ID verification) was hit;
//               the script stops sending
// The request needs InvestorLift's Non-Circumvention Agreement accepted. The
// script never accepts it for you: if you haven't accepted it on the site
// yourself, InvestorLift refuses and the script stops and says so.
// Deals already requested are remembered in this browser (localStorage) and
// never requested twice. Set PREVIEW_REQUESTS = true to only list the deals it
// would request, without sending anything.
//
// InvestorLift doesn't expose the seller's phone or email to buyers. Seller
// Name is the wholesaler company. Phone and email are filled only when the
// wholesaler wrote them in the description; otherwise Notes say "contact via
// InvestorLift". Seller ARV is InvestorLift's arv_estimate.
// ─────────────────────────────────────────────────────────────────────────────
(async () => {
  // Some sites silence console.log; borrow a clean console from a hidden iframe.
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
  const T = "[deals-investorlift]";
  if (!/(^|\.)investorlift\.com$/.test(location.hostname)) {
    out.error(`${T} Open https://investorlift.com/buy/deals, log in, and paste the script there (you're on ${location.hostname}).`);
    return;
  }

  const MAX_PRICE = 300_000;
  const MIN_PRICE = 10_000;
  const MIN_BEDS = 3;
  const LOOKBACK_DAYS = 60;
  const ADDRESS_REQUESTS = 5; // 0–5 a run. Each one sends the seller an address request. See the header.
  const PREVIEW_REQUESTS = false; // true: list the deals it would request, send nothing
  const MAX_PAGES_PER_AREA = 40; // 12 deals a page
  const DELAY_MS = [800, 1600];
  const REQUEST_TIMEOUT_MS = 30_000;
  const LIST = "/api/buy/viewport/deals";
  const PREVIEW = "/api/deal-preview";
  const INQUIRY = "/api/inquiry";
  const REQUESTED_KEY = "__deals_investorlift_address_requests"; // localStorage: { dealId: "YYYY-MM-DD" }

  // One map box per target state: [name, ne_lat, ne_lng, sw_lat, sw_lng]. Boxes overlap; deals are de-duplicated.
  const AREAS = [
    ["Ohio", 42.33, -80.52, 38.4, -84.82],
    ["Michigan", 45.9, -82.1, 41.69, -87.0],
    ["Indiana", 41.77, -84.78, 37.77, -88.1],
    ["Kentucky", 39.15, -81.96, 36.5, -89.57],
    ["Western Pennsylvania", 42.27, -77.5, 39.72, -80.52],
    ["Wisconsin", 47.1, -86.8, 42.49, -92.9],
    ["Iowa", 43.5, -90.14, 40.37, -96.64],
  ];

  // deal-rules.ts MARKETS: [state, ZIP prefixes or null for any, ranking group]
  const MARKETS = [
    ["OH", null, 2], ["WI", ["53"], 3],
    ["IN", ["46"], 4], ["KY", ["40"], 4], ["PA", ["15"], 4], ["MI", ["48", "49"], 4], ["IA", ["50"], 4],
  ];
  const marketGroup = (state, zip, city) => {
    const m = MARKETS.find(([s, zips]) => s === state && (!zips || zips.some((p) => zip.startsWith(p))));
    if (!m) return 0;
    return state === "OH" && /^columbus$/i.test(city) ? 1 : m[2];
  };

  const CANDIDATE_COLUMNS = [
    "Source", "Address", "City", "State", "Zip", "Seller Name", "Seller Phone", "Seller Email",
    "Property Type", "Units", "Beds", "Baths", "Asking Price", "Agreed Price", "Seller ARV", "Link", "Notes",
  ];

  // ── helpers ────────────────────────────────────────────────────────────────
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const pause = () => sleep(DELAY_MS[0] + Math.random() * (DELAY_MS[1] - DELAY_MS[0]));
  const num = (s) => { const n = Number(String(s ?? "").replace(/[$,\s]/g, "")); return Number.isFinite(n) && n > 0 ? n : undefined; };
  const today = () => new Date().toISOString().slice(0, 10);
  const titleCase = (s) => String(s ?? "").toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
  // Block tags become spaces first, or "<p>Toledo, OH</p><p>924 Marmion Ave" reads as "OH924 Marmion".
  const htmlText = (s) => new DOMParser().parseFromString(String(s ?? "").replace(/<\/?(?:p|br|div|li|ul|ol|h\d|tr|td)\b[^>]*>/gi, " "), "text/html").body.textContent.replace(/\s+/g, " ").trim();
  const PHONE_RE = /(?:\+?1[\s.-]?)?\(?\b([2-9]\d{2})\)?[\s.-]?(\d{3})[\s.-]?(\d{4})\b/;
  const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i;
  const phoneOf = (text) => { const m = text.match(PHONE_RE); return m ? `(${m[1]}) ${m[2]}-${m[3]}` : ""; };
  const emailOf = (text) => text.match(EMAIL_RE)?.[0] ?? "";

  /** Units the text claims, or 0 when it doesn't say multi-unit. */
  function unitsOf(text) {
    const t = text.toLowerCase();
    const word = { two: 2, three: 3, four: 4, five: 5, six: 6 };
    const m = t.match(/\b([2-9]|1\d)[- ]?(?:units?|plex|family|fam)\b/) ?? t.match(/\b(two|three|four|five|six)[- ](?:units?|family|fam)\b/);
    const n = m ? Number(word[m[1]] ?? m[1]) : 0;
    if (n >= 2) return n;
    if (/\b(fourplex|four-plex|quadplex|quad-plex|quadruplex)\b/.test(t)) return 4;
    if (/\b(triplex|tri-plex)\b/.test(t)) return 3;
    if (/\b(duplex|up\s*\/\s*down|two[- ]flat|2[- ]flat)\b|\bdouble\b(?![- ]?(?:sinks?|vanit|garage|doors?|ovens?|lots?|car|pane|wide|bowl|closets?|hung|beds?|shower|decker))|\bside[- ]by[- ]side\b(?![- ]?(?:fridge|refrigerator|washer|dryer|laundry))/.test(t)) return 2;
    if (/\b(multi[- ]?family|multi[- ]?unit)\b/.test(t)) return 2;
    return 0;
  }
  const typeOf = (units) => (units === 2 ? "Duplex" : units === 3 ? "Triplex" : units === 4 ? "Fourplex" : units > 4 ? `Multi-family (${units} units)` : "Multi-family");

  const STREET = String.raw`(?:st|street|ave|avenue|rd|road|dr|drive|blvd|boulevard|ln|lane|ct|court|pl|place|way|pkwy|parkway|cir|circle|ter|terrace|trl|trail|hwy|highway|pike)`;
  // The house number must start a token: not "$45,000 328 Pitt St" (→ "000 328 Pitt St") or a masked "1**02".
  const ADDRESS_RE = new RegExp(String.raw`(?<![\d,.$*#xX])\b(\d{1,6}(?:\s*-\s*\d{1,6})?\s+(?:[NSEW]\.?\s+)?(?:[A-Za-z0-9'.]+\s+){0,3}?${STREET})\b\.?`, "gi");
  const NOT_A_STREET = /^\d+\s+(?:sq|square|ft|acre|units?|beds?|baths?|bedroom|bathroom)\b/i;
  /**
   * The text of a description that can hold the deal's own address: links
   * removed (wholesalers link comparable sales, e.g. a Zillow page for
   * "328 Pitt St") and everything from a comps / sold-nearby section on.
   */
  function ownText(html) {
    const noLinks = String(html ?? "").replace(/<a\b[^>]*>[\s\S]*?<\/a>/gi, " ");
    const text = htmlText(noLinks);
    // Also cut at cross-sells ("Other 2 Duplexes for sale as well! 2536 Indianapolis Ave …"), which name other properties.
    const comps = text.search(/\b(?:comps?|comparables?|comparable sales|recent(?:ly)? sold|sold comps|nearby sales)\b|\bother\b[^.!?]{0,40}\b(?:for sale|available)\b|\balso (?:for sale|available)\b|\bmore (?:deals|properties)\b|\bcheck out our\b/i);
    return comps > 0 ? text.slice(0, comps) : text;
  }
  /**
   * Street address of the deal itself ("10608 Parkview Ave"), from an
   * "Address:" line or the first street written before any comps.
   * { street, masked }: masked when the seller blanked part of the number
   * ("1**02 Greenview Ave", "S Warren Ave"), so it can't be used.
   */
  function streetOf(html, title, city) {
    const text = ownText(html);
    const labelled = text.match(/\b(?:property\s+|subject\s+)?address\s*[:\-–]\s*([^,|]{3,60})/i)?.[1]?.trim() ?? "";
    if (labelled && (/[*_]|\bx{2,}\b/i.test(labelled) || !/^\d/.test(labelled))) return { street: "", masked: true };
    const cityLc = city.toLowerCase();
    for (const [source, s] of [["title", String(title ?? "")], ["text", labelled ? `${labelled}, ${city}` : text]]) {
      for (const m of s.matchAll(ADDRESS_RE)) {
        if (NOT_A_STREET.test(m[1])) continue;
        // Only trust it when the city follows, it's on an "Address:" line, it's in the title, or it opens the description.
        const after = s.slice(m.index + m[0].length, m.index + m[0].length + 40).toLowerCase();
        if (source === "title" || labelled || after.includes(cityLc) || m.index < 20) return { street: m[1].replace(/\s+/g, " ").trim(), masked: false };
      }
    }
    return { street: "", masked: false };
  }
  /** The street from InvestorLift's own address field, once the seller has shared it ("924 MARMION AVE, TOLEDO, OH 43607"). */
  const sharedStreet = (p) => {
    const first = String(p?.address ?? "").split(",")[0].trim();
    return /^\d+[A-Za-z]?\s+\S/.test(first) ? titleCase(first) : "";
  };

  class SessionError extends Error {}
  async function request(url, init = {}) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch(url, { credentials: "include", signal: ctrl.signal, ...init });
      if (res.status === 401) throw new SessionError("InvestorLift says you're not logged in. Log in at https://investorlift.com/buy/deals in this tab, then run again.");
      return res;
    } catch (err) {
      if (err.name === "AbortError") throw new Error(`no answer after ${REQUEST_TIMEOUT_MS / 1000}s for ${url.split("?")[0]}`);
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }
  const getJson = async (url) => {
    const res = await request(url);
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url.split("?")[0]}`);
    return res.json();
  };

  const requested = (() => { try { return JSON.parse(localStorage.getItem(REQUESTED_KEY) || "{}"); } catch { return {}; } })();
  const remember = (id) => { requested[id] = today(); try { localStorage.setItem(REQUESTED_KEY, JSON.stringify(requested)); } catch {} };

  // @skiplist-start — generated by `npm run console:skiplists`; don't edit by hand
  // Listings already in "Automated Deal Sourcing" (2026-12-23 20:11 UTC) — skipped
  const SKIP_KEYS = new Set([
    "a:1010 lincoln|48858", "a:1012 lincoln|48858", "a:10608 parkview|44104", "a:1201 washington|46601", "a:121 fairfield|49079", "a:13612 gainsboro|44112", "a:1586 glenmont|44118", "a:1629 elberon|44112",
    "a:1631 elberon|44112", "a:1924 chestnut|40203", "a:221 monroe|48708", "a:2224 80th|44103", "a:2244 89th|44106", "a:229 hoch|45410", "a:2325 nash|53206", "a:2730 4th|45403",
    "a:318 3rd|46808", "a:37283 border|43946", "a:3852 19th|44109", "a:3890 144th|44128", "a:409 wood|15601", "a:411 wood|15601", "a:423 oak|43605", "a:427 9th|46016",
    "a:4360 ingleside|44128", "a:518 9th|15084", "a:528 orient|45232", "a:6334 tuxedo|48204", "a:642 162nd|44110", "a:720 stclair|48446", "a:846 babbitt|44123", "a:859 wright|45158",
    "c:1010 lincoln|mount pleasant", "c:1012 lincoln|mount pleasant", "c:10608 parkview|cleveland", "c:1201 washington|south bend", "c:121 fairfield|paw paw", "c:13612 gainsboro|east cleveland", "c:1586 glenmont|east cleveland", "c:1629 elberon|east cleveland",
    "c:1631 elberon|east cleveland", "c:1924 chestnut|louisville", "c:221 monroe|bay city", "c:2224 80th|cleveland", "c:2244 89th|cleveland", "c:229 hoch|dayton", "c:2325 nash|milwaukee", "c:2730 4th|dayton",
    "c:318 3rd|fort wayne", "c:37283 border|sardis", "c:3852 19th|cleveland", "c:3890 144th|cleveland", "c:409 wood|greensburg", "c:411 wood|greensburg", "c:423 oak|toledo", "c:427 9th|anderson",
    "c:4360 ingleside|cleveland", "c:518 9th|tarentum", "c:528 orient|cincinnati", "c:6334 tuxedo|detroit", "c:642 162nd|cleveland", "c:720 stclair|lapeer", "c:846 babbitt|euclid", "c:859 wright|newtonville",
    "d:1010 1012 e lincoln st|48858", "d:10608 parkview ave|44104", "d:1201 w washington st|46601", "d:121 fairfield dr|49079", "d:13612 gainsboro ave|44112", "d:1586 glenmont rd|44118", "d:1629 1631 elberon ave|44112", "d:1924 w chestnut st|40203",
    "d:221 n monroe st|48708", "d:2224 e 80th st|44103", "d:2244 e 89th st|44106", "d:229 hoch st|45410", "d:2325 w nash st|53206", "d:2730 e 4th st|45403", "d:318 w 3rd st|46808", "d:37283 border st|43946",
    "d:3852 w 19th st|44109", "d:3890 e 144th st|44128", "d:409 411 wood st|15601", "d:423 oak st|43605", "d:427 w 9th st|46016", "d:4360 ingleside rd|44128", "d:518 e 9th ave|15084", "d:528 orient ave|45232",
    "d:6334 tuxedo|48204", "d:642 e 162nd st|44110", "d:720 stclair st|48446", "d:846 babbitt rd|44123", "d:859 wright st|45158", "d:918|44103", "il:345942", "il:346128",
    "il:349623", "il:349822", "il:351707", "il:353045", "il:354599", "il:354719", "il:354835", "il:355179",
    "il:8DfKAnRDmeMX", "il:8Dinls6WhvQ8", "il:8DrotY4i7a9p", "il:8DsypGCJPsmh", "il:8E2Pgk8tBD32", "il:8EG8mnymMYJb",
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
    const _prevSeen = JSON.parse(sessionStorage.getItem("__antigravity_seen_listings:Automated Deal Sourcing") || "[]");
    if (Array.isArray(_prevSeen)) _prevSeen.forEach((k) => SKIP_KEYS.add(k));
  } catch {}
  const markSeen = (address, zip, url) => {
    try {
      const ks = sheetKeys(address, zip, url);
      ks.forEach((k) => SKIP_KEYS.add(k));
      const _prev = JSON.parse(sessionStorage.getItem("__antigravity_seen_listings:Automated Deal Sourcing") || "[]");
      const _merged = [...new Set([..._prev, ...ks])].slice(-5000);
      sessionStorage.setItem("__antigravity_seen_listings:Automated Deal Sourcing", JSON.stringify(_merged));
    } catch {}
  };
  // @skiplist-end

  // ── list ───────────────────────────────────────────────────────────────────
  const deals = new Map();
  try {
    for (const [name, neLat, neLng, swLat, swLng] of AREAS) {
      let total = 0;
      for (let page = 1; page <= MAX_PAGES_PER_AREA; page++) {
        const q = new URLSearchParams({ ne_lat: neLat, ne_lng: neLng, sw_lat: swLat, sw_lng: swLng });
        q.append("property_type", "duplexes");
        q.append("property_type", "multifamily");
        q.set("asking_price_max", String(MAX_PRICE));
        if (page > 1) q.set("page", String(page));
        const j = await getJson(`${LIST}?${q}`);
        await pause();
        total = j.totalCount ?? total;
        const batch = Array.isArray(j.deals) ? j.deals : [];
        for (const d of batch) if (d?.id && !deals.has(d.id)) deals.set(d.id, d);
        if (!batch.length || page * 12 >= total) break;
      }
      out.log(`${T} ${name}: ${total} multi-unit deal(s) under $${MAX_PRICE.toLocaleString()}`);
    }
  } catch (err) {
    out.error(`${T} ${err.message}`);
    if (err instanceof SessionError || !deals.size) return;
  }
  out.log(`${T} ${deals.size} deal(s) in all the boxes`);

  // ── filter ─────────────────────────────────────────────────────────────────
  const cutoff = new Date(Date.now() - LOOKBACK_DAYS * 86_400_000);
  const rejected = {};
  const reject = (why) => { rejected[why] = (rejected[why] ?? 0) + 1; };
  const candidates = [];
  for (const d of deals.values()) {
    const p = d.property ?? {};
    const state = String(p.state ?? "").toUpperCase();
    const zip = String(p.zip ?? "").slice(0, 5);
    const city = titleCase(p.city);
    const group = marketGroup(state, zip, city);
    if (!group) continue; // outside the target markets, not counted
    if (String(d.status ?? "").toLowerCase() !== "available") { reject("not available"); continue; }
    const text = htmlText(d.description);
    const typeId = String(p.propertyTypeId ?? "");
    const units = unitsOf(`${d.title ?? ""} ${text}`) || (/multi|duplex/i.test(typeId) ? 2 : 0);
    if (!units) { reject("not multi-unit"); continue; }
    if (/\b(auction|foreclosure|bank[- ]owned|reo property|sheriff sale|tax sale)\b/i.test(text)) { reject("auction / bank-owned"); continue; }
    const price = num(d.asking_price);
    if (price == null || price > MAX_PRICE || price < MIN_PRICE) { reject("price out of range"); continue; }
    const attrs = p.propertyAttributes ?? {};
    const beds = num(attrs.beds);
    if (beds != null && beds < MIN_BEDS) { reject("under 3 beds"); continue; }
    const published = d.published_at ? new Date(d.published_at) : null;
    if (published && published < cutoff) { reject(`older than ${LOOKBACK_DAYS} days`); continue; }
    const url = `https://investorlift.com/buy/deals/${d.id}`;
    if (alreadyInSheet("", zip, url)) { reject("already in deals tab"); continue; }
    const shared = sharedStreet(p);
    const own = shared ? { street: shared, masked: false } : streetOf(d.description, d.title, city);
    if (own.street && alreadyInSheet(`${own.street}, ${city}, ${state} ${zip}`, zip, url)) { reject("already in deals tab"); continue; }
    const fullBaths = num(attrs.baths);
    candidates.push({
      d, id: d.id, url, state, zip, city, group, price, beds, units, text,
      baths: fullBaths != null ? fullBaths + (Number(attrs.half_baths) || 0) / 2 : undefined,
      street: own.street, streetFrom: shared ? "shared by the seller" : own.street ? "description" : "", masked: own.masked,
      published, arv: num(d.arv_estimate), lat: p.latitude, lng: p.longitude,
    });
  }
  // A street read from the descriptions of several different deals is a wholesaler's cross-sell or office
  // address, not the deal's own: drop it (streets the seller shared through InvestorLift are kept).
  const streetCount = {};
  for (const c of candidates) if (c.streetFrom === "description") streetCount[c.street.toLowerCase()] = (streetCount[c.street.toLowerCase()] ?? 0) + 1;
  for (const c of candidates) {
    if (c.streetFrom === "description" && streetCount[c.street.toLowerCase()] > 1) { c.street = ""; c.streetFrom = ""; c.sharedStreetDropped = true; }
  }
  // Market priority first, then newest.
  candidates.sort((a, b) => a.group - b.group || (b.published ?? 0) - (a.published ?? 0));
  out.log(`${T} ${candidates.length} multi-unit deal(s) in the target markets under $${MAX_PRICE.toLocaleString()} (${candidates.filter((c) => c.street).length} with a street)`);

  // ── address requests ───────────────────────────────────────────────────────
  const requestNotes = new Map();
  const toRequest = candidates.filter((c) => !c.street && !requested[c.id]).slice(0, Math.max(0, Math.min(ADDRESS_REQUESTS, 5)));
  if (toRequest.length && PREVIEW_REQUESTS) {
    out.log(`%c${T} PREVIEW: would send ${toRequest.length} address request(s) (nothing sent):`, "font-weight:bold");
    out.table(toRequest.map((c) => ({ City: c.city, State: c.state, Zip: c.zip, Price: c.price, Units: c.units, Beds: c.beds, Seller: c.d.seller?.name ?? "", Link: c.url })));
    window.__dealsInvestorLiftRequestPreview = toRequest.map((c) => ({ id: c.id, city: c.city, state: c.state, zip: c.zip, price: c.price, units: c.units, beds: c.beds, seller: c.d.seller?.name ?? "", url: c.url }));
    for (const c of toRequest) requestNotes.set(c.id, "address request planned (preview, not sent)");
  } else if (toRequest.length) {
    out.log(`%c${T} Sending ${toRequest.length} address request(s)…`, "font-weight:bold");
    for (const c of toRequest) {
      let res, body = "", data = null;
      try {
        res = await request(INQUIRY, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8", Accept: "application/json" },
          // The deal page's own request. accept_agreement is never sent: the agreement is yours to accept on the site.
          body: new URLSearchParams({ deal_id: c.id, type: "address_request", message: "Request for property address", intent: "createInquiry" }).toString(),
        });
        body = await res.text();
        try { data = JSON.parse(body); } catch {}
      } catch (err) {
        out.error(`${T} address request failed (${c.url}): ${err.message}. No more requests this run.`);
        break;
      } finally {
        await pause();
      }
      const has = (key) => data && JSON.stringify(data).includes(`"${key}"`);
      const reason = JSON.stringify(data ?? {}).match(/"reason":"([^"]+)"/)?.[1] ?? "";
      if (!res.ok || !data) {
        const why = /onboarding/i.test(body) ? "InvestorLift wants your account's onboarding finished first (open investorlift.com and complete the setup steps it shows), then run again"
          : /agreement|circumvent/i.test(body) ?"accept InvestorLift's Non-Circumvention Agreement yourself (press \"Get address\" on any deal once), then run again" : `InvestorLift answered HTTP ${res.status}: ${body.replace(/\s+/g, " ").slice(0, 160)}`;
        out.error(`${T} Address request not accepted (${c.url}): ${why}. No more requests this run.`);
        break;
      }
      if (reason === "daily_address_request_limit") {
        out.warn(`${T} InvestorLift's daily address-request limit is reached. No more requests this run.`);
        break;
      }
      remember(c.id);
      if (has("addressHeld")) {
        requestNotes.set(c.id, `address request held ${today()}: InvestorLift wants ID verification for more addresses today`);
        out.warn(`${T} ${c.url}: held (InvestorLift's limit for new accounts; verify your ID on InvestorLift for more). No more requests this run.`);
        break;
      }
      if (has("addressShared")) {
        try {
          const fresh = await getJson(`${PREVIEW}?dealId=${encodeURIComponent(c.id)}`);
          c.street = sharedStreet(fresh?.property ?? fresh?.deal?.property);
          if (c.street) c.streetFrom = "shared by the seller";
        } catch (err) {
          out.warn(`${T} couldn't re-read ${c.url}: ${err.message}`);
        }
        requestNotes.set(c.id, c.street ? `address shared on request ${today()}` : `address shared on request ${today()}: open the deal to read it`);
        out.log(`%c${T} ${c.url}: shared${c.street ? ` → ${c.street}` : ""}`, "color:green");
      } else {
        requestNotes.set(c.id, `address requested ${today()}: the seller has to share it (InvestorLift inbox + email)`);
        out.log(`${T} ${c.url}: requested, waiting for the seller`);
      }
    }
  }

  // ── rows ───────────────────────────────────────────────────────────────────
  const rows = [];
  for (const c of candidates) {
    const d = c.d;
    const phone = phoneOf(c.text);
    const email = emailOf(c.text);
    const notes = [
      `InvestorLift deal ${c.id}${c.published ? `, published ${c.published.toISOString().slice(0, 10)}` : ""}`,
      c.streetFrom && (c.streetFrom === "description" ? "street from the deal description" : `street ${c.streetFrom}`),
      c.sharedStreetDropped && "the description names a street that other deals name too (a cross-sell), so it wasn't used",
      !c.street && c.masked && "street number masked by the seller in the description",
      !c.street && (requestNotes.get(c.id) ?? (requested[c.id] ? `address requested ${requested[c.id]}, not shared yet` : "street address hidden: press \"Get address\" on the deal page")),
      !phone && !email && "contact via InvestorLift (no phone/email shown)",
      c.lat && c.lng && `pin ${Number(c.lat).toFixed(5)},${Number(c.lng).toFixed(5)}`,
      d.condition && `condition: ${String(d.condition).toLowerCase().replace(/_/g, " ")}`,
    ].filter(Boolean).join("; ");
    rows.push({
      Source: "InvestorLift",
      Address: c.street,
      City: c.city,
      State: c.state,
      Zip: c.zip,
      "Seller Name": d.seller?.name ?? "",
      "Seller Phone": phone,
      "Seller Email": email,
      "Property Type": typeOf(c.units),
      Units: String(c.units),
      Beds: c.beds != null ? String(c.beds) : "",
      Baths: c.baths != null ? String(c.baths) : "",
      "Asking Price": String(c.price),
      "Agreed Price": "",
      "Seller ARV": c.arv ? String(c.arv) : "",
      Link: c.url,
      Notes: notes,
    });
    markSeen(c.street ? `${c.street}, ${c.city}, ${c.state} ${c.zip}` : "", c.zip, c.url);
  }

  window.__dealsInvestorLift = rows;
  out.log(`%c${T} Done: ${rows.length} candidate(s), ${rows.filter((r) => r.Address).length} with a street.`, "color:green;font-weight:bold");
  if (Object.keys(rejected).length) out.log(`${T} Skipped:`, rejected);
  if (!rows.length) return;
  out.table(rows.map((r) => ({ Address: r.Address, City: r.City, State: r.State, Zip: r.Zip, Price: r["Asking Price"], Units: r.Units, Beds: r.Beds, Seller: r["Seller Name"], Link: r.Link })));

  const cell = (v) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const csv = [CANDIDATE_COLUMNS.join(","), ...rows.map((r) => CANDIDATE_COLUMNS.map((c) => cell(r[c])).join(","))].join("\n");
  window.__dealsInvestorLiftCsv = csv;
  try {
    if (typeof copy === "function") copy(csv);
    else await navigator.clipboard.writeText(csv);
    out.log(`%c${T} ✓ Copied to the clipboard (CSV). Add street addresses where you have them, then run deals-zillow-checker.js on zillow.com.`, "color:green;font-weight:bold");
  } catch {
    out.log(`${T} Couldn't reach the clipboard. Run copy(window.__dealsInvestorLiftCsv) in this console.`);
  }
})();
