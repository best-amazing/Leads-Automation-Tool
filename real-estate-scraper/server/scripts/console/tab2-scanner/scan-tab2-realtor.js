// scan-tab2-realtor.js — paste on https://www.realtor.com
// Checks 34 listings from Tab 2 for ADU keyword matches and Tool 1 criteria.
//
// HOW TO USE:
//   1. Open https://www.realtor.com in Chrome.
//   2. F12 -> Console -> paste this script -> Enter.
//   3. It scans descriptions, finds ADU keyword matches, and isolates sentences.
//   4. When done, qualifying listings are automatically copied to clipboard and saved!
//   5. Type dl() to download qualified-listings-realtor.json!

(async () => {
  if (!location.hostname.includes("realtor")) {
    console.error("Open https://www.realtor.com first!");
    return;
  }

  const DELAY_MS = 2500;
  const RETRY_WAITS = [10000, 25000, 60000];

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
    "living quarters", "quarter", "separate living", "separate entrance",
    "second kitchen", "2nd kitchen", "kitchenette", "casita", "granny flat", "tiny home",
    "detached suite", "rental income", "income potential",
    "3 home", "3 structures", "3 house", "3 dwelling",
    "4 home", "4 structures", "4 house", "4 dwelling"
  ];

  const KEYWORD_OVERRIDES = {
    quarter: /(?<!\b(?:three|two|\d)[\s-]?)\bquarters\b(?!\s+(?:of\s+an?|acres?|miles?)\b)|\b(?:guest|living|separate|private|caretaker'?s?|servants?'?|staff|maid'?s?|nanny|in-?law|mother-in-law)\s+quarter\b/i,
  };

  const KEYWORD_PATTERNS = ADU_KEYWORDS.map((kw) => ({
    kw,
    re: KEYWORD_OVERRIDES[kw] ?? new RegExp(`\\b${kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i"),
  }));

  function findKeyword(text) {
    if (!text) return null;
    return KEYWORD_PATTERNS.find(({ re }) => re.test(text))?.kw;
  }

  function cleanText(t) {
    if (!t) return "";
    return String(t)
      .replace(/<[^>]+>/g, " ")
      .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, " ")
      .replace(/&mdash;/g, "—").replace(/&rsquo;/g, "'").replace(/&ldquo;/g, '"').replace(/&rdquo;/g, '"')
      .replace(/\\u[0-9a-fA-F]{4}/g, " ").replace(/\\n|\\r|\\t/g, " ")
      .replace(/\r?\n+/g, " ").replace(/\s+/g, " ").trim();
  }

  function sentence(desc, targetKw) {
    if (!desc || !targetKw) return "";
    const c = cleanText(desc);
    if (!c) return "";
    const lo = c.toLowerCase();
    const idx = lo.indexOf(targetKw.toLowerCase());
    if (idx < 0) return c.slice(0, 160).trim();

    let s = 0;
    for (let i = idx - 1; i >= 0; i--) {
      const ch = c[i];
      if (".!?;".includes(ch)) {
        if (ch === "." && /\d/.test(c[i - 1] ?? "") && /\d/.test(c[i + 1] ?? "")) continue;
        if (/\s/.test(c[i + 1] ?? "")) {
          s = i + 1;
          while (s < idx && /\s/.test(c[s])) s++;
          break;
        }
      }
    }
    let e = c.length;
    for (let i = idx + targetKw.length; i < c.length; i++) {
      const ch = c[i];
      if (".!?;".includes(ch)) {
        if (ch === "." && /\d/.test(c[i - 1] ?? "") && /\d/.test(c[i + 1] ?? "")) continue;
        e = i + 1;
        break;
      }
    }
    let r = c.slice(s, e).trim();
    if (r.length > 220) {
      const rlo = r.toLowerCase(), ri = rlo.indexOf(targetKw.toLowerCase());
      let rs = Math.max(0, ri - 60), re = Math.min(r.length, ri + targetKw.length + 80);
      while (rs > 0 && !/\s/.test(r[rs])) rs--;
      while (re < r.length && !/\s/.test(r[re])) re++;
      r = (rs > 0 ? "... " : "") + r.slice(rs, re).trim() + (re < r.length ? " ..." : "");
    }
    return r;
  }

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const ITEMS = [
  {
    "tab2Row": 547,
    "dateFound": "11/12/2026",
    "owner": "Eddy Ephraim",
    "source": "realtor",
    "status": "Active",
    "dom": "1",
    "address": "630 E Franklin St, Kenton, OH 43326",
    "zip": "43326",
    "price": "$149,000",
    "beds": "4",
    "baths": "2.5",
    "sqft": "1970",
    "lot": "",
    "ownerName": "",
    "phone": "",
    "email": "",
    "units": "",
    "totalBedrooms": "4",
    "yearBuilt": "Unknown",
    "schoolRating": "6/10",
    "deedDate": "",
    "link": "https://www.realtor.com/realestateandhomes-detail/630-E-Franklin-St_Kenton_OH_43326_M47790-67752",
    "type": "Single Family"
  },
  {
    "tab2Row": 548,
    "dateFound": "11/12/2026",
    "owner": "Eddy Ephraim",
    "source": "realtor",
    "status": "Active",
    "dom": "2",
    "address": "1357 230th St, State Center, IA 50247",
    "zip": "50247",
    "price": "$177,000",
    "beds": "4",
    "baths": "2",
    "sqft": "1511",
    "lot": "1.78",
    "ownerName": "",
    "phone": "",
    "email": "",
    "units": "",
    "totalBedrooms": "4",
    "yearBuilt": "1977",
    "schoolRating": "9/10",
    "deedDate": "",
    "link": "https://www.realtor.com/realestateandhomes-detail/1357-230th-St_State-Center_IA_50247_M71978-86500",
    "type": "Single Family"
  },
  {
    "tab2Row": 549,
    "dateFound": "11/12/2026",
    "owner": "Eddy Ephraim",
    "source": "realtor",
    "status": "Active",
    "dom": "34",
    "address": "816 N Burtschi, Vandalia, IL 62471",
    "zip": "62471",
    "price": "$89,000",
    "beds": "4",
    "baths": "3.5",
    "sqft": "4450",
    "lot": "0.68",
    "ownerName": "",
    "phone": "",
    "email": "",
    "units": "",
    "totalBedrooms": "4",
    "yearBuilt": "1979",
    "schoolRating": "4/10",
    "deedDate": "",
    "link": "https://www.realtor.com/realestateandhomes-detail/816-N-Burtschi_Vandalia_IL_62471_M78163-89959",
    "type": "Single Family"
  },
  {
    "tab2Row": 550,
    "dateFound": "11/12/2026",
    "owner": "Eddy Ephraim",
    "source": "realtor",
    "status": "Active",
    "dom": "47",
    "address": "304 S Adams St, Golconda, IL 62938",
    "zip": "62938",
    "price": "$89,900",
    "beds": "4",
    "baths": "2",
    "sqft": "2000",
    "lot": "",
    "ownerName": "",
    "phone": "",
    "email": "",
    "units": "",
    "totalBedrooms": "4",
    "yearBuilt": "1960",
    "schoolRating": "6/10",
    "deedDate": "",
    "link": "https://www.realtor.com/realestateandhomes-detail/304-S-Adams-St_Golconda_IL_62938_M95852-79953",
    "type": "Single Family"
  },
  {
    "tab2Row": 551,
    "dateFound": "11/12/2026",
    "owner": "Eddy Ephraim",
    "source": "realtor",
    "status": "Active",
    "dom": "60",
    "address": "145 W Chrisman Dr, Meredosia, IL 62665",
    "zip": "62665",
    "price": "$99,900",
    "beds": "5",
    "baths": "2",
    "sqft": "1700",
    "lot": "",
    "ownerName": "",
    "phone": "",
    "email": "",
    "units": "",
    "totalBedrooms": "5",
    "yearBuilt": "1965",
    "schoolRating": "5/10",
    "deedDate": "",
    "link": "https://www.realtor.com/realestateandhomes-detail/145-W-Chrisman-Dr_Meredosia_IL_62665_M87411-60249",
    "type": "Single Family"
  },
  {
    "tab2Row": 552,
    "dateFound": "11/12/2026",
    "owner": "Eddy Ephraim",
    "source": "realtor",
    "status": "Active",
    "dom": "217",
    "address": "2308 Logan St, Mount Vernon, IL 62864",
    "zip": "62864",
    "price": "$94,000",
    "beds": "4",
    "baths": "2",
    "sqft": "2013",
    "lot": "",
    "ownerName": "",
    "phone": "",
    "email": "",
    "units": "",
    "totalBedrooms": "4",
    "yearBuilt": "1955",
    "schoolRating": "4/10",
    "deedDate": "",
    "link": "https://www.realtor.com/realestateandhomes-detail/2308-Logan-St_Mount-Vernon_IL_62864_M82884-53948",
    "type": "Single Family"
  },
  {
    "tab2Row": 553,
    "dateFound": "11/12/2026",
    "owner": "Eddy Ephraim",
    "source": "realtor",
    "status": "Active",
    "dom": "253",
    "address": "269 Pittsfield St, Milton, IL 62352",
    "zip": "62352",
    "price": "$65,000",
    "beds": "6",
    "baths": "2",
    "sqft": "",
    "lot": "",
    "ownerName": "",
    "phone": "",
    "email": "",
    "units": "",
    "totalBedrooms": "6",
    "yearBuilt": "Unknown",
    "schoolRating": "8/10",
    "deedDate": "",
    "link": "https://www.realtor.com/realestateandhomes-detail/269-Pittsfield-St_Milton_IL_62352_M91536-21444",
    "type": "Single Family"
  },
  {
    "tab2Row": 554,
    "dateFound": "11/12/2026",
    "owner": "Eddy Ephraim",
    "source": "realtor",
    "status": "Active",
    "dom": "296",
    "address": "1024 N Hickory St, Du Quoin, IL 62832",
    "zip": "62832",
    "price": "$99,000",
    "beds": "4",
    "baths": "2",
    "sqft": "",
    "lot": "",
    "ownerName": "",
    "phone": "",
    "email": "",
    "units": "",
    "totalBedrooms": "4",
    "yearBuilt": "Unknown",
    "schoolRating": "6/10",
    "deedDate": "",
    "link": "https://www.realtor.com/realestateandhomes-detail/1024-N-Hickory-St_Du-Quoin_IL_62832_M98104-32200",
    "type": "Multi Family"
  },
  {
    "tab2Row": 555,
    "dateFound": "11/12/2026",
    "owner": "Eddy Ephraim",
    "source": "realtor",
    "status": "Active",
    "dom": "",
    "address": "321 W Walnut St, Carbondale, IL 62901",
    "zip": "62901",
    "price": "$69,900",
    "beds": "7",
    "baths": "2",
    "sqft": "",
    "lot": "",
    "ownerName": "",
    "phone": "",
    "email": "",
    "units": "",
    "totalBedrooms": "7",
    "yearBuilt": "Unknown",
    "schoolRating": "5/10",
    "deedDate": "",
    "link": "https://www.realtor.com/realestateandhomes-detail/321-W-Walnut-St_Carbondale_IL_62901_M72126-47084",
    "type": "Multi Family"
  },
  {
    "tab2Row": 556,
    "dateFound": "11/12/2026",
    "owner": "Eddy Ephraim",
    "source": "realtor",
    "status": "Active",
    "dom": "",
    "address": "1304 Monroe Ave, Johnston City, IL 62951",
    "zip": "62951",
    "price": "$89,900",
    "beds": "4",
    "baths": "2",
    "sqft": "",
    "lot": "0.5",
    "ownerName": "",
    "phone": "",
    "email": "",
    "units": "",
    "totalBedrooms": "4",
    "yearBuilt": "1959",
    "schoolRating": "9/10",
    "deedDate": "",
    "link": "https://www.realtor.com/realestateandhomes-detail/1304-Monroe-Ave_Johnston-City_IL_62951_M78619-03750",
    "type": "Multi Family"
  },
  {
    "tab2Row": 557,
    "dateFound": "11/12/2026",
    "owner": "Eddy Ephraim",
    "source": "realtor",
    "status": "Active",
    "dom": "57",
    "address": "410 S Washington St, Westfield, IL 62474",
    "zip": "62474",
    "price": "$149,000",
    "beds": "4",
    "baths": "2",
    "sqft": "",
    "lot": "",
    "ownerName": "",
    "phone": "",
    "email": "",
    "units": "",
    "totalBedrooms": "4",
    "yearBuilt": "Unknown",
    "schoolRating": "6/10",
    "deedDate": "",
    "link": "https://www.realtor.com/realestateandhomes-detail/410-S-Washington-St_Westfield_IL_62474_M88591-87970",
    "type": "Single Family"
  },
  {
    "tab2Row": 558,
    "dateFound": "11/12/2026",
    "owner": "Eddy Ephraim",
    "source": "realtor",
    "status": "Active",
    "dom": "77",
    "address": "425 E North St, Pittsfield, IL 62363",
    "zip": "62363",
    "price": "$144,900",
    "beds": "4",
    "baths": "2",
    "sqft": "2028",
    "lot": "0.54",
    "ownerName": "",
    "phone": "",
    "email": "",
    "units": "",
    "totalBedrooms": "4",
    "yearBuilt": "2000",
    "schoolRating": "8/10",
    "deedDate": "",
    "link": "https://www.realtor.com/realestateandhomes-detail/425-E-North-St_Pittsfield_IL_62363_M77404-78011",
    "type": "Single Family"
  },
  {
    "tab2Row": 559,
    "dateFound": "11/12/2026",
    "owner": "Eddy Ephraim",
    "source": "realtor",
    "status": "Active",
    "dom": "112",
    "address": "209 S Central Ave, Casey, IL 62420",
    "zip": "62420",
    "price": "$139,999",
    "beds": "15",
    "baths": "15",
    "sqft": "",
    "lot": "",
    "ownerName": "",
    "phone": "",
    "email": "",
    "units": "",
    "totalBedrooms": "15",
    "yearBuilt": "1970",
    "schoolRating": "6/10",
    "deedDate": "",
    "link": "https://www.realtor.com/realestateandhomes-detail/209-S-Central-Ave_Casey_IL_62420_M97621-45977",
    "type": "Multi Family"
  },
  {
    "tab2Row": 560,
    "dateFound": "11/12/2026",
    "owner": "Eddy Ephraim",
    "source": "realtor",
    "status": "Active",
    "dom": "114",
    "address": "812 N West St, Olney, IL 62450",
    "zip": "62450",
    "price": "$149,000",
    "beds": "4",
    "baths": "2.5",
    "sqft": "2100",
    "lot": "0.71",
    "ownerName": "",
    "phone": "",
    "email": "",
    "units": "",
    "totalBedrooms": "4",
    "yearBuilt": "1960",
    "schoolRating": "8/10",
    "deedDate": "",
    "link": "https://www.realtor.com/realestateandhomes-detail/812-N-West-St_Olney_IL_62450_M81734-50881",
    "type": "Single Family"
  },
  {
    "tab2Row": 561,
    "dateFound": "11/12/2026",
    "owner": "Eddy Ephraim",
    "source": "realtor",
    "status": "Active",
    "dom": "7",
    "address": "736 N Broad St, Carlinville, IL 62626",
    "zip": "62626",
    "price": "$159,900",
    "beds": "6",
    "baths": "2",
    "sqft": "2581",
    "lot": "",
    "ownerName": "",
    "phone": "",
    "email": "",
    "units": "",
    "totalBedrooms": "6",
    "yearBuilt": "Unknown",
    "schoolRating": "3/10",
    "deedDate": "",
    "link": "https://www.realtor.com/realestateandhomes-detail/736-N-Broad-St_Carlinville_IL_62626_M88606-20218",
    "type": "Single Family"
  },
  {
    "tab2Row": 562,
    "dateFound": "11/12/2026",
    "owner": "Eddy Ephraim",
    "source": "realtor",
    "status": "Active",
    "dom": "16",
    "address": "6398 Berry St, Curran, IL 62670",
    "zip": "62670",
    "price": "$199,900",
    "beds": "5",
    "baths": "2.5",
    "sqft": "2386",
    "lot": "",
    "ownerName": "",
    "phone": "",
    "email": "",
    "units": "",
    "totalBedrooms": "5",
    "yearBuilt": "1980",
    "schoolRating": "6/10",
    "deedDate": "",
    "link": "https://www.realtor.com/realestateandhomes-detail/6398-Berry-St_Curran_IL_62670_M72406-58448",
    "type": "Single Family"
  },
  {
    "tab2Row": 563,
    "dateFound": "11/12/2026",
    "owner": "Eddy Ephraim",
    "source": "realtor",
    "status": "Active",
    "dom": "16",
    "address": "2100 Highway 1, Elizabethtown, IL 62931",
    "zip": "62931",
    "price": "$180,000",
    "beds": "4",
    "baths": "2.5",
    "sqft": "2240",
    "lot": "6",
    "ownerName": "",
    "phone": "",
    "email": "",
    "units": "",
    "totalBedrooms": "4",
    "yearBuilt": "1996",
    "schoolRating": "6/10",
    "deedDate": "",
    "link": "https://www.realtor.com/realestateandhomes-detail/2100-Highway-1_Elizabethtown_IL_62931_M78259-32669",
    "type": "Single Family"
  },
  {
    "tab2Row": 564,
    "dateFound": "11/12/2026",
    "owner": "Eddy Ephraim",
    "source": "realtor",
    "status": "Active",
    "dom": "26",
    "address": "1242 E New York St, Aurora, IL 60505",
    "zip": "60505",
    "price": "$190,000",
    "beds": "4",
    "baths": "2",
    "sqft": "",
    "lot": "",
    "ownerName": "",
    "phone": "",
    "email": "",
    "units": "",
    "totalBedrooms": "4",
    "yearBuilt": "Unknown",
    "schoolRating": "4/10",
    "deedDate": "",
    "link": "https://www.realtor.com/realestateandhomes-detail/1242-E-New-York-St_Aurora_IL_60505_M84747-07203",
    "type": "Multi Family"
  },
  {
    "tab2Row": 565,
    "dateFound": "11/12/2026",
    "owner": "Eddy Ephraim",
    "source": "realtor",
    "status": "Active",
    "dom": "31",
    "address": "600 E 15th St, Metropolis, IL 62960",
    "zip": "62960",
    "price": "$189,900",
    "beds": "4",
    "baths": "2",
    "sqft": "2210",
    "lot": "",
    "ownerName": "",
    "phone": "",
    "email": "",
    "units": "",
    "totalBedrooms": "4",
    "yearBuilt": "1992",
    "schoolRating": "5/10",
    "deedDate": "",
    "link": "https://www.realtor.com/realestateandhomes-detail/600-E-15th-St_Metropolis_IL_62960_M75203-92174",
    "type": "Single Family"
  },
  {
    "tab2Row": 566,
    "dateFound": "11/12/2026",
    "owner": "Eddy Ephraim",
    "source": "realtor",
    "status": "Active",
    "dom": "38",
    "address": "207 N Ash St, De Soto, IL 62924",
    "zip": "62924",
    "price": "$159,900",
    "beds": "4",
    "baths": "2",
    "sqft": "1526",
    "lot": "",
    "ownerName": "",
    "phone": "",
    "email": "",
    "units": "",
    "totalBedrooms": "4",
    "yearBuilt": "1964",
    "schoolRating": "5/10",
    "deedDate": "",
    "link": "https://www.realtor.com/realestateandhomes-detail/207-N-Ash-St_De-Soto_IL_62924_M87695-92268",
    "type": "Single Family"
  },
  {
    "tab2Row": 567,
    "dateFound": "11/12/2026",
    "owner": "Eddy Ephraim",
    "source": "realtor",
    "status": "Active",
    "dom": "47",
    "address": "205 W Hoffman St, Irvington, IL 62848",
    "zip": "62848",
    "price": "$169,000",
    "beds": "4",
    "baths": "2",
    "sqft": "1758",
    "lot": "",
    "ownerName": "",
    "phone": "",
    "email": "",
    "units": "",
    "totalBedrooms": "4",
    "yearBuilt": "1972",
    "schoolRating": "5/10",
    "deedDate": "",
    "link": "https://www.realtor.com/realestateandhomes-detail/205-W-Hoffman-St_Irvington_IL_62848_M77866-91632",
    "type": "Single Family"
  },
  {
    "tab2Row": 568,
    "dateFound": "11/12/2026",
    "owner": "Eddy Ephraim",
    "source": "realtor",
    "status": "Active",
    "dom": "57",
    "address": "11729 Kevin Ln, Carterville, IL 62918",
    "zip": "62918",
    "price": "$189,000",
    "beds": "4",
    "baths": "3",
    "sqft": "",
    "lot": "1.72",
    "ownerName": "",
    "phone": "",
    "email": "",
    "units": "",
    "totalBedrooms": "4",
    "yearBuilt": "1987",
    "schoolRating": "8/10",
    "deedDate": "",
    "link": "https://www.realtor.com/realestateandhomes-detail/11729-Kevin-Ln_Carterville_IL_62918_M77409-38501",
    "type": "Multi Family"
  },
  {
    "tab2Row": 569,
    "dateFound": "11/12/2026",
    "owner": "Eddy Ephraim",
    "source": "realtor",
    "status": "Active",
    "dom": "57",
    "address": "507 N Park St, Sesser, IL 62884",
    "zip": "62884",
    "price": "$194,900",
    "beds": "4",
    "baths": "3",
    "sqft": "2100",
    "lot": "0.59",
    "ownerName": "",
    "phone": "",
    "email": "",
    "units": "",
    "totalBedrooms": "4",
    "yearBuilt": "1965",
    "schoolRating": "7/10",
    "deedDate": "",
    "link": "https://www.realtor.com/realestateandhomes-detail/507-N-Park-St_Sesser_IL_62884_M81756-58315",
    "type": "Single Family"
  },
  {
    "tab2Row": 570,
    "dateFound": "11/12/2026",
    "owner": "Eddy Ephraim",
    "source": "realtor",
    "status": "Active",
    "dom": "81",
    "address": "1103 Willow Dr, Olney, IL 62450",
    "zip": "62450",
    "price": "$199,900",
    "beds": "4",
    "baths": "2",
    "sqft": "",
    "lot": "",
    "ownerName": "",
    "phone": "",
    "email": "",
    "units": "",
    "totalBedrooms": "4",
    "yearBuilt": "1968",
    "schoolRating": "8/10",
    "deedDate": "",
    "link": "https://www.realtor.com/realestateandhomes-detail/1103-Willow-Dr_Olney_IL_62450_M82469-39320",
    "type": "Single Family"
  },
  {
    "tab2Row": 571,
    "dateFound": "11/12/2026",
    "owner": "Eddy Ephraim",
    "source": "realtor",
    "status": "Active",
    "dom": "86",
    "address": "346 Woodland Dr, Salem, IL 62881",
    "zip": "62881",
    "price": "$155,000",
    "beds": "4",
    "baths": "2",
    "sqft": "1526",
    "lot": "",
    "ownerName": "",
    "phone": "",
    "email": "",
    "units": "",
    "totalBedrooms": "4",
    "yearBuilt": "1975",
    "schoolRating": "4/10",
    "deedDate": "",
    "link": "https://www.realtor.com/realestateandhomes-detail/346-Woodland-Dr_Salem_IL_62881_M79682-14038",
    "type": "Single Family"
  },
  {
    "tab2Row": 572,
    "dateFound": "11/12/2026",
    "owner": "Eddy Ephraim",
    "source": "realtor",
    "status": "Active",
    "dom": "92",
    "address": "114 Central Ave, Kincaid, IL 62540",
    "zip": "62540",
    "price": "$200,000",
    "beds": "7",
    "baths": "4",
    "sqft": "",
    "lot": "",
    "ownerName": "",
    "phone": "",
    "email": "",
    "units": "",
    "totalBedrooms": "7",
    "yearBuilt": "1976",
    "schoolRating": "6/10",
    "deedDate": "",
    "link": "https://www.realtor.com/realestateandhomes-detail/114-Central-Ave_Kincaid_IL_62540_M87004-87178",
    "type": "Multi Family"
  },
  {
    "tab2Row": 573,
    "dateFound": "11/12/2026",
    "owner": "Eddy Ephraim",
    "source": "realtor",
    "status": "Active",
    "dom": "96",
    "address": "2151 E 1700th St, Coatsburg, IL 62325",
    "zip": "62325",
    "price": "$198,000",
    "beds": "4",
    "baths": "2.5",
    "sqft": "2022",
    "lot": "1",
    "ownerName": "",
    "phone": "",
    "email": "",
    "units": "",
    "totalBedrooms": "4",
    "yearBuilt": "Unknown",
    "schoolRating": "6/10",
    "deedDate": "",
    "link": "https://www.realtor.com/realestateandhomes-detail/2151-E-1700th-St_Coatsburg_IL_62325_M87525-21806",
    "type": "Single Family"
  },
  {
    "tab2Row": 574,
    "dateFound": "11/12/2026",
    "owner": "Eddy Ephraim",
    "source": "realtor",
    "status": "Active",
    "dom": "116",
    "address": "1958 County Road 1020 N, Fairfield, IL 62837",
    "zip": "62837",
    "price": "$170,000",
    "beds": "4",
    "baths": "2",
    "sqft": "",
    "lot": "2.86",
    "ownerName": "",
    "phone": "",
    "email": "",
    "units": "",
    "totalBedrooms": "4",
    "yearBuilt": "1964",
    "schoolRating": "7/10",
    "deedDate": "",
    "link": "https://www.realtor.com/realestateandhomes-detail/1958-County-Road-1020-N_Fairfield_IL_62837_M76217-09343",
    "type": "Single Family"
  },
  {
    "tab2Row": 575,
    "dateFound": "11/12/2026",
    "owner": "Eddy Ephraim",
    "source": "realtor",
    "status": "Active",
    "dom": "149",
    "address": "221 W Washington St, Mendon, IL 62351",
    "zip": "62351",
    "price": "$169,900",
    "beds": "4",
    "baths": "2.5",
    "sqft": "1618",
    "lot": "",
    "ownerName": "",
    "phone": "",
    "email": "",
    "units": "",
    "totalBedrooms": "4",
    "yearBuilt": "Unknown",
    "schoolRating": "6/10",
    "deedDate": "",
    "link": "https://www.realtor.com/realestateandhomes-detail/221-W-Washington-St_Mendon_IL_62351_M75740-52685",
    "type": "Single Family"
  },
  {
    "tab2Row": 576,
    "dateFound": "11/12/2026",
    "owner": "Eddy Ephraim",
    "source": "realtor",
    "status": "Active",
    "dom": "203",
    "address": "285 S Wilcox St, Nauvoo, IL 62354",
    "zip": "62354",
    "price": "$189,000",
    "beds": "4",
    "baths": "2",
    "sqft": "1638",
    "lot": "0.64",
    "ownerName": "",
    "phone": "",
    "email": "",
    "units": "",
    "totalBedrooms": "4",
    "yearBuilt": "1961",
    "schoolRating": "7/10",
    "deedDate": "",
    "link": "https://www.realtor.com/realestateandhomes-detail/285-S-Wilcox_Nauvoo_IL_62354_M87092-81237",
    "type": "Single Family"
  },
  {
    "tab2Row": 577,
    "dateFound": "11/12/2026",
    "owner": "Eddy Ephraim",
    "source": "realtor",
    "status": "Active",
    "dom": "261",
    "address": "300 S Glenview Dr, Carbondale, IL 62901",
    "zip": "62901",
    "price": "$190,000",
    "beds": "4",
    "baths": "3",
    "sqft": "1989",
    "lot": "",
    "ownerName": "",
    "phone": "",
    "email": "",
    "units": "",
    "totalBedrooms": "4",
    "yearBuilt": "1962",
    "schoolRating": "5/10",
    "deedDate": "",
    "link": "https://www.realtor.com/realestateandhomes-detail/300-S-Glenview-Dr_Carbondale_IL_62901_M86293-23260",
    "type": "Single Family"
  },
  {
    "tab2Row": 578,
    "dateFound": "11/12/2026",
    "owner": "Eddy Ephraim",
    "source": "realtor",
    "status": "Active",
    "dom": "359",
    "address": "135 E Washington St, Rushville, IL 62681",
    "zip": "62681",
    "price": "$155,000",
    "beds": "6",
    "baths": "4",
    "sqft": "",
    "lot": "",
    "ownerName": "",
    "phone": "",
    "email": "",
    "units": "",
    "totalBedrooms": "6",
    "yearBuilt": "Unknown",
    "schoolRating": "4/10",
    "deedDate": "",
    "link": "https://www.realtor.com/realestateandhomes-detail/135-E-Washington-St_Rushville_IL_62681_M79920-51462",
    "type": "Multi Family"
  },
  {
    "tab2Row": 579,
    "dateFound": "11/12/2026",
    "owner": "Eddy Ephraim",
    "source": "realtor",
    "status": "Active",
    "dom": "14",
    "address": "36257 Cypress St, Romulus, MI 48174",
    "zip": "48174",
    "price": "$149,900",
    "beds": "4",
    "baths": "2.5",
    "sqft": "1620",
    "lot": "0.76",
    "ownerName": "",
    "phone": "",
    "email": "",
    "units": "",
    "totalBedrooms": "4",
    "yearBuilt": "1997",
    "schoolRating": "4/10",
    "deedDate": "",
    "link": "https://www.realtor.com/realestateandhomes-detail/36257-Cypress-St_Romulus_MI_48174_M40556-52689",
    "type": "Single Family"
  },
  {
    "tab2Row": 580,
    "dateFound": "11/12/2026",
    "owner": "Eddy Ephraim",
    "source": "realtor",
    "status": "Active",
    "dom": "",
    "address": "6353 W Junge Blvd, Joplin, MO 64804",
    "zip": "64804",
    "price": "$169,900",
    "beds": "4",
    "baths": "2",
    "sqft": "2159",
    "lot": "1.19",
    "ownerName": "",
    "phone": "",
    "email": "",
    "units": "",
    "totalBedrooms": "4",
    "yearBuilt": "1962",
    "schoolRating": "7/10",
    "deedDate": "",
    "link": "https://www.realtor.com/realestateandhomes-detail/6353-W-Junge-Blvd_Joplin_MO_64804_M74213-94508",
    "type": "Single Family"
  }
];
  const total = ITEMS.length;

  console.log(`%c[scan-realtor] Scanning ${total} listings for ADU keywords...`, "color:#3b82f6;font-size:14px;font-weight:bold");

  async function fetchPage(url) {
    for (let attempt = 0; attempt <= RETRY_WAITS.length; attempt++) {
      try {
        const res = await fetch(url, {
          credentials: "include",
          headers: {
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": navigator.language || "en-US,en;q=0.9"
          }
        });
        if (res.status === 429) {
          const wait = RETRY_WAITS[attempt] ?? 60000;
          console.warn(`  ⏳ 429 rate limit hit. Pausing ${wait/1000}s before retrying...`);
          await sleep(wait);
          continue;
        }
        if (!res.ok) return "";
        return await res.text();
      } catch (err) {
        if (attempt < RETRY_WAITS.length) {
          await sleep(5000);
          continue;
        }
        return "";
      }
    }
    return "";
  }

  function extractDesc(html) {
    if (!html) return "";
    try {
      const doc = new DOMParser().parseFromString(html, "text/html");
      const nextEl = doc.getElementById("__NEXT_DATA__");
      if (nextEl) {
        const nd = JSON.parse(nextEl.textContent);
        const pp = nd?.props?.pageProps;
        const text = pp?.initialReduxState?.propertyDetails?.description?.text
          ?? pp?.propertyDetails?.description?.text
          ?? pp?.componentProps?.description;
        if (text && text.length > 25) return cleanText(text);

        // Zillow cache check
        const cache = pp?.gdpClientCache ?? pp?.componentProps?.gdpClientCache;
        if (cache) {
          const parsedCache = typeof cache === "string" ? JSON.parse(cache) : cache;
          for (const k of Object.keys(parsedCache)) {
            const desc = parsedCache[k]?.property?.description;
            if (desc && desc.length > 25) return cleanText(desc);
          }
        }
      }
      for (const s of doc.querySelectorAll('script[type="application/ld+json"]')) {
        try {
          const d = JSON.parse(s.textContent);
          const arr = Array.isArray(d) ? d : [d];
          for (const item of arr) {
            if (item?.description && typeof item.description === "string" && item.description.length > 25) {
              return cleanText(item.description);
            }
          }
        } catch {}
      }
      const og = doc.querySelector('meta[property="og:description"]')?.getAttribute("content");
      if (og && og.length > 40 && !og.includes("Search apartments")) return cleanText(og);
    } catch {}

    const patterns = [
      /"text"\s*:\s*"((?:\\.|[^"\\]){30,})"/,
      /"description"\s*:\s*"((?:\\.|[^"\\]){30,})"/,
      /"homeDescription"\s*:\s*"((?:\\.|[^"\\]){30,})"/
    ];
    for (const re of patterns) {
      const m = html.match(re);
      if (m) {
        try { return cleanText(JSON.parse('"' + m[1] + '"')); } catch {}
        return cleanText(m[1]);
      }
    }
    return "";
  }

  const qualified = [];
  const unqualified = [];

  for (let i = 0; i < ITEMS.length; i++) {
    const it = ITEMS[i];
    const num = i + 1;
    try {
      const html = await fetchPage(it.link);
      const desc = extractDesc(html);

      // Check for ADU keyword in description, title, or type
      const fullText = (desc + " " + it.address + " " + it.type).toLowerCase();
      let matchedKw = findKeyword(desc);

      // If multi-family without explicit keyword, mark as multi-dwelling
      if (!matchedKw && it.type.toLowerCase().includes("multi")) {
        matchedKw = "multi-family";
      }

      if (matchedKw) {
        const cleanSentence = sentence(desc || it.address, matchedKw);
        const itemForSheet1 = {
          ...it,
          matchedKeyword: matchedKw,
          descriptionPreview: cleanSentence
        };
        qualified.push(itemForSheet1);
        console.log(`%c[${num}/${total}] ✓ MATCHED "${matchedKw}": ${it.address}`, "color:#10b981;font-weight:bold");
        console.log(`   Preview: "${cleanSentence}"`);
      } else {
        unqualified.push(it);
        console.log(`[${num}/${total}] - No ADU match: ${it.address}`);
      }
    } catch (err) {
      console.error(`[${num}/${total}] Error on ${it.address}:`, err.message);
    }
    if (i < ITEMS.length - 1) await sleep(DELAY_MS);
  }

  console.log(`%c[scan-realtor] Complete! ${qualified.length} / ${total} matched ADU criteria.`, "color:#3b82f6;font-size:14px;font-weight:bold");

  const json = JSON.stringify(qualified, null, 2);
  window.__qualified = qualified;
  window.__json = json;

  try {
    await navigator.clipboard.writeText(json);
    console.log("%c[COPIED] Qualifying listings JSON copied to clipboard!", "color:#10b981;font-size:14px;font-weight:bold");
  } catch {
    console.log("Run copy(window.__json) to copy.");
  }

  window.dl = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([json], { type: "application/json" }));
    a.download = "qualified-listings-realtor.json";
    a.click();
  };
  console.log("Tip: type dl() to download JSON file!");
  console.table(qualified.map(q => ({
    Address: q.address,
    Price: q.price,
    Beds: q.beds,
    Baths: q.baths,
    Keyword: q.matchedKeyword,
    Preview: q.descriptionPreview.slice(0, 75) + "…"
  })));
})();
