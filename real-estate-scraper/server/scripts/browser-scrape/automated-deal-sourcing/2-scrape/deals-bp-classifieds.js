// scripts/browser-scrape/automated-deal-sourcing/2-scrape/deals-bp-classifieds.js
// ─────────────────────────────────────────────────────────────────────────────
// Off-market deals, Stage 1 source: BiggerPockets Classifieds forum
// (/forums/517-classifieds). Browser version of
// scripts/deals/sources/bp-classifieds.ts.
//
// Usage:
//   1. Open https://www.biggerpockets.com in a normal tab.
//   2. DevTools → Console → paste this whole file → Enter.
//   3. It's finished when the console prints "[deals-bp-classifieds] Done".
//      Rows are copied to the clipboard as CSV in the candidates format (also on
//      window.__dealsBpClassifieds).
//   4. Add the rows to the candidates for deals-zillow-checker.js.
//
// The forum is mostly buyers, lenders and courses, so topic titles are screened
// first (buyer/lender/partner titles dropped; only titles naming a market, a
// price or multi-unit words are opened). The opening post must then name a
// target-market city and state, a price under $300k and a multi-unit property.
// The poster is contacted by BiggerPockets message unless the post gives a
// phone or email.
// ─────────────────────────────────────────────────────────────────────────────
(async () => {
  const out = console;
  const T = "[deals-bp-classifieds]";
  if (!/(^|\.)biggerpockets\.com$/.test(location.hostname)) {
    out.error(`${T} Open https://www.biggerpockets.com and paste the script there (you're on ${location.hostname}).`);
    return;
  }

  const MAX_PRICE = 300_000;
  const MIN_PRICE = 10_000;
  const MIN_BEDS = 3;
  const ONLY_STATES = []; // e.g. ["OH"] for a quick run; empty = every target market

  // deal-rules.ts MARKETS: [state, ZIP prefix regex, ranking group]
  const MARKETS = [
    ["OH", /^4[345]/, 2], ["WI", /^53/, 3],
    ["IN", /^46/, 4], ["KY", /^40/, 4], ["PA", /^15/, 4], ["MI", /^4[89]/, 4], ["IA", /^50/, 4],
  ];
  const marketOf = (state, zip) => MARKETS.find(([s, z]) => s === state && z.test(zip) && (!ONLY_STATES.length || ONLY_STATES.includes(s)));

  const CANDIDATE_COLUMNS = [
    "Source", "Address", "City", "State", "Zip", "Seller Name", "Seller Phone", "Seller Email",
    "Property Type", "Units", "Beds", "Baths", "Asking Price", "Agreed Price", "Seller ARV", "Link", "Notes",
  ];

  // ── helpers (scripts/deals/sources/common.ts) ─────────────────────────────
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const pause = (min, max) => sleep(min + Math.random() * (max - min));
  const num = (s) => { const n = Number(String(s ?? "").replace(/[$,\s]/g, "")); return Number.isFinite(n) && n > 0 ? n : undefined; };
  const htmlText = (s) => new DOMParser().parseFromString(String(s ?? "").replace(/<\/?(?:p|br|div|li|ul|ol|h\d|tr|td)\b[^>]*>/gi, " "), "text/html").body.textContent.replace(/\s+/g, " ").trim();
  const parseDoc = (html) => new DOMParser().parseFromString(html, "text/html");
  const PHONE_RE = /(?:\+?1[\s.-]?)?\(?\b([2-9]\d{2})\)?[\s.-]?(\d{3})[\s.-]?(\d{4})\b/;
  const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i;
  const phoneOf = (text) => { const m = String(text ?? "").match(PHONE_RE); return m ? `(${m[1]}) ${m[2]}-${m[3]}` : ""; };
  const emailOf = (text) => String(text ?? "").match(EMAIL_RE)?.[0] ?? "";

  /** Units the text claims, or 0 when it doesn't say multi-unit. */
  function unitsOf(text) {
    const t = String(text ?? "").toLowerCase();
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

  /** "1186 E 21st Ave, Columbus, OH 43211, USA" → parts. */
  function splitAddress(a) {
    const parts = String(a ?? "").replace(/,\s*USA$/i, "").split(",").map((p) => p.trim());
    const m = (parts.at(-1) ?? "").match(/^([A-Z]{2})\s+(\d{5})/);
    const street = parts.length >= 3 && /^\d/.test(parts[0]) ? parts[0] : "";
    return { street, city: parts.length >= 3 ? parts.at(-2) : parts[0] ?? "", state: m?.[1] ?? "", zip: m?.[2] ?? "" };
  }
  /** A price written like "$185,000", "$185k" or "$1.2M" (first one in the text). */
  function priceIn(text) {
    const m = String(text ?? "").match(/\$\s?(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*([kKmM])?\b/);
    if (!m) return undefined;
    const n = Number(m[1].replace(/,/g, "")) * (m[2] ? (/k/i.test(m[2]) ? 1_000 : 1_000_000) : 1);
    return Number.isFinite(n) && n > 0 ? Math.round(n) : undefined;
  }
  const STREET = String.raw`(?:st|street|ave|avenue|rd|road|dr|drive|blvd|boulevard|ln|lane|ct|court|pl|place|way|pkwy|parkway|cir|circle|ter|terrace|trl|trail|hwy|highway|pike)`;
  const STREET_ADDRESS_RE = new RegExp(String.raw`\b(\d{1,6}(?:-\d{1,6})?\s+(?:[NSEW]\.?\s+)?(?:[A-Za-z0-9'.]+\s+){0,3}?${STREET})\b\.?`, "gi");
  /** Street addresses written in free text ("1620-1622 Smith Rd"); ranges first. */
  function streetAddresses(text) {
    const found = [...String(text ?? "").matchAll(STREET_ADDRESS_RE)].map((m) => m[1].replace(/\s+/g, " ").trim())
      .filter((a) => !/^\d+\s+(?:sq|square|ft|acre|units?|beds?|baths?|bedroom|bathroom|doors?|plex)\b/i.test(a));
    return [...found.filter((a) => /^\d+-\d+/.test(a)), ...found.filter((a) => !/^\d+-\d+/.test(a))];
  }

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

  const rows = [];
  const rejected = {};
  const reject = (why) => { rejected[why] = (rejected[why] ?? 0) + 1; };

  const PAGES = 3;
  const NOT_A_DEAL_RE =
    /\b(seeking|looking for|wanted|want(?:ing)? to buy|buy box|buyers?|lenders?|loans?|dscr|financ\w*|refi|partners?(?:hips?)?|network|connect\w*|exposed|landlord|agents?|coach\w*|course|webinar|podcast|meetup|hiring|cpa|insurance|property manage\w*|question|\?)/i;
  const MARKET_CITIES = ["columbus", "cleveland", "cincinnati", "dayton", "toledo", "akron", "canton", "youngstown", "ohio", "milwaukee", "indianapolis", "louisville", "pittsburgh", "detroit", "kalamazoo", "waterloo"];
  const MARKET_WORD_RE = new RegExp(String.raw`\b(${MARKET_CITIES.join("|")}|OH|WI|IN|KY|PA|MI|IA)\b`, "i");
  const DEAL_WORD_RE = /\$\s?\d|\b(duplex|triplex|fourplex|quadplex|[2-9][- ]?(?:unit|family|plex)|multi[- ]?family|off[- ]market|for sale|wholesale|under contract|assignment)\b/i;
  const CITY_STATE_RE = /\b([A-Z][A-Za-z.]+(?:\s[A-Z][A-Za-z.]+){0,2}),\s*(OH|WI|IN|KY|PA|MI|IA|Ohio|Wisconsin|Indiana|Kentucky|Pennsylvania|Michigan|Iowa)\b(?:\s+(\d{5}))?/;
  const STATE_CODE = { ohio: "OH", wisconsin: "WI", indiana: "IN", kentucky: "KY", pennsylvania: "PA", michigan: "MI", iowa: "IA" };
  // Market cities, for posts that give a city but no ZIP
  const CITY_STATE = { columbus: "OH", cleveland: "OH", cincinnati: "OH", dayton: "OH", toledo: "OH", akron: "OH", canton: "OH", youngstown: "OH",
    milwaukee: "WI", indianapolis: "IN", louisville: "KY", pittsburgh: "PA", detroit: "MI", kalamazoo: "MI", waterloo: "IA" };
  const textOf = (html) => {
    const doc = parseDoc(html);
    doc.querySelectorAll("script, style, nav, header, footer").forEach((e) => e.remove());
    return (doc.querySelector("main") ?? doc.body).textContent.replace(/\s+/g, " ");
  };

  const topics = new Map();
  for (let page = 1; page <= PAGES; page++) {
    let html = "";
    try {
      const res = await fetch(`/forums/517-classifieds${page > 1 ? `?page=${page}` : ""}`, { credentials: "include" });
      if (!res.ok) { out.warn(`${T} page ${page}: HTTP ${res.status}`); break; }
      html = await res.text();
    } catch (err) {
      out.warn(`${T} page ${page}: ${err.message}`);
      break;
    } finally {
      await pause(800, 1600);
    }
    const before = topics.size;
    for (const a of parseDoc(html).querySelectorAll("a[href*='/forums/517/topics/']")) {
      const href = a.getAttribute("href").split(/[?#]/)[0];
      const title = a.textContent.replace(/\s+/g, " ").trim();
      if (title && !topics.has(href)) topics.set(href, title);
    }
    if (topics.size === before) break;
  }
  out.log(`%c${T} ${topics.size} topic(s) on up to ${PAGES} page(s)`, "font-weight:bold");

  for (const [href, title] of topics) {
    if (NOT_A_DEAL_RE.test(title)) { reject("not a deal post (title)"); continue; }
    if (!MARKET_WORD_RE.test(title) && !DEAL_WORD_RE.test(title)) { reject("title names no market or deal"); continue; }
    const link = href.startsWith("http") ? href : `https://www.biggerpockets.com${href}`;
    if (alreadyInSheet("", "", link)) { reject("already in deals tab"); continue; }
    let text = "";
    try {
      const res = await fetch(link, { credentials: "include" });
      if (!res.ok) { reject(`HTTP ${res.status}`); continue; }
      text = textOf(await res.text());
    } catch (err) {
      out.warn(`${T} ${link}: ${err.message}`);
      reject("failed to load");
      continue;
    } finally {
      await pause(800, 1600);
    }
    // The opening post: after the poster's "… posts · N votes" line, up to the reply count
    const start = text.search(/\bposts?\s*·\s*\d+\s*votes?/);
    const end = text.search(/\d+\s*Repl(?:y|ies)\b/);
    const post = text.slice(start >= 0 ? start : 0, end > start ? end : undefined);
    const all = `${title}. ${post}`;
    if (NOT_A_DEAL_RE.test(post.slice(0, 200)) && !/\$\s?\d/.test(all)) { reject("not a deal post"); continue; }

    let city, state, zip;
    const loc = all.match(CITY_STATE_RE);
    if (loc) {
      state = STATE_CODE[loc[2].toLowerCase()] ?? loc[2].toUpperCase();
      city = loc[1].replace(/^(?:in|at|near)\s+/i, "").trim();
      zip = loc[3] ?? all.match(/\b(\d{5})\b/)?.[1] ?? "";
    } else {
      const cz = all.match(new RegExp(String.raw`\b(${MARKET_CITIES.filter((c) => c !== "ohio").join("|")})\s+(\d{5})\b`, "i"));
      if (cz) { city = cz[1][0].toUpperCase() + cz[1].slice(1).toLowerCase(); state = CITY_STATE[cz[1].toLowerCase()]; zip = cz[2]; }
    }
    if (!state) { reject("no city and state"); continue; }
    // No ZIP: a market city (or anywhere in Ohio) still counts
    const inMarket = zip
      ? marketOf(state, zip)
      : (CITY_STATE[String(city).toLowerCase()] === state || state === "OH") && (!ONLY_STATES.length || ONLY_STATES.includes(state));
    if (!inMarket) { reject("outside the target markets"); continue; }

    const units = unitsOf(all);
    if (!units) { reject("not multi-unit"); continue; }
    const price = priceIn(all);
    if (price == null || price >= MAX_PRICE || price < MIN_PRICE) { reject("price out of range"); continue; }

    const poster = text.slice(0, start >= 0 ? start : 0).match(/([A-Z][a-z]+ [A-Z][a-z]+)[^·]*·?\s*$/)?.[1] ?? "";
    const phone = phoneOf(post);
    const email = emailOf(post.replace(/\[email\s*protected\]/gi, ""));
    const street = streetAddresses(post)[0] ?? "";
    rows.push({
      Source: "BiggerPockets Classifieds",
      Address: street, City: city, State: state, Zip: zip,
      "Seller Name": poster, "Seller Phone": phone, "Seller Email": email,
      "Property Type": typeOf(units), Units: String(units),
      Beds: post.match(/\b(\d{1,2})\s*(?:bd|beds?|bedrooms?)\b/i)?.[1] ?? "",
      Baths: post.match(/\b(\d(?:\.\d)?)\s*(?:ba|baths?|bathrooms?)\b/i)?.[1] ?? "",
      "Asking Price": String(price),
      Link: link,
      Notes: [`BiggerPockets Classifieds: "${title.slice(0, 120)}"`, !phone && !email && "contact the poster by BiggerPockets message"].filter(Boolean).join("; "),
    });
    markSeen(street ? `${street}, ${city}, ${state} ${zip}` : "", zip, link);
    out.log(`%c${T}   ✓ ${city}, ${state} — $${price.toLocaleString()}, ${units} units — ${title.slice(0, 60)}`, "color:green");
  }

  window.__dealsBpClassifieds = rows;
  out.log(`%c${T} Done: ${rows.length} candidate(s).`, "color:green;font-weight:bold");
  if (Object.keys(rejected).length) out.log(`${T} Skipped:`, rejected);
  if (!rows.length) return;
  out.table(rows.map((r) => ({ Address: r.Address, City: r.City, State: r.State, Price: r["Asking Price"], Units: r.Units, Beds: r.Beds, Link: r.Link })));

  const cell = (v) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const csv = [CANDIDATE_COLUMNS.join(","), ...rows.map((r) => CANDIDATE_COLUMNS.map((c) => cell(r[c])).join(","))].join("\n");
  window.__dealsBpClassifiedsCsv = csv;
  try {
    if (typeof copy === "function") copy(csv);
    else await navigator.clipboard.writeText(csv);
    out.log(`%c${T} ✓ Copied to the clipboard (CSV). Add it to the candidates for deals-zillow-checker.js (../3-zillow-check/).`, "color:green;font-weight:bold");
  } catch {
    out.log(`${T} Couldn't reach the clipboard. Run copy(window.__dealsBpClassifiedsCsv) in this console.`);
  }
})();
