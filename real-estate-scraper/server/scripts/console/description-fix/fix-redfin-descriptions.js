// fix-redfin-descriptions.js — paste on https://www.redfin.com
// 157 listings.
(async () => {
  if (!location.hostname.includes("redfin.com")) { console.error("Open redfin.com first!"); return; }
  
  const ADU_KW = [
    "accessory dwelling","adu","mother-in-law","mother in law","in-law","in law",
    "guest house","guesthouse","casita","carriage house","garage apartment",
    "separate entrance","private entrance","second kitchen","2nd kitchen","kitchenette",
    "two homes","2 homes","two houses","2 houses","living quarters","quarters",
    "quarter","multi-generational living","multigenerational living","multi-generational",
    "multigenerational","multi generational","additional living","basement apartment",
    "granny flat","tiny home","detached suite","rental income","income potential",
    "side unit","rear unit","separate living","duplex","triplex","quadplex",
    "fourplex","multi-family","multifamily","main house","4 house"
  ];

  function clean(t) {
    if (!t) return "";
    return String(t).replace(/<[^>]+>/g," ").replace(/&amp;/g,"&").replace(/&lt;/g,"<")
      .replace(/&gt;/g,">").replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&nbsp;/g," ")
      .replace(/\\u[0-9a-fA-F]{4}/g," ").replace(/\\n|\\r|\\t/g," ")
      .replace(/\r?\n+/g," ").replace(/\s+/g," ").trim();
  }

  function sentence(desc, kw) {
    if (!desc) return "";
    const c = clean(desc); if (!c) return "";
    let tgt = kw?.trim() || "";
    const lo = c.toLowerCase();
    let idx = tgt ? lo.indexOf(tgt.toLowerCase()) : -1;
    if (idx < 0) { for (const a of ADU_KW) { const ai = lo.indexOf(a.toLowerCase()); if (ai >= 0) { tgt = a; idx = ai; break; } } }
    if (idx < 0) { const d = c.search(/[.!?](?:\s|$)/); return d > 0 ? c.slice(0, d+1).trim() : c.slice(0,160).trim(); }
    let s = 0;
    for (let i = idx-1; i >= 0; i--) {
      const ch = c[i];
      if (".!?;".includes(ch)) {
        if (ch==="." && /\d/.test(c[i-1]??"") && /\d/.test(c[i+1]??"")) continue;
        if (/\s/.test(c[i+1]??"")) { s = i+1; while (s < idx && /\s/.test(c[s])) s++; break; }
      }
    }
    let e = c.length;
    for (let i = idx+tgt.length; i < c.length; i++) {
      const ch = c[i];
      if (".!?;".includes(ch)) {
        if (ch==="." && /\d/.test(c[i-1]??"") && /\d/.test(c[i+1]??"")) continue;
        e = i+1; break;
      }
    }
    let r = c.slice(s, e).trim();
    if (r.length > 220) {
      const rlo = r.toLowerCase(), ri = rlo.indexOf(tgt.toLowerCase());
      let rs = Math.max(0, ri-60), re = Math.min(r.length, ri+tgt.length+80);
      while (rs > 0 && !/\s/.test(r[rs])) rs--;
      while (re < r.length && !/\s/.test(r[re])) re++;
      r = (rs > 0 ? "... " : "") + r.slice(rs,re).trim() + (re < r.length ? " ..." : "");
    }
    return r;
  }

  const sleep = ms => new Promise(r => setTimeout(r, ms));


  const DELAY = 2500;
  const RETRY_WAITS = [10000, 30000, 60000];
  const START = 0;
  const LIMIT = Infinity;

  const ALL = [
  {
    "row": 2268,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/OH/Columbus/2643-Blossom-Ave-43231/unit-2643-2645/home/203269088"
  },
  {
    "row": 2269,
    "kw": "in-law",
    "url": "https://www.redfin.com/OH/Cincinnati/4384-Yakima-Ct-45236/home/76163570"
  },
  {
    "row": 2270,
    "kw": "two houses",
    "url": "https://www.redfin.com/OH/Cincinnati/6941-Rosemary-Ln-45236/home/98255434"
  },
  {
    "row": 2271,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/OH/Dayton/3776-Reinwood-Dr-45414/home/100857567"
  },
  {
    "row": 2272,
    "kw": "in law",
    "url": "https://www.redfin.com/IN/Indianapolis/11503-Basalt-Dr-46235/home/190619533"
  },
  {
    "row": 2273,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/WI/Milwaukee/4449-W-Tesch-Ave-53220/home/63699956"
  },
  {
    "row": 2274,
    "kw": "in-law",
    "url": "https://www.redfin.com/IA/Des-Moines/4951-E-Hull-Ave-50317/home/124578013"
  },
  {
    "row": 2275,
    "kw": "private entrance",
    "url": "https://www.redfin.com/IL/Elmwood-Park/2918-N-74th-Ave-60707/home/13537499"
  },
  {
    "row": 2276,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/IA/Des-Moines/1322-Oak-Park-Ave-50313/home/125132188"
  },
  {
    "row": 2930,
    "kw": "in-law",
    "url": "https://www.redfin.com/OH/Hamilton/418-Hamilton-View-Dr-45013/home/75579792"
  },
  {
    "row": 2932,
    "kw": "in-law",
    "url": "https://www.redfin.com/OH/Wakeman/51890-US-Highway-20-44889/home/75855484"
  },
  {
    "row": 2934,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/OH/Galloway/121-Hubbard-Rd-43119/home/75688562"
  },
  {
    "row": 2935,
    "kw": "quarter",
    "url": "https://www.redfin.com/OH/Galena/404-Hawking-Dr-43021/home/70247465"
  },
  {
    "row": 2936,
    "kw": "in-law",
    "url": "https://www.redfin.com/IN/Roanoke/10878-Rothvale-Ln-46783/home/147081610"
  },
  {
    "row": 2937,
    "kw": "main home",
    "url": "https://www.redfin.com/IN/Indianapolis/3326-Ruckle-St-46205/home/60016858"
  },
  {
    "row": 2938,
    "kw": "quarter",
    "url": "https://www.redfin.com/IN/Greenwood/1040-Lawndale-Dr-46142/home/82508921"
  },
  {
    "row": 2939,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/IN/Warsaw/208-E-Winona-Ave-46580/home/129527705"
  },
  {
    "row": 2940,
    "kw": "quarter",
    "url": "https://www.redfin.com/IN/McCordsville/6833-Cardiff-Dr-46055/home/176631968"
  },
  {
    "row": 2941,
    "kw": "quarter",
    "url": "https://www.redfin.com/IN/Indianapolis/7846-5-Points-Rd-46259/home/82288101"
  },
  {
    "row": 2942,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/WI/Bristol/6511-203rd-Ave-53104/home/57688795"
  },
  {
    "row": 2945,
    "kw": "in-law",
    "url": "https://www.redfin.com/IL/Shorewood/500-Westwood-Dr-60404/home/23348604"
  },
  {
    "row": 2946,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/IL/Sugar-Grove/5S569-Sugar-Grove-Pkwy-60554/home/16965969"
  },
  {
    "row": 2947,
    "kw": "in-law",
    "url": "https://www.redfin.com/IL/Malta/506-N-2nd-St-60150/home/14211160"
  },
  {
    "row": 2948,
    "kw": "in-law",
    "url": "https://www.redfin.com/MI/Detroit/7595-E-Brentwood-St-48234/home/98467142"
  },
  {
    "row": 2949,
    "kw": "main home",
    "url": "https://www.redfin.com/MI/Kalamazoo/176-Oakhurst-Ave-49001/home/111944608"
  },
  {
    "row": 2950,
    "kw": "quarter",
    "url": "https://www.redfin.com/MI/South-Haven/746-Lee-St-49090/home/137216774"
  },
  {
    "row": 2951,
    "kw": "in-law",
    "url": "https://www.redfin.com/PA/Pleasant-Hills/452-Grace-St-15236/home/73576897"
  },
  {
    "row": 2953,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/MO/Saint-Louis/1728-Featherwood-Dr-63146/home/93442141"
  },
  {
    "row": 2954,
    "kw": "private entrance",
    "url": "https://www.redfin.com/MO/Belton/8006-E-163rd-Ter-64012/home/103237190"
  },
  {
    "row": 2955,
    "kw": "carriage house",
    "url": "https://www.redfin.com/MO/Buckner/29-S-Hudson-St-64016/home/93102915"
  },
  {
    "row": 2956,
    "kw": "private entrance",
    "url": "https://www.redfin.com/MO/Granby/19841-Gum-Rd-64844/home/144306440"
  },
  {
    "row": 2957,
    "kw": "quarter",
    "url": "https://www.redfin.com/MO/Rich-Hill/2758-SW-County-Road-6008-64779/home/205588920"
  },
  {
    "row": 2958,
    "kw": "in-law",
    "url": "https://www.redfin.com/MO/Warrensburg/7-SE-230th-Rd-64093/home/172601254"
  },
  {
    "row": 2959,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/MO/Seneca/14265-State-Route-K-64865/home/201989337"
  },
  {
    "row": 2960,
    "kw": "both homes",
    "url": "https://www.redfin.com/MO/Van-Buren/1806-Sharon-Dr-63965/home/113017219"
  },
  {
    "row": 2962,
    "kw": "in-laws",
    "url": "https://www.redfin.com/MO/High-Ridge/2332-Appaloosa-Trl-63049/home/109850115"
  },
  {
    "row": 2963,
    "kw": "in-law",
    "url": "https://www.redfin.com/MO/Hillsboro/6482-S-Lakeshore-Dr-63050/home/80003681"
  },
  {
    "row": 2964,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/MO/Ballwin/307-Twistedoak-Ct-63021/home/93550041"
  },
  {
    "row": 2965,
    "kw": "living quarters",
    "url": "https://www.redfin.com/MO/New-Haven/4393-Highway-E-63068/home/148182928"
  },
  {
    "row": 2966,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/MO/Independence/13300-E-Kentucky-Rd-64050/home/93094028"
  },
  {
    "row": 2967,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/MO/O-Fallon/1128-Patsy-Ln-63366/home/81114167"
  },
  {
    "row": 2970,
    "kw": "private entrance",
    "url": "https://www.redfin.com/MO/Wright-City/1564-Highway-J-63390/home/78206979"
  },
  {
    "row": 2971,
    "kw": "in-law",
    "url": "https://www.redfin.com/MO/Herculaneum/1562-Scenic-Dr-63048/home/80000088"
  },
  {
    "row": 2973,
    "kw": "in-law",
    "url": "https://www.redfin.com/MO/Raymore/226-N-Sunset-Ln-64083/home/103233700"
  },
  {
    "row": 2974,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/NE/Omaha/16507-Briar-St-68136/home/63982846"
  },
  {
    "row": 2975,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/KS/Shawnee/10805-W-57th-Ter-66203/home/83222232"
  },
  {
    "row": 2976,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/TN/Nashville/314-Lorna-Dr-37214/home/108081952"
  },
  {
    "row": 2977,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/TN/Nashville/2543-Woodberry-Dr-37214/home/108035557"
  },
  {
    "row": 2978,
    "kw": "quarter",
    "url": "https://www.redfin.com/TN/Nashville/734-Bellevue-Rd-37221/home/144500185"
  },
  {
    "row": 2979,
    "kw": "in-law",
    "url": "https://www.redfin.com/TN/Nashville/915-Patricia-Dr-37217/home/108004040"
  },
  {
    "row": 2981,
    "kw": "private entrance",
    "url": "https://www.redfin.com/TN/Nashville/1208-Dempsey-Dr-37217/home/108128524"
  },
  {
    "row": 2982,
    "kw": "quarter",
    "url": "https://www.redfin.com/TN/Nashville/3318-Olsen-Ln-37218/home/108035070"
  },
  {
    "row": 2983,
    "kw": "in-law",
    "url": "https://www.redfin.com/TN/Nashville/1225-Dalemere-Dr-37207/home/87817879"
  },
  {
    "row": 2984,
    "kw": "private apartment",
    "url": "https://www.redfin.com/TN/Nashville/2325-Selma-Ave-37214/home/108109964"
  },
  {
    "row": 2985,
    "kw": "in-law",
    "url": "https://www.redfin.com/TN/Nashville/469B-Radnor-St-37211/home/205281714"
  },
  {
    "row": 2986,
    "kw": "private entrance",
    "url": "https://www.redfin.com/TN/Nashville/2707-Jones-Ave-37207/home/107995837"
  },
  {
    "row": 2987,
    "kw": "main house",
    "url": "https://www.redfin.com/TN/Nashville/1700-14th-Ave-N-37208/home/61711958"
  },
  {
    "row": 2989,
    "kw": "living quarters",
    "url": "https://www.redfin.com/TN/Nashville/5333-Windypine-Dr-37211/home/97207079"
  },
  {
    "row": 2991,
    "kw": "in-law",
    "url": "https://www.redfin.com/TN/Nashville/473-Sunliner-Dr-37209/home/60678825"
  },
  {
    "row": 2992,
    "kw": "main home",
    "url": "https://www.redfin.com/TN/Nashville/2838-Brunswick-Dr-37207/home/108080528"
  },
  {
    "row": 2993,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/TN/Nashville/5005-Suter-Dr-37211/home/102070969"
  },
  {
    "row": 2994,
    "kw": "both homes",
    "url": "https://www.redfin.com/TN/Nashville/2212-18th-Ave-N-37208/home/189666819"
  },
  {
    "row": 2996,
    "kw": "main residence",
    "url": "https://www.redfin.com/TN/Nashville/1819-Rosebank-Ave-37216/home/108060649"
  },
  {
    "row": 2998,
    "kw": "in-law",
    "url": "https://www.redfin.com/GA/Atlanta/2612-Clairmont-Rd-NE-30329/home/23749918"
  },
  {
    "row": 2999,
    "kw": "ADU",
    "url": "https://www.redfin.com/GA/Atlanta/2678-Beechwood-Ave-30340/home/23847472"
  },
  {
    "row": 3000,
    "kw": "ADU",
    "url": "https://www.redfin.com/GA/Atlanta/3053-Wembley-Rdg-30340/home/23812010"
  },
  {
    "row": 3001,
    "kw": "in-law",
    "url": "https://www.redfin.com/GA/South-Fulton/775-Abercorn-Dr-SW-30331/home/24815677"
  },
  {
    "row": 3002,
    "kw": "in-laws",
    "url": "https://www.redfin.com/GA/South-Fulton/5190-Amberland-Sq-30349/home/24706472"
  },
  {
    "row": 3003,
    "kw": "in-law",
    "url": "https://www.redfin.com/GA/Atlanta/1545-Old-Spring-House-Ln-30338/home/23813338"
  },
  {
    "row": 3004,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/GA/South-Fulton/5300-Forest-Downs-Ln-30349/home/24774329"
  },
  {
    "row": 3005,
    "kw": "private studio",
    "url": "https://www.redfin.com/GA/South-Fulton/4304-Bellwood-Cir-30349/home/24558219"
  },
  {
    "row": 3006,
    "kw": "main residence",
    "url": "https://www.redfin.com/GA/South-Fulton/5420-Forest-Downs-Cir-30349/home/24835178"
  },
  {
    "row": 3007,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/GA/South-Fulton/2986-Parkland-Vw-30331/home/24788400"
  },
  {
    "row": 3356,
    "kw": "living quarters",
    "url": "https://www.redfin.com/OH/Chillicothe/11604-US-Highway-50-45601/home/76022887"
  },
  {
    "row": 3357,
    "kw": "in-law",
    "url": "https://www.redfin.com/OH/Urbana/1121-Edinger-Rd-43078/home/76336632"
  },
  {
    "row": 3358,
    "kw": "in-law",
    "url": "https://www.redfin.com/IN/Alexandria/11825-N-200-E-46001/home/60046601"
  },
  {
    "row": 3359,
    "kw": "in law",
    "url": "https://www.redfin.com/WI/Oxford/347-S-Freedom-Ln-53952/home/57602148"
  },
  {
    "row": 3360,
    "kw": "private entrance",
    "url": "https://www.redfin.com/IL/Algonquin/1600-Farmhill-Dr-60102/home/17796678"
  },
  {
    "row": 3361,
    "kw": "living quarters",
    "url": "https://www.redfin.com/KY/Franklin/3465-Sportsman-Lake-Rd-42134/home/97502392"
  },
  {
    "row": 3362,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/PA/Monongahela/121-Tower-St-15063/home/70039991"
  },
  {
    "row": 3363,
    "kw": "in law",
    "url": "https://www.redfin.com/PA/Pittsburgh/4953-Brownsville-Rd-15236/home/74584659"
  },
  {
    "row": 3364,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/MO/Kansas-City/9528-Pearl-Ave-64139/home/93060682"
  },
  {
    "row": 3365,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/MO/O-Fallon/420-Bittersweet-Dr-63366/home/62710642"
  },
  {
    "row": 3366,
    "kw": "main house",
    "url": "https://www.redfin.com/MO/Blue-Springs/516-SW-13th-St-64015/home/93195301"
  },
  {
    "row": 3367,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/MO/Carthage/4267-County-Lane-122-64836/home/134688677"
  },
  {
    "row": 3368,
    "kw": "main house",
    "url": "https://www.redfin.com/MO/Hillsboro/10304-Turkey-Trail-Dr-63050/home/80004418"
  },
  {
    "row": 3369,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/MO/Lees-Summit/820-NE-Adams-Dr-64086/home/93262722"
  },
  {
    "row": 3370,
    "kw": "quarter",
    "url": "https://www.redfin.com/MO/Grain-Valley/1110-R-D-Mize-Rd-64029/home/93200905"
  },
  {
    "row": 3371,
    "kw": "living quarters",
    "url": "https://www.redfin.com/MO/Saint-Joseph/1309-S-35th-St-64507/home/77765828"
  },
  {
    "row": 3372,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/MO/Clinton/107-N-Deercreek-Dr-64735/home/86001549"
  },
  {
    "row": 3374,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/MO/Dexter/16482-Shady-Mount-Dr-63841/home/77801358"
  },
  {
    "row": 3375,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/MO/Dexter/1000-Susan-St-63841/home/77801609"
  },
  {
    "row": 3376,
    "kw": "in-law",
    "url": "https://www.redfin.com/MO/Saint-Charles/20-Sandalwood-Ct-63304/home/103295059"
  },
  {
    "row": 3377,
    "kw": "in law",
    "url": "https://www.redfin.com/MO/Seneca/2953-Rowan-Dr-64865/home/77059008"
  },
  {
    "row": 3378,
    "kw": "quarter",
    "url": "https://www.redfin.com/MO/Florissant/1375-Jackson-Ln-63031/home/93340887"
  },
  {
    "row": 3379,
    "kw": "main home",
    "url": "https://www.redfin.com/MO/East-Prairie/40-Alesia-Dr-63845/home/93025485"
  },
  {
    "row": 3380,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/MO/Chillicothe/2216-Country-Club-Dr-64601/home/77927478"
  },
  {
    "row": 3381,
    "kw": "guest house",
    "url": "https://www.redfin.com/MO/Joplin/3110-Sunset-Dr-64804/home/134634126"
  },
  {
    "row": 3382,
    "kw": "main home",
    "url": "https://www.redfin.com/MO/Loma-Linda/5112-Butterfield-Dr-64804/home/77054509"
  },
  {
    "row": 3383,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/MO/Poplar-Bluff/1810-Renee-Ave-63901/home/77129957"
  },
  {
    "row": 3384,
    "kw": "main house",
    "url": "https://www.redfin.com/MO/Ellington/60863-Highway-21-63638/home/77736089"
  },
  {
    "row": 3385,
    "kw": "guest house",
    "url": "https://www.redfin.com/MO/Webb-City/606-Meadowmere-Dr-64870/home/134764416"
  },
  {
    "row": 3386,
    "kw": "living quarters",
    "url": "https://www.redfin.com/MO/Doniphan/19-Fox-Dr-63935/home/201992273"
  },
  {
    "row": 3387,
    "kw": "in-laws",
    "url": "https://www.redfin.com/MO/Carthage/4948-Deer-Run-Loop-64836/home/134925250"
  },
  {
    "row": 3389,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/MO/Independence/20204-E-23rd-Ter-Ct-S-64057/home/93071617"
  },
  {
    "row": 3390,
    "kw": "guest house",
    "url": "https://www.redfin.com/GA/Atlanta/3145-Queens-Walk-NE-30345/home/23780935"
  },
  {
    "row": 3391,
    "kw": "in-law",
    "url": "https://www.redfin.com/GA/Chamblee/3019-Trafalgar-Way-30341/home/23898443"
  },
  {
    "row": 3392,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/GA/South-Fulton/4360-Stonewall-Tell-Rd-30349/home/24697570"
  },
  {
    "row": 3393,
    "kw": "in-law",
    "url": "https://www.redfin.com/GA/South-Fulton/4090-Welcome-All-Ter-30349/home/24809225"
  },
  {
    "row": 3484,
    "kw": "in-law",
    "url": "https://www.redfin.com/OH/Manchester/3258-Old-Dutch-Rd-45144/home/174795031"
  },
  {
    "row": 3485,
    "kw": "living quarters",
    "url": "https://www.redfin.com/OH/Eaton/421-E-Lexington-Rd-45320/home/76350831"
  },
  {
    "row": 3486,
    "kw": "living quarters",
    "url": "https://www.redfin.com/OH/Cleves/9275-West-Rd-45002/home/101047333"
  },
  {
    "row": 3487,
    "kw": "in-law",
    "url": "https://www.redfin.com/IN/Indianapolis/810-Gettysburg-Ct-46217/home/60009575"
  },
  {
    "row": 3488,
    "kw": "main home",
    "url": "https://www.redfin.com/WI/Bagley/305-Lake-View-Ln-53801/home/88909658"
  },
  {
    "row": 3489,
    "kw": "both homes",
    "url": "https://www.redfin.com/MI/Kalamazoo/1865-N-Drake-Rd-49006/home/206870497"
  },
  {
    "row": 3491,
    "kw": "quarter",
    "url": "https://www.redfin.com/PA/Johnstown/102-Kinamrok-St-15904/home/117704519"
  },
  {
    "row": 3492,
    "kw": "quarter",
    "url": "https://www.redfin.com/MO/Saint-Peters/1-Fishers-Hill-Dr-63376/home/103332849"
  },
  {
    "row": 3493,
    "kw": "in-law",
    "url": "https://www.redfin.com/MO/Sarcoxie/380-County-Road-100-64862/home/135029566"
  },
  {
    "row": 3494,
    "kw": "in-law",
    "url": "https://www.redfin.com/TN/Nashville/2411-14th-Ave-N-37208/home/108001802"
  },
  {
    "row": 3495,
    "kw": "multi generational living",
    "url": "https://www.redfin.com/TN/Nashville/1175-Old-Hickory-Blvd-37207/home/60778539"
  },
  {
    "row": 3496,
    "kw": "in-law",
    "url": "https://www.redfin.com/TN/Nashville/104-Eller-Ct-37221/home/68809594"
  },
  {
    "row": 3497,
    "kw": "private entrance",
    "url": "https://www.redfin.com/OH/Elyria/127-Pasadena-Ave-44035/home/75822476"
  },
  {
    "row": 3498,
    "kw": "main house",
    "url": "https://www.redfin.com/IN/Indianapolis/5528-Meadowood-Dr-46224/home/60105132"
  },
  {
    "row": 3499,
    "kw": "two houses",
    "url": "https://www.redfin.com/IN/Whitestown/6887-Seabiscuit-Rd-46075/home/191024102"
  },
  {
    "row": 3500,
    "kw": "living quarters",
    "url": "https://www.redfin.com/IN/La-Porte/1064-Albin-Dr-46350/home/129979006"
  },
  {
    "row": 3501,
    "kw": "in-law",
    "url": "https://www.redfin.com/IL/Tinley-Park/16621-84th-Ave-60477/home/13010846"
  },
  {
    "row": 3502,
    "kw": "private entrance",
    "url": "https://www.redfin.com/IL/Waukegan/622-W-Water-St-60085/home/17698944"
  },
  {
    "row": 3503,
    "kw": "main home",
    "url": "https://www.redfin.com/IL/Chicago/8001-S-Kostner-Ave-60652/home/13971210"
  },
  {
    "row": 3504,
    "kw": "quarter",
    "url": "https://www.redfin.com/KS/Lawrence/2408-Anderson-Rd-66046/home/83419739"
  },
  {
    "row": 3506,
    "kw": "quarter",
    "url": "https://www.redfin.com/OH/Chillicothe/850-Golfview-Dr-45601/home/76034996"
  },
  {
    "row": 3507,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/OH/Sandusky/1917-Clinton-St-44870/home/118091415"
  },
  {
    "row": 3508,
    "kw": "living quarters",
    "url": "https://www.redfin.com/OH/Portland/53778-State-Route-124-45770/home/71312826"
  },
  {
    "row": 3509,
    "kw": "private entrance",
    "url": "https://www.redfin.com/IL/South-Holland/Undisclosed-address-60473/home/12909446"
  },
  {
    "row": 3510,
    "kw": "in-law",
    "url": "https://www.redfin.com/MO/Lees-Summit/208-NE-Maple-St-64063/home/93274030"
  },
  {
    "row": 3514,
    "kw": "in-law",
    "url": "https://www.redfin.com/PA/Everett/323-Hospital-Dr-15537/home/178159736"
  },
  {
    "row": 3602,
    "kw": "in-law",
    "url": "https://www.redfin.com/IL/McHenry/Undisclosed-address-60050/home/14364894"
  },
  {
    "row": 3603,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/MO/Kansas-City/7034-NW-Winter-Ave-64152/home/106394234"
  },
  {
    "row": 3604,
    "kw": "private entrance",
    "url": "https://www.redfin.com/MO/Blue-Springs/808-NW-Mock-Ave-64015/home/93199090"
  },
  {
    "row": 3605,
    "kw": "living quarters",
    "url": "https://www.redfin.com/MO/Mine-La-Motte/13907-2-Highway-T-63645/home/205185946"
  },
  {
    "row": 3606,
    "kw": "private entrance",
    "url": "https://www.redfin.com/MO/Maryland-Heights/11813-Jonesdale-Ct-63043/home/62740291"
  },
  {
    "row": 3608,
    "kw": "in-law",
    "url": "https://www.redfin.com/MO/Jackson/191-Sassenach-Dr-63755/home/143867266"
  },
  {
    "row": 3609,
    "kw": "in-law",
    "url": "https://www.redfin.com/MO/Potosi/904-Dotson-St-63664/home/76997550"
  },
  {
    "row": 3610,
    "kw": "both homes",
    "url": "https://www.redfin.com/MO/Poplar-Bluff/2426-County-Road-462-63901/home/77134007"
  },
  {
    "row": 3624,
    "kw": "in-laws",
    "url": "https://www.redfin.com/OH/Conneaut/736-Lake-Erie-St-44030/home/101072262"
  },
  {
    "row": 3625,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/MO/Poplar-Bluff/5502-Misty-Meadows-Rd-63901/home/206926169"
  },
  {
    "row": 3627,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/MO/Warrensburg/1113-Saxony-Ct-64093/home/77029034"
  },
  {
    "row": 3628,
    "kw": "many home",
    "url": "https://www.redfin.com/NE/Omaha/5626-N-117th-Avenue-Cir-68164/home/64051000"
  },
  {
    "row": 3630,
    "kw": "in-law",
    "url": "https://www.redfin.com/TN/Nashville/4821-Humber-Dr-37211/home/108091991"
  },
  {
    "row": 3673,
    "kw": "main house",
    "url": "https://www.redfin.com/IL/Morris/330-E-Jefferson-St-60450/home/72157428"
  },
  {
    "row": 3675,
    "kw": "main house",
    "url": "https://www.redfin.com/PA/Somerset/349-W-Patriot-St-15501/home/138955922"
  },
  {
    "row": 3676,
    "kw": "both homes",
    "url": "https://www.redfin.com/PA/Johnstown/558-Russell-Ave-15902/home/117945919"
  },
  {
    "row": 3677,
    "kw": "main house",
    "url": "https://www.redfin.com/MO/Belton/5910-E-211th-St-64012/home/103237104"
  },
  {
    "row": 3678,
    "kw": "guest house",
    "url": "https://www.redfin.com/MO/Lake-Lotawana/95-M-St-64086/home/93267727"
  },
  {
    "row": 3679,
    "kw": "main house",
    "url": "https://www.redfin.com/OH/Minerva/521-Valley-St-44657/home/71163683"
  },
  {
    "row": 3680,
    "kw": "in-law",
    "url": "https://www.redfin.com/OH/Lexington/2875-Kings-Corners-Rd-E-44904/home/126474869"
  },
  {
    "row": 3681,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/OH/Columbus/313-Marjoram-Dr-43230/home/80172619"
  },
  {
    "row": 3682,
    "kw": "living quarters",
    "url": "https://www.redfin.com/IA/Clinton/1525-27th-Ave-S-52732/home/117636714"
  }
];
  const items = ALL.slice(START, Math.min(ALL.length, START + (LIMIT === Infinity ? ALL.length : LIMIT)));
  const total = items.length;
  console.log(`%c[redfin] ${total} listings to process`, "color:#3b82f6;font-size:14px");

  async function fetchWithRetry(url) {
    for (let attempt = 0; attempt <= RETRY_WAITS.length; attempt++) {
      try {
        const res = await fetch(url, { headers: { Accept: "text/html" }, credentials: "include" });
        if (res.status === 429) {
          const wait = RETRY_WAITS[attempt] ?? 60000;
          console.log(`  ⏳ 429, waiting ${wait/1000}s…`);
          await sleep(wait); continue;
        }
        if (!res.ok) return "";
        return await res.text();
      } catch { return ""; }
    }
    return "";
  }

  function extractDesc(html) {
    if (!html) return "";
    const pats = [
      /"listingRemarks":\s*"((?:\\\\.|[^"\\\\]){25,})"/,
      /"remarks":\s*"((?:\\\\.|[^"\\\\]){25,})"/,
      /"description":\s*"((?:\\\\.|[^"\\\\]){25,})"/,
      /"text":\s*"((?:\\\\.|[^"\\\\]){25,})"/
    ];
    for (const re of pats) {
      const m = html.match(re);
      if (m) { try { return clean(JSON.parse('"'+m[1]+'"')); } catch {} return clean(m[1]); }
    }
    // DOM fallback
    try {
      const doc = new DOMParser().parseFromString(html, "text/html");
      const el = doc.querySelector('[data-rf-test-id="listing-remarks"]')
        || doc.querySelector("#marketing-remarks-scroll") || doc.querySelector(".remarks");
      if (el?.textContent?.trim().length > 30) return clean(el.textContent);
      for (const s of doc.querySelectorAll('script[type="application/ld+json"]')) {
        try { const d = JSON.parse(s.textContent); const arr = Array.isArray(d)?d:[d];
          for (const x of arr) if (x?.description?.length > 25) return clean(x.description);
        } catch {}
      }
    } catch {}
    return "";
  }

  const results = [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    try {
      const html = await fetchWithRetry(it.url);
      const desc = extractDesc(html);
      if (!desc) { console.warn(`[${i+1}/${total}] Row ${it.row} ✗ no description`); }
      else {
        const s = sentence(desc, it.kw);
        results.push({ row: it.row, kw: it.kw, sentence: s, url: it.url });
        console.log(`%c[${i+1}/${total}] Row ${it.row} ✓ "${s.slice(0,80)}…"`, "color:#10b981");
      }
    } catch (err) { console.error(`[${i+1}/${total}] Row ${it.row} Error: ${err.message}`); }
    if (i < items.length - 1) await sleep(DELAY);
  }
  
  console.log(`%c[DONE] Got ${results.length} / ${total} descriptions.`, "color:#3b82f6;font-size:14px;font-weight:bold");
  const json = JSON.stringify(results, null, 2);
  window.__fixed = results; window.__json = json;
  try { await navigator.clipboard.writeText(json);
    console.log("%c[COPIED] JSON on clipboard — paste into the chat!", "color:#10b981;font-size:14px;font-weight:bold");
  } catch { console.log("Run: copy(window.__json)"); }
  window.dl = () => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([json],{type:"application/json"})); a.download = "fixed.json"; a.click(); };
  console.log("Tip: dl() to download as file.");
  console.table(results.map(r => ({ Row:r.row, Kw:r.kw, Sentence:r.sentence.slice(0,90)+(r.sentence.length>90?"…":"") })));

})();
