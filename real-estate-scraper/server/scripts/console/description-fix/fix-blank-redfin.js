// fix-blank-redfin.js — paste on https://www.redfin.com
// 337 listings in the sheet that currently have completely BLANK descriptions.
//
// HOW TO USE:
//   1. Open https://www.redfin.com in Chrome.
//   2. F12 -> Console -> paste this script -> Enter.
//   3. It fetches descriptions and extracts complete sentences with matched keywords.
//   4. When done, type dl() to download fixed-blank-redfin.json!

(async () => {
  if (!location.hostname.includes("redfin.com")) {
    console.error("Open https://www.redfin.com first!");
    return;
  }

  const DELAY_MS = 2500;
  const RETRY_WAITS = [10000, 25000, 60000];
  const START = 0;
  const LIMIT = Infinity; // set to e.g. 50 to run in chunks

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
    "row": 407,
    "kw": "unit",
    "url": "https://www.redfin.com/OH/Columbus/1977-Vaughn-St-43223/unit-1973/home/75631054"
  },
  {
    "row": 2304,
    "kw": "in-law",
    "url": "https://www.redfin.com/OH/Waynesville/9173-Wilson-Rd-45068/home/78869908"
  },
  {
    "row": 2305,
    "kw": "in-law",
    "url": "https://www.redfin.com/OH/Conneaut/482-Liberty-St-44030/home/76359343"
  },
  {
    "row": 2306,
    "kw": "multi-generation",
    "url": "https://www.redfin.com/OH/Marietta/415-4th-St-45750/home/129091054"
  },
  {
    "row": 2307,
    "kw": "in-law",
    "url": "https://www.redfin.com/OH/Mentor/6004-Collins-Rd-44060/home/66151995"
  },
  {
    "row": 2308,
    "kw": "in law",
    "url": "https://www.redfin.com/OH/Marysville/668-Gallop-Ln-43040/home/70303542"
  },
  {
    "row": 2309,
    "kw": "guest house",
    "url": "https://www.redfin.com/OH/Chillicothe/3545-Marietta-Rd-45601/home/76034045"
  },
  {
    "row": 2310,
    "kw": "in-law",
    "url": "https://www.redfin.com/OH/Plain-City/8495-Plain-City-Georgesville-Rd-NE-43064/home/70448419"
  },
  {
    "row": 2311,
    "kw": "in-law",
    "url": "https://www.redfin.com/OH/Blue-Ash/4537-Leslie-Ave-45242/home/76148516"
  },
  {
    "row": 2312,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/OH/Louisville/2337-Reno-Dr-44641/home/75807186"
  },
  {
    "row": 2313,
    "kw": "private entrance",
    "url": "https://www.redfin.com/OH/Delaware/1680-Hanover-Rd-43015/home/70279560"
  },
  {
    "row": 2314,
    "kw": "in law",
    "url": "https://www.redfin.com/OH/Alliance/6000-Oakhill-Ave-NE-44601/home/75790256"
  },
  {
    "row": 2315,
    "kw": "in-law",
    "url": "https://www.redfin.com/OH/Fairfield-Township/5696-Liberty-Fairfield-Rd-45011/home/75548808"
  },
  {
    "row": 2316,
    "kw": "in-law",
    "url": "https://www.redfin.com/OH/Mantua/10770-Infirmary-Rd-44255/home/66591065"
  },
  {
    "row": 2317,
    "kw": "in-law",
    "url": "https://www.redfin.com/OH/Canton/4825-Edinderry-Dr-NW-44708/home/100800855"
  },
  {
    "row": 2318,
    "kw": "in-law",
    "url": "https://www.redfin.com/OH/Massillon/841-27th-St-NE-44646/home/66248850"
  },
  {
    "row": 2319,
    "kw": "in law",
    "url": "https://www.redfin.com/OH/Dayton/9550-Paragon-Rd-45458/home/100894371"
  },
  {
    "row": 2320,
    "kw": "in-law",
    "url": "https://www.redfin.com/OH/Canal-Fulton/1847-Bruce-St-44614/home/66287730"
  },
  {
    "row": 2321,
    "kw": "in-law",
    "url": "https://www.redfin.com/OH/Lodi/7996-Buffham-Rd-44254/home/70482561"
  },
  {
    "row": 2322,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/OH/Mansfield/587-Dogwood-Cir-44903/home/126228427"
  },
  {
    "row": 2323,
    "kw": "in-law",
    "url": "https://www.redfin.com/OH/Buckeye-Lake/4-Rosebraugh-Cir-E-43008/home/76180886"
  },
  {
    "row": 2324,
    "kw": "both homes",
    "url": "https://www.redfin.com/OH/Hartville/521-S-Prospect-Ave-44632/home/100801632"
  },
  {
    "row": 2325,
    "kw": "in-law",
    "url": "https://www.redfin.com/OH/Sardinia/9377-Tricounty-Hwy-45171/home/70407758"
  },
  {
    "row": 2326,
    "kw": "in-law",
    "url": "https://www.redfin.com/OH/Miamisburg/350-Saint-Andrews-Trl-45342/home/63722761"
  },
  {
    "row": 2327,
    "kw": "in-law",
    "url": "https://www.redfin.com/OH/Frankfort/300-Core-Rd-45628/home/76024456"
  },
  {
    "row": 2328,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/OH/Bucyrus/173-Plymouth-St-44820/home/69951760"
  },
  {
    "row": 2329,
    "kw": "multi generational living",
    "url": "https://www.redfin.com/OH/Mechanicstown/4230-Arbor-Rd-NE-44651/home/71157137"
  },
  {
    "row": 2330,
    "kw": "main home",
    "url": "https://www.redfin.com/OH/Zanesville/1550-Pinkerton-Ln-43701/home/75302692"
  },
  {
    "row": 2331,
    "kw": "main home",
    "url": "https://www.redfin.com/OH/Logan/13960-Ohio-595-43138/home/203573055"
  },
  {
    "row": 2332,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/OH/Hinckley/2124-Hinckley-Hills-Rd-44233/home/66106437"
  },
  {
    "row": 2333,
    "kw": "in-law",
    "url": "https://www.redfin.com/OH/North-Ridgeville/5786-Overlook-Way-44039/home/77176727"
  },
  {
    "row": 2334,
    "kw": "in-law",
    "url": "https://www.redfin.com/OH/Fairfield/421-Loren-Ln-45011/home/78802849"
  },
  {
    "row": 2335,
    "kw": "in-law",
    "url": "https://www.redfin.com/OH/Middleburg-Heights/14000-Bagley-Rd-44130/home/70859800"
  },
  {
    "row": 2336,
    "kw": "guest house",
    "url": "https://www.redfin.com/OH/Hamilton/887-Oxford-Middletown-Rd-45013/home/100679891"
  },
  {
    "row": 2337,
    "kw": "in-law",
    "url": "https://www.redfin.com/OH/Hamilton/1261-Pond-Ridge-Cir-45013/home/100666190"
  },
  {
    "row": 2338,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/OH/Logan/1165-Church-St-43138/home/76374898"
  },
  {
    "row": 2339,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/OH/Pickerington/12870-Pacer-Dr-43147/home/70635061"
  },
  {
    "row": 2340,
    "kw": "two homes",
    "url": "https://www.redfin.com/OH/Crown-City/17521-Hannan-Trace-Rd-45623/home/196871234"
  },
  {
    "row": 2341,
    "kw": "in-law",
    "url": "https://www.redfin.com/OH/Aberdeen/76-Stivers-Rd-45101/home/70412925"
  },
  {
    "row": 2342,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/OH/Waverly/25414-State-Route-335-45690/home/71505511"
  },
  {
    "row": 2343,
    "kw": "in-law",
    "url": "https://www.redfin.com/OH/St-Louisville/9176-Baker-Rd-43071/home/77317720"
  },
  {
    "row": 2344,
    "kw": "in-law",
    "url": "https://www.redfin.com/OH/Saint-Clairsville/113-Martha-Dr-43950/home/116716717"
  },
  {
    "row": 2345,
    "kw": "private entrance",
    "url": "https://www.redfin.com/OH/Chillicothe/1295-Randall-Ct-45601/home/76027121"
  },
  {
    "row": 2346,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/OH/Proctorville/206-Private-Drive-5017-45669/home/196575580"
  },
  {
    "row": 2398,
    "kw": "in-law",
    "url": "https://www.redfin.com/OH/Akron/66-Thorlone-Ave-44312/home/66320361"
  },
  {
    "row": 2399,
    "kw": "in law",
    "url": "https://www.redfin.com/OH/Stow/2137-Maplewood-Rd-44224/home/75491844"
  },
  {
    "row": 2400,
    "kw": "in-law",
    "url": "https://www.redfin.com/OH/Marengo/6576-State-Route-229-43334/home/70543643"
  },
  {
    "row": 2401,
    "kw": "private entrance",
    "url": "https://www.redfin.com/OH/Saint-Marys/121-Sturgeon-St-45885/home/115871096"
  },
  {
    "row": 2402,
    "kw": "in law",
    "url": "https://www.redfin.com/OH/Cincinnati/359-Woodknoll-Ter-45215/home/78822625"
  },
  {
    "row": 2403,
    "kw": "main residence",
    "url": "https://www.redfin.com/OH/Laurelville/22037-State-Route-180-43135/home/76386382"
  },
  {
    "row": 2404,
    "kw": "in-law",
    "url": "https://www.redfin.com/OH/Dayton/1230-Sunnyview-Ave-45406/home/82736758"
  },
  {
    "row": 2405,
    "kw": "in-law",
    "url": "https://www.redfin.com/OH/Jackson/2246-Cutlip-Rd-45640/home/69979653"
  },
  {
    "row": 2406,
    "kw": "main house",
    "url": "https://www.redfin.com/OH/East-Canton/2425-Miday-Ave-NE-44730/home/66353978"
  },
  {
    "row": 2407,
    "kw": "in-law",
    "url": "https://www.redfin.com/OH/Girard/924-Dravis-St-44420/home/66519451"
  },
  {
    "row": 2408,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/OH/Springfield/844-Brendle-Trce-45503/home/100612016"
  },
  {
    "row": 2409,
    "kw": "in-law",
    "url": "https://www.redfin.com/OH/Zanesville/325-Military-Rd-43701/home/75315059"
  },
  {
    "row": 2410,
    "kw": "in-law",
    "url": "https://www.redfin.com/OH/Toledo/6236-Valley-Park-Dr-43623/home/123183848"
  },
  {
    "row": 2411,
    "kw": "in-law",
    "url": "https://www.redfin.com/OH/Gahanna/475-W-Johnstown-Rd-43230/home/100752216"
  },
  {
    "row": 2412,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/OH/Fairfield/1314-Evalie-Dr-45014/home/63725549"
  },
  {
    "row": 2413,
    "kw": "second house",
    "url": "https://www.redfin.com/OH/Franklin-Furnace/255-Gervais-Rd-45629/home/70369044"
  },
  {
    "row": 2414,
    "kw": "in-law",
    "url": "https://www.redfin.com/IN/Indianapolis/4742-Norcroft-Dr-46221/home/82182246"
  },
  {
    "row": 2415,
    "kw": "private entrance",
    "url": "https://www.redfin.com/IN/Franklin/3990-Leslie-Ct-46131/home/82524120"
  },
  {
    "row": 2416,
    "kw": "in-law",
    "url": "https://www.redfin.com/IN/Fort-Wayne/4109-Castell-Dr-46835/home/114673026"
  },
  {
    "row": 2417,
    "kw": "in-law",
    "url": "https://www.redfin.com/IN/Anderson/2150-N-Bilbrey-Ln-46011/home/82116986"
  },
  {
    "row": 2418,
    "kw": "in-law",
    "url": "https://www.redfin.com/IN/Carmel/1407-Lawrence-Rd-46033/home/60001298"
  },
  {
    "row": 2419,
    "kw": "multi generation",
    "url": "https://www.redfin.com/IN/Fort-Wayne/12635-Watts-Dr-46818/home/197609810"
  },
  {
    "row": 2420,
    "kw": "in law",
    "url": "https://www.redfin.com/IN/Greenwood/2867-Kramer-Dr-46143/home/192423352"
  },
  {
    "row": 2421,
    "kw": "main home",
    "url": "https://www.redfin.com/IN/Fortville/9576-N-Fortville-Pike-46040/home/176632207"
  },
  {
    "row": 2422,
    "kw": "in-law",
    "url": "https://www.redfin.com/IN/Fort-Wayne/4627-Merriam-Creek-Dr-46816/home/114908981"
  },
  {
    "row": 2423,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/IN/Peru/2523-S-Business-31-46970/home/135965843"
  },
  {
    "row": 2424,
    "kw": "in-law",
    "url": "https://www.redfin.com/IN/Saint-John/8262-Heron-Lake-Rd-46373/home/131193828"
  },
  {
    "row": 2425,
    "kw": "private entrance",
    "url": "https://www.redfin.com/IN/Noblesville/407-Oxford-Dr-46062/home/82349880"
  },
  {
    "row": 2426,
    "kw": "in-law",
    "url": "https://www.redfin.com/IN/Anderson/27-N-Scatterfield-Rd-46012/home/60031012"
  },
  {
    "row": 2427,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/IN/Brownsburg/3020-N-County-Road-800-E-46112/home/82461362"
  },
  {
    "row": 2428,
    "kw": "main home",
    "url": "https://www.redfin.com/IN/Indianapolis/257-N-Tacoma-Ave-46201/home/60114534"
  },
  {
    "row": 2429,
    "kw": "private entrance",
    "url": "https://www.redfin.com/IN/Saint-John/10920-Thielen-St-46373/home/132106587"
  },
  {
    "row": 2430,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/IN/Camby/6749-Trey-Dr-46113/home/173292602"
  },
  {
    "row": 2431,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/IN/Indianapolis/422-Sanders-St-46225/home/66925566"
  },
  {
    "row": 2432,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/IN/Indianapolis/6430-E-Southport-Rd-46237/home/82184431"
  },
  {
    "row": 2433,
    "kw": "in-law",
    "url": "https://www.redfin.com/IN/Pendleton/234-Winding-Brook-Way-46064/home/198427067"
  },
  {
    "row": 2434,
    "kw": "in-law",
    "url": "https://www.redfin.com/IN/Winamac/751-N-Falvey-St-46996/home/138268501"
  },
  {
    "row": 2435,
    "kw": "in-law",
    "url": "https://www.redfin.com/IN/Indianapolis/11006-Virgil-St-46259/home/60003892"
  },
  {
    "row": 2436,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/IN/Fort-Wayne/13728-Ruffner-Rd-46814/home/116309894"
  },
  {
    "row": 2437,
    "kw": "in-law",
    "url": "https://www.redfin.com/IN/Logansport/5268-E-Country-Club-Rd-46947/home/118993208"
  },
  {
    "row": 2438,
    "kw": "in-law",
    "url": "https://www.redfin.com/IN/Indianapolis/1097-Kessler-Boulevard-West-Dr-46228/home/66940380"
  },
  {
    "row": 2439,
    "kw": "in-law",
    "url": "https://www.redfin.com/WI/Madison/6538-Appleglen-Ln-53719/home/57592827"
  },
  {
    "row": 2440,
    "kw": "in-law",
    "url": "https://www.redfin.com/WI/Williams-Bay/159-Willabay-Dr-53191/home/89493170"
  },
  {
    "row": 2441,
    "kw": "second home",
    "url": "https://www.redfin.com/WI/Lake-Geneva/717-Center-St-53147/home/57820403"
  },
  {
    "row": 2442,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/WI/Milton/3551-Pickard-Dr-53563/home/89825284"
  },
  {
    "row": 2443,
    "kw": "in-law",
    "url": "https://www.redfin.com/WI/Wisconsin-Dells/1523-Deer-Run-Rdg-53965/home/194757117"
  },
  {
    "row": 2444,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/WI/Hazel-Green/959-Whispering-Ln-53811/home/88901606"
  },
  {
    "row": 2445,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/WI/Janesville/4252-Fox-Hills-Ct-53546/home/173771397"
  },
  {
    "row": 2446,
    "kw": "in-law",
    "url": "https://www.redfin.com/IA/Burlington/2629-Evergreen-Dr-52601/home/118721152"
  },
  {
    "row": 2447,
    "kw": "in law",
    "url": "https://www.redfin.com/IA/Iowa-City/1605-Ridge-St-52240/home/81769218"
  },
  {
    "row": 2448,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/IA/West-Des-Moines/5028-Cherrywood-Dr-50265/home/123292226"
  },
  {
    "row": 2449,
    "kw": "in law",
    "url": "https://www.redfin.com/IA/Vinton/5712-22nd-Avenue-Dr-52349/home/81640058"
  },
  {
    "row": 2450,
    "kw": "in law",
    "url": "https://www.redfin.com/IA/Vinton/5712-Lots-4-5-22nd-Avenue-Dr-52349/home/205677039"
  },
  {
    "row": 2451,
    "kw": "private entrance",
    "url": "https://www.redfin.com/IA/Perry/2203-North-St-50220/home/118433878"
  },
  {
    "row": 2452,
    "kw": "ADU",
    "url": "https://www.redfin.com/IA/Iowa-City/6-Westview-Acres-NE-52240/home/81754986"
  },
  {
    "row": 2453,
    "kw": "ADU",
    "url": "https://www.redfin.com/IA/Indianola/1001-E-Ashland-Ave-50125/home/81966636"
  },
  {
    "row": 2454,
    "kw": "multi generational living",
    "url": "https://www.redfin.com/IA/Fairfield/1901-Woodland-Dr-52556/home/86079155"
  },
  {
    "row": 2455,
    "kw": "main house",
    "url": "https://www.redfin.com/IA/Lansing/1580-Lansing-Harpers-Rd-52151/home/81716194"
  },
  {
    "row": 2456,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/IA/Forest-City/835-S-7th-St-50436/home/202376612"
  },
  {
    "row": 2457,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/IA/Ankeny/825-SE-4th-St-50021/home/124781541"
  },
  {
    "row": 2458,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/IA/Waukon/1808-Green-Valley-Rd-NW-52172/home/81710779"
  },
  {
    "row": 2459,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/IA/Grimes/313-SW-Kennybrook-Dr-50111/home/124283718"
  },
  {
    "row": 2460,
    "kw": "in-law",
    "url": "https://www.redfin.com/IA/Keokuk/7-Mahaska-Rd-52632/home/120520528"
  },
  {
    "row": 2461,
    "kw": "second home",
    "url": "https://www.redfin.com/IA/Urbandale/5606-147th-St-50323/home/172715481"
  },
  {
    "row": 2462,
    "kw": "same lot",
    "url": "https://www.redfin.com/IA/Audubon/101-Church-St-50025/home/81837041"
  },
  {
    "row": 2463,
    "kw": "same lot",
    "url": "https://www.redfin.com/IA/Audubon/103-Church-St-50025/home/81837042"
  },
  {
    "row": 2464,
    "kw": "same lot",
    "url": "https://www.redfin.com/IA/Audubon/107-Church-St-50025/home/81837043"
  },
  {
    "row": 2465,
    "kw": "both house",
    "url": "https://www.redfin.com/IA/Monticello/633-N-Sycamore-St-52310/home/120242928"
  },
  {
    "row": 2466,
    "kw": "in-law",
    "url": "https://www.redfin.com/IA/Blue-Grass/6439-116th-St-52726/home/127444132"
  },
  {
    "row": 2467,
    "kw": "in-law",
    "url": "https://www.redfin.com/IA/Tipton/212-Summit-Dr-52772/home/116233478"
  },
  {
    "row": 2468,
    "kw": "in-law",
    "url": "https://www.redfin.com/IA/De-Witt/2624-285th-Ave-52742/home/117571670"
  },
  {
    "row": 2469,
    "kw": "in-law",
    "url": "https://www.redfin.com/IL/Plainfield/6514-Walter-Adamic-Ln-60586/home/23161703"
  },
  {
    "row": 2470,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/IL/Chicago/4723-N-Kilbourn-Ave-60630/home/13483218"
  },
  {
    "row": 2471,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/IL/Elwood/306-S-Lincoln-St-60421/home/23274805"
  },
  {
    "row": 2472,
    "kw": "second home",
    "url": "https://www.redfin.com/IL/Batavia/216-N-Batavia-Ave-60510/home/16976948"
  },
  {
    "row": 2473,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/IL/Joliet/3225-Randy-Rd-60431/home/23375126"
  },
  {
    "row": 2474,
    "kw": "both house",
    "url": "https://www.redfin.com/IL/Joliet/2817-Wake-Island-Dr-60435/home/23190241"
  },
  {
    "row": 2475,
    "kw": "in-law",
    "url": "https://www.redfin.com/IL/Plainfield/1902-Chestnut-Grove-Dr-60586/home/17370902"
  },
  {
    "row": 2476,
    "kw": "in-law",
    "url": "https://www.redfin.com/IL/Antioch/25022-W-Palmer-Ct-60002/home/17770300"
  },
  {
    "row": 2477,
    "kw": "in law",
    "url": "https://www.redfin.com/IL/Lindenhurst/139-N-Crooked-Lake-Ln-60046/home/17760707"
  },
  {
    "row": 2478,
    "kw": "in-law",
    "url": "https://www.redfin.com/IL/Chicago/5656-N-Kedzie-Ave-60659/home/13516090"
  },
  {
    "row": 2479,
    "kw": "private entrance",
    "url": "https://www.redfin.com/IL/Oak-Lawn/9537-Central-Ave-60453/home/13172302"
  },
  {
    "row": 2480,
    "kw": "in-law",
    "url": "https://www.redfin.com/IL/Park-Forest/21801-Central-Park-Ave-60466/home/12864099"
  },
  {
    "row": 2481,
    "kw": "second home",
    "url": "https://www.redfin.com/IL/Woodridge/6702-Pershing-Ct-60517/home/17313441"
  },
  {
    "row": 2482,
    "kw": "multi generational living",
    "url": "https://www.redfin.com/IL/Pingree-Grove/1255-Waterfront-Ln-60140/home/22964833"
  },
  {
    "row": 2483,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/IL/Johnsburg/3308-Prairie-Trl-60051/home/17849552"
  },
  {
    "row": 2484,
    "kw": "in-law",
    "url": "https://www.redfin.com/IL/Elgin/2615-Poplar-View-Bnd-60120/home/13767183"
  },
  {
    "row": 2485,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/IL/Zion/2623-Gilboa-Ave-60099/home/12581345"
  },
  {
    "row": 2486,
    "kw": "in law",
    "url": "https://www.redfin.com/IL/Willowbrook/17W320-Scheel-Dr-60527/home/17993953"
  },
  {
    "row": 2487,
    "kw": "in-law",
    "url": "https://www.redfin.com/IL/Kaneville-Township/Pondview-Ct-60151/home/146207961"
  },
  {
    "row": 2488,
    "kw": "in-law",
    "url": "https://www.redfin.com/IL/North-Chicago/2125-Wright-Ave-60064/home/17669896"
  },
  {
    "row": 2489,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/IL/Chicago/7828-S-Greenwood-Ave-60619/home/13921863"
  },
  {
    "row": 2490,
    "kw": "in-law",
    "url": "https://www.redfin.com/IL/Brookfield/3442-Prairie-Ave-60513/home/13293573"
  },
  {
    "row": 2491,
    "kw": "ADU",
    "url": "https://www.redfin.com/IL/Antioch/42177-N-Lake-Ave-60002/home/17771291"
  },
  {
    "row": 2493,
    "kw": "in-law",
    "url": "https://www.redfin.com/IL/Skokie/9527-Lowell-Ave-60076/home/13625295"
  },
  {
    "row": 2494,
    "kw": "in-law",
    "url": "https://www.redfin.com/IL/Beach-Park/39266-N-North-Ave-60099/home/17752267"
  },
  {
    "row": 2495,
    "kw": "in-law",
    "url": "https://www.redfin.com/KY/Lawrenceburg/403-Vail-Dr-40342/home/83470750"
  },
  {
    "row": 2496,
    "kw": "main residence",
    "url": "https://www.redfin.com/KY/Richmond/108-Westwood-Dr-40475/home/97300468"
  },
  {
    "row": 2497,
    "kw": "in-law",
    "url": "https://www.redfin.com/KY/Berea/418-Estill-St-40403/home/97281751"
  },
  {
    "row": 2498,
    "kw": "two homes",
    "url": "https://www.redfin.com/KY/Mt-Vernon/45-Clark-St-40456/home/205853751"
  },
  {
    "row": 2499,
    "kw": "guest house",
    "url": "https://www.redfin.com/KY/Carlisle/153-Pineview-Ln-40311/home/84586735"
  },
  {
    "row": 2500,
    "kw": "in-law",
    "url": "https://www.redfin.com/KY/Shepherdsville/156-Old-Ford-Rd-40165/home/71055720"
  },
  {
    "row": 2501,
    "kw": "private entrance",
    "url": "https://www.redfin.com/KY/Radcliff/465-Atcher-St-40160/home/131390551"
  },
  {
    "row": 2502,
    "kw": "multiple structures",
    "url": "https://www.redfin.com/KY/Stanton/1922-Star-Gap-Rd-40380/home/201886983"
  },
  {
    "row": 2503,
    "kw": "in-law",
    "url": "https://www.redfin.com/KY/Morehead/12455-Brown-Rdg-40351/home/83677500"
  },
  {
    "row": 2504,
    "kw": "in-law",
    "url": "https://www.redfin.com/KY/Fisherville/17505-Shakes-Creek-Dr-40023/home/144566167"
  },
  {
    "row": 2505,
    "kw": "private apartment",
    "url": "https://www.redfin.com/KY/Harrodsburg/251-Herrington-Woods-40330/home/83641056"
  },
  {
    "row": 2506,
    "kw": "second home",
    "url": "https://www.redfin.com/KY/Louisville/11513-English-Garden-Way-40229/home/84220851"
  },
  {
    "row": 2507,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/KY/Lexington/2516-Sungale-Ct-40513/home/110402749"
  },
  {
    "row": 2508,
    "kw": "in law",
    "url": "https://www.redfin.com/KY/Lexington/714-Biskoff-Ct-40505/home/110544110"
  },
  {
    "row": 2509,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/KY/Lexington/713-Dicksonia-Ct-40517/home/108446570"
  },
  {
    "row": 2510,
    "kw": "in-law",
    "url": "https://www.redfin.com/KY/Frenchburg/157-Cr-1074-40322/home/192042778"
  },
  {
    "row": 2511,
    "kw": "multi generational living",
    "url": "https://www.redfin.com/KY/Louisville/1111-Johnson-Ridge-Rd-40245/home/183228500"
  },
  {
    "row": 2512,
    "kw": "multi generational living",
    "url": "https://www.redfin.com/KY/Brandenburg/311-School-Side-Dr-40108/home/84567254"
  },
  {
    "row": 2513,
    "kw": "in-laws",
    "url": "https://www.redfin.com/KY/Corbin/92-Skyview-Dr-40701/home/83909477"
  },
  {
    "row": 2514,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/KY/Lexington/3717-Saint-Andrews-Walk-40509/home/95677034"
  },
  {
    "row": 2515,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/KY/London/102-Dogwood-Trl-40741/home/83899371"
  },
  {
    "row": 2516,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/KY/Lexington/3124-Roundway-Down-Ln-40509/home/95671251"
  },
  {
    "row": 2517,
    "kw": "private entrance",
    "url": "https://www.redfin.com/KY/Louisville/4035-Blanton-Ln-40216/home/169650814"
  },
  {
    "row": 2518,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/KY/Lexington/493-Madison-Point-Dr-40515/home/95663023"
  },
  {
    "row": 2519,
    "kw": "second home",
    "url": "https://www.redfin.com/KY/Artemus/377-Gravy-Branch-Rd-40903/home/84475731"
  },
  {
    "row": 2520,
    "kw": "guest house",
    "url": "https://www.redfin.com/KY/London/2619-County-Farm-Rd-40741/home/144888154"
  },
  {
    "row": 2521,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/KY/Fisherville/354-Peach-Orchard-Cir-40023/home/71201907"
  },
  {
    "row": 2522,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/KY/Barbourville/109-Sycamore-Dr-40906/home/84467422"
  },
  {
    "row": 2523,
    "kw": "multi generational living",
    "url": "https://www.redfin.com/KY/Louisville/18683-Mila-Marie-Dr-40245/home/170123162"
  },
  {
    "row": 2524,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/KY/Garfield/23-Grace-Ln-40140/home/192515892"
  },
  {
    "row": 2525,
    "kw": "in-law",
    "url": "https://www.redfin.com/MI/Clinton-Twp/21600-Holly-St-48035/home/61279284"
  },
  {
    "row": 2526,
    "kw": "in-law",
    "url": "https://www.redfin.com/MI/Mount-Pleasant/6358-E-Beal-City-Rd-48858/home/134030608"
  },
  {
    "row": 2527,
    "kw": "in-law",
    "url": "https://www.redfin.com/MI/Richmond/27650-Pratt-Rd-48062/home/99663025"
  },
  {
    "row": 2528,
    "kw": "second home",
    "url": "https://www.redfin.com/MI/Saint-Clair-Shores/22609-Lake-Dr-48082/home/61057083"
  },
  {
    "row": 2529,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/MI/Quincy/19-Hawley-St-49082/home/99871166"
  },
  {
    "row": 2530,
    "kw": "in-law",
    "url": "https://www.redfin.com/MI/Deckerville/2231-Forester-Rd-48427/home/90755799"
  },
  {
    "row": 2531,
    "kw": "in-law",
    "url": "https://www.redfin.com/MI/Hessel/2491-Michigan-134-49745/home/205647610"
  },
  {
    "row": 2532,
    "kw": "in-law",
    "url": "https://www.redfin.com/MI/Snover/4528-W-Sanilac-Rd-48472/home/90759180"
  },
  {
    "row": 2533,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/MI/Saranac/9310-Bluewater-Hwy-48881/home/96362848"
  },
  {
    "row": 2534,
    "kw": "main residence",
    "url": "https://www.redfin.com/MI/Eaton-Rapids/1541-N-Michigan-Rd-48827/home/130210162"
  },
  {
    "row": 2535,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/MI/Gaylord/642-Sharon-St-49735/home/97775295"
  },
  {
    "row": 2536,
    "kw": "both homes",
    "url": "https://www.redfin.com/MI/Newaygo/3810-W-72nd-St-49337/home/144215068"
  },
  {
    "row": 2537,
    "kw": "multi generational living",
    "url": "https://www.redfin.com/MI/Ann-Arbor/6272-Earhart-Rd-48105/unit-6270/home/99301233"
  },
  {
    "row": 2538,
    "kw": "in-law",
    "url": "https://www.redfin.com/MI/Grand-Blanc/2360-Scenic-Hollow-Dr-48439/home/111316871"
  },
  {
    "row": 2539,
    "kw": "in-law",
    "url": "https://www.redfin.com/MI/Clay/6580-Swartout-Rd-48001/home/59335378"
  },
  {
    "row": 2540,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/MI/Flint/1401-Hillside-Dr-48532/home/102597934"
  },
  {
    "row": 2545,
    "kw": "main home",
    "url": "https://www.redfin.com/IN/Demotte/211-Carnation-St-NE-46310/home/128401789"
  },
  {
    "row": 2546,
    "kw": "in-law",
    "url": "https://www.redfin.com/WI/Madison/5606-Raymond-Rd-53711/home/89910993"
  },
  {
    "row": 2547,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/IL/Schaumburg/37-Yardley-Ln-60194/home/13734047"
  },
  {
    "row": 2558,
    "kw": "main home",
    "url": "https://www.redfin.com/OH/Edon/6296-County-Road-2-43518/home/129769539"
  },
  {
    "row": 2559,
    "kw": "multi generation",
    "url": "https://www.redfin.com/IN/Indianapolis/7922-Santolina-Dr-46237/home/82213278"
  },
  {
    "row": 2560,
    "kw": "in-law",
    "url": "https://www.redfin.com/IL/Hickory-Hills/8501-S-82nd-Ct-60457/home/14041153"
  },
  {
    "row": 2561,
    "kw": "in-law",
    "url": "https://www.redfin.com/IL/Bolingbrook/1017-Londonberry-Ct-60440/home/18033969"
  },
  {
    "row": 2562,
    "kw": "in-law",
    "url": "https://www.redfin.com/KY/Irvine/210-Evergreen-Dr-40336/home/97231127"
  },
  {
    "row": 2563,
    "kw": "main home",
    "url": "https://www.redfin.com/KY/Big-Spring/8420-S-Highway-333-40175/home/83615008"
  },
  {
    "row": 2564,
    "kw": "private entrance",
    "url": "https://www.redfin.com/KY/McKee/428-Wise-Rd-40447/home/97473946"
  },
  {
    "row": 2565,
    "kw": "in-law",
    "url": "https://www.redfin.com/KY/Louisville/7008-S-Watterson-Trl-40291/home/71064674"
  },
  {
    "row": 2566,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/KY/Mount-Sterling/912-Hunter-Trl-40353/home/83569379"
  },
  {
    "row": 2567,
    "kw": "in-law",
    "url": "https://www.redfin.com/KY/Brooks/287-Woods-Bend-Dr-40109/home/84348391"
  },
  {
    "row": 2568,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/KY/Mount-Washington/219-N-Canterbury-Glen-Dr-40047/home/84354929"
  },
  {
    "row": 2569,
    "kw": "in-law",
    "url": "https://www.redfin.com/KY/Barbourville/75-Cedar-Springs-Ln-40906/home/84467487"
  },
  {
    "row": 2570,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/KY/Taylorsville/440-Stoney-Ln-40071/home/84360342"
  },
  {
    "row": 2571,
    "kw": "in-law",
    "url": "https://www.redfin.com/KY/Barbourville/1010-N-Main-St-40906/home/84466935"
  },
  {
    "row": 2572,
    "kw": "in law",
    "url": "https://www.redfin.com/KY/Winchester/110-White-Conkwright-Rd-40391/home/83498569"
  },
  {
    "row": 2573,
    "kw": "main home",
    "url": "https://www.redfin.com/KY/Versailles/394-Lexington-Rd-40383/home/83815152"
  },
  {
    "row": 2574,
    "kw": "second home",
    "url": "https://www.redfin.com/KY/Winchester/240-Athens-Boonesboro-Rd-40391/home/83485859"
  },
  {
    "row": 2575,
    "kw": "two homes",
    "url": "https://www.redfin.com/KY/Middlesboro/523-N-Petersborough-Ave-40965/home/84429229"
  },
  {
    "row": 2576,
    "kw": "main house",
    "url": "https://www.redfin.com/KY/Berea/2655-Battlefield-Memorial-Hwy-40403/home/97292277"
  },
  {
    "row": 2577,
    "kw": "two homes",
    "url": "https://www.redfin.com/KY/Pineville/105-Highway-190-40977/home/84425022"
  },
  {
    "row": 2578,
    "kw": "private entrance",
    "url": "https://www.redfin.com/KY/Heidrick/310-Sunny-Brook-LN-40949/home/195275475"
  },
  {
    "row": 2579,
    "kw": "in law",
    "url": "https://www.redfin.com/KY/Mc-Kee/421-Van-Hollow-Rd-40447/home/97480121"
  },
  {
    "row": 2580,
    "kw": "in-law",
    "url": "https://www.redfin.com/KY/McKee/4100-Highway-1955-40447/home/202264083"
  },
  {
    "row": 2581,
    "kw": "second home",
    "url": "https://www.redfin.com/MI/South-Haven/480-McMullan-Way-49090/home/99575602"
  },
  {
    "row": 2582,
    "kw": "private entrance",
    "url": "https://www.redfin.com/MI/St-Ignace/694-Portage-St-49781/home/202654837"
  },
  {
    "row": 2583,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/MI/Newberry/406-E-Avenue-A-49868/home/97850997"
  },
  {
    "row": 2584,
    "kw": "in-law",
    "url": "https://www.redfin.com/MI/Mt-Pleasant/8941-S-Mission-Rd-48858/home/133983093"
  },
  {
    "row": 2585,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/MI/Pinckney/3843-Hooker-Rd-48169/home/112162520"
  },
  {
    "row": 2586,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/MI/Swartz-Creek/7129-Parkridge-Pkwy-48473/home/102645630"
  },
  {
    "row": 2587,
    "kw": "ADU",
    "url": "https://www.redfin.com/MI/Jackson/5995-N-Sandstone-Rd-49201/home/102677767"
  },
  {
    "row": 2588,
    "kw": "main home",
    "url": "https://www.redfin.com/MI/South-Branch/7720-Jose-Lake-Dr-48761/home/97816522"
  },
  {
    "row": 2589,
    "kw": "main home",
    "url": "https://www.redfin.com/MI/Eckerman/6626-N-M-123-49728/home/90875135"
  },
  {
    "row": 2590,
    "kw": "private entrance",
    "url": "https://www.redfin.com/MI/Rockford/503-Northland-Ct-NE-49341/home/99565041"
  },
  {
    "row": 2591,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/MI/Lakeview/11482-Lakeshore-Dr-48850/home/90549203"
  },
  {
    "row": 2592,
    "kw": "main house",
    "url": "https://www.redfin.com/MI/Ellsworth/8614-Petes-Lndg-49729/home/98295030"
  },
  {
    "row": 2593,
    "kw": "in-law",
    "url": "https://www.redfin.com/MI/Deckerville/4815-Loree-Rd-48427/home/113869698"
  },
  {
    "row": 2594,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/MI/Le-Roy/15902-Penesal-Rd-49655/home/177826824"
  },
  {
    "row": 2595,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/MI/Flushing/7432-River-Rd-48433/home/111333067"
  },
  {
    "row": 2596,
    "kw": "in-law",
    "url": "https://www.redfin.com/MI/Grand-Blanc/3341-W-Baldwin-Rd-48439/home/102586727"
  },
  {
    "row": 2597,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/MI/Hesperia/4179-White-River-Dr-49421/home/99802649"
  },
  {
    "row": 2598,
    "kw": "in-law",
    "url": "https://www.redfin.com/MI/Bridgman/9552-Pine-St-49106/home/98279695"
  },
  {
    "row": 2599,
    "kw": "in-law",
    "url": "https://www.redfin.com/MI/Kingsford/634-E-Breitung-Ave-49802/home/167810699"
  },
  {
    "row": 2600,
    "kw": "in-law",
    "url": "https://www.redfin.com/MI/Cheboygan/50-W-Parkway-Dr-49721/home/90609282"
  },
  {
    "row": 2601,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/MI/Clay/8730-Marsh-Rd-48001/home/99397280"
  },
  {
    "row": 2602,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/MI/Fostoria/355-Carpenter-Rd-48435/home/112323703"
  },
  {
    "row": 2603,
    "kw": "in law",
    "url": "https://www.redfin.com/MI/Big-Rapids/21238-Deans-Vw-49307/home/96771170"
  },
  {
    "row": 2604,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/MI/Kalamazoo/7625-Timberview-Ave-49009/home/111973373"
  },
  {
    "row": 2605,
    "kw": "private entrance",
    "url": "https://www.redfin.com/MI/Grayling/11846-W-M-72-Hwy-49738/home/182141060"
  },
  {
    "row": 2606,
    "kw": "main home",
    "url": "https://www.redfin.com/MI/Dowagiac/53027-Twin-Lakes-Rd-49047/home/111094309"
  },
  {
    "row": 2607,
    "kw": "private entrance",
    "url": "https://www.redfin.com/MI/Benton-Harbor/1698-E-Nickerson-Ave-49022/home/98263378"
  },
  {
    "row": 2608,
    "kw": "main house",
    "url": "https://www.redfin.com/MI/Cass-City/3918-N-Cemetery-Rd-48726/home/112313903"
  },
  {
    "row": 2609,
    "kw": "in-law",
    "url": "https://www.redfin.com/MI/Mio/600-W-6th-St-48647/home/97857780"
  },
  {
    "row": 2610,
    "kw": "in law",
    "url": "https://www.redfin.com/MI/Pinconning/2831-E-Pinconning-Rd-48650/home/128818805"
  },
  {
    "row": 2611,
    "kw": "in-law",
    "url": "https://www.redfin.com/PA/Mt-Pleasant/2973-State-Route-982-15666/home/69288677"
  },
  {
    "row": 2612,
    "kw": "private entrance",
    "url": "https://www.redfin.com/PA/Pittsburgh/2923-2925-Brownsville-Rd-15227/home/190561674"
  },
  {
    "row": 2613,
    "kw": "main home",
    "url": "https://www.redfin.com/PA/Johnstown/15-Jefferson-St-15905/home/118295142"
  },
  {
    "row": 2614,
    "kw": "in law",
    "url": "https://www.redfin.com/PA/New-Kensington/457-Lynn-Ann-Dr-15068/home/74696227"
  },
  {
    "row": 2615,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/PA/Johnstown/117-117-5-I-St-15906/home/203589388"
  },
  {
    "row": 2616,
    "kw": "two homes",
    "url": "https://www.redfin.com/PA/Johnstown/761-763-761R-Coleman-Ave-15902/home/203491539"
  },
  {
    "row": 2617,
    "kw": "in-law",
    "url": "https://www.redfin.com/PA/Mc-Donald/600-W-Lincoln-Ave-15057/home/70067300"
  },
  {
    "row": 2618,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/PA/Georgetown/519-Gas-Valley-Rd-15043/home/73439389"
  },
  {
    "row": 2619,
    "kw": "carriage home",
    "url": "https://www.redfin.com/PA/Jeannette/1027-Blackthorne-Dr-15644/unit-A/home/202335668"
  },
  {
    "row": 2620,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/PA/Johnstown/20-Harshberger-Rd-15905/home/192026548"
  },
  {
    "row": 2621,
    "kw": "in-law",
    "url": "https://www.redfin.com/PA/New-Kensington/1735-Rebecca-St-15068/home/69222217"
  },
  {
    "row": 2622,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/PA/Emporium/423-W-Allegany-Ave-15834/home/101132470"
  },
  {
    "row": 2623,
    "kw": "private entrance",
    "url": "https://www.redfin.com/PA/North-Versailles/2614-Girard-Ave-15137/home/73504765"
  },
  {
    "row": 2624,
    "kw": "private entrance",
    "url": "https://www.redfin.com/PA/Pittsburgh/1113-1115-Woodbine-St-15201/home/196319473"
  },
  {
    "row": 2625,
    "kw": "main home",
    "url": "https://www.redfin.com/PA/Mill-Run/238-Odonnal-Rd-15464/home/126913365"
  },
  {
    "row": 2626,
    "kw": "in-law",
    "url": "https://www.redfin.com/PA/Apollo/600-Edgewood-Dr-15613/home/202191566"
  },
  {
    "row": 2627,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/PA/Coraopolis/162-Foxwood-Rd-15108/home/74734357"
  },
  {
    "row": 2628,
    "kw": "in-law",
    "url": "https://www.redfin.com/PA/Latrobe/22-Catherine-Ave-15650/home/69328874"
  },
  {
    "row": 2629,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/PA/North-Huntingdon/1378-Robbins-Station-Rd-15642/home/69339184"
  },
  {
    "row": 2630,
    "kw": "main house",
    "url": "https://www.redfin.com/PA/Pittsburgh/125-Margaret-St-15210/home/74590588"
  },
  {
    "row": 2631,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/PA/Greensburg/401-Lexington-Dr-15601/home/69277682"
  },
  {
    "row": 2632,
    "kw": "in-law",
    "url": "https://www.redfin.com/PA/Pittsburgh/1625-Beltram-Ave-15226/home/74490319"
  },
  {
    "row": 2633,
    "kw": "in-law",
    "url": "https://www.redfin.com/PA/Rossiter/2753-Hemlock-Lake-Rd-15772/home/143730471"
  },
  {
    "row": 2634,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/PA/Connellsville/749-Vanderbilt-Rd-15425/home/126859301"
  },
  {
    "row": 2635,
    "kw": "in-law",
    "url": "https://www.redfin.com/MO/Kansas-City/10543-Monroe-Ave-64137/home/93253405"
  },
  {
    "row": 2636,
    "kw": "in-law",
    "url": "https://www.redfin.com/MO/Farmington/3800-Sand-Creek-Rd-63640/home/78028607"
  },
  {
    "row": 2637,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/MO/Independence/1421-N-Elsea-Smith-Rd-64056/home/192910612"
  },
  {
    "row": 2638,
    "kw": "in-law",
    "url": "https://www.redfin.com/MO/Saint-Peters/412-N-Deer-Tracks-Trl-63376/home/103271230"
  },
  {
    "row": 2639,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/MO/Wentzville/225-Pierce-View-Cir-63385/home/103251242"
  },
  {
    "row": 2640,
    "kw": "guest house",
    "url": "https://www.redfin.com/MO/Van-Buren/1504-Main-St-63965/home/113018699"
  },
  {
    "row": 2641,
    "kw": "in-law",
    "url": "https://www.redfin.com/MO/Vandalia/201-W-Page-St-63382/home/77117582"
  },
  {
    "row": 2642,
    "kw": "ADU",
    "url": "https://www.redfin.com/MO/Independence/3609-Blue-Ridge-Blvd-64052/home/93175991"
  },
  {
    "row": 2643,
    "kw": "in-law",
    "url": "https://www.redfin.com/MO/Kansas-City/9431-N-Monroe-Ct-64156/home/78217957"
  },
  {
    "row": 2644,
    "kw": "in-law",
    "url": "https://www.redfin.com/MO/Raytown/8401-Arlington-Ave-64138/home/93253786"
  },
  {
    "row": 2645,
    "kw": "private entrance",
    "url": "https://www.redfin.com/MO/Joplin/825-N-Pearl-Ave-64801/home/134944153"
  },
  {
    "row": 2646,
    "kw": "in law",
    "url": "https://www.redfin.com/MO/Florissant/23-Manor-Dr-63031/home/93349774"
  },
  {
    "row": 2647,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/MO/Kansas-City/5013-N-Bellaire-Ave-64119/home/78229177"
  },
  {
    "row": 2648,
    "kw": "in-law",
    "url": "https://www.redfin.com/MO/Seneca/19762-Highway-43-64865/home/77053327"
  },
  {
    "row": 2649,
    "kw": "private entrance",
    "url": "https://www.redfin.com/MO/Hazelwood/7012-N-Hanley-Rd-63042/home/93381226"
  },
  {
    "row": 2650,
    "kw": "in-law",
    "url": "https://www.redfin.com/MO/Kansas-City/5225-NE-62nd-St-64119/home/78212460"
  },
  {
    "row": 2651,
    "kw": "private entrance",
    "url": "https://www.redfin.com/MO/Lexington/411-Highland-Ave-64067/home/77152158"
  },
  {
    "row": 2652,
    "kw": "main home",
    "url": "https://www.redfin.com/MO/Fisk/404-6th-St-63940/home/77136936"
  },
  {
    "row": 2653,
    "kw": "in-law",
    "url": "https://www.redfin.com/MO/Saint-Joseph/4816-S-Lakewood-Dr-64506/home/77749481"
  },
  {
    "row": 2654,
    "kw": "two homes",
    "url": "https://www.redfin.com/MO/Kansas-City/4833-N-Winchester-Ave-64119/home/78246101"
  },
  {
    "row": 2655,
    "kw": "in-law",
    "url": "https://www.redfin.com/MO/Fredericktown/1761-Madison-250-63645/home/93670156"
  },
  {
    "row": 2656,
    "kw": "in-law",
    "url": "https://www.redfin.com/MO/Kansas-City/15800-Woods-Chapel-Rd-64139/home/93214017"
  },
  {
    "row": 2657,
    "kw": "private entrance",
    "url": "https://www.redfin.com/MO/Lees-Summit/1500-NE-Bronze-Dr-64086/home/93262478"
  },
  {
    "row": 2658,
    "kw": "private entrance",
    "url": "https://www.redfin.com/MO/Kansas-City/9800-Parkwood-St-64137/home/93251026"
  },
  {
    "row": 2659,
    "kw": "main residence",
    "url": "https://www.redfin.com/MO/Wappapello/16590-Wayne-Route-D-63966/home/78059852"
  },
  {
    "row": 2660,
    "kw": "in-law",
    "url": "https://www.redfin.com/MO/Raytown/9800-Plymouth-Ln-64133/home/93217923"
  },
  {
    "row": 2661,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/MO/O-Fallon/916-N-Main-St-63366/home/103341269"
  },
  {
    "row": 2662,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/MO/Lake-St-Louis/202-Wyndtrace-Ct-63367/home/103263604"
  },
  {
    "row": 2663,
    "kw": "in law",
    "url": "https://www.redfin.com/MO/Old-Monroe/130-Justus-Ln-63369/home/78203166"
  },
  {
    "row": 2664,
    "kw": "main home",
    "url": "https://www.redfin.com/MO/Independence/16008-E-32nd-St-S-64055/home/93116434"
  },
  {
    "row": 2665,
    "kw": "ADU",
    "url": "https://www.redfin.com/NE/Lincoln/1019-N-51st-St-68504/home/134443526"
  },
  {
    "row": 2666,
    "kw": "private entrance",
    "url": "https://www.redfin.com/NE/Cairo/302-W-Mecca-St-68824/home/133871019"
  },
  {
    "row": 2667,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/NE/Omaha/9511-S-172nd-St-68136/home/64065500"
  },
  {
    "row": 2668,
    "kw": "in law",
    "url": "https://www.redfin.com/NE/Omaha/15706-Timberlane-Dr-68136/home/95076920"
  },
  {
    "row": 2669,
    "kw": "private entrance",
    "url": "https://www.redfin.com/NE/Omaha/9762-Grover-St-68124/home/64011174"
  },
  {
    "row": 2670,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/NE/Papillion/12619-Carpenter-St-68138/home/148387307"
  },
  {
    "row": 2671,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/NE/Lincoln/6620-Benton-St-68507/home/135224981"
  },
  {
    "row": 2672,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/NE/Omaha/17710-Ogden-St-68116/home/177369171"
  },
  {
    "row": 2673,
    "kw": "second home",
    "url": "https://www.redfin.com/NE/Gretna/7714-S-195th-St-68028/home/110120063"
  },
  {
    "row": 2674,
    "kw": "in-law",
    "url": "https://www.redfin.com/NE/Omaha/4936-Ruggles-St-68104/home/103587774"
  },
  {
    "row": 2675,
    "kw": "ADU",
    "url": "https://www.redfin.com/NE/Morse-Bluff-Township/2334-1-Deer-Holw-68648/home/205586854"
  },
  {
    "row": 2676,
    "kw": "in-law",
    "url": "https://www.redfin.com/NE/Lincoln/727-Dale-Dr-68510/home/135412831"
  },
  {
    "row": 2677,
    "kw": "second home",
    "url": "https://www.redfin.com/NE/Bellevue/2702-Annabelle-Dr-68123/home/95067444"
  },
  {
    "row": 2678,
    "kw": "in-law",
    "url": "https://www.redfin.com/NE/Kearney/6700-E-39th-St-68847/home/91128165"
  },
  {
    "row": 2679,
    "kw": "second home",
    "url": "https://www.redfin.com/NE/Elmwood/424-W-D-St-68349/home/103622966"
  },
  {
    "row": 2680,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/NE/Columbus/352-23rd-Ave-68601/home/91011711"
  },
  {
    "row": 2681,
    "kw": "in-law",
    "url": "https://www.redfin.com/NE/Elm-Creek/74418-M-Rd-68836/home/91068537"
  },
  {
    "row": 2682,
    "kw": "in-law",
    "url": "https://www.redfin.com/KS/Topeka/2544-SE-37th-St-66605/home/124964810"
  },
  {
    "row": 2683,
    "kw": "in-law",
    "url": "https://www.redfin.com/KS/Overland-Park/5813-Robinson-Ln-66202/home/83271403"
  },
  {
    "row": 2684,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/KS/Eudora/1120-Elm-St-66025/home/83416019"
  },
  {
    "row": 2685,
    "kw": "in-law",
    "url": "https://www.redfin.com/KS/Leavenworth/18676-Logan-Rd-66048/home/83434809"
  },
  {
    "row": 2686,
    "kw": "ADU",
    "url": "https://www.redfin.com/KS/Lawrence/1103-Kasold-Dr-66049/home/83410065"
  },
  {
    "row": 2687,
    "kw": "main home",
    "url": "https://www.redfin.com/KS/Lansing/964-N-Highway-5-66043/home/83437306"
  },
  {
    "row": 2688,
    "kw": "two homes",
    "url": "https://www.redfin.com/KS/Shawnee/5133-Woodland-Dr-66218/home/83209010"
  },
  {
    "row": 2689,
    "kw": "in-law",
    "url": "https://www.redfin.com/KS/Kansas-City/4941-Shawnee-Dr-66106/home/97219729"
  },
  {
    "row": 2690,
    "kw": "in law",
    "url": "https://www.redfin.com/KS/Berryton/8011-SE-Croco-Rd-66409/home/124530829"
  },
  {
    "row": 2691,
    "kw": "guest house",
    "url": "https://www.redfin.com/KS/Linn-Valley/21-Buckskin-Dr-66040/home/106540631"
  },
  {
    "row": 2692,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/KS/Carbondale/13130-S-Topeka-Ave-66414/home/164229070"
  },
  {
    "row": 2693,
    "kw": "private entrance",
    "url": "https://www.redfin.com/KS/Kansas-City/1934-N-15th-St-66104/home/97206948"
  },
  {
    "row": 2694,
    "kw": "in-law",
    "url": "https://www.redfin.com/KS/Oskaloosa/16468-K16-Hwy-66066/home/164214334"
  },
  {
    "row": 2695,
    "kw": "main house",
    "url": "https://www.redfin.com/TN/Knoxville/605-Ozark-Cir-37912/home/62844240"
  },
  {
    "row": 2696,
    "kw": "guest house",
    "url": "https://www.redfin.com/TN/Clarksville/3057-Nicole-Rd-37040/home/147018792"
  },
  {
    "row": 2697,
    "kw": "multi-generational living",
    "url": "https://www.redfin.com/TN/Lebanon/906-Meadowcrest-Way-37090/home/176617498"
  },
  {
    "row": 2698,
    "kw": "in-law",
    "url": "https://www.redfin.com/TN/Harrison/7004-Cedar-Crest-Cir-37341/home/121789055"
  },
  {
    "row": 2699,
    "kw": "in-law",
    "url": "https://www.redfin.com/TN/Winchester/19-Carol-Cir-37398/home/103374035"
  },
  {
    "row": 2700,
    "kw": "in-law",
    "url": "https://www.redfin.com/TN/Lebanon/1505-Idlewild-Dr-37087/home/87780574"
  },
  {
    "row": 2701,
    "kw": "private apartment",
    "url": "https://www.redfin.com/TN/Old-Hickory/2008-Waterford-Dr-37138/home/108079431"
  },
  {
    "row": 2702,
    "kw": "in-law",
    "url": "https://www.redfin.com/TN/Chattanooga/957-Elaine-Trl-37421/home/120554917"
  },
  {
    "row": 2703,
    "kw": "in-law",
    "url": "https://www.redfin.com/TN/Old-Hickory/2521-Edinburgh-St-37138/home/103896551"
  },
  {
    "row": 2704,
    "kw": "in-law",
    "url": "https://www.redfin.com/TN/Hendersonville/112-Koleberg-Trl-37075/home/68851307"
  },
  {
    "row": 2705,
    "kw": "two homes",
    "url": "https://www.redfin.com/TN/Knoxville/735-Metler-Dr-37912/home/62919630"
  }
];
  const items = ALL.slice(START, Math.min(ALL.length, START + (LIMIT === Infinity ? ALL.length : LIMIT)));
  const total = items.length;
  console.log(`%c[redfin-blank] Processing ${total} blank listings...`, "color:#3b82f6;font-size:14px;font-weight:bold");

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
      if (m) { try { return cleanText(JSON.parse('"' + m[1] + '"')); } catch {} return cleanText(m[1]); }
    }
    try {
      const doc = new DOMParser().parseFromString(html, "text/html");
      const el = doc.querySelector('[data-rf-test-id="listing-remarks"]')
        || doc.querySelector("#marketing-remarks-scroll") || doc.querySelector(".remarks");
      if (el?.textContent?.trim().length > 30) return cleanText(el.textContent);
      for (const s of doc.querySelectorAll('script[type="application/ld+json"]')) {
        try { const d = JSON.parse(s.textContent); const arr = Array.isArray(d)?d:[d];
          for (const x of arr) if (x?.description?.length > 25) return cleanText(x.description);
        } catch {}
      }
    } catch {}
    return "";
  }

  const results = [];
  const failed = [];

  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    try {
      const html = await fetchWithRetry(it.url);
      const desc = extractDesc(html);
      if (!desc) {
        console.warn(`[${i+1}/${total}] Row ${it.row} ✗ no description`);
        failed.push(it);
      } else {
        const s = sentence(desc, it.kw);
        results.push({ row: it.row, kw: it.kw, sentence: s, url: it.url });
        console.log(`%c[${i+1}/${total}] Row ${it.row} ✓ "${s.slice(0,80)}…"`, "color:#10b981");
      }
    } catch (err) {
      console.error(`[${i+1}/${total}] Row ${it.row} Error: ${err.message}`);
      failed.push(it);
    }
    if (i < items.length - 1) await sleep(DELAY_MS);
  }

  console.log(`%c[DONE] Got ${results.length} / ${total} descriptions.`, "color:#3b82f6;font-size:14px;font-weight:bold");
  if (failed.length) {
    console.log(`%c${failed.length} failed: ${failed.map(f=>f.row).join(", ")}`, "color:#ef4444");
    window.__failed = failed;
  }

  const json = JSON.stringify(results, null, 2);
  window.__fixed = results;
  window.__json = json;

  try {
    await navigator.clipboard.writeText(json);
    console.log("%c[COPIED] JSON automatically copied to clipboard!", "color:#10b981;font-size:14px;font-weight:bold");
  } catch {
    console.log("Run: copy(window.__json)");
  }

  window.dl = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([json], { type: "application/json" }));
    a.download = "fixed-blank-redfin.json";
    a.click();
  };
  console.log("Tip: type dl() to download JSON file!");
  console.table(results.map(r => ({ Row: r.row, Kw: r.kw, Sentence: r.sentence.slice(0, 90) + (r.sentence.length > 90 ? "…" : "") })));
})();
