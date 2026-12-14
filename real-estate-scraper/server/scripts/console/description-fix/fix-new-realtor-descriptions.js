// fix-new-realtor-descriptions.js — paste on https://www.realtor.com
// 127 new listings (Sheet 1 rows 3699-3825).
// Fetches each listing detail page, extracts the full description, and isolates
// the sentence containing the matched keyword.
//
// HOW TO USE:
//   1. Open https://www.realtor.com in Chrome.
//   2. F12 -> Console -> paste this script -> Enter.
//   3. When done, clean JSON is auto-copied to clipboard.
//   Tip: Set LIMIT = 50 below to run in batches.

(async () => {
  if (!location.hostname.includes("realtor.com")) {
    console.error("Please run this script while on https://www.realtor.com");
    return;
  }

  const DELAY_MS = 2500;
  const RETRY_WAITS = [10000, 25000, 60000];
  const START = 0;
  const LIMIT = Infinity;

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

  function cleanText(t) {
    if (!t) return "";
    return String(t)
      .replace(/<[^>]+>/g, " ")
      .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, " ")
      .replace(/&mdash;/g, "—").replace(/&rsquo;/g, "'").replace(/&ldquo;/g, '"').replace(/&rdquo;/g, '"')
      .replace(/\u[0-9a-fA-F]{4}/g, " ").replace(/\n|\r|\t/g, " ")
      .replace(/\r?\n+/g, " ").replace(/\s+/g, " ").trim();
  }

  function sentence(desc, kw) {
    if (!desc) return "";
    const c = cleanText(desc);
    if (!c) return "";
    let tgt = kw?.trim() || "";
    const lo = c.toLowerCase();
    let idx = tgt ? lo.indexOf(tgt.toLowerCase()) : -1;
    if (idx < 0) {
      for (const a of ADU_KW) {
        const ai = lo.indexOf(a.toLowerCase());
        if (ai >= 0) { tgt = a; idx = ai; break; }
      }
    }
    if (idx < 0) {
      const d = c.search(/[.!?](?:\s|$)/);
      return d > 0 ? c.slice(0, d + 1).trim() : c.slice(0, 160).trim();
    }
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
    for (let i = idx + tgt.length; i < c.length; i++) {
      const ch = c[i];
      if (".!?;".includes(ch)) {
        if (ch === "." && /\d/.test(c[i - 1] ?? "") && /\d/.test(c[i + 1] ?? "")) continue;
        e = i + 1;
        break;
      }
    }
    let r = c.slice(s, e).trim();
    if (r.length > 220) {
      const rlo = r.toLowerCase(), ri = rlo.indexOf(tgt.toLowerCase());
      let rs = Math.max(0, ri - 60), re = Math.min(r.length, ri + tgt.length + 80);
      while (rs > 0 && !/\s/.test(r[rs])) rs--;
      while (re < r.length && !/\s/.test(r[re])) re++;
      r = (rs > 0 ? "... " : "") + r.slice(rs, re).trim() + (re < r.length ? " ..." : "");
    }
    return r;
  }

  const sleep = ms => new Promise(r => setTimeout(r, ms));

  const ALL = [
  {
    "row": 3700,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/1890-Shaw-Ave_Akron_OH_44305_M31062-19987",
    "permalink": "1890-Shaw-Ave_Akron_OH_44305_M31062-19987",
    "zip": "44305",
    "cityState": "Akron, OH"
  },
  {
    "row": 3701,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/485-Allenford-St_Akron_OH_44314_M49553-56054",
    "permalink": "485-Allenford-St_Akron_OH_44314_M49553-56054",
    "zip": "44314",
    "cityState": "Akron, OH"
  },
  {
    "row": 3702,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/649-Mansfield-Lucas-Rd_Mansfield_OH_44907_M37685-06617",
    "permalink": "649-Mansfield-Lucas-Rd_Mansfield_OH_44907_M37685-06617",
    "zip": "44907",
    "cityState": "Mansfield, OH"
  },
  {
    "row": 3703,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/401-Hood-Dr_Canfield_OH_44406_M43075-60953",
    "permalink": "401-Hood-Dr_Canfield_OH_44406_M43075-60953",
    "zip": "44406",
    "cityState": "Canfield, OH"
  },
  {
    "row": 3704,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/403-Garfield-Ave_Steubenville_OH_43952_M39001-18187",
    "permalink": "403-Garfield-Ave_Steubenville_OH_43952_M39001-18187",
    "zip": "43952",
    "cityState": "Steubenville, OH"
  },
  {
    "row": 3705,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/5659-Shawnee-Dr_Lyndhurst_OH_44124_M38642-57406",
    "permalink": "5659-Shawnee-Dr_Lyndhurst_OH_44124_M38642-57406",
    "zip": "44124",
    "cityState": "Lyndhurst, OH"
  },
  {
    "row": 3706,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/1727-Coles-Blvd_Portsmouth_OH_45662_M34654-63825",
    "permalink": "1727-Coles-Blvd_Portsmouth_OH_45662_M34654-63825",
    "zip": "45662",
    "cityState": "Portsmouth, OH"
  },
  {
    "row": 3707,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/5055-Coddingville-Rd_Medina_OH_44256_M40056-67258",
    "permalink": "5055-Coddingville-Rd_Medina_OH_44256_M40056-67258",
    "zip": "44256",
    "cityState": "Medina, OH"
  },
  {
    "row": 3708,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/4731-Tod-Ave-SW_Warren_OH_44481_M40598-32711",
    "permalink": "4731-Tod-Ave-SW_Warren_OH_44481_M40598-32711",
    "zip": "44481",
    "cityState": "Lordstown, OH"
  },
  {
    "row": 3709,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/4356-Homelawn-Ave_Cincinnati_OH_45211_M32848-33204",
    "permalink": "4356-Homelawn-Ave_Cincinnati_OH_45211_M32848-33204",
    "zip": "45211",
    "cityState": "Green Township, OH"
  },
  {
    "row": 3710,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/1209-Collingwood-Ave_Wheelersburg_OH_45694_M43134-61840",
    "permalink": "1209-Collingwood-Ave_Wheelersburg_OH_45694_M43134-61840",
    "zip": "45694",
    "cityState": "Wheelersburg, OH"
  },
  {
    "row": 3711,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/3923-Little-Creek-Dr_Amelia_OH_45102_M42896-02314",
    "permalink": "3923-Little-Creek-Dr_Amelia_OH_45102_M42896-02314",
    "zip": "45102",
    "cityState": "Batavia Township, OH"
  },
  {
    "row": 3712,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/2788-Hoffman-Cir-NE_Warren_OH_44483_M48963-89960",
    "permalink": "2788-Hoffman-Cir-NE_Warren_OH_44483_M48963-89960",
    "zip": "44483",
    "cityState": "Warren, OH"
  },
  {
    "row": 3713,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/3270-Circle-Ct_Zanesville_OH_43701_M33266-39415",
    "permalink": "3270-Circle-Ct_Zanesville_OH_43701_M33266-39415",
    "zip": "43701",
    "cityState": "Zanesville, OH"
  },
  {
    "row": 3714,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/7475-N-Tr-179-Rd_Green-Springs_OH_44836_M39051-17417",
    "permalink": "7475-N-Tr-179-Rd_Green-Springs_OH_44836_M39051-17417",
    "zip": "44836",
    "cityState": "Green Springs, OH"
  },
  {
    "row": 3715,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/160-Heritage-Ln_Cortland_OH_44410_M32025-66970",
    "permalink": "160-Heritage-Ln_Cortland_OH_44410_M32025-66970",
    "zip": "44410",
    "cityState": "Cortland, OH"
  },
  {
    "row": 3716,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/2206-56th-St-NE_Canton_OH_44721_M39438-06162",
    "permalink": "2206-56th-St-NE_Canton_OH_44721_M39438-06162",
    "zip": "44721",
    "cityState": "Canton, OH"
  },
  {
    "row": 3717,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/430-Hazelwood-Dr-SW_New-Philadelphia_OH_44663_M32426-91017",
    "permalink": "430-Hazelwood-Dr-SW_New-Philadelphia_OH_44663_M32426-91017",
    "zip": "44663",
    "cityState": "New Philadelphia, OH"
  },
  {
    "row": 3718,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/11764-Village-Way-Dr_Pickerington_OH_43147_M44402-88452",
    "permalink": "11764-Village-Way-Dr_Pickerington_OH_43147_M44402-88452",
    "zip": "43147",
    "cityState": "Pickerington, OH"
  },
  {
    "row": 3719,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/11554-Lincolnshire-Dr_Forest-Park_OH_45240_M46207-68604",
    "permalink": "11554-Lincolnshire-Dr_Forest-Park_OH_45240_M46207-68604",
    "zip": "45240",
    "cityState": "Forest Park, OH"
  },
  {
    "row": 3720,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/2469-Byers-Ridge-Dr_Miamisburg_OH_45342_M34794-99635",
    "permalink": "2469-Byers-Ridge-Dr_Miamisburg_OH_45342_M34794-99635",
    "zip": "45342",
    "cityState": "Miami Township, OH"
  },
  {
    "row": 3721,
    "kw": "second home",
    "url": "https://www.realtor.com/realestateandhomes-detail/61080-Bolar-Rd_Mc-Arthur_OH_45651_M34096-16636",
    "permalink": "61080-Bolar-Rd_Mc-Arthur_OH_45651_M34096-16636",
    "zip": "45651",
    "cityState": "McArthur, OH"
  },
  {
    "row": 3722,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/4310-Charlotte-Rd_Obetz_OH_43207_M32088-15787",
    "permalink": "4310-Charlotte-Rd_Obetz_OH_43207_M32088-15787",
    "zip": "43207",
    "cityState": "Obetz, OH"
  },
  {
    "row": 3723,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/1814-Paradise-Rd_Orrville_OH_44667_M46738-29528",
    "permalink": "1814-Paradise-Rd_Orrville_OH_44667_M46738-29528",
    "zip": "44667",
    "cityState": "Orrville, OH"
  },
  {
    "row": 3724,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/3517-Yellow-Creek-Ave-NW_Massillon_OH_44647_M94530-96048",
    "permalink": "3517-Yellow-Creek-Ave-NW_Massillon_OH_44647_M94530-96048",
    "zip": "44647",
    "cityState": "Massillon, OH"
  },
  {
    "row": 3725,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/24-N-Main-St_Marshallville_OH_44645_M34258-86719",
    "permalink": "24-N-Main-St_Marshallville_OH_44645_M34258-86719",
    "zip": "44645",
    "cityState": "Marshallville, OH"
  },
  {
    "row": 3726,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/10764-Thoresby-Cir-NW_Uniontown_OH_44685_M49019-94587",
    "permalink": "10764-Thoresby-Cir-NW_Uniontown_OH_44685_M49019-94587",
    "zip": "44685",
    "cityState": "Uniontown, OH"
  },
  {
    "row": 3727,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/84-Gala-Ave_Etna_OH_43062_M37835-03973",
    "permalink": "84-Gala-Ave_Etna_OH_43062_M37835-03973",
    "zip": "43062",
    "cityState": "Etna, OH"
  },
  {
    "row": 3728,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/7621-Cypress-Point-Dr_Pickerington_OH_43147_M35457-05102",
    "permalink": "7621-Cypress-Point-Dr_Pickerington_OH_43147_M35457-05102",
    "zip": "43147",
    "cityState": "Pickerington, OH"
  },
  {
    "row": 3729,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/738-Walnut-Dr_Logan_OH_43138_M36979-05967",
    "permalink": "738-Walnut-Dr_Logan_OH_43138_M36979-05967",
    "zip": "43138",
    "cityState": "Logan, OH"
  },
  {
    "row": 3730,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/1609-Rue-Royale-Dr-S_Kokomo_IN_46902_M35494-16839",
    "permalink": "1609-Rue-Royale-Dr-S_Kokomo_IN_46902_M35494-16839",
    "zip": "46902",
    "cityState": "Kokomo, IN"
  },
  {
    "row": 3731,
    "kw": "quarter",
    "url": "https://www.realtor.com/realestateandhomes-detail/2647-N-Carmelo-Ln_La-Porte_IN_46350_M45706-83359",
    "permalink": "2647-N-Carmelo-Ln_La-Porte_IN_46350_M45706-83359",
    "zip": "46350",
    "cityState": "La Porte, IN"
  },
  {
    "row": 3732,
    "kw": "quarter",
    "url": "https://www.realtor.com/realestateandhomes-detail/5754-N-Olivia-Dr_Alexandria_IN_46001_M35377-89988",
    "permalink": "5754-N-Olivia-Dr_Alexandria_IN_46001_M35377-89988",
    "zip": "46001",
    "cityState": "Alexandria, IN"
  },
  {
    "row": 3733,
    "kw": "main home",
    "url": "https://www.realtor.com/realestateandhomes-detail/8510-Forest-Ave_Munster_IN_46321_M39257-94942",
    "permalink": "8510-Forest-Ave_Munster_IN_46321_M39257-94942",
    "zip": "46321",
    "cityState": "Munster, IN"
  },
  {
    "row": 3734,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/652-Marion-Ave_Indianapolis_IN_46221_M41534-47693",
    "permalink": "652-Marion-Ave_Indianapolis_IN_46221_M41534-47693",
    "zip": "46221",
    "cityState": "Indianapolis, IN"
  },
  {
    "row": 3735,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/5021-Stagecoach-Rd_Portage_IN_46368_M38409-66804",
    "permalink": "5021-Stagecoach-Rd_Portage_IN_46368_M38409-66804",
    "zip": "46368",
    "cityState": "Portage, IN"
  },
  {
    "row": 3736,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/4107-Cheltonham-Ct_Plainfield_IN_46168_M42495-26630",
    "permalink": "4107-Cheltonham-Ct_Plainfield_IN_46168_M42495-26630",
    "zip": "46168",
    "cityState": "Plainfield, IN"
  },
  {
    "row": 3737,
    "kw": "private entrance",
    "url": "https://www.realtor.com/realestateandhomes-detail/4872-Sloan-Ter_Greenwood_IN_46143_M33371-84974",
    "permalink": "4872-Sloan-Ter_Greenwood_IN_46143_M33371-84974",
    "zip": "46143",
    "cityState": "Greenwood, IN"
  },
  {
    "row": 3738,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/10862-Geist-Woods-Ln_Indianapolis_IN_46256_M33881-88751",
    "permalink": "10862-Geist-Woods-Ln_Indianapolis_IN_46256_M33881-88751",
    "zip": "46256",
    "cityState": "Indianapolis, IN"
  },
  {
    "row": 3739,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/3903-Oak-Grove-Dr_Valparaiso_IN_46383_M37444-05856",
    "permalink": "3903-Oak-Grove-Dr_Valparaiso_IN_46383_M37444-05856",
    "zip": "46383",
    "cityState": "Valparaiso, IN"
  },
  {
    "row": 3740,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/6672-Sugar-Creek-Ln_Whitestown_IN_46075_M93511-39005",
    "permalink": "6672-Sugar-Creek-Ln_Whitestown_IN_46075_M93511-39005",
    "zip": "46075",
    "cityState": "Whitestown, IN"
  },
  {
    "row": 3741,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/2898-N-350-E_Rolling-Prairie_IN_46371_M48240-17236",
    "permalink": "2898-N-350-E_Rolling-Prairie_IN_46371_M48240-17236",
    "zip": "46371",
    "cityState": "Rolling Prairie, IN"
  },
  {
    "row": 3742,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/234-Elderberry-St-SE_Demotte_IN_46310_M34884-12491",
    "permalink": "234-Elderberry-St-SE_Demotte_IN_46310_M34884-12491",
    "zip": "46310",
    "cityState": "Demotte, IN"
  },
  {
    "row": 3743,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/3411-Walton-Way_Kokomo_IN_46902_M42865-57085",
    "permalink": "3411-Walton-Way_Kokomo_IN_46902_M42865-57085",
    "zip": "46902",
    "cityState": "Kokomo, IN"
  },
  {
    "row": 3744,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/627-W-US-Highway-30_Valparaiso_IN_46385_M31593-45079",
    "permalink": "627-W-US-Highway-30_Valparaiso_IN_46385_M31593-45079",
    "zip": "46385",
    "cityState": "Valparaiso, IN"
  },
  {
    "row": 3745,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/8008-W-350-S_La-Porte_IN_46350_M32271-60228",
    "permalink": "8008-W-350-S_La-Porte_IN_46350_M32271-60228",
    "zip": "46350",
    "cityState": "La Porte, IN"
  },
  {
    "row": 3746,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/3191-Timber-Valley-Dr_Kokomo_IN_46902_M45786-33020",
    "permalink": "3191-Timber-Valley-Dr_Kokomo_IN_46902_M45786-33020",
    "zip": "46902",
    "cityState": "Kokomo, IN"
  },
  {
    "row": 3747,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/868-W-Michaels-Ct_Fountaintown_IN_46130_M32080-90093",
    "permalink": "868-W-Michaels-Ct_Fountaintown_IN_46130_M32080-90093",
    "zip": "46130",
    "cityState": "Fountaintown, IN"
  },
  {
    "row": 3748,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/1426-Gates-Dr_Schererville_IN_46375_M33065-46775",
    "permalink": "1426-Gates-Dr_Schererville_IN_46375_M33065-46775",
    "zip": "46375",
    "cityState": "Schererville, IN"
  },
  {
    "row": 3749,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/6220-Bramshaw-Rd_Indianapolis_IN_46220_M49371-46612",
    "permalink": "6220-Bramshaw-Rd_Indianapolis_IN_46220_M49371-46612",
    "zip": "46220",
    "cityState": "Indianapolis, IN"
  },
  {
    "row": 3750,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/11108-N-US-Highway-231_Cloverdale_IN_46120_M30290-93364",
    "permalink": "11108-N-US-Highway-231_Cloverdale_IN_46120_M30290-93364",
    "zip": "46120",
    "cityState": "Cloverdale, IN"
  },
  {
    "row": 3751,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/26-W-Lake-Dr_Kokomo_IN_46901_M39024-64474",
    "permalink": "26-W-Lake-Dr_Kokomo_IN_46901_M39024-64474",
    "zip": "46901",
    "cityState": "Kokomo, IN"
  },
  {
    "row": 3752,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/1355-Cypress-Creek-Ct_Valparaiso_IN_46385_M42864-24468",
    "permalink": "1355-Cypress-Creek-Ct_Valparaiso_IN_46385_M42864-24468",
    "zip": "46385",
    "cityState": "Valparaiso, IN"
  },
  {
    "row": 3753,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/6467-W-300-N_La-Porte_IN_46350_M44633-94710",
    "permalink": "6467-W-300-N_La-Porte_IN_46350_M44633-94710",
    "zip": "46350",
    "cityState": "La Porte, IN"
  },
  {
    "row": 3754,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/5658-Augusta-Woods-Dr_Plainfield_IN_46168_M39879-56980",
    "permalink": "5658-Augusta-Woods-Dr_Plainfield_IN_46168_M39879-56980",
    "zip": "46168",
    "cityState": "Plainfield, IN"
  },
  {
    "row": 3755,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/2119-Corsican-Cir_Westfield_IN_46074_M37324-01423",
    "permalink": "2119-Corsican-Cir_Westfield_IN_46074_M37324-01423",
    "zip": "46074",
    "cityState": "Westfield, IN"
  },
  {
    "row": 3756,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/6120-N-50-W_Columbia-City_IN_46725_M48994-56496",
    "permalink": "6120-N-50-W_Columbia-City_IN_46725_M48994-56496",
    "zip": "46725",
    "cityState": "Columbia City, IN"
  },
  {
    "row": 3757,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/2112-Foxboro-Ct_Mishawaka_IN_46545_M49689-34734",
    "permalink": "2112-Foxboro-Ct_Mishawaka_IN_46545_M49689-34734",
    "zip": "46545",
    "cityState": "Mishawaka, IN"
  },
  {
    "row": 3758,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/330-N-Sunnyside-Ave_South-Bend_IN_46617_M49289-48378",
    "permalink": "330-N-Sunnyside-Ave_South-Bend_IN_46617_M49289-48378",
    "zip": "46617",
    "cityState": "South Bend, IN"
  },
  {
    "row": 3759,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/15142-Betton-Pl_Fishers_IN_46037_M49738-28586",
    "permalink": "15142-Betton-Pl_Fishers_IN_46037_M49738-28586",
    "zip": "46037",
    "cityState": "Fishers, IN"
  },
  {
    "row": 3760,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/522-Sussex-Dr_Janesville_WI_53546_M74204-53567",
    "permalink": "522-Sussex-Dr_Janesville_WI_53546_M74204-53567",
    "zip": "53546",
    "cityState": "Janesville, WI"
  },
  {
    "row": 3761,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/822-Garfield-St_Stoughton_WI_53589_M75877-31823",
    "permalink": "822-Garfield-St_Stoughton_WI_53589_M75877-31823",
    "zip": "53589",
    "cityState": "Stoughton, WI"
  },
  {
    "row": 3762,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/2532-Wynfield-Dr_Mount-Pleasant_WI_53406_M89256-05572",
    "permalink": "2532-Wynfield-Dr_Mount-Pleasant_WI_53406_M89256-05572",
    "zip": "53406",
    "cityState": "Mount Pleasant, WI"
  },
  {
    "row": 3763,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/1818-Woodridge-Rd_West-Bend_WI_53095_M82638-64601",
    "permalink": "1818-Woodridge-Rd_West-Bend_WI_53095_M82638-64601",
    "zip": "53095",
    "cityState": "West Bend, WI"
  },
  {
    "row": 3764,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/4002-S-91st-Pl-Unit-4004_Greenfield_WI_53228_M85700-06365",
    "permalink": "4002-S-91st-Pl-Unit-4004_Greenfield_WI_53228_M85700-06365",
    "zip": "53228",
    "cityState": "Greenfield, WI"
  },
  {
    "row": 3765,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/9334-Millstone-Dr_Mount-Pleasant_WI_53406_M78543-83276",
    "permalink": "9334-Millstone-Dr_Mount-Pleasant_WI_53406_M78543-83276",
    "zip": "53406",
    "cityState": "Mount Pleasant, WI"
  },
  {
    "row": 3766,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/219-N-Water-St_Evansville_WI_53536_M74469-49988",
    "permalink": "219-N-Water-St_Evansville_WI_53536_M74469-49988",
    "zip": "53536",
    "cityState": "Evansville, WI"
  },
  {
    "row": 3767,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/720-Forest-Edge-Dr_Mazomanie_WI_53560_M81545-87772",
    "permalink": "720-Forest-Edge-Dr_Mazomanie_WI_53560_M81545-87772",
    "zip": "53560",
    "cityState": "Mazomanie, WI"
  },
  {
    "row": 3768,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/830-W-Badger-Ln_West-Bend_WI_53095_M82496-66276",
    "permalink": "830-W-Badger-Ln_West-Bend_WI_53095_M82496-66276",
    "zip": "53095",
    "cityState": "West Bend, WI"
  },
  {
    "row": 3769,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/323-Stonefield-Dr_Lake-Mills_WI_53551_M79604-43555",
    "permalink": "323-Stonefield-Dr_Lake-Mills_WI_53551_M79604-43555",
    "zip": "53551",
    "cityState": "Lake Mills, WI"
  },
  {
    "row": 3770,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/1036-S-Georgetown-Ter_Beaver-Dam_WI_53916_M88564-16718",
    "permalink": "1036-S-Georgetown-Ter_Beaver-Dam_WI_53916_M88564-16718",
    "zip": "53916",
    "cityState": "Beaver Dam, WI"
  },
  {
    "row": 3771,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/906-2nd-St_Baraboo_WI_53913_M88801-67625",
    "permalink": "906-2nd-St_Baraboo_WI_53913_M88801-67625",
    "zip": "53913",
    "cityState": "Baraboo, WI"
  },
  {
    "row": 3772,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/601-Lexington-Blvd_Fort-Atkinson_WI_53538_M82158-62399",
    "permalink": "601-Lexington-Blvd_Fort-Atkinson_WI_53538_M82158-62399",
    "zip": "53538",
    "cityState": "Fort Atkinson, WI"
  },
  {
    "row": 3773,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/100-Court-St_Victor_IA_52347_M76458-26797",
    "permalink": "100-Court-St_Victor_IA_52347_M76458-26797",
    "zip": "52347",
    "cityState": "Victor, IA"
  },
  {
    "row": 3774,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/712-6th-St_Traer_IA_50675_M85241-54860",
    "permalink": "712-6th-St_Traer_IA_50675_M85241-54860",
    "zip": "50675",
    "cityState": "Traer, IA"
  },
  {
    "row": 3775,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/758-Highland-Ct_Holy-Cross_IA_52053_M83003-14515",
    "permalink": "758-Highland-Ct_Holy-Cross_IA_52053_M83003-14515",
    "zip": "52053",
    "cityState": "Holy Cross, IA"
  },
  {
    "row": 3776,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/135-N-5th-St_Carlisle_IA_50047_M87584-10528",
    "permalink": "135-N-5th-St_Carlisle_IA_50047_M87584-10528",
    "zip": "50047",
    "cityState": "Carlisle, IA"
  },
  {
    "row": 3777,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/1031-Heritage-Dr_Osage_IA_50461_M73732-88975",
    "permalink": "1031-Heritage-Dr_Osage_IA_50461_M73732-88975",
    "zip": "50461",
    "cityState": "Osage, IA"
  },
  {
    "row": 3778,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/208-W-School-St_Stacyville_IA_50476_M72418-51996",
    "permalink": "208-W-School-St_Stacyville_IA_50476_M72418-51996",
    "zip": "50476",
    "cityState": "Stacyville, IA"
  },
  {
    "row": 3779,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/1060-285th-St_Tipton_IA_52772_M73805-10559",
    "permalink": "1060-285th-St_Tipton_IA_52772_M73805-10559",
    "zip": "52772",
    "cityState": "Tipton, IA"
  },
  {
    "row": 3780,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/506-3rd-Ave_Newhall_IA_52315_M70325-83613",
    "permalink": "506-3rd-Ave_Newhall_IA_52315_M70325-83613",
    "zip": "52315",
    "cityState": "Newhall, IA"
  },
  {
    "row": 3781,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/410-S-Jackson-St_Osceola_IA_50213_M73422-21164",
    "permalink": "410-S-Jackson-St_Osceola_IA_50213_M73422-21164",
    "zip": "50213",
    "cityState": "Osceola, IA"
  },
  {
    "row": 3782,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/1148-Valley-Dr_Riverdale_IA_52722_M87843-72754",
    "permalink": "1148-Valley-Dr_Riverdale_IA_52722_M87843-72754",
    "zip": "52722",
    "cityState": "Riverdale, IA"
  },
  {
    "row": 3783,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/4030-45th-St_Des-Moines_IA_50310_M88419-99660",
    "permalink": "4030-45th-St_Des-Moines_IA_50310_M88419-99660",
    "zip": "50310",
    "cityState": "Des Moines, IA"
  },
  {
    "row": 3784,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/1610-Terrace-Blvd_Hampton_IA_50441_M87187-29820",
    "permalink": "1610-Terrace-Blvd_Hampton_IA_50441_M87187-29820",
    "zip": "50441",
    "cityState": "Hampton, IA"
  },
  {
    "row": 3785,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/204-Gordon-St_Masonville_IA_50654_M82468-80747",
    "permalink": "204-Gordon-St_Masonville_IA_50654_M82468-80747",
    "zip": "50654",
    "cityState": "Masonville, IA"
  },
  {
    "row": 3786,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/525-13th-Ave_Grinnell_IA_50112_M77276-24502",
    "permalink": "525-13th-Ave_Grinnell_IA_50112_M77276-24502",
    "zip": "50112",
    "cityState": "Grinnell, IA"
  },
  {
    "row": 3787,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/22776-195th-St_Bloomfield_IA_52537_M85929-11438",
    "permalink": "22776-195th-St_Bloomfield_IA_52537_M85929-11438",
    "zip": "52537",
    "cityState": "Bloomfield, IA"
  },
  {
    "row": 3788,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/2614-W-Larson-St_Knoxville_IA_50138_M79745-81531",
    "permalink": "2614-W-Larson-St_Knoxville_IA_50138_M79745-81531",
    "zip": "50138",
    "cityState": "Knoxville, IA"
  },
  {
    "row": 3789,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/19229-Highway-5_Centerville_IA_52544_M89701-91840",
    "permalink": "19229-Highway-5_Centerville_IA_52544_M89701-91840",
    "zip": "52544",
    "cityState": "Centerville, IA"
  },
  {
    "row": 3790,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/2210-NW-5th-St_Ankeny_IA_50023_M71727-12180",
    "permalink": "2210-NW-5th-St_Ankeny_IA_50023_M71727-12180",
    "zip": "50023",
    "cityState": "Ankeny, IA"
  },
  {
    "row": 3791,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/8123-Goodman-Dr_Urbandale_IA_50322_M81462-79854",
    "permalink": "8123-Goodman-Dr_Urbandale_IA_50322_M81462-79854",
    "zip": "50322",
    "cityState": "Urbandale, IA"
  },
  {
    "row": 3792,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/4218-Hastings-Ave_Ames_IA_50010_M88841-28577",
    "permalink": "4218-Hastings-Ave_Ames_IA_50010_M88841-28577",
    "zip": "50010",
    "cityState": "Ames, IA"
  },
  {
    "row": 3793,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/165-Prairie-Bluff-Dr_Waukee_IA_50263_M90731-84560",
    "permalink": "165-Prairie-Bluff-Dr_Waukee_IA_50263_M90731-84560",
    "zip": "50263",
    "cityState": "Waukee, IA"
  },
  {
    "row": 3794,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/530-SW-5th-St_Ogden_IA_50212_M94502-62888",
    "permalink": "530-SW-5th-St_Ogden_IA_50212_M94502-62888",
    "zip": "50212",
    "cityState": "Ogden, IA"
  },
  {
    "row": 3795,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/1104-Division-St_Osage_IA_50461_M73877-85427",
    "permalink": "1104-Division-St_Osage_IA_50461_M73877-85427",
    "zip": "50461",
    "cityState": "Osage, IA"
  },
  {
    "row": 3796,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/58805-260th-St_Nevada_IA_50201_M98114-57413",
    "permalink": "58805-260th-St_Nevada_IA_50201_M98114-57413",
    "zip": "50201",
    "cityState": "Nevada, IA"
  },
  {
    "row": 3797,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/5727-26th-Avenue-Dr_Vinton_IA_52349_M78294-70001",
    "permalink": "5727-26th-Avenue-Dr_Vinton_IA_52349_M78294-70001",
    "zip": "52349",
    "cityState": "Vinton, IA"
  },
  {
    "row": 3798,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/301-NE-14th-Ct_Grimes_IA_50111_M85337-89219",
    "permalink": "301-NE-14th-Ct_Grimes_IA_50111_M85337-89219",
    "zip": "50111",
    "cityState": "Grimes, IA"
  },
  {
    "row": 3799,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/1651-310th-St_Redding_IA_50860_M96621-78343",
    "permalink": "1651-310th-St_Redding_IA_50860_M96621-78343",
    "zip": "50860",
    "cityState": "Redding, IA"
  },
  {
    "row": 3800,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/205-E-Pine-Ridge-Dr_Polk-City_IA_50226_M74040-36407",
    "permalink": "205-E-Pine-Ridge-Dr_Polk-City_IA_50226_M74040-36407",
    "zip": "50226",
    "cityState": "Polk City, IA"
  },
  {
    "row": 3801,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/1422-Edgewood-Dr_Pella_IA_50219_M79500-97807",
    "permalink": "1422-Edgewood-Dr_Pella_IA_50219_M79500-97807",
    "zip": "50219",
    "cityState": "Pella, IA"
  },
  {
    "row": 3802,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/1304-S-O-St_Indianola_IA_50125_M79257-65196",
    "permalink": "1304-S-O-St_Indianola_IA_50125_M79257-65196",
    "zip": "50125",
    "cityState": "Indianola, IA"
  },
  {
    "row": 3803,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/102-N-Pine-St_Buckley_IL_60918_M76341-10158",
    "permalink": "102-N-Pine-St_Buckley_IL_60918_M76341-10158",
    "zip": "60918",
    "cityState": "Buckley, IL"
  },
  {
    "row": 3804,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/3455-Regan-Rd_Joliet_IL_60431_M86570-02564",
    "permalink": "3455-Regan-Rd_Joliet_IL_60431_M86570-02564",
    "zip": "60431",
    "cityState": "Joliet, IL"
  },
  {
    "row": 3805,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/1750-Brown-Ave_Evanston_IL_60201_M87871-95796",
    "permalink": "1750-Brown-Ave_Evanston_IL_60201_M87871-95796",
    "zip": "60201",
    "cityState": "Evanston, IL"
  },
  {
    "row": 3806,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/2412-Durness-Ct_Crest-Hill_IL_60403_M82779-73812",
    "permalink": "2412-Durness-Ct_Crest-Hill_IL_60403_M82779-73812",
    "zip": "60403",
    "cityState": "Crest Hill, IL"
  },
  {
    "row": 3807,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/9007-Ridgeland-Ave_Oak-Lawn_IL_60453_M73083-82831",
    "permalink": "9007-Ridgeland-Ave_Oak-Lawn_IL_60453_M73083-82831",
    "zip": "60453",
    "cityState": "Oak Lawn, IL"
  },
  {
    "row": 3808,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/1610-Rolling-Pass_Beecher_IL_60401_M75814-18747",
    "permalink": "1610-Rolling-Pass_Beecher_IL_60401_M75814-18747",
    "zip": "60401",
    "cityState": "Beecher, IL"
  },
  {
    "row": 3809,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/1051-Brittany-Bnd_Lake-in-the-Hills_IL_60156_M75736-80393",
    "permalink": "1051-Brittany-Bnd_Lake-in-the-Hills_IL_60156_M75736-80393",
    "zip": "60156",
    "cityState": "Lake in the Hills, IL"
  },
  {
    "row": 3810,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/355-Hiawatha-Dr_Lake-in-the-Hills_IL_60156_M88881-57611",
    "permalink": "355-Hiawatha-Dr_Lake-in-the-Hills_IL_60156_M88881-57611",
    "zip": "60156",
    "cityState": "Lake in the Hills, IL"
  },
  {
    "row": 3811,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/732-Robertson-Rd_South-Elgin_IL_60177_M72841-43799",
    "permalink": "732-Robertson-Rd_South-Elgin_IL_60177_M72841-43799",
    "zip": "60177",
    "cityState": "South Elgin, IL"
  },
  {
    "row": 3812,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/46-Guildford-Dr_Bourbonnais_IL_60914_M79181-30537",
    "permalink": "46-Guildford-Dr_Bourbonnais_IL_60914_M79181-30537",
    "zip": "60914",
    "cityState": "Bourbonnais, IL"
  },
  {
    "row": 3813,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/10355-Aldridge-Dr_Huntley_IL_60142_M83868-63490",
    "permalink": "10355-Aldridge-Dr_Huntley_IL_60142_M83868-63490",
    "zip": "60142",
    "cityState": "Huntley, IL"
  },
  {
    "row": 3814,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/2607-W-Westwood-Ct_Carpentersville_IL_60110_M70162-29492",
    "permalink": "2607-W-Westwood-Ct_Carpentersville_IL_60110_M70162-29492",
    "zip": "60110",
    "cityState": "Carpentersville, IL"
  },
  {
    "row": 3815,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/258-Cunningham-Ln_Bloomingdale_IL_60108_M89164-64166",
    "permalink": "258-Cunningham-Ln_Bloomingdale_IL_60108_M89164-64166",
    "zip": "60108",
    "cityState": "Bloomingdale, IL"
  },
  {
    "row": 3816,
    "kw": "two houses",
    "url": "https://www.realtor.com/realestateandhomes-detail/300-White-Tail-Ln_Ingleside_IL_60041_M89510-65151",
    "permalink": "300-White-Tail-Ln_Ingleside_IL_60041_M89510-65151",
    "zip": "60041",
    "cityState": "Ingleside, IL"
  },
  {
    "row": 3817,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/4105-Manner-Gate-Dr_Louisville_KY_40220_M43537-11352",
    "permalink": "4105-Manner-Gate-Dr_Louisville_KY_40220_M43537-11352",
    "zip": "40220",
    "cityState": "Louisville, KY"
  },
  {
    "row": 3818,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/1309-Carol-Jean-Ct_Louisville_KY_40215_M41501-35731",
    "permalink": "1309-Carol-Jean-Ct_Louisville_KY_40215_M41501-35731",
    "zip": "40215",
    "cityState": "Louisville, KY"
  },
  {
    "row": 3819,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/6813-Stone-Hill-Rd_Louisville_KY_40214_M30526-45501",
    "permalink": "6813-Stone-Hill-Rd_Louisville_KY_40214_M30526-45501",
    "zip": "40214",
    "cityState": "Louisville, KY"
  },
  {
    "row": 3820,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/4111-Pecunnie-Way_Louisville_KY_40218_M36591-53790",
    "permalink": "4111-Pecunnie-Way_Louisville_KY_40218_M36591-53790",
    "zip": "40218",
    "cityState": "Louisville, KY"
  },
  {
    "row": 3821,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/5103-Hunters-Point-Cir_Louisville_KY_40216_M31160-12124",
    "permalink": "5103-Hunters-Point-Cir_Louisville_KY_40216_M31160-12124",
    "zip": "40216",
    "cityState": "Louisville, KY"
  },
  {
    "row": 3822,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/404-Lantana-Park_Lexington_KY_40515_M37395-11696",
    "permalink": "404-Lantana-Park_Lexington_KY_40515_M37395-11696",
    "zip": "40515",
    "cityState": "Lexington, KY"
  },
  {
    "row": 3823,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/3609-Trail-Ridge-Rd_Louisville_KY_40241_M38757-01107",
    "permalink": "3609-Trail-Ridge-Rd_Louisville_KY_40241_M38757-01107",
    "zip": "40241",
    "cityState": "Louisville, KY"
  },
  {
    "row": 3824,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/9031-Lakewood-Dr_Louisville_KY_40272_M46138-50374",
    "permalink": "9031-Lakewood-Dr_Louisville_KY_40272_M46138-50374",
    "zip": "40272",
    "cityState": "Louisville, KY"
  },
  {
    "row": 3825,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/1112-Juniper-Springs-Dr_Louisville_KY_40242_M44396-72508",
    "permalink": "1112-Juniper-Springs-Dr_Louisville_KY_40242_M44396-72508",
    "zip": "40242",
    "cityState": "Louisville, KY"
  },
  {
    "row": 3826,
    "kw": "kitchenette",
    "url": "https://www.realtor.com/realestateandhomes-detail/10226-Park-Lake-Dr_Louisville_KY_40229_M41867-09944",
    "permalink": "10226-Park-Lake-Dr_Louisville_KY_40229_M41867-09944",
    "zip": "40229",
    "cityState": "Louisville, KY"
  }
];

  async function fetchPage(url) {
    for (let attempt = 0; attempt <= RETRY_WAITS.length; attempt++) {
      try {
        const res = await fetch(url, { credentials: "include", headers: { accept: "text/html" } });
        if (res.status === 429) {
          const wait = RETRY_WAITS[attempt] ?? 60000;
          console.warn(`  ⏳ 429 rate limit hit. Pausing ${wait/1000}s before retrying...`);
          await sleep(wait);
          continue;
        }
        if (!res.ok) return "";
        return await res.text();
      } catch (err) {
        if (attempt < RETRY_WAITS.length) { await sleep(5000); continue; }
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
        const prop = nd?.props?.pageProps?.initialReduxState?.propertyDetails
          ?? nd?.props?.pageProps?.propertyDetails;
        const text = prop?.description?.text;
        if (text && text.length > 25) return cleanText(text);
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
      /"description"\s*:\s*"((?:\\.|[^"\\]){30,})"/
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

  const items = ALL.slice(START, START + LIMIT);
  const total = items.length;
  const results = [];
  const failed = [];

  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    try {
      const html = await fetchPage(it.url);
      const desc = extractDesc(html);
      if (!desc) {
        console.warn(`[${i+1}/${total}] Row ${it.row} ✗ no description found`);
        failed.push(it);
      } else {
        const s = sentence(desc, it.kw);
        results.push({ row: it.row, kw: it.kw, sentence: s, url: it.url });
        console.log(`%c[${i+1}/${total}] Row ${it.row} ✓ "${s.slice(0,80)}..."`, "color:#10b981");
      }
    } catch (err) {
      console.error(`[${i+1}/${total}] Row ${it.row} Error:`, err.message);
      failed.push(it);
    }
    if (i < items.length - 1) await sleep(DELAY_MS);
  }

  console.log(`%c[DONE] Got ${results.length} / ${total} descriptions.`, "color:#3b82f6;font-size:14px;font-weight:bold");
  if (failed.length) {
    console.log(`%c${failed.length} listings failed: ${failed.map(f=>f.row).join(", ")}`, "color:#ef4444");
    window.__realtorFailed = failed;
  }

  const json = JSON.stringify(results, null, 2);
  window.__fixed = results;
  window.__json = json;
  try {
    await navigator.clipboard.writeText(json);
    console.log("%c[COPIED] JSON automatically copied to clipboard! Paste into chat.", "color:#10b981;font-size:14px;font-weight:bold");
  } catch {
    console.log("Run copy(window.__json) to copy results.");
  }
})();
