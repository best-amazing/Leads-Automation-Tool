// fix-realtor-descriptions.js — paste on https://www.realtor.com
// 346 listings. Paced same-origin fetch + Next.js / JSON-LD extraction.
//
// HOW TO USE:
//   1. Open https://www.realtor.com in Chrome.
//   2. F12 -> Console -> paste this script -> Enter.
//   3. It fetches each listing, extracts the full description and isolates the sentence.
//   4. When done, clean JSON is auto-copied to clipboard!
//   Tip: Set LIMIT = 50 below if you want to run in batches of 50.

(async () => {
  if (!location.hostname.includes("realtor.com")) {
    console.error("Please run this script while on https://www.realtor.com");
    return;
  }

  const DELAY_MS = 2500; // 2.5s pause between requests
  const RETRY_WAITS = [10000, 25000, 60000]; // wait on 429
  const START = 0;        // change to resume
  const LIMIT = Infinity; // set to 50 or 100 for smaller batches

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
    "row": 3012,
    "kw": "4 house",
    "url": "https://www.realtor.com/realestateandhomes-detail/4-House-Package_Lima_OH_45804_M99559-12850",
    "permalink": "4-House-Package_Lima_OH_45804_M99559-12850",
    "zip": "45804",
    "cityState": "Lima, OH"
  },
  {
    "row": 3215,
    "kw": "in law",
    "url": "https://www.realtor.com/realestateandhomes-detail/11980-Deeter-Rd_Bradford_OH_45308_M39545-06562",
    "permalink": "11980-Deeter-Rd_Bradford_OH_45308_M39545-06562",
    "zip": "45308",
    "cityState": "Bradford, OH"
  },
  {
    "row": 3216,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/9790-Buckeye-Dr_Huntsville_OH_43324_M45671-34075",
    "permalink": "9790-Buckeye-Dr_Huntsville_OH_43324_M45671-34075",
    "zip": "43324",
    "cityState": "Huntsville, OH"
  },
  {
    "row": 3217,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/6643-Burdett-Rd_Wadsworth_OH_44281_M46095-24590",
    "permalink": "6643-Burdett-Rd_Wadsworth_OH_44281_M46095-24590",
    "zip": "44281",
    "cityState": "Wadsworth, OH"
  },
  {
    "row": 3218,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/5216-East-Blvd-NW_Canton_OH_44718_M39685-99386",
    "permalink": "5216-East-Blvd-NW_Canton_OH_44718_M39685-99386",
    "zip": "44718",
    "cityState": "Canton, OH"
  },
  {
    "row": 3219,
    "kw": "quarter",
    "url": "https://www.realtor.com/realestateandhomes-detail/13152-Kensington-Dr_Grafton_OH_44044_M35938-71961",
    "permalink": "13152-Kensington-Dr_Grafton_OH_44044_M35938-71961",
    "zip": "44044",
    "cityState": "Grafton, OH"
  },
  {
    "row": 3220,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/21887-Byron-Rd_Shaker-Heights_OH_44122_M49043-01223",
    "permalink": "21887-Byron-Rd_Shaker-Heights_OH_44122_M49043-01223",
    "zip": "44122",
    "cityState": "Shaker Heights, OH"
  },
  {
    "row": 3221,
    "kw": "living quarters",
    "url": "https://www.realtor.com/realestateandhomes-detail/4541-Dobbins-Rd_Poland_OH_44514_M30792-64115",
    "permalink": "4541-Dobbins-Rd_Poland_OH_44514_M30792-64115",
    "zip": "44514",
    "cityState": "Poland, OH"
  },
  {
    "row": 3222,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/673-Township-Road-158_Chesapeake_OH_45619_M90955-44339",
    "permalink": "673-Township-Road-158_Chesapeake_OH_45619_M90955-44339",
    "zip": "45619",
    "cityState": "Chesapeake, OH"
  },
  {
    "row": 3223,
    "kw": "in-laws",
    "url": "https://www.realtor.com/realestateandhomes-detail/1750-County-Road-173_West-Liberty_OH_43357_M46699-88077",
    "permalink": "1750-County-Road-173_West-Liberty_OH_43357_M46699-88077",
    "zip": "43357",
    "cityState": "West Liberty, OH"
  },
  {
    "row": 3224,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/1043-N-Honeytown-Rd_Wooster_OH_44691_M41661-18328",
    "permalink": "1043-N-Honeytown-Rd_Wooster_OH_44691_M41661-18328",
    "zip": "44691",
    "cityState": "Wooster, OH"
  },
  {
    "row": 3225,
    "kw": "quarter",
    "url": "https://www.realtor.com/realestateandhomes-detail/5010-Narrows-Rd_Frazeysburg_OH_43822_M30323-50267",
    "permalink": "5010-Narrows-Rd_Frazeysburg_OH_43822_M30323-50267",
    "zip": "43822",
    "cityState": "Frazeysburg, OH"
  },
  {
    "row": 3226,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/9530-Rainbow-Ln_North-Royalton_OH_44133_M42037-11134",
    "permalink": "9530-Rainbow-Ln_North-Royalton_OH_44133_M42037-11134",
    "zip": "44133",
    "cityState": "North Royalton, OH"
  },
  {
    "row": 3227,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/5629-N-Island-Dr-NW_Canton_OH_44718_M42973-62770",
    "permalink": "5629-N-Island-Dr-NW_Canton_OH_44718_M42973-62770",
    "zip": "44718",
    "cityState": "Canton, OH"
  },
  {
    "row": 3228,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/558-Thornberry-Trl_North-Lima_OH_44452_M38296-62506",
    "permalink": "558-Thornberry-Trl_North-Lima_OH_44452_M38296-62506",
    "zip": "44452",
    "cityState": "North Lima, OH"
  },
  {
    "row": 3229,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/3155-Cottonwood-Ct-NE_Millersport_OH_43046_M47163-17288",
    "permalink": "3155-Cottonwood-Ct-NE_Millersport_OH_43046_M47163-17288",
    "zip": "43046",
    "cityState": "Millersport, OH"
  },
  {
    "row": 3230,
    "kw": "quarter",
    "url": "https://www.realtor.com/realestateandhomes-detail/37860-Avalon-Dr_North-Ridgeville_OH_44039_M42555-03945",
    "permalink": "37860-Avalon-Dr_North-Ridgeville_OH_44039_M42555-03945",
    "zip": "44039",
    "cityState": "North Ridgeville, OH"
  },
  {
    "row": 3231,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/9416-State-Route-60_Wakeman_OH_44889_M42672-27128",
    "permalink": "9416-State-Route-60_Wakeman_OH_44889_M42672-27128",
    "zip": "44889",
    "cityState": "Wakeman, OH"
  },
  {
    "row": 3232,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/523-Newport-Rd_Xenia_OH_45385_M90613-14084",
    "permalink": "523-Newport-Rd_Xenia_OH_45385_M90613-14084",
    "zip": "45385",
    "cityState": "Xenia, OH"
  },
  {
    "row": 3233,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/593-Silvercrest-Dr_Wadsworth_OH_44281_M49995-66760",
    "permalink": "593-Silvercrest-Dr_Wadsworth_OH_44281_M49995-66760",
    "zip": "44281",
    "cityState": "Wadsworth, OH"
  },
  {
    "row": 3234,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/4643-Darla-Ct_Indianapolis_IN_46239_M91768-64157",
    "permalink": "4643-Darla-Ct_Indianapolis_IN_46239_M91768-64157",
    "zip": "46239",
    "cityState": "Indianapolis, IN"
  },
  {
    "row": 3235,
    "kw": "quarter",
    "url": "https://www.realtor.com/realestateandhomes-detail/370-W-52nd-St_Indianapolis_IN_46208_M36158-97570",
    "permalink": "370-W-52nd-St_Indianapolis_IN_46208_M36158-97570",
    "zip": "46208",
    "cityState": "Indianapolis, IN"
  },
  {
    "row": 3236,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/7020-Eastwick-Ln_Indianapolis_IN_46256_M33896-54382",
    "permalink": "7020-Eastwick-Ln_Indianapolis_IN_46256_M33896-54382",
    "zip": "46256",
    "cityState": "Indianapolis, IN"
  },
  {
    "row": 3237,
    "kw": "main residence",
    "url": "https://www.realtor.com/realestateandhomes-detail/17584-Mississippi-St_Lowell_IN_46356_M41558-00339",
    "permalink": "17584-Mississippi-St_Lowell_IN_46356_M41558-00339",
    "zip": "46356",
    "cityState": "Lowell, IN"
  },
  {
    "row": 3238,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/3667-N-Ramsgate-Rd_Martinsville_IN_46151_M31843-50648",
    "permalink": "3667-N-Ramsgate-Rd_Martinsville_IN_46151_M31843-50648",
    "zip": "46151",
    "cityState": "Martinsville, IN"
  },
  {
    "row": 3239,
    "kw": "quarter",
    "url": "https://www.realtor.com/realestateandhomes-detail/502-Gentile-Ct_Valparaiso_IN_46385_M43335-93001",
    "permalink": "502-Gentile-Ct_Valparaiso_IN_46385_M43335-93001",
    "zip": "46385",
    "cityState": "Valparaiso, IN"
  },
  {
    "row": 3240,
    "kw": "quarter",
    "url": "https://www.realtor.com/realestateandhomes-detail/2445-N-110-W_Angola_IN_46703_M46509-89936",
    "permalink": "2445-N-110-W_Angola_IN_46703_M46509-89936",
    "zip": "46703",
    "cityState": "Angola, IN"
  },
  {
    "row": 3241,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/9962-Mosaic-Blue-Way_Indianapolis_IN_46239_M92143-76759",
    "permalink": "9962-Mosaic-Blue-Way_Indianapolis_IN_46239_M92143-76759",
    "zip": "46239",
    "cityState": "Indianapolis, IN"
  },
  {
    "row": 3242,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/660-N-700-W_Hobart_IN_46342_M49069-91463",
    "permalink": "660-N-700-W_Hobart_IN_46342_M49069-91463",
    "zip": "46342",
    "cityState": "Hobart, IN"
  },
  {
    "row": 3243,
    "kw": "quarter",
    "url": "https://www.realtor.com/realestateandhomes-detail/1920-Falcon-Rdg_Waterloo_IA_50701_M77193-39693",
    "permalink": "1920-Falcon-Rdg_Waterloo_IA_50701_M77193-39693",
    "zip": "50701",
    "cityState": "Waterloo, IA"
  },
  {
    "row": 3244,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/7-Woodbine-Rd_Mason-City_IA_50401_M72655-87192",
    "permalink": "7-Woodbine-Rd_Mason-City_IA_50401_M72655-87192",
    "zip": "50401",
    "cityState": "Mason City, IA"
  },
  {
    "row": 3245,
    "kw": "private entrance",
    "url": "https://www.realtor.com/realestateandhomes-detail/813-W-Washington-Ave_Polk-City_IA_50226_M87863-04746",
    "permalink": "813-W-Washington-Ave_Polk-City_IA_50226_M87863-04746",
    "zip": "50226",
    "cityState": "Polk City, IA"
  },
  {
    "row": 3246,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/1811-Highway-5_Albia_IA_52531_M91876-48836",
    "permalink": "1811-Highway-5_Albia_IA_52531_M91876-48836",
    "zip": "52531",
    "cityState": "Albia, IA"
  },
  {
    "row": 3247,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/929-S-Jackson-St_Boone_IA_50036_M87912-19293",
    "permalink": "929-S-Jackson-St_Boone_IA_50036_M87912-19293",
    "zip": "50036",
    "cityState": "Boone, IA"
  },
  {
    "row": 3248,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/10501-Cindy-Jo-Ave_Huntley_IL_60142_M89155-95127",
    "permalink": "10501-Cindy-Jo-Ave_Huntley_IL_60142_M89155-95127",
    "zip": "60142",
    "cityState": "Huntley, IL"
  },
  {
    "row": 3249,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/2523-Forest-Ct_Lindenhurst_IL_60046_M86253-56961",
    "permalink": "2523-Forest-Ct_Lindenhurst_IL_60046_M86253-56961",
    "zip": "60046",
    "cityState": "Lindenhurst, IL"
  },
  {
    "row": 3250,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/17627-65th-Ave_Tinley-Park_IL_60477_M75629-89806",
    "permalink": "17627-65th-Ave_Tinley-Park_IL_60477_M75629-89806",
    "zip": "60477",
    "cityState": "Tinley Park, IL"
  },
  {
    "row": 3251,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/3625-Willow-Spg_Lexington_KY_40509_M45836-71197",
    "permalink": "3625-Willow-Spg_Lexington_KY_40509_M45836-71197",
    "zip": "40509",
    "cityState": "Lexington, KY"
  },
  {
    "row": 3252,
    "kw": "living quarters",
    "url": "https://www.realtor.com/realestateandhomes-detail/3386-Menoher-Blvd_Johnstown_PA_15905_M35237-18533",
    "permalink": "3386-Menoher-Blvd_Johnstown_PA_15905_M35237-18533",
    "zip": "15905",
    "cityState": "Johnstown, PA"
  },
  {
    "row": 3253,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/168-Leslie-Rd_Greensboro_PA_15338_M38080-06925",
    "permalink": "168-Leslie-Rd_Greensboro_PA_15338_M38080-06925",
    "zip": "15338",
    "cityState": "Greensboro, PA"
  },
  {
    "row": 3254,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/8926-E-89th-St_Kansas-City_MO_64138_M75873-36480",
    "permalink": "8926-E-89th-St_Kansas-City_MO_64138_M75873-36480",
    "zip": "64138",
    "cityState": "Kansas City, MO"
  },
  {
    "row": 3255,
    "kw": "living quarters",
    "url": "https://www.realtor.com/realestateandhomes-detail/8965-Old-Jackson-Rd_Fredericktown_MO_63645_M95119-50763",
    "permalink": "8965-Old-Jackson-Rd_Fredericktown_MO_63645_M95119-50763",
    "zip": "63645",
    "cityState": "Fredericktown, MO"
  },
  {
    "row": 3256,
    "kw": "quarter",
    "url": "https://www.realtor.com/realestateandhomes-detail/7312-Hedges-Ave_Raytown_MO_64133_M87448-13505",
    "permalink": "7312-Hedges-Ave_Raytown_MO_64133_M87448-13505",
    "zip": "64133",
    "cityState": "Raytown, MO"
  },
  {
    "row": 3257,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/25998-Hemlock-Rd_Bevier_MO_63532_M84511-04377",
    "permalink": "25998-Hemlock-Rd_Bevier_MO_63532_M84511-04377",
    "zip": "63532",
    "cityState": "Bevier, MO"
  },
  {
    "row": 3258,
    "kw": "quarter",
    "url": "https://www.realtor.com/realestateandhomes-detail/69-Riverwood-Estates-Blvd_Florissant_MO_63031_M73136-45952",
    "permalink": "69-Riverwood-Estates-Blvd_Florissant_MO_63031_M73136-45952",
    "zip": "63031",
    "cityState": "Florissant, MO"
  },
  {
    "row": 3259,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/83-Bluebell-Ln_Doniphan_MO_63935_M94518-46660",
    "permalink": "83-Bluebell-Ln_Doniphan_MO_63935_M94518-46660",
    "zip": "63935",
    "cityState": "Doniphan, MO"
  },
  {
    "row": 3260,
    "kw": "quarter",
    "url": "https://www.realtor.com/realestateandhomes-detail/4923-E-Concord-Rd_Saint-Louis_MO_63128_M86284-55231",
    "permalink": "4923-E-Concord-Rd_Saint-Louis_MO_63128_M86284-55231",
    "zip": "63128",
    "cityState": "Saint Louis, MO"
  },
  {
    "row": 3261,
    "kw": "two homes",
    "url": "https://www.realtor.com/realestateandhomes-detail/9662-Mesa-Dr_Saint-Louis_MO_63132_M74945-18390",
    "permalink": "9662-Mesa-Dr_Saint-Louis_MO_63132_M74945-18390",
    "zip": "63132",
    "cityState": "Saint Louis, MO"
  },
  {
    "row": 3262,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/1822-E-133rd-St_Grandview_MO_64030_M85506-61093",
    "permalink": "1822-E-133rd-St_Grandview_MO_64030_M85506-61093",
    "zip": "64030",
    "cityState": "Grandview, MO"
  },
  {
    "row": 3263,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/11219-E-47th-Ter_Kansas-City_MO_64133_M88640-55075",
    "permalink": "11219-E-47th-Ter_Kansas-City_MO_64133_M88640-55075",
    "zip": "64133",
    "cityState": "Kansas City, MO"
  },
  {
    "row": 3264,
    "kw": "quarter",
    "url": "https://www.realtor.com/realestateandhomes-detail/6005-Laurel-Ave_Raytown_MO_64133_M70620-59202",
    "permalink": "6005-Laurel-Ave_Raytown_MO_64133_M70620-59202",
    "zip": "64133",
    "cityState": "Raytown, MO"
  },
  {
    "row": 3265,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/11935-Woodedvalley-Ct_Maryland-Heights_MO_63043_M88045-62183",
    "permalink": "11935-Woodedvalley-Ct_Maryland-Heights_MO_63043_M88045-62183",
    "zip": "63043",
    "cityState": "Maryland Heights, MO"
  },
  {
    "row": 3266,
    "kw": "private entrance",
    "url": "https://www.realtor.com/realestateandhomes-detail/221-Wilshire-Blvd_Liberty_MO_64068_M76053-31192",
    "permalink": "221-Wilshire-Blvd_Liberty_MO_64068_M76053-31192",
    "zip": "64068",
    "cityState": "Liberty, MO"
  },
  {
    "row": 3267,
    "kw": "living quarters",
    "url": "https://www.realtor.com/realestateandhomes-detail/12813-Craig-Ave_Grandview_MO_64030_M89254-56569",
    "permalink": "12813-Craig-Ave_Grandview_MO_64030_M89254-56569",
    "zip": "64030",
    "cityState": "Grandview, MO"
  },
  {
    "row": 3268,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/5207-Spring-Ave_Kansas-City_MO_64133_M76014-14080",
    "permalink": "5207-Spring-Ave_Kansas-City_MO_64133_M76014-14080",
    "zip": "64133",
    "cityState": "Kansas City, MO"
  },
  {
    "row": 3269,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/639-Olivia-Dr_Cape-Girardeau_MO_63701_M82545-95593",
    "permalink": "639-Olivia-Dr_Cape-Girardeau_MO_63701_M82545-95593",
    "zip": "63701",
    "cityState": "Cape Girardeau, MO"
  },
  {
    "row": 3270,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/1625-Rue-Orleans_Bonne-Terre_MO_63628_M71479-89756",
    "permalink": "1625-Rue-Orleans_Bonne-Terre_MO_63628_M71479-89756",
    "zip": "63628",
    "cityState": "Bonne Terre, MO"
  },
  {
    "row": 3271,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/12109-E-49th-Ter_Kansas-City_MO_64133_M73249-75318",
    "permalink": "12109-E-49th-Ter_Kansas-City_MO_64133_M73249-75318",
    "zip": "64133",
    "cityState": "Kansas City, MO"
  },
  {
    "row": 3272,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/1603-Ronny-Dr_De-Soto_MO_63020_M76900-57682",
    "permalink": "1603-Ronny-Dr_De-Soto_MO_63020_M76900-57682",
    "zip": "63020",
    "cityState": "De Soto, MO"
  },
  {
    "row": 3273,
    "kw": "quarter",
    "url": "https://www.realtor.com/realestateandhomes-detail/1613-N-Glen-Ellyn-St_Independence_MO_64056_M76716-56713",
    "permalink": "1613-N-Glen-Ellyn-St_Independence_MO_64056_M76716-56713",
    "zip": "64056",
    "cityState": "Independence, MO"
  },
  {
    "row": 3274,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/822-Sheraton-Ln_Herculaneum_MO_63048_M85168-65591",
    "permalink": "822-Sheraton-Ln_Herculaneum_MO_63048_M85168-65591",
    "zip": "63048",
    "cityState": "Herculaneum, MO"
  },
  {
    "row": 3275,
    "kw": "living quarters",
    "url": "https://www.realtor.com/realestateandhomes-detail/1309-S-35th-St_Saint-Joseph_MO_64507_M74860-89132",
    "permalink": "1309-S-35th-St_Saint-Joseph_MO_64507_M74860-89132",
    "zip": "64507",
    "cityState": "Saint Joseph, MO"
  },
  {
    "row": 3276,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/209-N-Mitchell-St_Alma_MO_64001_M89282-34394",
    "permalink": "209-N-Mitchell-St_Alma_MO_64001_M89282-34394",
    "zip": "64001",
    "cityState": "Alma, MO"
  },
  {
    "row": 3277,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/7-Country-Club-Ter_Lexington_MO_64067_M88841-48784",
    "permalink": "7-Country-Club-Ter_Lexington_MO_64067_M88841-48784",
    "zip": "64067",
    "cityState": "Lexington, MO"
  },
  {
    "row": 3278,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/6718-NW-Brink-St_Kansas-City_MO_64152_M85508-76465",
    "permalink": "6718-NW-Brink-St_Kansas-City_MO_64152_M85508-76465",
    "zip": "64152",
    "cityState": "Kansas City, MO"
  },
  {
    "row": 3279,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/344-Fairview-Dr_Union_MO_63084_M73922-90389",
    "permalink": "344-Fairview-Dr_Union_MO_63084_M73922-90389",
    "zip": "63084",
    "cityState": "Union, MO"
  },
  {
    "row": 3280,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/20599-Mink-Dr_Neosho_MO_64850_M77253-27036",
    "permalink": "20599-Mink-Dr_Neosho_MO_64850_M77253-27036",
    "zip": "64850",
    "cityState": "Neosho, MO"
  },
  {
    "row": 3281,
    "kw": "living quarters",
    "url": "https://www.realtor.com/realestateandhomes-detail/2722-Bellflower-Ct_Dardenne-Prairie_MO_63368_M81422-32662",
    "permalink": "2722-Bellflower-Ct_Dardenne-Prairie_MO_63368_M81422-32662",
    "zip": "63368",
    "cityState": "Dardenne Prairie, MO"
  },
  {
    "row": 3282,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/945-SW-Daney-Cir_Lees-Summit_MO_64081_M78879-72211",
    "permalink": "945-SW-Daney-Cir_Lees-Summit_MO_64081_M78879-72211",
    "zip": "64081",
    "cityState": "Lees Summit, MO"
  },
  {
    "row": 3283,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/3422-Vandorn-Rd_Beaver-Crossing_NE_68313_M77720-63878",
    "permalink": "3422-Vandorn-Rd_Beaver-Crossing_NE_68313_M77720-63878",
    "zip": "68313",
    "cityState": "Beaver Crossing, NE"
  },
  {
    "row": 3284,
    "kw": "living quarters",
    "url": "https://www.realtor.com/realestateandhomes-detail/915-Woodcrest-Ct_York_NE_68467_M79776-60083",
    "permalink": "915-Woodcrest-Ct_York_NE_68467_M79776-60083",
    "zip": "68467",
    "cityState": "York, NE"
  },
  {
    "row": 3285,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/1909-1911-E-Front-St_Galena_KS_66739_M94819-01414",
    "permalink": "1909-1911-E-Front-St_Galena_KS_66739_M94819-01414",
    "zip": "66739",
    "cityState": "Galena, KS"
  },
  {
    "row": 3286,
    "kw": "quarter",
    "url": "https://www.realtor.com/realestateandhomes-detail/1627-E-Glenn-Dr_Lawrence_KS_66044_M84859-03064",
    "permalink": "1627-E-Glenn-Dr_Lawrence_KS_66044_M84859-03064",
    "zip": "66044",
    "cityState": "Lawrence, KS"
  },
  {
    "row": 3287,
    "kw": "living quarters",
    "url": "https://www.realtor.com/realestateandhomes-detail/220-W-Garfield-St_Iola_KS_66749_M77765-25581",
    "permalink": "220-W-Garfield-St_Iola_KS_66749_M77765-25581",
    "zip": "66749",
    "cityState": "Iola, KS"
  },
  {
    "row": 3288,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/1128-Thompson-St_Emporia_KS_66801_M73418-30742",
    "permalink": "1128-Thompson-St_Emporia_KS_66801_M73418-30742",
    "zip": "66801",
    "cityState": "Emporia, KS"
  },
  {
    "row": 3289,
    "kw": "second home",
    "url": "https://www.realtor.com/realestateandhomes-detail/30916-S-Auburn-Rd_Osage-City_KS_66523_M84331-23728",
    "permalink": "30916-S-Auburn-Rd_Osage-City_KS_66523_M84331-23728",
    "zip": "66523",
    "cityState": "Osage City, KS"
  },
  {
    "row": 3290,
    "kw": "quarter",
    "url": "https://www.realtor.com/realestateandhomes-detail/7436-Oakland-Ave_Kansas-City_KS_66112_M87180-02385",
    "permalink": "7436-Oakland-Ave_Kansas-City_KS_66112_M87180-02385",
    "zip": "66112",
    "cityState": "Kansas City, KS"
  },
  {
    "row": 3291,
    "kw": "main house",
    "url": "https://www.realtor.com/realestateandhomes-detail/10132-Hickory-Rd_Ozawkie_KS_66070_M84760-53269",
    "permalink": "10132-Hickory-Rd_Ozawkie_KS_66070_M84760-53269",
    "zip": "66070",
    "cityState": "Ozawkie, KS"
  },
  {
    "row": 3292,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/8200-Wood-Ave_Kansas-City_KS_66112_M72331-40907",
    "permalink": "8200-Wood-Ave_Kansas-City_KS_66112_M72331-40907",
    "zip": "66112",
    "cityState": "Kansas City, KS"
  },
  {
    "row": 3293,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/5221-Swartz-Rd_Kansas-City_KS_66106_M88399-36549",
    "permalink": "5221-Swartz-Rd_Kansas-City_KS_66106_M88399-36549",
    "zip": "66106",
    "cityState": "Kansas City, KS"
  },
  {
    "row": 3294,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/15125-W-132nd-Pl_Olathe_KS_66062_M83623-81293",
    "permalink": "15125-W-132nd-Pl_Olathe_KS_66062_M83623-81293",
    "zip": "66062",
    "cityState": "Olathe, KS"
  },
  {
    "row": 3295,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/21806-W-53rd-St_Shawnee_KS_66226_M80957-33356",
    "permalink": "21806-W-53rd-St_Shawnee_KS_66226_M80957-33356",
    "zip": "66226",
    "cityState": "Shawnee, KS"
  },
  {
    "row": 3296,
    "kw": "living quarters",
    "url": "https://www.realtor.com/realestateandhomes-detail/43-NW-Coal-Valley-Rd_Cherokee_KS_66724_M78676-46312",
    "permalink": "43-NW-Coal-Valley-Rd_Cherokee_KS_66724_M78676-46312",
    "zip": "66724",
    "cityState": "Cherokee, KS"
  },
  {
    "row": 3297,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/12113-Pebble-Beach-Dr_Kansas-City_KS_66109_M88056-89148",
    "permalink": "12113-Pebble-Beach-Dr_Kansas-City_KS_66109_M88056-89148",
    "zip": "66109",
    "cityState": "Kansas City, KS"
  },
  {
    "row": 3298,
    "kw": "main house",
    "url": "https://www.realtor.com/realestateandhomes-detail/9329-NW-Wilson-Rd_Topeka_KS_66618_M77330-05411",
    "permalink": "9329-NW-Wilson-Rd_Topeka_KS_66618_M77330-05411",
    "zip": "66618",
    "cityState": "Topeka, KS"
  },
  {
    "row": 3299,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/125-Hunter-Dr_Manhattan_KS_66503_M72151-94772",
    "permalink": "125-Hunter-Dr_Manhattan_KS_66503_M72151-94772",
    "zip": "66503",
    "cityState": "Manhattan, KS"
  },
  {
    "row": 3300,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/1827-Denholm-Dr_Manhattan_KS_66503_M87573-43573",
    "permalink": "1827-Denholm-Dr_Manhattan_KS_66503_M87573-43573",
    "zip": "66503",
    "cityState": "Manhattan, KS"
  },
  {
    "row": 3301,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/2048-Huntington-Rd_Emporia_KS_66801_M71834-50486",
    "permalink": "2048-Huntington-Rd_Emporia_KS_66801_M71834-50486",
    "zip": "66801",
    "cityState": "Emporia, KS"
  },
  {
    "row": 3302,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/8622-Talon-Dr_Manhattan_KS_66502_M83528-43841",
    "permalink": "8622-Talon-Dr_Manhattan_KS_66502_M83528-43841",
    "zip": "66502",
    "cityState": "Manhattan, KS"
  },
  {
    "row": 3303,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/3539-NW-45th-Ct_Topeka_KS_66618_M77456-00290",
    "permalink": "3539-NW-45th-Ct_Topeka_KS_66618_M77456-00290",
    "zip": "66618",
    "cityState": "Topeka, KS"
  },
  {
    "row": 3304,
    "kw": "living quarters",
    "url": "https://www.realtor.com/realestateandhomes-detail/1050-Road-F_Emporia_KS_66801_M73746-24771",
    "permalink": "1050-Road-F_Emporia_KS_66801_M73746-24771",
    "zip": "66801",
    "cityState": "Emporia, KS"
  },
  {
    "row": 3305,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/1029-S-Denman-Ave_Chanute_KS_66720_M81368-88193",
    "permalink": "1029-S-Denman-Ave_Chanute_KS_66720_M81368-88193",
    "zip": "66720",
    "cityState": "Chanute, KS"
  },
  {
    "row": 3306,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/1307-6th-St_Wamego_KS_66547_M82461-88713",
    "permalink": "1307-6th-St_Wamego_KS_66547_M82461-88713",
    "zip": "66547",
    "cityState": "Wamego, KS"
  },
  {
    "row": 3307,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/402-Lees-Circle-Dr_Fort-Scott_KS_66701_M77771-14713",
    "permalink": "402-Lees-Circle-Dr_Fort-Scott_KS_66701_M77771-14713",
    "zip": "66701",
    "cityState": "Fort Scott, KS"
  },
  {
    "row": 3308,
    "kw": "private entrance",
    "url": "https://www.realtor.com/realestateandhomes-detail/12616-W-77th-St_Lenexa_KS_66216_M75567-32030",
    "permalink": "12616-W-77th-St_Lenexa_KS_66216_M75567-32030",
    "zip": "66216",
    "cityState": "Lenexa, KS"
  },
  {
    "row": 3309,
    "kw": "main home",
    "url": "https://www.realtor.com/realestateandhomes-detail/5120-SW-10th-St_Columbus_KS_66725_M73854-96583",
    "permalink": "5120-SW-10th-St_Columbus_KS_66725_M73854-96583",
    "zip": "66725",
    "cityState": "Columbus, KS"
  },
  {
    "row": 3310,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/11009-W-131st-St_Overland-Park_KS_66213_M81509-74750",
    "permalink": "11009-W-131st-St_Overland-Park_KS_66213_M81509-74750",
    "zip": "66213",
    "cityState": "Overland Park, KS"
  },
  {
    "row": 3311,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/12715-S-Hagan-Ct_Olathe_KS_66062_M76411-76656",
    "permalink": "12715-S-Hagan-Ct_Olathe_KS_66062_M76411-76656",
    "zip": "66062",
    "cityState": "Olathe, KS"
  },
  {
    "row": 3312,
    "kw": "main residence",
    "url": "https://www.realtor.com/realestateandhomes-detail/2209-S-Scarborough-St_Olathe_KS_66062_M70364-36313",
    "permalink": "2209-S-Scarborough-St_Olathe_KS_66062_M70364-36313",
    "zip": "66062",
    "cityState": "Olathe, KS"
  },
  {
    "row": 3313,
    "kw": "living quarters",
    "url": "https://www.realtor.com/realestateandhomes-detail/21714-W-96th-St_Lenexa_KS_66220_M82969-93443",
    "permalink": "21714-W-96th-St_Lenexa_KS_66220_M82969-93443",
    "zip": "66220",
    "cityState": "Lenexa, KS"
  },
  {
    "row": 3314,
    "kw": "living quarters",
    "url": "https://www.realtor.com/realestateandhomes-detail/201-Raywood-Ct_Nashville_TN_37211_M75854-30812",
    "permalink": "201-Raywood-Ct_Nashville_TN_37211_M75854-30812",
    "zip": "37211",
    "cityState": "Nashville, TN"
  },
  {
    "row": 3315,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/1135-Cherbron-Dr_Nashville_TN_37207_M70087-91619",
    "permalink": "1135-Cherbron-Dr_Nashville_TN_37207_M70087-91619",
    "zip": "37207",
    "cityState": "Nashville, TN"
  },
  {
    "row": 3316,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/3840-Lake-Aire-Dr_Nashville_TN_37217_M71653-17321",
    "permalink": "3840-Lake-Aire-Dr_Nashville_TN_37217_M71653-17321",
    "zip": "37217",
    "cityState": "Nashville, TN"
  },
  {
    "row": 3317,
    "kw": "in law",
    "url": "https://www.realtor.com/realestateandhomes-detail/200D-Sunset-Dr_Nashville_TN_37207_M96852-86946",
    "permalink": "200D-Sunset-Dr_Nashville_TN_37207_M96852-86946",
    "zip": "37207",
    "cityState": "Nashville, TN"
  },
  {
    "row": 3318,
    "kw": "main home",
    "url": "https://www.realtor.com/realestateandhomes-detail/3817-Sam-Boney-Dr_Nashville_TN_37211_M76615-48502",
    "permalink": "3817-Sam-Boney-Dr_Nashville_TN_37211_M76615-48502",
    "zip": "37211",
    "cityState": "Nashville, TN"
  },
  {
    "row": 3319,
    "kw": "second home",
    "url": "https://www.realtor.com/realestateandhomes-detail/1413-Porter-Rd_Nashville_TN_37206_M96228-02950",
    "permalink": "1413-Porter-Rd_Nashville_TN_37206_M96228-02950",
    "zip": "37206",
    "cityState": "Nashville, TN"
  },
  {
    "row": 3320,
    "kw": "multi generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/745-Goodpasture-Ter_Nashville_TN_37221_M76716-48459",
    "permalink": "745-Goodpasture-Ter_Nashville_TN_37221_M76716-48459",
    "zip": "37221",
    "cityState": "Nashville, TN"
  },
  {
    "row": 3321,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/1163-Fitzpatrick-Rd_Nashville_TN_37214_M80114-40178",
    "permalink": "1163-Fitzpatrick-Rd_Nashville_TN_37214_M80114-40178",
    "zip": "37214",
    "cityState": "Nashville, TN"
  },
  {
    "row": 3322,
    "kw": "same lot",
    "url": "https://www.realtor.com/realestateandhomes-detail/1923-Britt-Pl-A_Nashville_TN_37208_M97426-26332",
    "permalink": "1923-Britt-Pl-A_Nashville_TN_37208_M97426-26332",
    "zip": "37208",
    "cityState": "Nashville, TN"
  },
  {
    "row": 3323,
    "kw": "ADU",
    "url": "https://www.realtor.com/realestateandhomes-detail/2169-Delowe-Dr_Atlanta_GA_30344_M58913-49349",
    "permalink": "2169-Delowe-Dr_Atlanta_GA_30344_M58913-49349",
    "zip": "30344",
    "cityState": "Atlanta, GA"
  },
  {
    "row": 3324,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/2641-Hedgewood-Ln-NW_Atlanta_GA_30311_M52747-86439",
    "permalink": "2641-Hedgewood-Ln-NW_Atlanta_GA_30311_M52747-86439",
    "zip": "30311",
    "cityState": "Atlanta, GA"
  },
  {
    "row": 3325,
    "kw": "ADU",
    "url": "https://www.realtor.com/realestateandhomes-detail/2963-Redwine-Rd_East-Point_GA_30344_M56050-30924",
    "permalink": "2963-Redwine-Rd_East-Point_GA_30344_M56050-30924",
    "zip": "30344",
    "cityState": "East Point, GA"
  },
  {
    "row": 3326,
    "kw": "private entrance",
    "url": "https://www.realtor.com/realestateandhomes-detail/1585-Ezra-Church-Dr-NW_Atlanta_GA_30314_M51456-01864",
    "permalink": "1585-Ezra-Church-Dr-NW_Atlanta_GA_30314_M51456-01864",
    "zip": "30314",
    "cityState": "Atlanta, GA"
  },
  {
    "row": 3327,
    "kw": "ADU",
    "url": "https://www.realtor.com/realestateandhomes-detail/664-Clover-St-SW_Atlanta_GA_30310_M64565-12220",
    "permalink": "664-Clover-St-SW_Atlanta_GA_30310_M64565-12220",
    "zip": "30310",
    "cityState": "Atlanta, GA"
  },
  {
    "row": 3328,
    "kw": "private entrance",
    "url": "https://www.realtor.com/realestateandhomes-detail/2368-Jefferson-Ter_East-Point_GA_30344_M51603-81922",
    "permalink": "2368-Jefferson-Ter_East-Point_GA_30344_M51603-81922",
    "zip": "30344",
    "cityState": "East Point, GA"
  },
  {
    "row": 3329,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/1849-Pinedale-Dr-NW_Atlanta_GA_30314_M67784-15432",
    "permalink": "1849-Pinedale-Dr-NW_Atlanta_GA_30314_M67784-15432",
    "zip": "30314",
    "cityState": "Atlanta, GA"
  },
  {
    "row": 3330,
    "kw": "ADU",
    "url": "https://www.realtor.com/realestateandhomes-detail/2597-Ivydale-Dr-SW_Atlanta_GA_30311_M64547-32901",
    "permalink": "2597-Ivydale-Dr-SW_Atlanta_GA_30311_M64547-32901",
    "zip": "30311",
    "cityState": "Atlanta, GA"
  },
  {
    "row": 3331,
    "kw": "main residence",
    "url": "https://www.realtor.com/realestateandhomes-detail/2940-Harris-St_East-Point_GA_30344_M65682-86080",
    "permalink": "2940-Harris-St_East-Point_GA_30344_M65682-86080",
    "zip": "30344",
    "cityState": "East Point, GA"
  },
  {
    "row": 3332,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/2639-Rollingwood-Ln-SE_Atlanta_GA_30316_M59985-30755",
    "permalink": "2639-Rollingwood-Ln-SE_Atlanta_GA_30316_M59985-30755",
    "zip": "30316",
    "cityState": "Atlanta, GA"
  },
  {
    "row": 3333,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/3155-Delmar-Ln-NW_Atlanta_GA_30311_M53514-02068",
    "permalink": "3155-Delmar-Ln-NW_Atlanta_GA_30311_M53514-02068",
    "zip": "30311",
    "cityState": "Atlanta, GA"
  },
  {
    "row": 3334,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/2773-Fairlane-Dr-SE_Atlanta_GA_30354_M64411-95918",
    "permalink": "2773-Fairlane-Dr-SE_Atlanta_GA_30354_M64411-95918",
    "zip": "30354",
    "cityState": "Atlanta, GA"
  },
  {
    "row": 3335,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/1991-Sandlake-Dr-SW_Atlanta_GA_30331_M60479-01128",
    "permalink": "1991-Sandlake-Dr-SW_Atlanta_GA_30331_M60479-01128",
    "zip": "30331",
    "cityState": "Atlanta, GA"
  },
  {
    "row": 3336,
    "kw": "second home",
    "url": "https://www.realtor.com/realestateandhomes-detail/221-Napoleon-Dr-SW_Atlanta_GA_30314_M52172-15633",
    "permalink": "221-Napoleon-Dr-SW_Atlanta_GA_30314_M52172-15633",
    "zip": "30314",
    "cityState": "Atlanta, GA"
  },
  {
    "row": 3337,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/1901-Windsor-Dr-SW_Atlanta_GA_30311_M66342-08646",
    "permalink": "1901-Windsor-Dr-SW_Atlanta_GA_30311_M66342-08646",
    "zip": "30311",
    "cityState": "Atlanta, GA"
  },
  {
    "row": 3338,
    "kw": "private entrance",
    "url": "https://www.realtor.com/realestateandhomes-detail/1979-Thomasville-Dr-SE_Atlanta_GA_30315_M52731-49887",
    "permalink": "1979-Thomasville-Dr-SE_Atlanta_GA_30315_M52731-49887",
    "zip": "30315",
    "cityState": "Atlanta, GA"
  },
  {
    "row": 3339,
    "kw": "private entrance",
    "url": "https://www.realtor.com/realestateandhomes-detail/4770-Campbell-Dr_South-Fulton_GA_30349_M60131-19592",
    "permalink": "4770-Campbell-Dr_South-Fulton_GA_30349_M60131-19592",
    "zip": "30349",
    "cityState": "South Fulton, GA"
  },
  {
    "row": 3340,
    "kw": "ADU",
    "url": "https://www.realtor.com/realestateandhomes-detail/1756-Mary-George-Ave-NW_Atlanta_GA_30318_M62992-26312",
    "permalink": "1756-Mary-George-Ave-NW_Atlanta_GA_30318_M62992-26312",
    "zip": "30318",
    "cityState": "Atlanta, GA"
  },
  {
    "row": 3341,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/5678-Deerfield-Ct_South-Fulton_GA_30349_M63384-15227",
    "permalink": "5678-Deerfield-Ct_South-Fulton_GA_30349_M63384-15227",
    "zip": "30349",
    "cityState": "South Fulton, GA"
  },
  {
    "row": 3342,
    "kw": "ADU",
    "url": "https://www.realtor.com/realestateandhomes-detail/213-Birch-St_Hapeville_GA_30354_M53770-57544",
    "permalink": "213-Birch-St_Hapeville_GA_30354_M53770-57544",
    "zip": "30354",
    "cityState": "Hapeville, GA"
  },
  {
    "row": 3343,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/3414-Enterkin-Ln_Atlanta_GA_30349_M95037-66250",
    "permalink": "3414-Enterkin-Ln_Atlanta_GA_30349_M95037-66250",
    "zip": "30349",
    "cityState": "Atlanta, GA"
  },
  {
    "row": 3344,
    "kw": "ADU",
    "url": "https://www.realtor.com/realestateandhomes-detail/515-Bigelow_College-Park_GA_30349_M66270-47104",
    "permalink": "515-Bigelow_College-Park_GA_30349_M66270-47104",
    "zip": "30349",
    "cityState": "College Park, GA"
  },
  {
    "row": 3345,
    "kw": "ADU",
    "url": "https://www.realtor.com/realestateandhomes-detail/3225-Harris-Dr_Atlanta_GA_30344_M57257-73801",
    "permalink": "3225-Harris-Dr_Atlanta_GA_30344_M57257-73801",
    "zip": "30344",
    "cityState": "Atlanta, GA"
  },
  {
    "row": 3346,
    "kw": "ADU",
    "url": "https://www.realtor.com/realestateandhomes-detail/177-Silver-Springs-Cir-SW_Atlanta_GA_30310_M63372-59982",
    "permalink": "177-Silver-Springs-Cir-SW_Atlanta_GA_30310_M63372-59982",
    "zip": "30310",
    "cityState": "Atlanta, GA"
  },
  {
    "row": 3347,
    "kw": "guest house",
    "url": "https://www.realtor.com/realestateandhomes-detail/2828-Cloverhurst-Dr_East-Point_GA_30344_M58248-85464",
    "permalink": "2828-Cloverhurst-Dr_East-Point_GA_30344_M58248-85464",
    "zip": "30344",
    "cityState": "East Point, GA"
  },
  {
    "row": 3348,
    "kw": "private entrance",
    "url": "https://www.realtor.com/realestateandhomes-detail/3145-Flat-Shoals-Rd_Atlanta_GA_30349_M56234-92087",
    "permalink": "3145-Flat-Shoals-Rd_Atlanta_GA_30349_M56234-92087",
    "zip": "30349",
    "cityState": "Atlanta, GA"
  },
  {
    "row": 3349,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/6009-Riveroak-Ter_College-Park_GA_30349_M68361-43342",
    "permalink": "6009-Riveroak-Ter_College-Park_GA_30349_M68361-43342",
    "zip": "30349",
    "cityState": "College Park, GA"
  },
  {
    "row": 3350,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/1253-Richmond-Ct-SE_Atlanta_GA_30354_M94049-08271",
    "permalink": "1253-Richmond-Ct-SE_Atlanta_GA_30354_M94049-08271",
    "zip": "30354",
    "cityState": "Atlanta, GA"
  },
  {
    "row": 3351,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/2636-Jewel-St_East-Point_GA_30344_M53223-03665",
    "permalink": "2636-Jewel-St_East-Point_GA_30344_M53223-03665",
    "zip": "30344",
    "cityState": "East Point, GA"
  },
  {
    "row": 3396,
    "kw": "in law",
    "url": "https://www.realtor.com/realestateandhomes-detail/2461-Erter-Dr_Springfield_OH_45503_M32481-34687",
    "permalink": "2461-Erter-Dr_Springfield_OH_45503_M32481-34687",
    "zip": "45503",
    "cityState": "Springfield, OH"
  },
  {
    "row": 3397,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/…ord-Grove-Rd_Cuyahoga-Falls_OH_44221_M32932-80497",
    "permalink": "…ord-Grove-Rd_Cuyahoga-Falls_OH_44221_M32932-80497",
    "zip": "44221",
    "cityState": "Cuyahoga Falls, OH"
  },
  {
    "row": 3398,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/5972-Kilbeggan-St_Galloway_OH_43119_M38441-26091",
    "permalink": "5972-Kilbeggan-St_Galloway_OH_43119_M38441-26091",
    "zip": "43119",
    "cityState": "Galloway, OH"
  },
  {
    "row": 3399,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/…6-Cottonwood-Dr_Springfield_OH_45504_M46259-60155",
    "permalink": "…6-Cottonwood-Dr_Springfield_OH_45504_M46259-60155",
    "zip": "45504",
    "cityState": "Springfield, OH"
  },
  {
    "row": 3400,
    "kw": "main home",
    "url": "https://www.realtor.com/realestateandhomes-detail/575-E-Acadia-Pt_Aurora_OH_44202_M42828-29177",
    "permalink": "575-E-Acadia-Pt_Aurora_OH_44202_M42828-29177",
    "zip": "44202",
    "cityState": "Aurora, OH"
  },
  {
    "row": 3401,
    "kw": "second home",
    "url": "https://www.realtor.com/realestateandhomes-detail/983-Tipton-Ln_Stout_OH_45684_M37710-04352",
    "permalink": "983-Tipton-Ln_Stout_OH_45684_M37710-04352",
    "zip": "45684",
    "cityState": "Stout, OH"
  },
  {
    "row": 3402,
    "kw": "second home",
    "url": "https://www.realtor.com/realestateandhomes-detail/205-Wheeler-Dr_Huron_OH_44839_M33861-46737",
    "permalink": "205-Wheeler-Dr_Huron_OH_44839_M33861-46737",
    "zip": "44839",
    "cityState": "Huron, OH"
  },
  {
    "row": 3403,
    "kw": "quarter",
    "url": "https://www.realtor.com/realestateandhomes-detail/2314-Munn-Cir_Indianapolis_IN_46229_M31847-97718",
    "permalink": "2314-Munn-Cir_Indianapolis_IN_46229_M31847-97718",
    "zip": "46229",
    "cityState": "Indianapolis, IN"
  },
  {
    "row": 3404,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/…ty-Road-1300-N_Russellville_IN_46175_M98073-76215",
    "permalink": "…ty-Road-1300-N_Russellville_IN_46175_M98073-76215",
    "zip": "46175",
    "cityState": "Russellville, IN"
  },
  {
    "row": 3406,
    "kw": "quarter",
    "url": "https://www.realtor.com/realestateandhomes-detail/…rk-Forest-South-Dr_Franklin_IN_46131_M41951-48343",
    "permalink": "…rk-Forest-South-Dr_Franklin_IN_46131_M41951-48343",
    "zip": "46131",
    "cityState": "Franklin, IN"
  },
  {
    "row": 3407,
    "kw": "quarter",
    "url": "https://www.realtor.com/realestateandhomes-detail/17911-Paula-Walk_Westfield_IN_46074_M91121-41713",
    "permalink": "17911-Paula-Walk_Westfield_IN_46074_M91121-41713",
    "zip": "46074",
    "cityState": "Westfield, IN"
  },
  {
    "row": 3408,
    "kw": "private entrance",
    "url": "https://www.realtor.com/realestateandhomes-detail/…77-Fox-Lake-Dr_Martinsville_IN_46151_M42970-68984",
    "permalink": "…77-Fox-Lake-Dr_Martinsville_IN_46151_M42970-68984",
    "zip": "46151",
    "cityState": "Martinsville, IN"
  },
  {
    "row": 3409,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/201-Cambridge-Ave_Waukesha_WI_53188_M70714-24601",
    "permalink": "201-Cambridge-Ave_Waukesha_WI_53188_M70714-24601",
    "zip": "53188",
    "cityState": "Waukesha, WI"
  },
  {
    "row": 3410,
    "kw": "quarter",
    "url": "https://www.realtor.com/realestateandhomes-detail/52-N-Huron-St_Emmetsburg_IA_50536_M88666-95911",
    "permalink": "52-N-Huron-St_Emmetsburg_IA_50536_M88666-95911",
    "zip": "50536",
    "cityState": "Emmetsburg, IA"
  },
  {
    "row": 3411,
    "kw": "quarter",
    "url": "https://www.realtor.com/realestateandhomes-detail/10942-Greywall-Ln_Huntley_IL_60142_M79366-32819",
    "permalink": "10942-Greywall-Ln_Huntley_IL_60142_M79366-32819",
    "zip": "60142",
    "cityState": "Huntley, IL"
  },
  {
    "row": 3412,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/6100-Manse-Dr_Louisville_KY_40258_M41041-52707",
    "permalink": "6100-Manse-Dr_Louisville_KY_40258_M41041-52707",
    "zip": "40258",
    "cityState": "Louisville, KY"
  },
  {
    "row": 3413,
    "kw": "living quarters",
    "url": "https://www.realtor.com/realestateandhomes-detail/14525-Lenore_Redford_MI_48239_M33207-34185",
    "permalink": "14525-Lenore_Redford_MI_48239_M33207-34185",
    "zip": "48239",
    "cityState": "Redford, MI"
  },
  {
    "row": 3414,
    "kw": "main home",
    "url": "https://www.realtor.com/realestateandhomes-detail/2224-N-38th-St_Augusta_MI_49012_M30171-06510",
    "permalink": "2224-N-38th-St_Augusta_MI_49012_M30171-06510",
    "zip": "49012",
    "cityState": "Augusta, MI"
  },
  {
    "row": 3415,
    "kw": "living quarters",
    "url": "https://www.realtor.com/realestateandhomes-detail/265-View-St_Johnstown_PA_15902_M40255-96314",
    "permalink": "265-View-St_Johnstown_PA_15902_M40255-96314",
    "zip": "15902",
    "cityState": "Johnstown, PA"
  },
  {
    "row": 3416,
    "kw": "second home",
    "url": "https://www.realtor.com/realestateandhomes-detail/1164-Martin-Rd_Clarksburg_PA_15725_M49170-77875",
    "permalink": "1164-Martin-Rd_Clarksburg_PA_15725_M49170-77875",
    "zip": "15725",
    "cityState": "Clarksburg, PA"
  },
  {
    "row": 3417,
    "kw": "quarter",
    "url": "https://www.realtor.com/realestateandhomes-detail/145-Cambridge-St_Indiana_PA_15701_M31760-76201",
    "permalink": "145-Cambridge-St_Indiana_PA_15701_M31760-76201",
    "zip": "15701",
    "cityState": "Indiana, PA"
  },
  {
    "row": 3418,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/918-Grand-Ave_Aliquippa_PA_15001_M99627-96379",
    "permalink": "918-Grand-Ave_Aliquippa_PA_15001_M99627-96379",
    "zip": "15001",
    "cityState": "Aliquippa, PA"
  },
  {
    "row": 3419,
    "kw": "quarter",
    "url": "https://www.realtor.com/realestateandhomes-detail/…unny-Hill-Blvd_Saint-Peters_MO_63376_M82727-37993",
    "permalink": "…unny-Hill-Blvd_Saint-Peters_MO_63376_M82727-37993",
    "zip": "63376",
    "cityState": "Saint Peters, MO"
  },
  {
    "row": 3420,
    "kw": "many home",
    "url": "https://www.realtor.com/realestateandhomes-detail/…unt-Olympus-Dr_Saint-Peters_MO_63376_M72522-58795",
    "permalink": "…unt-Olympus-Dr_Saint-Peters_MO_63376_M72522-58795",
    "zip": "63376",
    "cityState": "Saint Peters, MO"
  },
  {
    "row": 3421,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/25-Mike-Alan-Dr_Washington_MO_63090_M87219-30994",
    "permalink": "25-Mike-Alan-Dr_Washington_MO_63090_M87219-30994",
    "zip": "63090",
    "cityState": "Washington, MO"
  },
  {
    "row": 3422,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/3104-NE-67th-St_Kansas-City_MO_64119_M77084-18419",
    "permalink": "3104-NE-67th-St_Kansas-City_MO_64119_M77084-18419",
    "zip": "64119",
    "cityState": "Kansas City, MO"
  },
  {
    "row": 3423,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/235-Quindaro-Dr_Florissant_MO_63034_M89447-28656",
    "permalink": "235-Quindaro-Dr_Florissant_MO_63034_M89447-28656",
    "zip": "63034",
    "cityState": "Florissant, MO"
  },
  {
    "row": 3424,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/4841-Langtree-Dr_Saint-Louis_MO_63128_M71923-67351",
    "permalink": "4841-Langtree-Dr_Saint-Louis_MO_63128_M71923-67351",
    "zip": "63128",
    "cityState": "Saint Louis, MO"
  },
  {
    "row": 3425,
    "kw": "two homes",
    "url": "https://www.realtor.com/realestateandhomes-detail/761-Millwood-Dr_Saint-Peters_MO_63376_M76175-80682",
    "permalink": "761-Millwood-Dr_Saint-Peters_MO_63376_M76175-80682",
    "zip": "63376",
    "cityState": "Saint Peters, MO"
  },
  {
    "row": 3426,
    "kw": "living quarters",
    "url": "https://www.realtor.com/realestateandhomes-detail/…5-Lunenburg-Dr_Saint-Peters_MO_63376_M86184-51511",
    "permalink": "…5-Lunenburg-Dr_Saint-Peters_MO_63376_M86184-51511",
    "zip": "63376",
    "cityState": "Saint Peters, MO"
  },
  {
    "row": 3427,
    "kw": "private entrance",
    "url": "https://www.realtor.com/realestateandhomes-detail/905-N-Birch-St_Kearney_MO_64060_M76116-81627",
    "permalink": "905-N-Birch-St_Kearney_MO_64060_M76116-81627",
    "zip": "64060",
    "cityState": "Kearney, MO"
  },
  {
    "row": 3428,
    "kw": "quarter",
    "url": "https://www.realtor.com/realestateandhomes-detail/…95-State-Route-Ff-SE_Agency_MO_64401_M76926-91517",
    "permalink": "…95-State-Route-Ff-SE_Agency_MO_64401_M76926-91517",
    "zip": "64401",
    "cityState": "Agency, MO"
  },
  {
    "row": 3429,
    "kw": "living quarters",
    "url": "https://www.realtor.com/realestateandhomes-detail/…estern-Hills-Dr_Kansas-City_MO_64114_M83272-11354",
    "permalink": "…estern-Hills-Dr_Kansas-City_MO_64114_M83272-11354",
    "zip": "64114",
    "cityState": "Kansas City, MO"
  },
  {
    "row": 3430,
    "kw": "living quarters",
    "url": "https://www.realtor.com/realestateandhomes-detail/13408-Summit-Ct_Kansas-City_MO_64145_M88905-00932",
    "permalink": "13408-Summit-Ct_Kansas-City_MO_64145_M88905-00932",
    "zip": "64145",
    "cityState": "Kansas City, MO"
  },
  {
    "row": 3431,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/…1-SE-Noeleen-Ln_Lees-Summit_MO_64063_M72021-63922",
    "permalink": "…1-SE-Noeleen-Ln_Lees-Summit_MO_64063_M72021-63922",
    "zip": "64063",
    "cityState": "Lees Summit, MO"
  },
  {
    "row": 3432,
    "kw": "living quarters",
    "url": "https://www.realtor.com/realestateandhomes-detail/…nding-Rock-Ct_Saint-Charles_MO_63304_M87881-37349",
    "permalink": "…nding-Rock-Ct_Saint-Charles_MO_63304_M87881-37349",
    "zip": "63304",
    "cityState": "Saint Charles, MO"
  },
  {
    "row": 3433,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/6825-Lakeshore-Dr_Raytown_MO_64133_M86584-68316",
    "permalink": "6825-Lakeshore-Dr_Raytown_MO_64133_M86584-68316",
    "zip": "64133",
    "cityState": "Raytown, MO"
  },
  {
    "row": 3434,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/7600-NE-113th-St_Kansas-City_MO_64157_M91319-19500",
    "permalink": "7600-NE-113th-St_Kansas-City_MO_64157_M91319-19500",
    "zip": "64157",
    "cityState": "Kansas City, MO"
  },
  {
    "row": 3435,
    "kw": "two homes",
    "url": "https://www.realtor.com/realestateandhomes-detail/…27-Crestmoor-Dr_Saint-Louis_MO_63126_M79011-50170",
    "permalink": "…27-Crestmoor-Dr_Saint-Louis_MO_63126_M79011-50170",
    "zip": "63126",
    "cityState": "Saint Louis, MO"
  },
  {
    "row": 3436,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/2477-Buck-Creek-Rd_Festus_MO_63028_M76436-05944",
    "permalink": "2477-Buck-Creek-Rd_Festus_MO_63028_M76436-05944",
    "zip": "63028",
    "cityState": "Festus, MO"
  },
  {
    "row": 3437,
    "kw": "quarter",
    "url": "https://www.realtor.com/realestateandhomes-detail/…Willow-Tree-Ct_Higginsville_MO_64037_M70875-46323",
    "permalink": "…Willow-Tree-Ct_Higginsville_MO_64037_M70875-46323",
    "zip": "64037",
    "cityState": "Higginsville, MO"
  },
  {
    "row": 3438,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/9-Nottingham-Ct_Marthasville_MO_63357_M72419-41050",
    "permalink": "9-Nottingham-Ct_Marthasville_MO_63357_M72419-41050",
    "zip": "63357",
    "cityState": "Marthasville, MO"
  },
  {
    "row": 3440,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/…ngton-Heights-Dr_Washington_MO_63090_M72681-31977",
    "permalink": "…ngton-Heights-Dr_Washington_MO_63090_M72681-31977",
    "zip": "63090",
    "cityState": "Washington, MO"
  },
  {
    "row": 3441,
    "kw": "living quarters",
    "url": "https://www.realtor.com/realestateandhomes-detail/…-State-Route-V_Saint-Joseph_MO_64504_M73425-03455",
    "permalink": "…-State-Route-V_Saint-Joseph_MO_64504_M73425-03455",
    "zip": "64504",
    "cityState": "Saint Joseph, MO"
  },
  {
    "row": 3442,
    "kw": "guest home",
    "url": "https://www.realtor.com/realestateandhomes-detail/13496-Hickory-Dr_Neosho_MO_64850_M77631-51968",
    "permalink": "13496-Hickory-Dr_Neosho_MO_64850_M77631-51968",
    "zip": "64850",
    "cityState": "Neosho, MO"
  },
  {
    "row": 3443,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/2919-S-Yuma-Ct_Independence_MO_64057_M86721-58216",
    "permalink": "2919-S-Yuma-Ct_Independence_MO_64057_M86721-58216",
    "zip": "64057",
    "cityState": "Independence, MO"
  },
  {
    "row": 3444,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/508-Crestvale-Dr_Saint-Louis_MO_63119_M77558-82115",
    "permalink": "508-Crestvale-Dr_Saint-Louis_MO_63119_M77558-82115",
    "zip": "63119",
    "cityState": "Saint Louis, MO"
  },
  {
    "row": 3445,
    "kw": "quarter",
    "url": "https://www.realtor.com/realestateandhomes-detail/909-S-Montclaire-Dr_Olathe_KS_66061_M83015-90423",
    "permalink": "909-S-Montclaire-Dr_Olathe_KS_66061_M83015-90423",
    "zip": "66061",
    "cityState": "Olathe, KS"
  },
  {
    "row": 3446,
    "kw": "quarter",
    "url": "https://www.realtor.com/realestateandhomes-detail/…-Allison-Ave-2711_Manhattan_KS_66502_M95711-75307",
    "permalink": "…-Allison-Ave-2711_Manhattan_KS_66502_M95711-75307",
    "zip": "66502",
    "cityState": "Manhattan, KS"
  },
  {
    "row": 3447,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/715-S-4th-St_Atchison_KS_66002_M94332-62919",
    "permalink": "715-S-4th-St_Atchison_KS_66002_M94332-62919",
    "zip": "66002",
    "cityState": "Atchison, KS"
  },
  {
    "row": 3448,
    "kw": "in-laws",
    "url": "https://www.realtor.com/realestateandhomes-detail/3214-Buffalo-Rd_Manhattan_KS_66503_M88792-80765",
    "permalink": "3214-Buffalo-Rd_Manhattan_KS_66503_M88792-80765",
    "zip": "66503",
    "cityState": "Manhattan, KS"
  },
  {
    "row": 3449,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/803-W-Broadway-St_Lebo_KS_66856_M74763-64127",
    "permalink": "803-W-Broadway-St_Lebo_KS_66856_M74763-64127",
    "zip": "66856",
    "cityState": "Lebo, KS"
  },
  {
    "row": 3450,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/9226-Blue-Ridge-Rd_Manhattan_KS_66503_M78475-89563",
    "permalink": "9226-Blue-Ridge-Rd_Manhattan_KS_66503_M78475-89563",
    "zip": "66503",
    "cityState": "Manhattan, KS"
  },
  {
    "row": 3451,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/…92-Valley-Spring-Dr_De-Soto_KS_66018_M71998-12130",
    "permalink": "…92-Valley-Spring-Dr_De-Soto_KS_66018_M71998-12130",
    "zip": "66018",
    "cityState": "De Soto, KS"
  },
  {
    "row": 3452,
    "kw": "main home",
    "url": "https://www.realtor.com/realestateandhomes-detail/15116-Chestnut-St_Basehor_KS_66007_M80190-12379",
    "permalink": "15116-Chestnut-St_Basehor_KS_66007_M80190-12379",
    "zip": "66007",
    "cityState": "Basehor, KS"
  },
  {
    "row": 3453,
    "kw": "main home",
    "url": "https://www.realtor.com/realestateandhomes-detail/4713-SE-Lostine-Rd_Columbus_KS_66725_M91090-99235",
    "permalink": "4713-SE-Lostine-Rd_Columbus_KS_66725_M91090-99235",
    "zip": "66725",
    "cityState": "Columbus, KS"
  },
  {
    "row": 3454,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/…43-Pinehurst-Dr_Kansas-City_KS_66109_M84929-28841",
    "permalink": "…43-Pinehurst-Dr_Kansas-City_KS_66109_M84929-28841",
    "zip": "66109",
    "cityState": "Kansas City, KS"
  },
  {
    "row": 3455,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/…462-J-Hill-Rd_Junction-City_KS_66441_M77970-96840",
    "permalink": "…462-J-Hill-Rd_Junction-City_KS_66441_M77970-96840",
    "zip": "66441",
    "cityState": "Junction City, KS"
  },
  {
    "row": 3456,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/1008-Downey-Dr_Nashville_TN_37205_M88567-01394",
    "permalink": "1008-Downey-Dr_Nashville_TN_37205_M88567-01394",
    "zip": "37205",
    "cityState": "Nashville, TN"
  },
  {
    "row": 3457,
    "kw": "living quarters",
    "url": "https://www.realtor.com/realestateandhomes-detail/4201-Welcome-All-Ter_Atlanta_GA_30349_M60023-22434",
    "permalink": "4201-Welcome-All-Ter_Atlanta_GA_30349_M60023-22434",
    "zip": "30349",
    "cityState": "Atlanta, GA"
  },
  {
    "row": 3458,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/2473-Woodacres-Rd-NE_Atlanta_GA_30345_M54796-75112",
    "permalink": "2473-Woodacres-Rd-NE_Atlanta_GA_30345_M54796-75112",
    "zip": "30345",
    "cityState": "Atlanta, GA"
  },
  {
    "row": 3459,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/…Defoors-Ferry-Rd-NW_Atlanta_GA_30318_M56802-39007",
    "permalink": "…Defoors-Ferry-Rd-NW_Atlanta_GA_30318_M56802-39007",
    "zip": "30318",
    "cityState": "Atlanta, GA"
  },
  {
    "row": 3460,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/2774-Landrum-Dr-SW_Atlanta_GA_30311_M60720-06078",
    "permalink": "2774-Landrum-Dr-SW_Atlanta_GA_30311_M60720-06078",
    "zip": "30311",
    "cityState": "Atlanta, GA"
  },
  {
    "row": 3461,
    "kw": "guest house",
    "url": "https://www.realtor.com/realestateandhomes-detail/1988-Brewer-Blvd-SW_Atlanta_GA_30310_M64322-50869",
    "permalink": "1988-Brewer-Blvd-SW_Atlanta_GA_30310_M64322-50869",
    "zip": "30310",
    "cityState": "Atlanta, GA"
  },
  {
    "row": 3462,
    "kw": "quarter",
    "url": "https://www.realtor.com/realestateandhomes-detail/3010-Wembley-Rdg_Atlanta_GA_30340_M52822-28776",
    "permalink": "3010-Wembley-Rdg_Atlanta_GA_30340_M52822-28776",
    "zip": "30340",
    "cityState": "Atlanta, GA"
  },
  {
    "row": 3463,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/2443-Boulder-Rd-SE_Atlanta_GA_30316_M54083-72065",
    "permalink": "2443-Boulder-Rd-SE_Atlanta_GA_30316_M54083-72065",
    "zip": "30316",
    "cityState": "Atlanta, GA"
  },
  {
    "row": 3464,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/1778-Vicki-Ln-SE_Atlanta_GA_30316_M59544-20107",
    "permalink": "1778-Vicki-Ln-SE_Atlanta_GA_30316_M59544-20107",
    "zip": "30316",
    "cityState": "Atlanta, GA"
  },
  {
    "row": 3465,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/2325-Elmwood-Cir-SE_Atlanta_GA_30339_M65438-01498",
    "permalink": "2325-Elmwood-Cir-SE_Atlanta_GA_30339_M65438-01498",
    "zip": "30339",
    "cityState": "Atlanta, GA"
  },
  {
    "row": 3466,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/…-Ashwoody-Trl-NE_Brookhaven_GA_30319_M64748-50733",
    "permalink": "…-Ashwoody-Trl-NE_Brookhaven_GA_30319_M64748-50733",
    "zip": "30319",
    "cityState": "Brookhaven, GA"
  },
  {
    "row": 3467,
    "kw": "living quarters",
    "url": "https://www.realtor.com/realestateandhomes-detail/…-Henderson-Creek-Rd_Atlanta_GA_30341_M59856-34813",
    "permalink": "…-Henderson-Creek-Rd_Atlanta_GA_30341_M59856-34813",
    "zip": "30341",
    "cityState": "Atlanta, GA"
  },
  {
    "row": 3468,
    "kw": "living quarters",
    "url": "https://www.realtor.com/realestateandhomes-detail/2935-Edgewater-St-SW_Atlanta_GA_30331_M60201-58636",
    "permalink": "2935-Edgewater-St-SW_Atlanta_GA_30331_M60201-58636",
    "zip": "30331",
    "cityState": "Atlanta, GA"
  },
  {
    "row": 3469,
    "kw": "ADU",
    "url": "https://www.realtor.com/realestateandhomes-detail/…uther-King-Jr-Dr-SW_Atlanta_GA_30314_M53497-67442",
    "permalink": "…uther-King-Jr-Dr-SW_Atlanta_GA_30314_M53497-67442",
    "zip": "30314",
    "cityState": "Atlanta, GA"
  },
  {
    "row": 3470,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/2319-Beecher-Rd-SW_Atlanta_GA_30311_M54076-71716",
    "permalink": "2319-Beecher-Rd-SW_Atlanta_GA_30311_M54076-71716",
    "zip": "30311",
    "cityState": "Atlanta, GA"
  },
  {
    "row": 3471,
    "kw": "in-laws",
    "url": "https://www.realtor.com/realestateandhomes-detail/3117-Thicket-Ln_South-Fulton_GA_30349_M99493-65596",
    "permalink": "3117-Thicket-Ln_South-Fulton_GA_30349_M99493-65596",
    "zip": "30349",
    "cityState": "South Fulton, GA"
  },
  {
    "row": 3472,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/…64-Herschel-Rd_College-Park_GA_30337_M63830-46527",
    "permalink": "…64-Herschel-Rd_College-Park_GA_30337_M63830-46527",
    "zip": "30337",
    "cityState": "College Park, GA"
  },
  {
    "row": 3473,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/1397-Downs-Dr-SW_Atlanta_GA_30311_M67627-12988",
    "permalink": "1397-Downs-Dr-SW_Atlanta_GA_30311_M67627-12988",
    "zip": "30311",
    "cityState": "Atlanta, GA"
  },
  {
    "row": 3474,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/503-Durand-Dr-NE_Atlanta_GA_30307_M64791-81806",
    "permalink": "503-Durand-Dr-NE_Atlanta_GA_30307_M64791-81806",
    "zip": "30307",
    "cityState": "Atlanta, GA"
  },
  {
    "row": 3475,
    "kw": "in law",
    "url": "https://www.realtor.com/realestateandhomes-detail/3122-Henderson-Walk_Atlanta_GA_30340_M52078-45955",
    "permalink": "3122-Henderson-Walk_Atlanta_GA_30340_M52078-45955",
    "zip": "30340",
    "cityState": "Atlanta, GA"
  },
  {
    "row": 3476,
    "kw": "ADU",
    "url": "https://www.realtor.com/realestateandhomes-detail/2938-Heather-Dr_Atlanta_GA_30344_M60733-44840",
    "permalink": "2938-Heather-Dr_Atlanta_GA_30344_M60733-44840",
    "zip": "30344",
    "cityState": "Atlanta, GA"
  },
  {
    "row": 3477,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/4836-Sultana-Way-SW_Atlanta_GA_30331_M96706-38358",
    "permalink": "4836-Sultana-Way-SW_Atlanta_GA_30331_M96706-38358",
    "zip": "30331",
    "cityState": "Atlanta, GA"
  },
  {
    "row": 3478,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/925-Rice-St-NW_Atlanta_GA_30318_M57822-92051",
    "permalink": "925-Rice-St-NW_Atlanta_GA_30318_M57822-92051",
    "zip": "30318",
    "cityState": "Atlanta, GA"
  },
  {
    "row": 3479,
    "kw": "ADU",
    "url": "https://www.realtor.com/realestateandhomes-detail/94-Moury-Ave-SE_Atlanta_GA_30315_M57986-34833",
    "permalink": "94-Moury-Ave-SE_Atlanta_GA_30315_M57986-34833",
    "zip": "30315",
    "cityState": "Atlanta, GA"
  },
  {
    "row": 3480,
    "kw": "ADU",
    "url": "https://www.realtor.com/realestateandhomes-detail/973-Ashby-Grv-SW_Atlanta_GA_30314_M65419-97847",
    "permalink": "973-Ashby-Grv-SW_Atlanta_GA_30314_M65419-97847",
    "zip": "30314",
    "cityState": "Atlanta, GA"
  },
  {
    "row": 3481,
    "kw": "ADU",
    "url": "https://www.realtor.com/realestateandhomes-detail/1423-Lanvale-Dr-SW_Atlanta_GA_30310_M61757-70206",
    "permalink": "1423-Lanvale-Dr-SW_Atlanta_GA_30310_M61757-70206",
    "zip": "30310",
    "cityState": "Atlanta, GA"
  },
  {
    "row": 3517,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/8222-Davis-St_Masury_OH_44438_M38555-52187",
    "permalink": "8222-Davis-St_Masury_OH_44438_M38555-52187",
    "zip": "44438",
    "cityState": "Masury, OH"
  },
  {
    "row": 3518,
    "kw": "living quarters",
    "url": "https://www.realtor.com/realestateandhomes-detail/…rns-Left-Fork-Rd_Lucasville_OH_45648_M36554-42664",
    "permalink": "…rns-Left-Fork-Rd_Lucasville_OH_45648_M36554-42664",
    "zip": "45648",
    "cityState": "Lucasville, OH"
  },
  {
    "row": 3519,
    "kw": "quarter",
    "url": "https://www.realtor.com/realestateandhomes-detail/4859-Edgarton-Dr_Grove-City_OH_43123_M39521-83998",
    "permalink": "4859-Edgarton-Dr_Grove-City_OH_43123_M39521-83998",
    "zip": "43123",
    "cityState": "Grove City, OH"
  },
  {
    "row": 3520,
    "kw": "main residence",
    "url": "https://www.realtor.com/realestateandhomes-detail/…nship-Road-1435_South-Point_OH_45680_M49953-89826",
    "permalink": "…nship-Road-1435_South-Point_OH_45680_M49953-89826",
    "zip": "45680",
    "cityState": "South Point, OH"
  },
  {
    "row": 3521,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/…-Edgebrook-Dr_Washingtn-Twp_OH_45459_M47510-43338",
    "permalink": "…-Edgebrook-Dr_Washingtn-Twp_OH_45459_M47510-43338",
    "zip": "45459",
    "cityState": "Washingtn Twp, OH"
  },
  {
    "row": 3522,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/615-Wright-St_Yellow-Springs_OH_45387_M43053-30130",
    "permalink": "615-Wright-St_Yellow-Springs_OH_45387_M43053-30130",
    "zip": "45387",
    "cityState": "Yellow Springs, OH"
  },
  {
    "row": 3523,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/10278-Peacock-Ln_Miamisburg_OH_45342_M49897-27848",
    "permalink": "10278-Peacock-Ln_Miamisburg_OH_45342_M49897-27848",
    "zip": "45342",
    "cityState": "Miamisburg, OH"
  },
  {
    "row": 3524,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/…86-Critwell-Ct_Reynoldsburg_OH_43068_M34818-00188",
    "permalink": "…86-Critwell-Ct_Reynoldsburg_OH_43068_M34818-00188",
    "zip": "43068",
    "cityState": "Reynoldsburg, OH"
  },
  {
    "row": 3525,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/…60-Crescent-Dr_Lewis-Center_OH_43035_M37044-62757",
    "permalink": "…60-Crescent-Dr_Lewis-Center_OH_43035_M37044-62757",
    "zip": "43035",
    "cityState": "Lewis Center, OH"
  },
  {
    "row": 3526,
    "kw": "second house",
    "url": "https://www.realtor.com/realestateandhomes-detail/799-Rice-Rd_Jackson_OH_45640_M30020-89342",
    "permalink": "799-Rice-Rd_Jackson_OH_45640_M30020-89342",
    "zip": "45640",
    "cityState": "Jackson, OH"
  },
  {
    "row": 3527,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/25414-St-Rt-335_Waverly_OH_45690_M99333-43792",
    "permalink": "25414-St-Rt-335_Waverly_OH_45690_M99333-43792",
    "zip": "45690",
    "cityState": "Waverly, OH"
  },
  {
    "row": 3528,
    "kw": "living quarters",
    "url": "https://www.realtor.com/realestateandhomes-detail/905-S-Pike-St_Shelbyville_IN_46176_M30270-63333",
    "permalink": "905-S-Pike-St_Shelbyville_IN_46176_M30270-63333",
    "zip": "46176",
    "cityState": "Shelbyville, IN"
  },
  {
    "row": 3529,
    "kw": "quarter",
    "url": "https://www.realtor.com/realestateandhomes-detail/2403-Bramble-Way_Anderson_IN_46011_M38268-24638",
    "permalink": "2403-Bramble-Way_Anderson_IN_46011_M38268-24638",
    "zip": "46011",
    "cityState": "Anderson, IN"
  },
  {
    "row": 3530,
    "kw": "quarter",
    "url": "https://www.realtor.com/realestateandhomes-detail/3814-Winding-Way_Anderson_IN_46011_M38941-26930",
    "permalink": "3814-Winding-Way_Anderson_IN_46011_M38941-26930",
    "zip": "46011",
    "cityState": "Anderson, IN"
  },
  {
    "row": 3531,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/…150-Ridgewood-Dr_South-Bend_IN_46637_M44841-04822",
    "permalink": "…150-Ridgewood-Dr_South-Bend_IN_46637_M44841-04822",
    "zip": "46637",
    "cityState": "South Bend, IN"
  },
  {
    "row": 3532,
    "kw": "quarter",
    "url": "https://www.realtor.com/realestateandhomes-detail/…0-Shallowford-Dr_Valparaiso_IN_46383_M33823-63892",
    "permalink": "…0-Shallowford-Dr_Valparaiso_IN_46383_M33823-63892",
    "zip": "46383",
    "cityState": "Valparaiso, IN"
  },
  {
    "row": 3533,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/6819-Lutz-Dr_South-Bend_IN_46614_M31890-10512",
    "permalink": "6819-Lutz-Dr_South-Bend_IN_46614_M31890-10512",
    "zip": "46614",
    "cityState": "South Bend, IN"
  },
  {
    "row": 3534,
    "kw": "living quarters",
    "url": "https://www.realtor.com/realestateandhomes-detail/…-Brook-Wood-Dr_McCordsville_IN_46055_M38001-99206",
    "permalink": "…-Brook-Wood-Dr_McCordsville_IN_46055_M38001-99206",
    "zip": "46055",
    "cityState": "McCordsville, IN"
  },
  {
    "row": 3535,
    "kw": "second home",
    "url": "https://www.realtor.com/realestateandhomes-detail/10070-Partridge-Pl_Carmel_IN_46033_M38416-14846",
    "permalink": "10070-Partridge-Pl_Carmel_IN_46033_M38416-14846",
    "zip": "46033",
    "cityState": "Carmel, IN"
  },
  {
    "row": 3536,
    "kw": "main house",
    "url": "https://www.realtor.com/realestateandhomes-detail/69-S-Orchard-Dr_Park-Forest_IL_60466_M70926-20118",
    "permalink": "69-S-Orchard-Dr_Park-Forest_IL_60466_M70926-20118",
    "zip": "60466",
    "cityState": "Park Forest, IL"
  },
  {
    "row": 3537,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/1623-N-Tripp-Ave_Chicago_IL_60639_M74713-18919",
    "permalink": "1623-N-Tripp-Ave_Chicago_IL_60639_M74713-18919",
    "zip": "60639",
    "cityState": "Chicago, IL"
  },
  {
    "row": 3538,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/…7-Kingfisher-Way_Louisville_KY_40213_M40375-06681",
    "permalink": "…7-Kingfisher-Way_Louisville_KY_40213_M40375-06681",
    "zip": "40213",
    "cityState": "Louisville, KY"
  },
  {
    "row": 3539,
    "kw": "main house",
    "url": "https://www.realtor.com/realestateandhomes-detail/…-Old-Clairton-Rd_Pittsburgh_PA_15236_M92819-00771",
    "permalink": "…-Old-Clairton-Rd_Pittsburgh_PA_15236_M92819-00771",
    "zip": "15236",
    "cityState": "Pittsburgh, PA"
  },
  {
    "row": 3540,
    "kw": "in law",
    "url": "https://www.realtor.com/realestateandhomes-detail/234-Summers-Dr_Monroeville_PA_15146_M46837-87238",
    "permalink": "234-Summers-Dr_Monroeville_PA_15146_M46837-87238",
    "zip": "15146",
    "cityState": "Monroeville, PA"
  },
  {
    "row": 3541,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/2440-Potomac-Ave_Pittsburgh_PA_15216_M35338-18490",
    "permalink": "2440-Potomac-Ave_Pittsburgh_PA_15216_M35338-18490",
    "zip": "15216",
    "cityState": "Pittsburgh, PA"
  },
  {
    "row": 3542,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/4100-Briarwood-Dr_Jeannette_PA_15644_M34367-91121",
    "permalink": "4100-Briarwood-Dr_Jeannette_PA_15644_M34367-91121",
    "zip": "15644",
    "cityState": "Jeannette, PA"
  },
  {
    "row": 3543,
    "kw": "living quarters",
    "url": "https://www.realtor.com/realestateandhomes-detail/…6-W-35th-Ter-S_Independence_MO_64055_M70024-38586",
    "permalink": "…6-W-35th-Ter-S_Independence_MO_64055_M70024-38586",
    "zip": "64055",
    "cityState": "Independence, MO"
  },
  {
    "row": 3544,
    "kw": "guest house",
    "url": "https://www.realtor.com/realestateandhomes-detail/8929-E-92nd-St_Kansas-City_MO_64138_M89222-77775",
    "permalink": "8929-E-92nd-St_Kansas-City_MO_64138_M89222-77775",
    "zip": "64138",
    "cityState": "Kansas City, MO"
  },
  {
    "row": 3545,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/1312-Honeysuckle-Dr_Liberty_MO_64068_M77519-77047",
    "permalink": "1312-Honeysuckle-Dr_Liberty_MO_64068_M77519-77047",
    "zip": "64068",
    "cityState": "Liberty, MO"
  },
  {
    "row": 3546,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/…006-Highway-59_Country-Club_MO_64505_M71993-55890",
    "permalink": "…006-Highway-59_Country-Club_MO_64505_M71993-55890",
    "zip": "64505",
    "cityState": "Country Club, MO"
  },
  {
    "row": 3547,
    "kw": "living quarters",
    "url": "https://www.realtor.com/realestateandhomes-detail/28-Hawthorne-Dr_Warrenton_MO_63383_M70559-16985",
    "permalink": "28-Hawthorne-Dr_Warrenton_MO_63383_M70559-16985",
    "zip": "63383",
    "cityState": "Warrenton, MO"
  },
  {
    "row": 3548,
    "kw": "multi generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/1219-E-109th-Ter_Kansas-City_MO_64131_M75523-03346",
    "permalink": "1219-E-109th-Ter_Kansas-City_MO_64131_M75523-03346",
    "zip": "64131",
    "cityState": "Kansas City, MO"
  },
  {
    "row": 3549,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/17504-State-Route-33_Holt_MO_64048_M84429-93121",
    "permalink": "17504-State-Route-33_Holt_MO_64048_M84429-93121",
    "zip": "64048",
    "cityState": "Holt, MO"
  },
  {
    "row": 3550,
    "kw": "living quarters",
    "url": "https://www.realtor.com/realestateandhomes-detail/1236-Vivian-Dr_Warrensburg_MO_64093_M81698-38868",
    "permalink": "1236-Vivian-Dr_Warrensburg_MO_64093_M81698-38868",
    "zip": "64093",
    "cityState": "Warrensburg, MO"
  },
  {
    "row": 3551,
    "kw": "quarter",
    "url": "https://www.realtor.com/realestateandhomes-detail/1206-Talon-Dr_Cameron_MO_64429_M70724-97364",
    "permalink": "1206-Talon-Dr_Cameron_MO_64429_M70724-97364",
    "zip": "64429",
    "cityState": "Cameron, MO"
  },
  {
    "row": 3552,
    "kw": "private entrance",
    "url": "https://www.realtor.com/realestateandhomes-detail/696-Radcliff-Ln_Poplar-Bluff_MO_63901_M89253-64397",
    "permalink": "696-Radcliff-Ln_Poplar-Bluff_MO_63901_M89253-64397",
    "zip": "63901",
    "cityState": "Poplar Bluff, MO"
  },
  {
    "row": 3553,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/9133-SE-40th-Rd_Saint-Joseph_MO_64507_M79539-32408",
    "permalink": "9133-SE-40th-Rd_Saint-Joseph_MO_64507_M79539-32408",
    "zip": "64507",
    "cityState": "Saint Joseph, MO"
  },
  {
    "row": 3554,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/…ounty-Road-445_Poplar-Bluff_MO_63901_M70015-57838",
    "permalink": "…ounty-Road-445_Poplar-Bluff_MO_63901_M70015-57838",
    "zip": "63901",
    "cityState": "Poplar Bluff, MO"
  },
  {
    "row": 3556,
    "kw": "living quarters",
    "url": "https://www.realtor.com/realestateandhomes-detail/…ounty-Road-448_Poplar-Bluff_MO_63901_M78687-15010",
    "permalink": "…ounty-Road-448_Poplar-Bluff_MO_63901_M78687-15010",
    "zip": "63901",
    "cityState": "Poplar Bluff, MO"
  },
  {
    "row": 3557,
    "kw": "living quarters",
    "url": "https://www.realtor.com/realestateandhomes-detail/2332-Banon-Dr_Saint-Charles_MO_63301_M74573-54583",
    "permalink": "2332-Banon-Dr_Saint-Charles_MO_63301_M74573-54583",
    "zip": "63301",
    "cityState": "Saint Charles, MO"
  },
  {
    "row": 3558,
    "kw": "two homes",
    "url": "https://www.realtor.com/realestateandhomes-detail/…-Butler-Bend-Ct_Saint-Louis_MO_63128_M76332-37085",
    "permalink": "…-Butler-Bend-Ct_Saint-Louis_MO_63128_M76332-37085",
    "zip": "63128",
    "cityState": "Saint Louis, MO"
  },
  {
    "row": 3559,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/…3-Colonial-Dr_Pleasant-Hill_MO_64080_M73650-64514",
    "permalink": "…3-Colonial-Dr_Pleasant-Hill_MO_64080_M73650-64514",
    "zip": "64080",
    "cityState": "Pleasant Hill, MO"
  },
  {
    "row": 3560,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/2200-S-Crestview-Dr_Joplin_MO_64804_M92834-23381",
    "permalink": "2200-S-Crestview-Dr_Joplin_MO_64804_M92834-23381",
    "zip": "64804",
    "cityState": "Joplin, MO"
  },
  {
    "row": 3561,
    "kw": "living quarters",
    "url": "https://www.realtor.com/realestateandhomes-detail/17775-Orrville-Rd_Wildwood_MO_63005_M84057-90003",
    "permalink": "17775-Orrville-Rd_Wildwood_MO_63005_M84057-90003",
    "zip": "63005",
    "cityState": "Wildwood, MO"
  },
  {
    "row": 3562,
    "kw": "quarter",
    "url": "https://www.realtor.com/realestateandhomes-detail/705-Sunset-Dr_Perryville_MO_63775_M70347-00435",
    "permalink": "705-Sunset-Dr_Perryville_MO_63775_M70347-00435",
    "zip": "63775",
    "cityState": "Perryville, MO"
  },
  {
    "row": 3563,
    "kw": "second home",
    "url": "https://www.realtor.com/realestateandhomes-detail/1471-Walnut-Rd_Anderson_MO_64831_M81867-85761",
    "permalink": "1471-Walnut-Rd_Anderson_MO_64831_M81867-85761",
    "zip": "64831",
    "cityState": "Anderson, MO"
  },
  {
    "row": 3564,
    "kw": "living quarters",
    "url": "https://www.realtor.com/realestateandhomes-detail/…rystal-Pool-Dr_Platte-Woods_MO_64151_M88659-56861",
    "permalink": "…rystal-Pool-Dr_Platte-Woods_MO_64151_M88659-56861",
    "zip": "64151",
    "cityState": "Platte Woods, MO"
  },
  {
    "row": 3565,
    "kw": "second home",
    "url": "https://www.realtor.com/realestateandhomes-detail/…ake-Shore-Dr-W_New-Florence_MO_63363_M91919-63045",
    "permalink": "…ake-Shore-Dr-W_New-Florence_MO_63363_M91919-63045",
    "zip": "63363",
    "cityState": "New Florence, MO"
  },
  {
    "row": 3566,
    "kw": "quarter",
    "url": "https://www.realtor.com/realestateandhomes-detail/11545-Links-Rd_Marthasville_MO_63357_M78554-08104",
    "permalink": "11545-Links-Rd_Marthasville_MO_63357_M78554-08104",
    "zip": "63357",
    "cityState": "Marthasville, MO"
  },
  {
    "row": 3567,
    "kw": "in-laws",
    "url": "https://www.realtor.com/realestateandhomes-detail/…Devils-Boot-Rd_Marthasville_MO_63357_M78608-86197",
    "permalink": "…Devils-Boot-Rd_Marthasville_MO_63357_M78608-86197",
    "zip": "63357",
    "cityState": "Marthasville, MO"
  },
  {
    "row": 3568,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/209-Timber-Trail-Dr_Joplin_MO_64804_M90459-34802",
    "permalink": "209-Timber-Trail-Dr_Joplin_MO_64804_M90459-34802",
    "zip": "64804",
    "cityState": "Joplin, MO"
  },
  {
    "row": 3569,
    "kw": "multi generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/5600-Forest-Dr_Hillsboro_MO_63050_M71300-78811",
    "permalink": "5600-Forest-Dr_Hillsboro_MO_63050_M71300-78811",
    "zip": "63050",
    "cityState": "Hillsboro, MO"
  },
  {
    "row": 3570,
    "kw": "main residence",
    "url": "https://www.realtor.com/realestateandhomes-detail/50-Makenzie-Pointe-Ln_Foley_MO_63347_M82821-03697",
    "permalink": "50-Makenzie-Pointe-Ln_Foley_MO_63347_M82821-03697",
    "zip": "63347",
    "cityState": "Foley, MO"
  },
  {
    "row": 3571,
    "kw": "living quarters",
    "url": "https://www.realtor.com/realestateandhomes-detail/410-W-123rd-Ter_Kansas-City_MO_64145_M71745-07518",
    "permalink": "410-W-123rd-Ter_Kansas-City_MO_64145_M71745-07518",
    "zip": "64145",
    "cityState": "Kansas City, MO"
  },
  {
    "row": 3572,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/384-Arvel-Ln_Washington_MO_63090_M71868-43585",
    "permalink": "384-Arvel-Ln_Washington_MO_63090_M71868-43585",
    "zip": "63090",
    "cityState": "Washington, MO"
  },
  {
    "row": 3573,
    "kw": "main house",
    "url": "https://www.realtor.com/realestateandhomes-detail/2372-E-Lake-Dr_Union_NE_68455_M81478-97665",
    "permalink": "2372-E-Lake-Dr_Union_NE_68455_M81478-97665",
    "zip": "68455",
    "cityState": "Union, NE"
  },
  {
    "row": 3574,
    "kw": "quarter",
    "url": "https://www.realtor.com/realestateandhomes-detail/11095-Osage-Rd_Oskaloosa_KS_66066_M94664-19998",
    "permalink": "11095-Osage-Rd_Oskaloosa_KS_66066_M94664-19998",
    "zip": "66066",
    "cityState": "Oskaloosa, KS"
  },
  {
    "row": 3575,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/505-N-White-Cir_Gardner_KS_66030_M86442-00870",
    "permalink": "505-N-White-Cir_Gardner_KS_66030_M86442-00870",
    "zip": "66030",
    "cityState": "Gardner, KS"
  },
  {
    "row": 3576,
    "kw": "private entrance",
    "url": "https://www.realtor.com/realestateandhomes-detail/…2-W-90th-St_Prairie-Village_KS_66207_M82347-34067",
    "permalink": "…2-W-90th-St_Prairie-Village_KS_66207_M82347-34067",
    "zip": "66207",
    "cityState": "Prairie Village, KS"
  },
  {
    "row": 3577,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/16288-W-171st-St_Olathe_KS_66062_M84308-74046",
    "permalink": "16288-W-171st-St_Olathe_KS_66062_M84308-74046",
    "zip": "66062",
    "cityState": "Olathe, KS"
  },
  {
    "row": 3578,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/505-Foothill-Dr_Nashville_TN_37217_M70997-30485",
    "permalink": "505-Foothill-Dr_Nashville_TN_37217_M70997-30485",
    "zip": "37217",
    "cityState": "Nashville, TN"
  },
  {
    "row": 3579,
    "kw": "quarter",
    "url": "https://www.realtor.com/realestateandhomes-detail/704-Tobylynn-Dr_Nashville_TN_37211_M84653-75767",
    "permalink": "704-Tobylynn-Dr_Nashville_TN_37211_M84653-75767",
    "zip": "37211",
    "cityState": "Nashville, TN"
  },
  {
    "row": 3580,
    "kw": "living quarters",
    "url": "https://www.realtor.com/realestateandhomes-detail/5726-Southwick-Ct_Atlanta_GA_30349_M59357-33973",
    "permalink": "5726-Southwick-Ct_Atlanta_GA_30349_M59357-33973",
    "zip": "30349",
    "cityState": "Atlanta, GA"
  },
  {
    "row": 3581,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/287-Lincoln-St-SW_Atlanta_GA_30315_M65576-18574",
    "permalink": "287-Lincoln-St-SW_Atlanta_GA_30315_M65576-18574",
    "zip": "30315",
    "cityState": "Atlanta, GA"
  },
  {
    "row": 3582,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/2789-Headland-Dr_East-Point_GA_30344_M55843-85592",
    "permalink": "2789-Headland-Dr_East-Point_GA_30344_M55843-85592",
    "zip": "30344",
    "cityState": "East Point, GA"
  },
  {
    "row": 3583,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/1333-Eubanks-Ave_East-Point_GA_30344_M97680-72864",
    "permalink": "1333-Eubanks-Ave_East-Point_GA_30344_M97680-72864",
    "zip": "30344",
    "cityState": "East Point, GA"
  },
  {
    "row": 3584,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/771-Pinehurst-Ter-SW_Atlanta_GA_30310_M50632-36610",
    "permalink": "771-Pinehurst-Ter-SW_Atlanta_GA_30310_M50632-36610",
    "zip": "30310",
    "cityState": "Atlanta, GA"
  },
  {
    "row": 3587,
    "kw": "private entrance",
    "url": "https://www.realtor.com/realestateandhomes-detail/1-Apache-Dr_Girard_OH_44420_M42985-32445",
    "permalink": "1-Apache-Dr_Girard_OH_44420_M42985-32445",
    "zip": "44420",
    "cityState": "Girard, OH"
  },
  {
    "row": 3588,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/…ownship-Road-185_Cardington_OH_43315_M30269-03293",
    "permalink": "…ownship-Road-185_Cardington_OH_43315_M30269-03293",
    "zip": "43315",
    "cityState": "Cardington, OH"
  },
  {
    "row": 3589,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/28920-Bates-Rd_Perrysburg_OH_43551_M31111-19495",
    "permalink": "28920-Bates-Rd_Perrysburg_OH_43551_M31111-19495",
    "zip": "43551",
    "cityState": "Perrysburg, OH"
  },
  {
    "row": 3590,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/1516-Beechnut-Dr_Green_OH_44312_M44945-48153",
    "permalink": "1516-Beechnut-Dr_Green_OH_44312_M44945-48153",
    "zip": "44312",
    "cityState": "Green, OH"
  },
  {
    "row": 3591,
    "kw": "quarter",
    "url": "https://www.realtor.com/realestateandhomes-detail/…1-Middleham-Cir_Beech-Grove_IN_46107_M35049-84251",
    "permalink": "…1-Middleham-Cir_Beech-Grove_IN_46107_M35049-84251",
    "zip": "46107",
    "cityState": "Beech Grove, IN"
  },
  {
    "row": 3592,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/2501-W-Hemlock-Rd_Glendale_WI_53209_M84366-42289",
    "permalink": "2501-W-Hemlock-Rd_Glendale_WI_53209_M84366-42289",
    "zip": "53209",
    "cityState": "Glendale, WI"
  },
  {
    "row": 3593,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/3633-Grace-Dr_Lexington_KY_40517_M38851-95637",
    "permalink": "3633-Grace-Dr_Lexington_KY_40517_M38851-95637",
    "zip": "40517",
    "cityState": "Lexington, KY"
  },
  {
    "row": 3594,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/…aint-Andrews-Walk_Lexington_KY_40509_M36072-49791",
    "permalink": "…aint-Andrews-Walk_Lexington_KY_40509_M36072-49791",
    "zip": "40509",
    "cityState": "Lexington, KY"
  },
  {
    "row": 3595,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/…120-County-Road-653_Paw-Paw_MI_49079_M46602-15810",
    "permalink": "…120-County-Road-653_Paw-Paw_MI_49079_M46602-15810",
    "zip": "49079",
    "cityState": "Paw Paw, MI"
  },
  {
    "row": 3596,
    "kw": "multiple home",
    "url": "https://www.realtor.com/realestateandhomes-detail/1100-Raven-Dr_Pittsburgh_PA_15243_M39669-37826",
    "permalink": "1100-Raven-Dr_Pittsburgh_PA_15243_M39669-37826",
    "zip": "15243",
    "cityState": "Pittsburgh, PA"
  },
  {
    "row": 3597,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/…ood-Estates-Dr_Saint-Peters_MO_63376_M82466-69319",
    "permalink": "…ood-Estates-Dr_Saint-Peters_MO_63376_M82466-69319",
    "zip": "63376",
    "cityState": "Saint Peters, MO"
  },
  {
    "row": 3598,
    "kw": "living quarters",
    "url": "https://www.realtor.com/realestateandhomes-detail/8057-NW-North-Hwy_Blairstown_MO_64726_M94705-46781",
    "permalink": "8057-NW-North-Hwy_Blairstown_MO_64726_M94705-46781",
    "zip": "64726",
    "cityState": "Blairstown, MO"
  },
  {
    "row": 3599,
    "kw": "main house",
    "url": "https://www.realtor.com/realestateandhomes-detail/8735-Corliss-Rd_De-Soto_KS_66018_M77566-87779",
    "permalink": "8735-Corliss-Rd_De-Soto_KS_66018_M77566-87779",
    "zip": "66018",
    "cityState": "De Soto, KS"
  },
  {
    "row": 3600,
    "kw": "in law",
    "url": "https://www.realtor.com/realestateandhomes-detail/…1-Sugar-Valley-Dr_Nashville_TN_37211_M70617-95681",
    "permalink": "…1-Sugar-Valley-Dr_Nashville_TN_37211_M70617-95681",
    "zip": "37211",
    "cityState": "Nashville, TN"
  },
  {
    "row": 3601,
    "kw": "private entrance",
    "url": "https://www.realtor.com/realestateandhomes-detail/…Morning-Stroll-Dr_Nashville_TN_37206_M86633-03930",
    "permalink": "…Morning-Stroll-Dr_Nashville_TN_37206_M86633-03930",
    "zip": "37206",
    "cityState": "Nashville, TN"
  },
  {
    "row": 3611,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/1734-Mills-St_Sandusky_OH_44870_M37757-24900",
    "permalink": "1734-Mills-St_Sandusky_OH_44870_M37757-24900",
    "zip": "44870",
    "cityState": "Sandusky, OH"
  },
  {
    "row": 3612,
    "kw": "quarter",
    "url": "https://www.realtor.com/realestateandhomes-detail/8995-W-100-S_Jamestown_IN_46147_M37557-23849",
    "permalink": "8995-W-100-S_Jamestown_IN_46147_M37557-23849",
    "zip": "46147",
    "cityState": "Jamestown, IN"
  },
  {
    "row": 3613,
    "kw": "in-laws",
    "url": "https://www.realtor.com/realestateandhomes-detail/8744-N-Aspen-Way_McCordsville_IN_46055_M48900-35396",
    "permalink": "8744-N-Aspen-Way_McCordsville_IN_46055_M48900-35396",
    "zip": "46055",
    "cityState": "McCordsville, IN"
  },
  {
    "row": 3614,
    "kw": "quarter",
    "url": "https://www.realtor.com/realestateandhomes-detail/10828-Massasoit-Ave_Chicago-Ridge_IL_60415_M80656-32838",
    "permalink": "10828-Massasoit-Ave_Chicago-Ridge_IL_60415_M80656-32838",
    "zip": "60415",
    "cityState": "Chicago Ridge, IL"
  },
  {
    "row": 3615,
    "kw": "in law",
    "url": "https://www.realtor.com/realestateandhomes-detail/137-Woodbrier-Dr_Scottsville_KY_42164_M34850-61276",
    "permalink": "137-Woodbrier-Dr_Scottsville_KY_42164_M34850-61276",
    "zip": "42164",
    "cityState": "Scottsville, KY"
  },
  {
    "row": 3616,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/425-Spring-Rd_Brownsville_PA_15417_M49107-00570",
    "permalink": "425-Spring-Rd_Brownsville_PA_15417_M49107-00570",
    "zip": "15417",
    "cityState": "Brownsville, PA"
  },
  {
    "row": 3632,
    "kw": "main house",
    "url": "https://www.realtor.com/realestateandhomes-detail/6837-Packingham-Dr_Englewood_OH_45322_M33802-15644",
    "permalink": "6837-Packingham-Dr_Englewood_OH_45322_M33802-15644",
    "zip": "45322",
    "cityState": "Englewood, OH"
  },
  {
    "row": 3633,
    "kw": "quarter",
    "url": "https://www.realtor.com/realestateandhomes-detail/843-Mayfield-Dr_Boardman_OH_44512_M91619-59340",
    "permalink": "843-Mayfield-Dr_Boardman_OH_44512_M91619-59340",
    "zip": "44512",
    "cityState": "Boardman, OH"
  },
  {
    "row": 3634,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/3857-Miller-Rd_Ashville_OH_43103_M40110-91456",
    "permalink": "3857-Miller-Rd_Ashville_OH_43103_M40110-91456",
    "zip": "43103",
    "cityState": "Ashville, OH"
  },
  {
    "row": 3635,
    "kw": "quarter",
    "url": "https://www.realtor.com/realestateandhomes-detail/9425-W-Stargazer-Dr_Pendleton_IN_46064_M35497-17016",
    "permalink": "9425-W-Stargazer-Dr_Pendleton_IN_46064_M35497-17016",
    "zip": "46064",
    "cityState": "Pendleton, IN"
  },
  {
    "row": 3636,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/201-Southgate-Dr_Dubuque_IA_52003_M71535-44188",
    "permalink": "201-Southgate-Dr_Dubuque_IA_52003_M71535-44188",
    "zip": "52003",
    "cityState": "Dubuque, IA"
  },
  {
    "row": 3637,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/9412-Knolltop-Rd_Union_IL_60180_M70494-40264",
    "permalink": "9412-Knolltop-Rd_Union_IL_60180_M70494-40264",
    "zip": "60180",
    "cityState": "Union, IL"
  },
  {
    "row": 3638,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/7304-Inverway-Dr_Village-of-Lakewood_IL_60014_M71231-52421",
    "permalink": "7304-Inverway-Dr_Village-of-Lakewood_IL_60014_M71231-52421",
    "zip": "60014",
    "cityState": "Village of Lakewood, IL"
  },
  {
    "row": 3639,
    "kw": "both homes",
    "url": "https://www.realtor.com/realestateandhomes-detail/558-and-R-558-Russell-Ave_Johnstown_PA_15902_M94906-45536",
    "permalink": "558-and-R-558-Russell-Ave_Johnstown_PA_15902_M94906-45536",
    "zip": "15902",
    "cityState": "Johnstown, PA"
  },
  {
    "row": 3640,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/537-Lebanon-School-Rd_Rostraver-Township_PA_15012_M39666-27071",
    "permalink": "537-Lebanon-School-Rd_Rostraver-Township_PA_15012_M39666-27071",
    "zip": "15012",
    "cityState": "Rostraver Township, PA"
  },
  {
    "row": 3641,
    "kw": "private entrance",
    "url": "https://www.realtor.com/realestateandhomes-detail/5224-Hunning-Rd_High-Ridge_MO_63049_M88781-07117",
    "permalink": "5224-Hunning-Rd_High-Ridge_MO_63049_M88781-07117",
    "zip": "63049",
    "cityState": "High Ridge, MO"
  },
  {
    "row": 3642,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/4393-Highway-E_New-Haven_MO_63068_M80712-89953",
    "permalink": "4393-Highway-E_New-Haven_MO_63068_M80712-89953",
    "zip": "63068",
    "cityState": "New Haven, MO"
  },
  {
    "row": 3643,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/385-Autumn-Rdg_Altenburg_MO_63732_M86925-94197",
    "permalink": "385-Autumn-Rdg_Altenburg_MO_63732_M86925-94197",
    "zip": "63732",
    "cityState": "Altenburg, MO"
  },
  {
    "row": 3644,
    "kw": "quarter",
    "url": "https://www.realtor.com/realestateandhomes-detail/866-Boulder-Crest-Ct_Eureka_MO_63025_M90098-19076",
    "permalink": "866-Boulder-Crest-Ct_Eureka_MO_63025_M90098-19076",
    "zip": "63025",
    "cityState": "Eureka, MO"
  },
  {
    "row": 3645,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/213-Woodland-Place-Ct_Saint-Charles_MO_63303_M89434-50242",
    "permalink": "213-Woodland-Place-Ct_Saint-Charles_MO_63303_M89434-50242",
    "zip": "63303",
    "cityState": "Saint Charles, MO"
  },
  {
    "row": 3646,
    "kw": "quarter",
    "url": "https://www.realtor.com/realestateandhomes-detail/308-E-Oak-St_Lone-Jack_MO_64070_M75870-41135",
    "permalink": "308-E-Oak-St_Lone-Jack_MO_64070_M75870-41135",
    "zip": "64070",
    "cityState": "Lone Jack, MO"
  },
  {
    "row": 3647,
    "kw": "living quarters",
    "url": "https://www.realtor.com/realestateandhomes-detail/739-Winterfield-Dr_Saint-Peters_MO_63304_M74074-19659",
    "permalink": "739-Winterfield-Dr_Saint-Peters_MO_63304_M74074-19659",
    "zip": "63304",
    "cityState": "Saint Peters, MO"
  },
  {
    "row": 3648,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/7-SE-230th-Rd_Warrensburg_MO_64093_M84177-81563",
    "permalink": "7-SE-230th-Rd_Warrensburg_MO_64093_M84177-81563",
    "zip": "64093",
    "cityState": "Warrensburg, MO"
  },
  {
    "row": 3649,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/5046-Warren-Rd_Imperial_MO_63052_M71972-80339",
    "permalink": "5046-Warren-Rd_Imperial_MO_63052_M71972-80339",
    "zip": "63052",
    "cityState": "Imperial, MO"
  },
  {
    "row": 3650,
    "kw": "quarter",
    "url": "https://www.realtor.com/realestateandhomes-detail/1696-SW-500th-Rd_Holden_MO_64040_M87243-15156",
    "permalink": "1696-SW-500th-Rd_Holden_MO_64040_M87243-15156",
    "zip": "64040",
    "cityState": "Holden, MO"
  },
  {
    "row": 3651,
    "kw": "quarter",
    "url": "https://www.realtor.com/realestateandhomes-detail/9451-N-Adrian-Ave_Kansas-City_MO_64154_M80559-29967",
    "permalink": "9451-N-Adrian-Ave_Kansas-City_MO_64154_M80559-29967",
    "zip": "64154",
    "cityState": "Kansas City, MO"
  },
  {
    "row": 3652,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/14113-Cameron-Rd_Excelsior-Springs_MO_64024_M75335-46317",
    "permalink": "14113-Cameron-Rd_Excelsior-Springs_MO_64024_M75335-46317",
    "zip": "64024",
    "cityState": "Excelsior Springs, MO"
  },
  {
    "row": 3653,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/1946-Masters-Dr_Festus_MO_63028_M78649-88874",
    "permalink": "1946-Masters-Dr_Festus_MO_63028_M78649-88874",
    "zip": "63028",
    "cityState": "Festus, MO"
  },
  {
    "row": 3654,
    "kw": "carriage house",
    "url": "https://www.realtor.com/realestateandhomes-detail/939-Rayburn-Ave_Saint-Louis_MO_63126_M72290-33003",
    "permalink": "939-Rayburn-Ave_Saint-Louis_MO_63126_M72290-33003",
    "zip": "63126",
    "cityState": "Saint Louis, MO"
  },
  {
    "row": 3655,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/23388-Forest-Haven-Dr_Wright-City_MO_63390_M78537-31136",
    "permalink": "23388-Forest-Haven-Dr_Wright-City_MO_63390_M78537-31136",
    "zip": "63390",
    "cityState": "Wright City, MO"
  },
  {
    "row": 3656,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/1208-NW-Fairway-Cir_Blue-Springs_MO_64014_M80747-83232",
    "permalink": "1208-NW-Fairway-Cir_Blue-Springs_MO_64014_M80747-83232",
    "zip": "64014",
    "cityState": "Blue Springs, MO"
  },
  {
    "row": 3662,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/10605-Snow-Rd_Parma-Heights_OH_44130_M44269-23277",
    "permalink": "10605-Snow-Rd_Parma-Heights_OH_44130_M44269-23277",
    "zip": "44130",
    "cityState": "Parma Heights, OH"
  },
  {
    "row": 3663,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/17716-Delavan-Ave_Cleveland_OH_44119_M40523-11685",
    "permalink": "17716-Delavan-Ave_Cleveland_OH_44119_M40523-11685",
    "zip": "44119",
    "cityState": "Cleveland, OH"
  },
  {
    "row": 3664,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/5349-Roden-Park-Dr_Monroe_OH_45050_M90370-10942",
    "permalink": "5349-Roden-Park-Dr_Monroe_OH_45050_M90370-10942",
    "zip": "45050",
    "cityState": "Monroe, OH"
  },
  {
    "row": 3665,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/2660-S-Medina-Line-Rd_Wadsworth_OH_44281_M46275-98572",
    "permalink": "2660-S-Medina-Line-Rd_Wadsworth_OH_44281_M46275-98572",
    "zip": "44281",
    "cityState": "Wadsworth, OH"
  },
  {
    "row": 3666,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/4329-Dudley-North-Dr_Indianapolis_IN_46237_M33084-29149",
    "permalink": "4329-Dudley-North-Dr_Indianapolis_IN_46237_M33084-29149",
    "zip": "46237",
    "cityState": "Indianapolis, IN"
  },
  {
    "row": 3667,
    "kw": "quarter",
    "url": "https://www.realtor.com/realestateandhomes-detail/995-Adlo-Ln_Westfield_IN_46074_M49285-13200",
    "permalink": "995-Adlo-Ln_Westfield_IN_46074_M49285-13200",
    "zip": "46074",
    "cityState": "Westfield, IN"
  },
  {
    "row": 3668,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/1225-Touchstone-Dr_Indianapolis_IN_46239_M33275-08608",
    "permalink": "1225-Touchstone-Dr_Indianapolis_IN_46239_M33275-08608",
    "zip": "46239",
    "cityState": "Indianapolis, IN"
  },
  {
    "row": 3669,
    "kw": "multi generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/203-Windham-Cir_Yorkville_IL_60560_M78249-55013",
    "permalink": "203-Windham-Cir_Yorkville_IL_60560_M78249-55013",
    "zip": "60560",
    "cityState": "Yorkville, IL"
  },
  {
    "row": 3670,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/865-Myers-Rd_Sugar-Grove_IL_60554_M88294-31376",
    "permalink": "865-Myers-Rd_Sugar-Grove_IL_60554_M88294-31376",
    "zip": "60554",
    "cityState": "Sugar Grove, IL"
  },
  {
    "row": 3671,
    "kw": "multi-generational living",
    "url": "https://www.realtor.com/realestateandhomes-detail/140-Elm-St_Stark-City_MO_64866_M71908-37154",
    "permalink": "140-Elm-St_Stark-City_MO_64866_M71908-37154",
    "zip": "64866",
    "cityState": "Stark City, MO"
  },
  {
    "row": 3672,
    "kw": "in-law",
    "url": "https://www.realtor.com/realestateandhomes-detail/513-Winter-Park-Dr_O-Fallon_MO_63366_M76668-80191",
    "permalink": "513-Winter-Park-Dr_O-Fallon_MO_63366_M76668-80191",
    "zip": "63366",
    "cityState": "O Fallon, MO"
  }
];
  const items = ALL.slice(START, Math.min(ALL.length, START + (LIMIT === Infinity ? ALL.length : LIMIT)));
  const total = items.length;
  console.log(`%c[realtor] Processing ${total} listings (${START + 1} to ${START + total})...`, "color:#3b82f6;font-size:14px;font-weight:bold");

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

      // 1. Next.js payload
      const nextEl = doc.getElementById("__NEXT_DATA__");
      if (nextEl) {
        const nd = JSON.parse(nextEl.textContent);
        const prop = nd?.props?.pageProps?.initialReduxState?.propertyDetails
          ?? nd?.props?.pageProps?.propertyDetails;
        const text = prop?.description?.text;
        if (text && text.length > 25) return cleanText(text);
      }

      // 2. JSON-LD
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

      // 3. Meta og:description
      const og = doc.querySelector('meta[property="og:description"]')?.getAttribute("content");
      if (og && og.length > 40 && !og.includes("Search apartments")) return cleanText(og);
    } catch {}

    // 4. Raw regex on HTML for JSON text/description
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

  window.dl = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([json], { type: "application/json" }));
    a.download = "fixed-realtor.json";
    a.click();
  };
  console.log("Tip: type dl() to download JSON file.");
  console.table(results.map(r => ({ Row: r.row, Kw: r.kw, Sentence: r.sentence.slice(0, 90) + "…" })));
})();
