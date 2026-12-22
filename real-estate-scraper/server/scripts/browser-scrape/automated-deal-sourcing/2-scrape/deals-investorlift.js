// scripts/browser-scrape/automated-deal-sourcing/2-scrape/deals-investorlift.js
// ─────────────────────────────────────────────────────────────────────────────
// Off-market deals, Stage 1 source (task T4.4): finds multi-unit InvestorLift
// marketplace deals under $300k in the target markets and writes candidate
// rows for deals-zillow-checker.js.
//
// Usage:
//   1. Open https://investorlift.com/marketplace/ and log in.
//   2. DevTools → Console → paste this whole file → Enter.
//   3. It's finished when the console prints "[deals-investorlift] Done".
//      Rows print as a table, are copied to the clipboard as CSV in the
//      candidates format, and are kept on window.__dealsInvestorLift.
//
// InvestorLift hides each deal's street address. Rows carry City, State and
// ZIP plus the deal link, and Notes say "street address hidden". Revealing an
// address is an "address request" that InvestorLift sends to the seller as an
// inquiry from your account, capped at 5 a day. So REVEAL_ADDRESSES is 0: set
// it to 1–5 only when you want the script to send that many requests for the
// top-ranked deals. Otherwise press "Get address" on the deals you pick, add
// the street to the CSV, then run the Zillow checker. Rows without a street
// come back from the checker as "manual lookup".
//
// Many wholesalers write the full address at the top of the description;
// the script takes the street from there when it can, so those rows need no
// reveal. Notes also carry the map pin (lat, lng) from the list.
//
// InvestorLift doesn't expose the seller's phone or email to buyers. Seller
// Name is the dispositions manager and the wholesaler company. Phone and email
// are filled only when the wholesaler wrote them in the description; otherwise
// Notes say "contact via InvestorLift". Seller ARV is InvestorLift's arv_estimate.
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
    out.error(`${T} Open https://investorlift.com/marketplace/, log in, and paste the script there (you're on ${location.hostname}).`);
    return;
  }

  const MAX_PRICE = 300_000;
  const MIN_PRICE = 10_000;
  const MIN_BEDS = 3;
  const LOOKBACK_DAYS = 60;
  const MAX_DETAILS = 150; // detail requests per run, best-ranked deals first
  const REVEAL_ADDRESSES = 0; // 0–5. Each one sends the seller an address request. See the header.
  const DELAY_MS = [800, 1600];
  const REQUEST_TIMEOUT_MS = 60_000; // the list response is ~17 MB
  const API = "/marketplace/api/customer/api/properties";
  const INQUIRY = "/marketplace/api/customer/api/inquiry";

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

  // property_type_id from /api/customer/api/dictionaries. 5 = multi-family;
  // the house types are kept only when the title or description says duplex etc.
  const MULTI_FAMILY = 5;
  const HOUSE_TYPES = new Set([1, 2, 3, 8]);
  const STATUS_AVAILABLE = 2;

  const CANDIDATE_COLUMNS = [
    "Source", "Address", "City", "State", "Zip", "Seller Name", "Seller Phone", "Seller Email",
    "Property Type", "Units", "Beds", "Baths", "Asking Price", "Agreed Price", "Seller ARV", "Link", "Notes",
  ];

  // ── helpers ────────────────────────────────────────────────────────────────
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const pause = () => sleep(DELAY_MS[0] + Math.random() * (DELAY_MS[1] - DELAY_MS[0]));
  const num = (s) => { const n = Number(String(s ?? "").replace(/[$,\s]/g, "")); return Number.isFinite(n) && n > 0 ? n : undefined; };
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
    const comps = text.search(/\b(?:comps?|comparables?|comparable sales|recent(?:ly)? sold|sold comps|nearby sales)\b/i);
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

  /** First value under a key matching `re`, searched a few levels deep. */
  function findField(obj, re, depth = 3) {
    if (!obj || typeof obj !== "object" || depth < 0) return undefined;
    for (const [k, v] of Object.entries(obj)) {
      if (re.test(k) && v != null && v !== "" && typeof v !== "object") return v;
    }
    for (const v of Object.values(obj)) {
      const hit = findField(v, re, depth - 1);
      if (hit !== undefined) return hit;
    }
    return undefined;
  }

  class SessionError extends Error {}
  async function request(url, init = {}) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch(url, { credentials: "include", signal: ctrl.signal, ...init });
      if (res.status === 401 || res.status === 403) throw new SessionError("InvestorLift refused the request. Log in at https://investorlift.com/marketplace/ in this tab, then run again.");
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      return res;
    } catch (err) {
      if (err.name === "AbortError") throw new Error(`no answer after ${REQUEST_TIMEOUT_MS / 1000}s for ${url}`);
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }
  const getJson = async (url) => (await request(url)).json();

  // @skiplist-start — generated by `npm run console:skiplists`; don't edit by hand
  // Listings already in "Automated Deal Sourcing" (2026-12-22 17:53 UTC) — skipped
  const SKIP_KEYS = new Set([
    "a:10608 parkview|44104", "a:121 fairfield|49079", "a:13612 gainsboro|44112", "a:1586 glenmont|44118", "a:1924 chestnut|40203", "a:2224 80th|44103", "a:2244 89th|44106", "a:3890 144th|44128",
    "a:423 oak|43605", "a:4360 ingleside|44128", "a:518 9th|15084", "a:6334 tuxedo|48204", "a:642 162nd|44110", "a:846 babbitt|44123", "a:859 wright|45158", "c:10608 parkview|cleveland",
    "c:121 fairfield|paw paw", "c:13612 gainsboro|east cleveland", "c:1586 glenmont|east cleveland", "c:1924 chestnut|louisville", "c:2224 80th|cleveland", "c:2244 89th|cleveland", "c:3890 144th|cleveland", "c:423 oak|toledo",
    "c:4360 ingleside|cleveland", "c:518 9th|tarentum", "c:6334 tuxedo|detroit", "c:642 162nd|cleveland", "c:846 babbitt|euclid", "c:859 wright|newtonville", "d:10608 parkview ave|44104", "d:121 fairfield dr|49079",
    "d:13612 gainsboro ave|44112", "d:1586 glenmont rd|44118", "d:1924 w chestnut st|40203", "d:2224 e 80th st|44103", "d:2244 e 89th st|44106", "d:3890 e 144th st|44128", "d:423 oak st|43605", "d:4360 ingleside rd|44128",
    "d:518 e 9th ave|15084", "d:6334 tuxedo|48204", "d:642 e 162nd st|44110", "d:846 babbitt rd|44123", "d:859 wright st|45158", "d:918|44103", "il:345942", "il:346128",
    "il:349623", "il:349822", "il:351707", "il:353045", "il:354599", "il:354719", "il:354835", "il:355179",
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
    const il = u.match(/investorlift\.com\/marketplace\/(?:deal|p)\/(\d+)/);
    if (il) keys.push(`il:${il[1]}`);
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
  out.log(`%c${T} Downloading the marketplace list (~17 MB, can take a minute)…`, "font-weight:bold");
  let list;
  try {
    list = await getJson(API);
  } catch (err) {
    out.error(`${T} ${err.message}`);
    return;
  }
  const cols = list.columns ?? [];
  const deals = Array.isArray(list.data?.[0])
    ? list.data.map((r) => Object.fromEntries(cols.map((c, i) => [c, r[i]])))
    : list.data ?? [];
  out.log(`${T} ${deals.length.toLocaleString()} deal(s) on the marketplace`);

  const cutoff = new Date(Date.now() - LOOKBACK_DAYS * 86_400_000);
  const rejected = {};
  const reject = (why) => { rejected[why] = (rejected[why] ?? 0) + 1; };
  const candidates = [];
  for (const d of deals) {
    const state = String(d.state_code ?? "").toUpperCase();
    const zip = String(d.zip ?? "").slice(0, 5);
    const city = String(d.city ?? "").trim();
    const group = marketGroup(state, zip, city);
    if (!group) continue; // outside the target markets, not counted
    if (d.status_index !== STATUS_AVAILABLE) { reject("not available"); continue; }
    const multi = d.property_type_id === MULTI_FAMILY;
    const titleUnits = unitsOf(String(d.title ?? ""));
    if (!multi && !(HOUSE_TYPES.has(d.property_type_id) && titleUnits)) { reject("not multi-unit"); continue; }
    const price = num(d.price);
    if (price == null || price > MAX_PRICE || price < MIN_PRICE) { reject("price out of range"); continue; }
    const beds = num(d.bedrooms);
    if (beds != null && beds < MIN_BEDS) { reject("under 3 beds"); continue; }
    const published = d.published_at ? new Date(String(d.published_at).replace(" ", "T")) : null;
    if (published && published < cutoff) { reject(`older than ${LOOKBACK_DAYS} days`); continue; }
    const url = `https://investorlift.com/marketplace/deal/${d.id}`;
    if (alreadyInSheet("", zip, url)) { reject("already in deals tab"); continue; }
    candidates.push({ id: d.id, url, state, zip, city, county: d.county ?? "", group, price, beds, baths: num(d.bathrooms), title: String(d.title ?? ""), titleUnits, published, arv: num(d.arv_estimate), lat: d.latitude, lng: d.longitude });
  }
  // Market priority first, then newest.
  candidates.sort((a, b) => a.group - b.group || (b.published ?? 0) - (a.published ?? 0));
  out.log(`${T} ${candidates.length} multi-unit deal(s) in the target markets under $${MAX_PRICE.toLocaleString()}. Reading details for up to ${MAX_DETAILS}…`);

  // ── details ────────────────────────────────────────────────────────────────
  const rows = [];
  let reveals = 0;
  for (let i = 0; i < candidates.length && i < MAX_DETAILS; i++) {
    const c = candidates[i];
    let d;
    try {
      d = await getJson(`${API}/${c.id}`);
      d = d?.data ?? d;
    } catch (err) {
      out.warn(`${T} detail failed (${c.url}): ${err.message}`);
      if (err instanceof SessionError) break;
      reject("detail failed");
      continue;
    } finally {
      if ((i + 1) % 10 === 0) out.log(`${T} details ${i + 1}/${Math.min(candidates.length, MAX_DETAILS)}, ${rows.length} kept`);
      await pause();
    }
    const description = htmlText(d.description);
    const text = `${d.title ?? c.title} ${description}`;
    if (/\b(auction|foreclosure|bank[- ]owned|reo property|sheriff sale|tax sale)\b/i.test(text)) { reject("auction / bank-owned"); continue; }
    if (/\b(mobile home|manufactured home|condo)\b/i.test(c.title)) { reject("property type"); continue; }
    const units = num(findField(d, /^(units?|number_of_units|units_count|unit_count)$/i)) ?? (unitsOf(text) || c.titleUnits || 2);
    const beds = num(d.bedrooms) ?? c.beds;
    if (beds != null && beds < MIN_BEDS) { reject("under 3 beds"); continue; }
    const full = num(d.bathrooms) ?? c.baths;
    const baths = full != null ? full + (Number(d.half_bathrooms) || 0) / 2 : undefined;

    const manager = d.dispositions_manager?.name ?? "";
    const company = String(d.account?.title ?? "").replace(/\s*\(\d+\)\s*$/, "");
    const sellerName = manager && company ? `${manager} (${company})` : manager || company;
    const arv = num(d.arv_estimate) ?? c.arv;
    // Some wholesalers put their own phone/email in the description.
    const phone = phoneOf(description);
    const email = emailOf(description);

    const own = streetOf(d.description, d.title ?? c.title, c.city);
    let street = own.street;
    const streetFrom = street ? "description" : "";
    if (!street && reveals < Math.min(REVEAL_ADDRESSES, 5)) {
      try {
        const res = await request(INQUIRY, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=UTF-8" },
          body: JSON.stringify({ property_id: String(c.id), type: "address_request" }),
        });
        const txt = (await res.text()).trim().replace(/^"|"$/g, "");
        if (/daily address request limit/i.test(txt)) { out.warn(`${T} Daily address-request limit reached.`); reveals = 5; }
        else if (txt && !txt.startsWith("{")) { street = txt.split(",")[0].trim(); reveals++; }
      } catch (err) {
        out.warn(`${T} address request failed (${c.url}): ${err.message}`);
      }
    }
    if (street && alreadyInSheet(`${street}, ${c.city}, ${c.state} ${c.zip}`, c.zip, c.url)) { reject("already in deals tab"); continue; }

    const notes = [
      `InvestorLift deal ${c.id}${c.published ? `, published ${c.published.toISOString().slice(0, 10)}` : ""}`,
      !street && own.masked && "street number masked by the seller in the description",
      !street && "street address hidden: press \"Get address\" on the deal page (5 a day)",
      streetFrom && "street from the deal description",
      !phone && !email && "contact via InvestorLift (no phone/email shown)",
      c.lat && c.lng && `pin ${Number(c.lat).toFixed(5)},${Number(c.lng).toFixed(5)}`,
      d.condition?.title && `condition: ${d.condition.title}`,
      c.county,
      (d.title ?? c.title).slice(0, 90),
    ].filter(Boolean).join("; ");

    rows.push({
      Source: "InvestorLift",
      Address: street,
      City: c.city,
      State: c.state,
      Zip: c.zip,
      "Seller Name": sellerName,
      "Seller Phone": phone,
      "Seller Email": email,
      "Property Type": typeOf(units),
      Units: String(units),
      Beds: beds != null ? String(beds) : "",
      Baths: baths != null ? String(baths) : "",
      "Asking Price": String(num(d.price) ?? c.price),
      "Agreed Price": "",
      "Seller ARV": arv ? String(arv) : "",
      Link: c.url,
      Notes: notes,
    });
    markSeen(street ? `${street}, ${c.city}, ${c.state} ${c.zip}` : "", c.zip, c.url);
  }

  window.__dealsInvestorLift = rows;
  out.log(`%c${T} Done: ${rows.length} candidate(s).`, "color:green;font-weight:bold");
  if (Object.keys(rejected).length) out.log(`${T} Skipped:`, rejected);
  if (candidates.length > MAX_DETAILS) out.log(`${T} ${candidates.length - MAX_DETAILS} more deal(s) weren't read. Raise MAX_DETAILS to include them.`);
  if (!rows.length) return;
  out.table(rows.map((r) => ({ City: r.City, State: r.State, Zip: r.Zip, Price: r["Asking Price"], ARV: r["Seller ARV"], Units: r.Units, Beds: r.Beds, Seller: r["Seller Name"], Phone: r["Seller Phone"], Link: r.Link })));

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
