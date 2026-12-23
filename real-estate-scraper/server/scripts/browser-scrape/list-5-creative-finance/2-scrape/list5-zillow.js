// scripts/browser-scrape/list-5-creative-finance/2-scrape/list5-zillow.js
// ─────────────────────────────────────────────────────────────────────────────
// Browser-console script: finds List #5 (Creative Finance Deals) candidates on
// Zillow. Browser version of the server's zillow-creative source: Zillow's
// keyword search ("owner financing", "land contract" …) per state, 4+ beds,
// 2+ baths, no condos/townhomes/land/manufactured, newest first; then each
// home's page for its description, home type and agent contact.
//
// Usage:
//   0. (Recommended) `npm run console:skiplists` first, so homes already on
//      List #5 are skipped.
//   1. Open https://www.zillow.com in a normal browser tab.
//   2. DevTools → Console → paste this whole file → Enter.
//   3. It's finished when the console prints "[list5-zillow] Done". Rows
//      print as a table and are copied to the clipboard as tab-separated
//      text (also on window.__list5Zillow).
//   4. Paste the clipboard into a file (e.g. list5-zillow.tsv) and import it:
//      npm run list5:import -- "<file>"   (see ../3-import/README.md)
//
// This only gathers candidates whose description carries a creative financing
// keyword. The import applies List #5's full rules (keyword not negated,
// single family or duplex, 4+ beds, 2+ baths, high school 3+ via Redfin) —
// the same code the server uses — before anything is written.
// ─────────────────────────────────────────────────────────────────────────────

(async () => {
  const PAGES = 2; // search pages per state + phrase (newest first)
  const MAX_CANDIDATES = 150; // detail pages to open in one run
  const LOOKBACK_DAYS = 90; // skip homes listed longer ago than this
  const ONLY_STATES = []; // e.g. ["OH"] (empty = all)
  const DELAY_MS = [4000, 8000]; // random pause between requests

  // Target states and their allowed ZIP prefixes (null = any ZIP), from
  // TARGET_STATES / STATE_ZIP_PREFIXES in src/scrapers/property-purchase-research
  const STATES = [
    ["OH", null], ["IN", ["46"]], ["WI", ["53"]], ["IA", ["50", "52"]],
    ["IL", ["60"]], ["KY", ["402", "405", "421"]], ["MI", ["482", "490"]], ["PA", ["15"]],
    ["MO", ["63", "64"]], ["NE", ["68"]], ["KS", ["66"]], ["TN", ["372"]],
    ["GA", ["303"]],
  ];
  // ZILLOW_CREATIVE_KEYWORDS (sources/zillow-creative.scraper.ts)
  const PHRASES = [
    "owner financing", "seller financing", "owner will carry", "land contract", "contract for deed",
    "rent to own", "lease option", "lease purchase", "assumable", "creative financing",
  ];
  // CREATIVE_KEYWORDS (core/creative-financing.ts), for a first check only;
  // the import re-checks with the full rules (negations, down payment …)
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
  const keywordOf = (text) => KEYWORDS.find(([, re]) => re.test(text))?.[0];
  const EXCLUDED_TYPES = /^(condo|townhouse|townhome|manufactured|mobile|lot|land|apartment|timeshare|co-?op)/i;

  const TAG = "[list5-zillow]";
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let requests = 0;
  const pause = async () => {
    requests++;
    const base = DELAY_MS[0] + Math.random() * (DELAY_MS[1] - DELAY_MS[0]);
    const cooldown = requests % 15 === 0 ? 20_000 + Math.random() * 20_000 : 0;
    if (cooldown) console.warn(`${TAG} Cooling down ${Math.round(cooldown / 1000)}s after ${requests} requests…`);
    await sleep(base + cooldown);
  };

  class CaptchaError extends Error {}

  async function getHtml(url, attempt = 1) {
    let res;
    try {
      res = await fetch(url, { credentials: "include", headers: { Accept: "text/html,application/xhtml+xml,*/*;q=0.8" } });
    } catch (err) {
      if (attempt < 3) { await sleep(5_000 * attempt); return getHtml(url, attempt + 1); }
      throw err;
    }
    const html = await res.text();
    const blocked = !html.includes("__NEXT_DATA__") && !html.includes("gdpClientCache") &&
      (res.status === 403 || /captcha|press & hold|access to this page has been denied/i.test(html));
    if (blocked) {
      if (attempt < 3) {
        console.warn(`${TAG} Anti-bot page. Solve it in any Zillow tab and leave this running — retrying in 45s…`);
        await sleep(45_000);
        return getHtml(url, attempt + 1);
      }
      throw new CaptchaError("Zillow is still showing its anti-bot page — solve it in the tab and run again.");
    }
    if ((res.status === 429 || res.status === 503) && attempt < 3) {
      await sleep(30_000 * attempt);
      return getHtml(url, attempt + 1);
    }
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    return html;
  }

  const parseDoc = (html) => new DOMParser().parseFromString(html, "text/html");
  const nextData = (doc) => {
    try { return JSON.parse(doc.getElementById("__NEXT_DATA__")?.textContent ?? "null"); } catch { return null; }
  };

  function searchUrl(state, phrase, page) {
    const query = {
      filterState: {
        beds: { min: 4 }, baths: { min: 2 }, att: { value: phrase },
        land: { value: false }, con: { value: false }, tow: { value: false },
        manu: { value: false }, apa: { value: false }, sort: { value: "days" },
      },
    };
    if (page > 1) query.pagination = { currentPage: page };
    return `https://www.zillow.com/${state.toLowerCase()}/?searchQueryState=${encodeURIComponent(JSON.stringify(query))}`;
  }

  /** First string value of `key` in the page, plain or JSON-in-a-string. */
  function stringField(html, key) {
    for (const [open, doubleEncoded] of [[`"${key}":"`, false], [`\\"${key}\\":\\"`, true]]) {
      const at = html.indexOf(open);
      if (at < 0) continue;
      let s = "";
      for (let i = at + open.length; i < html.length && s.length < 2_000_000; i++) {
        if (doubleEncoded && html[i] === "\\") i++;
        s += html[i];
        if (html[i] === '"' && s.slice(0, -1).match(/\\*$/)[0].length % 2 === 0) {
          try { return JSON.parse(`"${s.slice(0, -1)}"`); } catch { return s.slice(0, -1); }
        }
      }
    }
    return undefined;
  }

  /** The fullest `property` record in Zillow's page cache. */
  function propertyOf(doc, html) {
    const props = nextData(doc)?.props?.pageProps;
    for (const raw of [props?.gdpClientCache, props?.componentProps?.gdpClientCache, stringField(html, "gdpClientCache")]) {
      try {
        const cache = typeof raw === "string" ? JSON.parse(raw) : raw;
        const all = Object.values(cache ?? {}).map((v) => v?.property).filter(Boolean);
        if (!all.length) continue;
        all.sort((a, b) => Object.keys(b).length - Object.keys(a).length);
        return { p: { ...all[1], ...all[0] }, description: props?.componentProps?.description };
      } catch {}
    }
    return null;
  }

  async function fetchDetail(url) {
    const html = await getHtml(url);
    const doc = parseDoc(html);
    const found = propertyOf(doc, html);
    if (!found) {
      const description = doc.querySelector('[data-testid="description"]')?.textContent?.trim() ?? "";
      return description ? { description } : null;
    }
    const { p } = found;
    const rated = (p.schools ?? []).filter((s) => Number(s?.rating) > 0);
    const high = rated.filter((s) => /high/i.test(s.level ?? "") || /12$/.test(s.grades ?? ""));
    const best = Math.max(...high.map((s) => Number(s.rating)));
    const a = p.attributionInfo ?? {};
    return {
      description: found.description ?? p.description ?? "",
      homeType: p.homeType,
      yearBuilt: p.yearBuilt || p.resoFacts?.yearBuilt,
      units: p.resoFacts?.numberOfUnitsTotal,
      schoolRating: Number.isFinite(best) ? `${best}/10` : "",
      agentName: a.agentName ?? "",
      agentPhone: a.agentPhoneNumber ?? "",
      agentEmail: a.agentEmail ?? "",
      city: p.city,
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

  const runStates = ONLY_STATES.length ? STATES.filter(([s]) => ONLY_STATES.includes(s)) : STATES;
  const rejected = {};
  const reject = (why) => { rejected[why] = (rejected[why] ?? 0) + 1; };
  const byZpid = new Map();

  // 1. Searches: every state × phrase, newest first
  console.log(`%c${TAG} Searching ${runStates.length} state(s) × ${PHRASES.length} phrase(s), ${PAGES} page(s) each…`, "font-weight:bold");
  search: for (const [state, zipPrefixes] of runStates) {
    for (const phrase of PHRASES) {
      for (let page = 1; page <= PAGES; page++) {
        let json;
        try {
          json = nextData(parseDoc(await getHtml(searchUrl(state, phrase, page))));
        } catch (err) {
          console.error(`${TAG} ${err.message}`);
          if (err instanceof CaptchaError) break search;
          break;
        } finally {
          await pause();
        }
        const cat1 = json?.props?.pageProps?.searchPageState?.cat1;
        const results = cat1?.searchResults?.listResults ?? [];
        const totalPages = cat1?.searchList?.totalPages ?? 1;
        console.log(`${TAG} ${state} "${phrase}" p${page}/${totalPages}: ${results.length} home(s)`);
        for (const r of results) {
          const info = r.hdpData?.homeInfo ?? {};
          const zpid = String(r.zpid ?? info.zpid ?? r.detailUrl);
          if (byZpid.has(zpid)) continue;
          const zip = String(r.addressZipcode ?? info.zipcode ?? "");
          if ((r.addressState ?? info.state ?? state) !== state) { reject("outside state"); continue; }
          if (zipPrefixes && !zipPrefixes.some((p) => zip.startsWith(p))) { reject("ZIP outside the market"); continue; }
          if (alreadyInSheet(r.address, zip, r.detailUrl)) { reject("already on List #5"); continue; }
          if (EXCLUDED_TYPES.test(info.homeType ?? "")) { reject("property type"); continue; }
          if (typeof info.daysOnZillow === "number" && info.daysOnZillow > LOOKBACK_DAYS) { reject(`older than ${LOOKBACK_DAYS} days`); continue; }
          byZpid.set(zpid, {
            zpid, state, zip, phrase,
            address: r.address,
            price: info.price ?? r.unformattedPrice,
            beds: info.bedrooms ?? r.beds,
            baths: info.bathrooms ?? r.baths,
            sqft: info.livingArea ?? r.area,
            homeType: info.homeType,
            daysOnZillow: info.daysOnZillow,
            url: r.detailUrl?.startsWith("http") ? r.detailUrl : `https://www.zillow.com${r.detailUrl}`,
          });
        }
        if (page >= totalPages || !results.length) break;
      }
    }
  }

  // 2. Detail pages, newest first
  const candidates = [...byZpid.values()].sort((a, b) => (a.daysOnZillow ?? 999) - (b.daysOnZillow ?? 999)).slice(0, MAX_CANDIDATES);
  console.log(`%c${TAG} ${byZpid.size} home(s) found; reading ${candidates.length} detail page(s)…`, "font-weight:bold");
  const found = [];
  for (const [i, l] of candidates.entries()) {
    let d;
    try {
      d = await fetchDetail(l.url);
    } catch (err) {
      console.warn(`${TAG} detail failed (${l.address}): ${err.message}`);
      if (err instanceof CaptchaError) break;
      reject("detail unavailable");
      continue;
    } finally {
      await pause();
    }
    if (!d?.description) { reject("no description"); continue; }
    Object.assign(l, Object.fromEntries(Object.entries(d).filter(([, v]) => v != null && v !== "")));
    if (EXCLUDED_TYPES.test(l.homeType ?? "")) { reject("property type"); continue; }
    const kw = keywordOf(`${l.address} ${l.description}`);
    if (!kw) { reject("no creative keyword in the description"); continue; }
    l.keyword = kw;
    found.push(l);
    markSeen(l.address, l.zip, l.url);
    console.log(`%c${TAG} ✓ ${i + 1}/${candidates.length} "${kw}" — ${l.address} — $${Number(l.price).toLocaleString()}`, "color:green");
  }

  // 3. Output: the columns ../3-import/import-list5.ts reads
  const rows = found.map((l) => ({
    Source: "Zillow",
    Address: l.address,
    City: l.city ?? "",
    State: l.state,
    Zip: l.zip,
    Price: l.price ?? "",
    Beds: l.beds ?? "",
    Baths: l.baths ?? "",
    SqFt: l.sqft ?? "",
    "Year Built": l.yearBuilt ?? "",
    "Home Type": l.homeType ?? "",
    Units: l.units ?? "",
    "School Rating": l.schoolRating ?? "",
    "Matched Keyword": l.keyword,
    Seller: l.agentName ?? "",
    "Seller Phone": l.agentPhone ?? "",
    "Seller Email": l.agentEmail ?? "",
    "Market Status": "On-Market (MLS/Portal)",
    Description: l.description,
    Link: l.url,
  }));
  window.__list5Zillow = rows;
  console.log(`%c${TAG} Done: ${rows.length} candidate(s) from ${requests} request(s)`, "font-weight:bold");
  console.log(`${TAG} Rejected by reason:`, rejected);
  console.table(rows.map(({ Description, ...r }) => r));
  if (rows.length) {
    const headers = Object.keys(rows[0]);
    const tsv = [headers.join("\t"), ...rows.map((r) => headers.map((h) => String(r[h] ?? "").replace(/[\t\r\n]+/g, " ")).join("\t"))].join("\n");
    try {
      if (typeof copy === "function") copy(tsv);
      else await navigator.clipboard.writeText(tsv);
      console.log(`%c${TAG} ✓ Copied to the clipboard (tab-separated). Save it to a file and run: npm run list5:import -- "<file>"`, "color:green;font-weight:bold");
    } catch {}
  }
})();
