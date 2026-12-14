// Fills beds / baths / sqft / lot / year built for Crexi rows by looking each
// address up on realtor.com. Paste into the DevTools console on any
// www.realtor.com page. When it finishes the JSON result is copied to the
// clipboard (and also printed) — paste it back to Claude.
(async () => {
  if (!/(^|\.)realtor\.com$/.test(location.hostname)) {
    console.error(`Run this on realtor.com — you are on ${location.hostname}.`);
    return;
  }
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
  const T = "[crexi-backfill]";

  const ADDRESSES = [
    "2460 W 46th St, Chicago, IL 60632",
    "7413 S Maryland Ave, Chicago, IL 60619",
  ];

  // One call per address: the same home_search query tool1-realtor.js uses
  // (operation name and client headers included — Realtor rejects unknown
  // operation names), with the full address as the search location.
  const FIELDS = `property_id permalink status list_price
    location { address { line city state_code postal_code } }
    description { beds baths_consolidated baths sqft lot_sqft year_built type }`;
  const HEADER_SETS = [
    {
      "x-is-bot": "false",
      "Rdc-Client-Name": "WEB_SRP_ORACLE",
      "Rdc-Client-Version": "0.0.1",
      "rdc-ab-test-client": "rdc-search-for-sale",
      "srp-consumer-triggered-request": "rdc-search-for-sale",
    },
    { "x-is-bot": "false", "Rdc-Client-Name": "WEB_SRP_ORACLE", "Rdc-Client-Version": "0.0.1" },
  ];
  // Crexi listings are often off-market on Realtor, so ask for every status
  // first; if Realtor refuses that, fall back to smaller status lists.
  const STATUS_SETS = [
    ["for_sale", "ready_to_build", "pending", "contingent", "sold", "off_market"],
    ["for_sale", "pending", "contingent", "sold"],
    ["for_sale"],
  ];
  let headerIdx = 0;
  let statusIdx = 0;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const pause = () => sleep(1_200 + Math.random() * 1_300);

  // Realtor's search can't geocode a street address ("GeoParser API (Location
  // not found or supported)"), so search the street, then the zip, and pick
  // the house out of the results by house number + street name + zip.
  async function postSearch(criteria, offset, limit) {
    const body = JSON.stringify({
      operationName: "FilterPanelCount",
      query: `query FilterPanelCount($query: HomeSearchCriteria!, $limit: Int, $offset: Int, $sort: [SearchAPISort]) {
        home_search: home_search(query: $query, sort: $sort, limit: $limit, offset: $offset) {
          total count results { ${FIELDS} }
        }
      }`,
      variables: { query: { ...criteria, status: STATUS_SETS[statusIdx] }, limit, offset },
    });
    const waits = [5_000, 15_000, 45_000];
    for (let i = 0; ; i++) {
      const res = await fetch("/frontdoor/graphql", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json", accept: "application/json", ...HEADER_SETS[headerIdx] },
        body,
      });
      const text = await res.text();
      if ((res.status === 403 || res.status === 429 || res.status >= 500) && i < waits.length) {
        out.warn(`${T} HTTP ${res.status} — retrying in ${waits[i] / 1000}s`);
        await sleep(waits[i]);
        continue;
      }
      let json = null;
      try { json = JSON.parse(text); } catch {}
      if (json?.data?.home_search) return json.data.home_search;
      const msg = json?.errors?.[0]?.message ?? text.slice(0, 300);
      throw Object.assign(new Error(`HTTP ${res.status}: ${msg}`), { status: res.status, geo: /GeoParser|Location not found/i.test(msg) });
    }
  }

  // Try the header / status combinations until Realtor accepts one, then keep it.
  async function search(criteria, offset, limit) {
    for (;;) {
      try {
        return await postSearch(criteria, offset, limit);
      } catch (err) {
        if (err.status !== 400) throw err;
        out.warn(`${T} rejected (headers ${headerIdx}, statuses ${statusIdx}): ${err.message}`);
        if (statusIdx < STATUS_SETS.length - 1) statusIdx++;
        else if (headerIdx < HEADER_SETS.length - 1) { headerIdx++; statusIdx = 0; }
        else throw err;
        await pause();
      }
    }
  }

  const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const PAGE = 200;

  async function findHome(input) {
    const [streetLine, city, stZip] = input.split(",").map((s) => s.trim());
    const [st, zip] = (stZip ?? "").split(/\s+/);
    const num = streetLine.split(" ")[0];
    const streetName = streetLine.split(" ").slice(1).join(" ");
    const keyWord = streetLine.split(" ").slice(1).find((w) => !/^(n|s|e|w|ne|nw|se|sw)$/i.test(w)) ?? "";
    const isHit = (x) => {
      const a = x.location?.address ?? {};
      const line = String(a.line ?? "");
      return line.split(" ")[0] === num && norm(line).includes(norm(keyWord)) && (!zip || !a.postal_code || a.postal_code === zip);
    };
    const attempts = [
      { label: "street", criteria: { search_location: { location: `${streetName}, ${city}, ${st}` } }, pages: 3 },
      { label: "zip", criteria: { postal_code: zip }, pages: 15 },
      { label: "zip (text)", criteria: { search_location: { location: zip } }, pages: 15 },
    ];
    const tried = [];
    for (const at of attempts) {
      try {
        for (let p = 0; p < at.pages; p++) {
          const hs = await search(at.criteria, p * PAGE, PAGE);
          await pause();
          const homes = hs.results ?? [];
          const h = homes.find(isHit);
          if (h) return { h, via: at.label };
          if (homes.length < PAGE) break;
        }
        tried.push(`${at.label}: no match`);
      } catch (err) {
        tried.push(`${at.label}: ${err.geo ? "location not recognised" : err.message}`);
        if (!err.geo && err.status !== 200 && err.status !== 400) throw err;
      }
    }
    return { h: null, tried: tried.join("; ") };
  }

  const results = [];
  for (const [i, input] of ADDRESSES.entries()) {
    const row = { input };
    try {
      const { h, via, tried } = await findHome(input);
      if (!h) {
        row.found = false;
        row.note = tried;
      } else {
        const d = h.description ?? {};
        const a = h.location?.address ?? {};
        Object.assign(row, {
          found: true,
          via,
          matched: [a.line, a.city, a.state_code, a.postal_code].filter(Boolean).join(", "),
          beds: d.beds ?? null,
          baths: d.baths_consolidated ?? d.baths ?? null,
          sqft: d.sqft ?? null,
          lotAcres: d.lot_sqft ? +(d.lot_sqft / 43560).toFixed(2) : null,
          yearBuilt: d.year_built ?? null,
          type: d.type ?? null,
          status: h.status ?? null,
          url: h.permalink ? `https://www.realtor.com/realestateandhomes-detail/${h.permalink}` : null,
        });
      }
    } catch (err) {
      row.error = err.message;
    }
    results.push(row);
    out.log(
      `${T} ${i + 1}/${ADDRESSES.length} ${input} →`,
      row.found ? `${row.beds}bd/${row.baths}ba ${row.sqft}sqft ${row.yearBuilt} (via ${row.via})` : row.error || `not found (${row.note})`,
    );
  }

  out.table(results);
  const text = JSON.stringify(results);
  try {
    copy(text);
    out.log(`${T} DONE — JSON copied to clipboard. Paste it back to Claude.`);
  } catch {
    out.log(`${T} DONE — copy the JSON below:`);
  }
  out.log(text);
})();
