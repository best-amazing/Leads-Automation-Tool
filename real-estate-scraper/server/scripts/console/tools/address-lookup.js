// scripts/console/tools/address-lookup.js
// ─────────────────────────────────────────────────────────────────────────────
// Browser-console helper: looks up beds, baths, sqft, lot, year built, type
// and units for a list of addresses on Realtor, Redfin or Zillow — whichever
// site you paste it on. Use it to fill gaps in listings from sites that don't
// give these facts (Crexi, Craigslist, InvestorLift…). Public records cover
// most homes even when they aren't listed for sale there.
//
// Usage:
//   1. Put the addresses in ADDRESSES below ("street, city, ST zip").
//   2. Open https://www.realtor.com, https://www.redfin.com or
//      https://www.zillow.com in a normal tab.
//   3. DevTools → Console → paste this whole file → Enter.
//   4. Paste the table back to Claude. It's also on window.__addressLookup
//      and copied to the clipboard (tab-separated).
// Run it on a second site to fill whatever the first one didn't have.
// ─────────────────────────────────────────────────────────────────────────────
(async () => {
  const ADDRESSES = [
    "5991 Kinmundy Road, Louisville, IL 62858",
    "2280 S Illinois Avenue, Carbondale, IL 62901",
    "130 26th St NW, Atlanta, GA 30309",
    "6459 Old Highway 13 Road, Carbondale, IL 62901",
  ];
  const DELAY_MS = [1500, 3000];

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
  const host = location.hostname;
  const SITE = /realtor\.com$/.test(host) ? "realtor" : /redfin\.com$/.test(host) ? "redfin" : /zillow\.com$/.test(host) ? "zillow" : null;
  const T = `[lookup-${SITE ?? "?"}]`;
  if (!SITE) {
    out.error("[lookup] Run this on realtor.com, redfin.com or zillow.com.");
    return;
  }
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const pause = () => sleep(DELAY_MS[0] + Math.random() * (DELAY_MS[1] - DELAY_MS[0]));
  const num = (v) => {
    const n = Number(String(v ?? "").replace(/[$,\s]/g, ""));
    return Number.isFinite(n) && n > 0 ? n : "";
  };
  const acres = (sqft) => (num(sqft) ? (num(sqft) / 43560).toFixed(2) : "");
  const houseNo = (a) => (String(a).match(/^\s*(\d+)/) ?? [])[1];
  const zipOf = (a) => (String(a).match(/\b(\d{5})(?:-\d{4})?\s*$/) ?? [])[1];
  // A result is only trusted if its house number and ZIP match the address asked for
  const sameHome = (asked, got) => {
    const h = houseNo(asked), z = zipOf(asked);
    return (!h || houseNo(got) === h) && (!z || !zipOf(got) || zipOf(got) === z);
  };

  async function getText(url, opts = {}) {
    const res = await fetch(url, { credentials: "include", ...opts });
    const text = await res.text();
    if (res.status === 403 || res.status === 429) throw new Error(`HTTP ${res.status} — bot check or rate limit; solve it in a tab and re-run`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return { text, url: res.url };
  }
  const json = (text) => JSON.parse(text.replace(/^\{\}&&/, ""));

  // ── Redfin ────────────────────────────────────────────────────────────────
  async function redfin(address) {
    const ac = json((await getText(`/stingray/do/location-autocomplete?location=${encodeURIComponent(address)}&v=2&al=1`)).text).payload ?? {};
    const rows = [ac.exactMatch, ...(ac.sections ?? []).flatMap((s) => s.rows ?? [])].filter((r) => r?.url && /\/home\/\d+/.test(r.url));
    const row = rows.find((r) => sameHome(address, `${r.name ?? ""} ${r.subName ?? ""}`)) ?? null;
    if (!row) return { note: "not found" };
    await pause();
    const info = json((await getText(`/stingray/api/home/details/initialInfo?path=${encodeURIComponent(row.url)}`)).text).payload ?? {};
    const propertyId = info.propertyId ?? row.url.match(/\/home\/(\d+)/)[1];
    await pause();
    const q = new URLSearchParams({ propertyId, accessLevel: "1", ...(info.listingId ? { listingId: info.listingId } : {}) });
    const btf = json((await getText(`/stingray/api/home/details/belowTheFold?${q}`)).text).payload ?? {};
    const b = btf.publicRecordsInfo?.basicInfo ?? {};
    // Listing facts ("Number of Units: 4") live in the amenity groups
    const facts = {};
    for (const g of btf.amenitiesInfo?.superGroups ?? []) {
      for (const ag of g.amenityGroups ?? []) {
        for (const e of ag.amenityEntries ?? []) if (e.amenityName) facts[e.amenityName.toLowerCase()] = (e.amenityValues ?? []).join(", ");
      }
    }
    const fact = (re) => Object.entries(facts).find(([k]) => re.test(k))?.[1];
    return {
      matched: `${row.name}, ${row.subName ?? ""}`,
      beds: num(b.beds) || num(fact(/^(total )?bedrooms?$|^# of bedrooms/)),
      baths: num(b.baths) || num(fact(/^(total )?bathrooms?$|^# of bathrooms|full baths/)),
      sqft: num(b.totalSqFt) || num(fact(/finished sq|living area|building area/)),
      lot: acres(b.lotSqFt),
      year: num(b.yearBuilt) || num(fact(/year built/)),
      type: b.propertyTypeName ?? "",
      units: num(b.numUnits) || num(fact(/(number of|# of|total) units|^units$/)),
      link: `https://www.redfin.com${row.url}`,
    };
  }

  // ── Zillow ────────────────────────────────────────────────────────────────
  const nextData = (html) => {
    const el = new DOMParser().parseFromString(html, "text/html").getElementById("__NEXT_DATA__");
    try { return el ? JSON.parse(el.textContent) : null; } catch { return null; }
  };
  function zillowProperty(html) {
    const props = nextData(html)?.props?.pageProps;
    let raw = props?.gdpClientCache ?? props?.componentProps?.gdpClientCache;
    try { if (typeof raw === "string") raw = JSON.parse(raw); } catch { return null; }
    const all = Object.values(raw ?? {}).map((v) => v?.property).filter(Boolean);
    all.sort((a, b) => Object.keys(b).length - Object.keys(a).length);
    return all[0] ?? null;
  }
  async function zillow(address) {
    // "/homes/<address>_rb/" goes straight to the home's page on an exact match
    let { text, url } = await getText(`/homes/${encodeURIComponent(address)}_rb/`, { headers: { Accept: "text/html" } });
    if (/captcha|press & hold/i.test(text) && !text.includes("__NEXT_DATA__")) throw new Error("Zillow bot check — solve it in a tab and re-run");
    let p = zillowProperty(text);
    if (!p) {
      // Landed on a search page: take a result with the same house number + ZIP
      const sr = nextData(text)?.props?.pageProps?.searchPageState?.cat1?.searchResults;
      const hit = [...(sr?.listResults ?? []), ...(sr?.mapResults ?? [])].find((r) => sameHome(address, r.address ?? ""));
      if (!hit?.zpid) return { note: "not found" };
      await pause();
      ({ text, url } = await getText(`/homedetails/${hit.zpid}_zpid/`, { headers: { Accept: "text/html" } }));
      p = zillowProperty(text);
      if (!p) return { note: "no details on page" };
    }
    const a = p.address ?? {};
    const matched = `${a.streetAddress ?? ""}, ${a.city ?? ""}, ${a.state ?? ""} ${a.zipcode ?? ""}`;
    if (!sameHome(address, matched)) return { note: `closest match was ${matched}` };
    const r = p.resoFacts ?? {};
    // A lot value with no unit that's under 100 is acres (no house lot is under 100 sqft)
    const lotRaw = Number(p.lotAreaValue ?? p.lotSize);
    const lotSqft = !(lotRaw > 0) ? "" : /acre/i.test(p.lotAreaUnit ?? "") || (!/sq|ft/i.test(p.lotAreaUnit ?? "") && lotRaw < 100) ? lotRaw * 43560 : lotRaw;
    return {
      matched,
      beds: num(p.bedrooms ?? r.bedrooms),
      baths: num(p.bathrooms ?? r.bathrooms),
      sqft: num(p.livingArea ?? r.livingArea),
      lot: acres(lotSqft),
      year: num(p.yearBuilt ?? r.yearBuilt),
      type: p.homeType ?? r.homeType ?? "",
      units: num(r.numberOfUnitsTotal ?? r.unitCount ?? p.units?.length),
      status: p.homeStatus ?? "",
      link: p.zpid ? `https://www.zillow.com/homedetails/${p.zpid}_zpid/` : url,
    };
  }

  // ── Realtor ───────────────────────────────────────────────────────────────
  const gqlPath = performance.getEntriesByType("resource").map((e) => e.name)
    .find((u) => u.startsWith(location.origin) && /graphql/i.test(u))?.slice(location.origin.length) ?? "/frontdoor/graphql";
  async function gql(query, variables) {
    // Realtor rejects a request without operationName (HTTP 400); a 400 can
    // also carry GraphQL errors worth reading, so parse the body either way.
    const operationName = query.match(/^\s*query\s+(\w+)/)?.[1];
    const res = await fetch(gqlPath, {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json", accept: "application/json", "x-is-bot": "false", "Rdc-Client-Name": "WEB_SRP_ORACLE", "Rdc-Client-Version": "0.0.1" },
      body: JSON.stringify({ operationName, query, variables }),
    });
    const text = await res.text();
    if (res.status === 403 || res.status === 429) throw new Error(`HTTP ${res.status} — bot check or rate limit; solve it in a tab and re-run`);
    let body;
    try { body = JSON.parse(text); } catch { throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`); }
    if (!res.ok && !body.errors) throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
    return body;
  }
  // Fields Realtor's API may not have get dropped on the first "Cannot query field" error
  let realtorDesc = ["beds", "baths_consolidated", "baths", "sqft", "lot_sqft", "year_built", "type", "sub_type", "units", "stories"];
  async function realtorQuery(build, variables) {
    for (;;) {
      const r = await gql(build(realtorDesc.join(" ")), variables);
      const bad = (r.errors ?? []).map((e) => e.message?.match(/Cannot query field "(\w+)"/)?.[1]).filter(Boolean);
      if (bad.length && bad.some((f) => realtorDesc.includes(f))) { realtorDesc = realtorDesc.filter((f) => !bad.includes(f)); continue; }
      if (r.errors?.length && !r.data?.home && !r.data?.home_search) throw new Error(r.errors.map((e) => e.message).join("; ").slice(0, 300));
      return r.data;
    }
  }
  const HOME = (desc) => `property_id status list_price href permalink
    location { address { line city state_code postal_code } } description { ${desc} }`;
  async function realtor(address) {
    let home = null;
    // 1) Realtor's search-box suggestions give the property id for an address
    try {
      // The site's own search-box endpoint (the old parser-external.geo.moveaws.com
      // suggest call is refused cross-origin since 2026-12).
      const s = await (await fetch("/frontdoor/parser/v1/suggest-filters", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json", "rdc-client-name": "RDC_WEB_SRP_FS_PAGE", "rdc-client-version": "3.0.2515" },
        body: JSON.stringify({ search_input: { search_term: address.replace(/,/g, " ").replace(/\s+/g, " ").slice(0, 120) }, limit: 5, area_types: ["address"] }),
      })).json();
      const hit = (s.data?.location_candidates ?? []).map((c) => c.geo ?? {})
        .find((x) => x.mpr_id && sameHome(address, `${x.line ?? ""} ${x.postal_code ?? ""}`));
      if (hit) {
        await pause();
        home = (await realtorQuery((d) => `query Home($id: ID!) { home(property_id: $id) { ${HOME(d)} } }`, { id: hit.mpr_id }))?.home ?? null;
      }
    } catch (err) {
      out.warn(`${T} suggest lookup failed (${err.message}) — trying search`);
    }
    // 2) Fall back to a search on the address, any status
    if (!home) {
      await pause();
      const data = await realtorQuery((d) => `query S($query: HomeSearchCriteria!) { home_search(query: $query, limit: 10) { results { ${HOME(d)} } } }`, {
        query: { search_location: { location: address }, status: ["for_sale", "off_market", "sold"] },
      });
      const results = data?.home_search?.results ?? [];
      home = results.find((h) => sameHome(address, `${h.location?.address?.line ?? ""} ${h.location?.address?.postal_code ?? ""}`)) ?? null;
    }
    if (!home) return { note: "not found" };
    const a = home.location?.address ?? {};
    const d = home.description ?? {};
    return {
      matched: `${a.line}, ${a.city}, ${a.state_code} ${a.postal_code}`,
      beds: num(d.beds),
      baths: num(d.baths_consolidated ?? d.baths),
      sqft: num(d.sqft),
      lot: acres(d.lot_sqft),
      year: num(d.year_built),
      type: [d.type, d.sub_type].filter(Boolean).join(" / "),
      units: num(d.units),
      status: home.status ?? "",
      link: home.href ?? (home.permalink ? `https://www.realtor.com/realestateandhomes-detail/${home.permalink}` : ""),
    };
  }

  const lookup = { realtor, redfin, zillow }[SITE];
  out.log(`%c${T} Looking up ${ADDRESSES.length} address(es)…`, "font-weight:bold");
  const rows = [];
  for (const address of ADDRESSES) {
    let r;
    try {
      r = await lookup(address);
    } catch (err) {
      r = { note: err.message };
    }
    rows.push({
      Site: SITE, Address: address, "Matched address": r.matched ?? "",
      Beds: r.beds ?? "", Baths: r.baths ?? "", SqFt: r.sqft ?? "", "Lot (acres)": r.lot ?? "",
      "Year Built": r.year ?? "", Type: r.type ?? "", Units: r.units ?? "", Status: r.status ?? "",
      Note: r.note ?? "", Link: r.link ?? "",
    });
    out.log(`${T} ${address}: ${r.note ?? `${r.beds || "?"} bd / ${r.baths || "?"} ba / ${r.sqft || "?"} sqft / built ${r.year || "?"}`}`);
    await pause();
  }

  window.__addressLookup = rows;
  out.table(rows);
  const headers = Object.keys(rows[0] ?? {});
  const tsv = [headers.join("\t"), ...rows.map((r) => headers.map((h) => String(r[h] ?? "").replace(/[\t\r\n]+/g, " ")).join("\t"))].join("\n");
  try { if (typeof copy === "function") copy(tsv); else await navigator.clipboard.writeText(tsv); out.log(`${T} Copied to clipboard`); } catch {}
  out.log(tsv);
})();
