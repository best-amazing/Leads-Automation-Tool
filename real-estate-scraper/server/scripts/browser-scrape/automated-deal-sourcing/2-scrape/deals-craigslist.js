// scripts/browser-scrape/automated-deal-sourcing/2-scrape/deals-craigslist.js
// ─────────────────────────────────────────────────────────────────────────────
// Off-market deals, Stage 1 source (task T4.3): finds multi-unit Craigslist
// posts under $300k in every target market and writes candidate rows for
// deals-zillow-checker.js.
//
// Craigslist moved every city to www.craigslist.org (columbus.craigslist.org
// now redirects to www.craigslist.org/area/columbus), so one run on one tab
// covers every market. It reads the same search feed the site uses
// (sapi.craigslist.org), then opens each post for the address, ZIP, beds,
// baths and any phone number or email in the text.
//
// Usage:
//   1. Open https://www.craigslist.org in a normal tab.
//   2. DevTools → Console → paste this whole file → Enter.
//   3. It's finished when the console prints "[deals-craigslist] Done".
//      Rows print as a table, are copied to the clipboard as CSV in the
//      candidates format, and are kept on window.__dealsCraigslist.
//   4. Paste the CSV into INPUT of deals-zillow-checker.js on zillow.com.
//
// Kept: duplex or larger (the post must say so), 3+ beds when the post gives
// beds, asking $10k–$300k, for sale (not "we buy houses", rentals, land,
// mobile homes, auctions or bank-owned). The Zillow checker and the importer
// apply the full deal rules afterwards.
//
// Craigslist hides the poster's phone behind its reply button, which this
// script doesn't press. Rows with no phone or email in the post text are
// marked "contact needed" in Notes. Use the post's reply button to get it.
//
// When a post gives no street number, its map pin is looked up (OpenStreetMap's
// reverse geocoder, about 1 a second) and the nearest house goes in Notes as
// "map pin near …" to verify, never in Address: checked on 12/22/2026 against
// 12 posts with known addresses, Craigslist's accuracy-5 pins were exact or a
// next-door house, accuracy-10 pins the right street but often a different
// house number, and accuracy-22 pins a different street (not looked up).
// ─────────────────────────────────────────────────────────────────────────────
(async () => {
  const out = console;
  const T = "[deals-craigslist]";
  if (location.hostname !== "www.craigslist.org") {
    out.error(`${T} Open https://www.craigslist.org and paste the script there (you're on ${location.hostname}).`);
    return;
  }

  const MAX_PRICE = 300_000;
  const MIN_PRICE = 10_000; // below this it's rent, a deposit or a placeholder
  const MIN_BEDS = 3;
  const LOOKBACK_DAYS = 45;
  const DELAY_MS = [1200, 2500]; // pause between post pages
  const ONLY_AREAS = []; // e.g. ["columbus"] for a quick run; empty = all

  // Craigslist areas in market priority order (deal-rules.ts MARKETS):
  // Columbus → rest of Ohio → Milwaukee → Phase 2.
  const AREAS = [
    ["columbus", "OH"],
    ["cleveland", "OH"], ["cincinnati", "OH"], ["dayton", "OH"], ["toledo", "OH"],
    ["akroncanton", "OH"], ["youngstown", "OH"], ["mansfield", "OH"], ["limaohio", "OH"],
    ["sandusky", "OH"], ["zanesville", "OH"], ["chillicothe", "OH"], ["athensohio", "OH"],
    ["ashtabula", "OH"], ["tuscarawas", "OH"],
    ["milwaukee", "WI"],
    ["indianapolis", "IN"], ["louisville", "KY"], ["pittsburgh", "PA"], ["detroit", "MI"],
    ["kalamazoo", "MI"], ["waterloo", "IA"],
  ];

  // The deal instructions' Craigslist terms, plus the multi-unit words that
  // find most of the actual duplexes.
  const QUERY = [
    "wholesale", '"off market"', '"investor special"', '"cash only"',
    "duplex", "triplex", "fourplex", "quadplex", '"multi family"', '"multi-family"', "multifamily",
    '"2 family"', '"two family"', '"3 family"', '"4 unit"', '"3 unit"', '"2 unit"',
  ].join(" | ");

  const CANDIDATE_COLUMNS = [
    "Source", "Address", "City", "State", "Zip", "Seller Name", "Seller Phone", "Seller Email",
    "Property Type", "Units", "Beds", "Baths", "Asking Price", "Agreed Price", "Seller ARV", "Link", "Notes",
  ];

  // ── helpers ────────────────────────────────────────────────────────────────
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const pause = () => sleep(DELAY_MS[0] + Math.random() * (DELAY_MS[1] - DELAY_MS[0]));
  const num = (s) => { const n = Number(String(s ?? "").replace(/[$,\s]/g, "")); return Number.isFinite(n) && n > 0 ? n : undefined; };
  const clean = (s) => String(s ?? "").replace(/[‐-―]/g, "-").replace(/\s+/g, " ").trim();

  // Checked against the title only: sale posts for rentals quote rents
  // ("rented at $1,325/month") and wholesalers sign off with "we buy houses",
  // so these words in the body don't mean the post isn't a deal.
  const NOT_A_DEAL_TITLE = [
    [/\b(we buy|i buy|buying houses|wanted to buy|want to buy|looking to buy|looking for (?:a )?(?:house|home|property|duplex)|cash for (?:your )?(?:house|home)|sell (?:your|us your) (?:house|home))\b/i, "buyer ad"],
    [/\b(for rent|for lease|rent to own|lease to own|now leasing|available now)\b/i, "rental"],
    [/\b(condo|townhouse|townhome|vacant land|land only|lot only|vacant lot|acres? only)\b/i, "property type"],
  ];
  // Checked against the title and the body.
  const NOT_A_DEAL_ANY = [
    [/\b(rent to own|lease to own)\b/i, "rental"],
    [/\b(mobile home|manufactured home)\b/i, "property type"],
    [/\b(auction|foreclosure|bank[- ]owned|reo property|sheriff sale|tax sale)\b/i, "auction / bank-owned"],
  ];
  function notADeal(title, body = "") {
    for (const [re, why] of NOT_A_DEAL_TITLE) if (re.test(title)) return why;
    for (const [re, why] of NOT_A_DEAL_ANY) if (re.test(`${title} ${body}`)) return why;
    return null;
  }

  /** Units the post claims, or 0 when it doesn't say it's multi-unit. */
  function unitsOf(text) {
    const t = text.toLowerCase();
    const n = Number(t.match(/\b([2-9]|1\d)[- ]?(?:units?|unit building|plex|family|fam)\b/)?.[1] ??
      t.match(/\b(two|three|four|five|six)[- ](?:units?|family|fam)\b/)?.[1]?.replace(/two/, "2").replace(/three/, "3").replace(/four/, "4").replace(/five/, "5").replace(/six/, "6"));
    if (n >= 2) return n;
    if (/\b(fourplex|four-plex|quadplex|quad-plex|quadruplex)\b/.test(t)) return 4;
    if (/\b(triplex|tri-plex)\b/.test(t)) return 3;
    if (/\b(duplex|up\s*\/\s*down|two[- ]flat|2[- ]flat)\b|\bdouble\b(?![- ]?(?:sinks?|vanit|garage|doors?|ovens?|lots?|car|pane|wide|bowl|closets?|hung|beds?|shower|decker))|\bside[- ]by[- ]side\b(?![- ]?(?:fridge|refrigerator|washer|dryer|laundry))/.test(t)) return 2;
    if (/\b(multi[- ]?family|multi[- ]?unit|apartment building)\b/.test(t)) return 2; // at least
    return 0;
  }
  const typeOf = (units) => (units === 2 ? "Duplex" : units === 3 ? "Triplex" : units === 4 ? "Fourplex" : units > 4 ? `Multi-family (${units} units)` : "");

  const STREET = String.raw`(?:st|street|ave|avenue|rd|road|dr|drive|blvd|boulevard|ln|lane|ct|court|pl|place|way|pkwy|parkway|cir|circle|ter|terrace|trl|trail|hwy|highway|pike)`;
  const ADDRESS_RE = new RegExp(
    String.raw`\b(\d{1,6}(?:\s*-\s*\d{1,6})?\s+(?:[NSEW]\.?\s+)?(?:[A-Za-z0-9'.]+\s+){0,3}?${STREET})\b\.?`, "gi");
  /** A street address from the title or body; a range ("1620-1622 Smith Rd") wins. */
  function addressOf(title, body) {
    const found = [...`${title} \n ${body}`.matchAll(ADDRESS_RE)].map((m) => clean(m[1]))
      .filter((a) => !/^\d+\s+(?:sq|square|ft|acre|units?|beds?|baths?|bedroom|bathroom)\b/i.test(a));
    return found.find((a) => /^\d+\s*-\s*\d+/.test(a)) ?? found[0] ?? "";
  }

  const PHONE_RE = /(?:\+?1[\s.-]?)?\(?\b([2-9]\d{2})\)?[\s.-]?(\d{3})[\s.-]?(\d{4})\b/;
  const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i;
  const phoneOf = (text) => { const m = text.match(PHONE_RE); return m ? `(${m[1]}) ${m[2]}-${m[3]}` : ""; };
  /** The house nearest a precise map pin ("418 West 9th Street"), or "" (OpenStreetMap, ≤ 1 request a second). */
  let lastPinLookup = 0;
  async function pinAddress(pin) {
    if (!pin || !(pin.accuracy <= 10)) return "";
    const wait = lastPinLookup + 1100 - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastPinLookup = Date.now();
    try {
      const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&addressdetails=1&lat=${pin.lat}&lon=${pin.lon}`);
      if (!res.ok) return "";
      const a = (await res.json()).address ?? {};
      return a.house_number && a.road ? `${a.house_number} ${a.road}` : "";
    } catch { return ""; }
  }

  const emailOf = (text) => (text.match(EMAIL_RE)?.[0] ?? "").replace(/^.*craigslist\.org$/i, "");
  const arvOf = (text) => {
    const m = text.match(/\bARV\b[^$\d]{0,20}\$?\s*([\d,.]+)\s*(k|K)?/);
    if (!m) return "";
    const n = Number(m[1].replace(/,/g, "")) * (m[2] ? 1000 : 1);
    return n >= 20_000 && n < 5_000_000 ? String(Math.round(n)) : "";
  };

  async function searchArea(area) {
    const url = "https://sapi.craigslist.org/web/v8/postings/search/full?" + new URLSearchParams({
      batch: "0-0-360-0-0", cat: "rea", max_price: String(MAX_PRICE), min_price: String(MIN_PRICE),
      query: QUERY, searchPath: `area/${area}`, lang: "en", cc: "us",
    });
    const res = await fetch(url, { credentials: "include" });
    if (!res.ok) throw new Error(`search HTTP ${res.status}`);
    const data = (await res.json())?.data;
    if (!data?.items) throw new Error("search returned no items list (Craigslist changed its feed?)");
    const { minPostingId = 0, minPostedDate = 0, locations = [] } = data.decode ?? {};
    return data.items.map((it) => {
      const token = it.find((x) => Array.isArray(x) && x[0] === 13)?.[1];
      const slug = it.find((x) => Array.isArray(x) && x[0] === 6)?.[1];
      const title = it.find((x, i) => i > 4 && typeof x === "string" && x.length > 8 && !/^[\w-]{6}$/.test(x)) ?? "";
      const locIdx = Number(String(it[4] ?? "").split(":")[0]);
      return {
        pid: String(minPostingId + Number(it[0] ?? 0)),
        posted: new Date((minPostedDate + Number(it[1] ?? 0)) * 1000),
        price: num(it[3]),
        title: clean(title),
        area: locations[locIdx]?.[1] ?? area,
        url: token && slug ? `https://www.craigslist.org/view/d/${slug}/${token}` : "",
      };
    }).filter((p) => p.url);
  }

  async function readPost(url) {
    const res = await fetch(url);
    if (res.status === 404 || res.status === 410) return null; // deleted / expired
    const html = await res.text();
    if (res.status === 403 || /<title>blocked<\/title>/i.test(html)) throw new Error(`Craigslist blocked the request (HTTP ${res.status}). Wait a few minutes and run again.`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const doc = new DOMParser().parseFromString(html, "text/html");
    if (doc.querySelector(".removed, #has_been_removed")) return null;
    const body = doc.querySelector("#postingbody");
    body?.querySelectorAll(".print-qrcode-container, .printqrcode").forEach((n) => n.remove());
    const attrs = [...doc.querySelectorAll(".attrgroup span, .attrgroup .attr")].map((s) => clean(s.textContent)).join(" | ");
    const ld = (() => { try { return JSON.parse(doc.querySelector("#ld_posting_data")?.textContent ?? "null"); } catch { return null; } })();
    const a = ld?.address ?? {};
    return {
      title: clean(doc.querySelector("#titletextonly")?.textContent),
      body: clean(body?.textContent),
      attrs,
      price: num(doc.querySelector(".postingtitletext .price")?.textContent),
      beds: num(attrs.match(/(\d+)\s*BR\b/i)?.[1] ?? ld?.numberOfBedrooms),
      baths: num(attrs.match(/(\d+(?:\.\d+)?)\s*Ba\b/i)?.[1] ?? ld?.numberOfBathroomsTotal),
      street: clean(a.streetAddress),
      city: clean(a.addressLocality),
      state: clean(a.addressRegion).toUpperCase(),
      zip: String(a.postalCode ?? "").match(/\d{5}/)?.[0] ?? "",
      pin: (() => {
        const m = doc.querySelector("#map");
        const lat = Number(m?.dataset.latitude), lon = Number(m?.dataset.longitude), accuracy = Number(m?.dataset.accuracy);
        return Number.isFinite(lat) && Number.isFinite(lon) && lat && lon ? { lat, lon, accuracy } : null;
      })(),
    };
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

  // ── run ────────────────────────────────────────────────────────────────────
  const areas = AREAS.filter(([a]) => !ONLY_AREAS.length || ONLY_AREAS.includes(a));
  const cutoff = new Date(Date.now() - LOOKBACK_DAYS * 86_400_000);
  const seen = new Set();
  const rows = [];
  const rejected = {};
  const reject = (why) => { rejected[why] = (rejected[why] ?? 0) + 1; };
  out.log(`%c${T} Searching ${areas.length} Craigslist area(s) for multi-unit deals under $${MAX_PRICE.toLocaleString()}…`, "font-weight:bold");

  for (const [area, areaState] of areas) {
    let posts;
    try {
      posts = await searchArea(area);
    } catch (err) {
      out.error(`${T} ${area}: ${err.message}`);
      continue;
    }
    const fresh = posts.filter((p) => !seen.has(p.pid));
    out.log(`${T} ${area}: ${posts.length} result(s), ${fresh.length} not seen yet this run`);

    for (const p of fresh) {
      seen.add(p.pid);
      if (p.posted < cutoff) { reject(`older than ${LOOKBACK_DAYS} days`); continue; }
      if (alreadyInSheet("", "", p.url)) { reject("already in deals tab"); continue; }
      const pre = notADeal(p.title);
      if (pre) { reject(pre); continue; }

      let d;
      try {
        d = await readPost(p.url);
      } catch (err) {
        out.warn(`${T} ${p.url}: ${err.message}`);
        if (/blocked/i.test(err.message)) break;
        reject("post failed to load");
        continue;
      } finally {
        await pause();
      }
      if (!d) { reject("post removed"); continue; }

      const text = `${d.title} ${d.body} ${d.attrs}`;
      const why = notADeal(d.title, `${d.body} ${d.attrs}`);
      if (why) { reject(why); continue; }
      const units = unitsOf(`${d.title} ${d.body} ${d.attrs}`);
      if (!units) { reject("not multi-unit"); continue; }
      const price = d.price ?? p.price;
      if (price != null && (price > MAX_PRICE || price < MIN_PRICE)) { reject("price out of range"); continue; }
      if (d.beds != null && d.beds < MIN_BEDS) { reject("under 3 beds"); continue; }

      // Craigslist's own street field is sometimes just "918" or "Union Avenue".
      const address = /^\d+\S*\s+\S/.test(d.street) ? d.street : addressOf(d.title, d.body) || d.street;
      const state = d.state || areaState;
      if (address && alreadyInSheet(`${address}, ${d.city}, ${state} ${d.zip}`, d.zip, p.url)) { reject("already in deals tab"); continue; }

      const nearPin = /^\d/.test(address) ? "" : await pinAddress(d.pin);
      const phone = phoneOf(d.body);
      const email = emailOf(d.body);
      const notes = [
        `Craigslist ${p.area}, posted ${p.posted.toISOString().slice(0, 10)}`,
        !/^\d/.test(address) && "address needed",
        nearPin && `map pin near ${nearPin} (Craigslist pin accuracy ${d.pin.accuracy}: a nearby house, verify the number)`,
        !phone && !email && "contact needed (use the reply button)",
        /\bshort sale\b/i.test(text) && "short sale",
        /\bwholesal/i.test(text) && "wholesaler post",
        /\b(occupied|tenants?|leased|rented)\b/i.test(text) && "tenant occupied",
        d.title.slice(0, 90),
      ].filter(Boolean).join("; ");

      rows.push({
        Source: "Craigslist",
        Address: address,
        City: d.city || p.area,
        State: state,
        Zip: d.zip,
        "Seller Name": "",
        "Seller Phone": phone,
        "Seller Email": email,
        "Property Type": typeOf(units),
        Units: String(units),
        Beds: d.beds != null ? String(d.beds) : "",
        Baths: d.baths != null ? String(d.baths) : "",
        "Asking Price": price != null ? String(price) : "",
        "Agreed Price": "",
        "Seller ARV": arvOf(d.body),
        Link: p.url,
        Notes: notes,
      });
      markSeen(address, d.zip, p.url);
      out.log(`${T}   ✓ ${address || "(no address)"} ${d.city} ${state}, $${price?.toLocaleString() ?? "?"}, ${units} units`);
    }
  }

  window.__dealsCraigslist = rows;
  out.log(`%c${T} Done: ${rows.length} candidate(s).`, "color:green;font-weight:bold");
  if (Object.keys(rejected).length) out.log(`${T} Skipped:`, rejected);
  if (!rows.length) return;
  out.table(rows.map((r) => ({ Address: r.Address, City: r.City, State: r.State, Price: r["Asking Price"], Units: r.Units, Beds: r.Beds, Phone: r["Seller Phone"], Link: r.Link })));

  const cell = (v) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const csv = [CANDIDATE_COLUMNS.join(","), ...rows.map((r) => CANDIDATE_COLUMNS.map((c) => cell(r[c])).join(","))].join("\n");
  window.__dealsCraigslistCsv = csv;
  try {
    if (typeof copy === "function") copy(csv);
    else await navigator.clipboard.writeText(csv);
    out.log(`%c${T} ✓ Copied to the clipboard (CSV). Paste it into INPUT of deals-zillow-checker.js on zillow.com.`, "color:green;font-weight:bold");
  } catch {
    out.log(`${T} Couldn't reach the clipboard. Run copy(window.__dealsCraigslistCsv) in this console.`);
  }
})();
