// scripts/browser-scrape/automated-deal-sourcing/4-estimates/deals-estimates.js
// ─────────────────────────────────────────────────────────────────────────────
// Off-market deals, Stage 2b: fills the Redfin, Realtor.com or Propwire
// estimate for each deal that passed the Zillow checker. See
// docs/deal-sourcing-implementation-plan.md (Phase 2).
//
// Paste it on whichever site you want to fill; run it once on each:
//   redfin.com   → "Redfin Est"    (Redfin Estimate)
//   realtor.com  → "Realtor Est"   (the estimate Realtor.com marks as best)
//   propwire.com → "Propwire Est"  (Propwire's estimated value; log in first)
// and the home's page on that site in "Redfin Link" / "Realtor Link" / "Propwire Link".
//   greatschools.org → "Zillow HS Rating" from the zoned (assigned) high
//                      school, for "pass" rows Zillow gave no rating
// On Redfin it also fills "Zillow HS Rating" from Redfin's high school rating
// when Zillow had none (noted in Check Notes). A rating filled here that is
// under 3/10 turns the row into a "fail", the same rule the Zillow checker uses.
// The GreatSchools step uses the coordinates the Zillow checker left in Check
// Notes ("coords 40.297410,-79.540200"); rows without them are geocoded with
// the Google Maps geocoder the GreatSchools page loads. Run it on a plain
// greatschools.org page (e.g. https://www.greatschools.org/ohio/).
//
// Like the Zillow checker it tries the address as written, then the duplex
// forms ("798-800 X" → 798, 800; "#1/2" → #1, #2, Unit 1…). Only rows whose
// Check Result is "pass" are looked up; the rest are passed through as-is.
//
// Usage:
//   1. Open the site in a normal tab (on Propwire, log in and run one search).
//   2. Paste the TSV the Zillow checker copied (or the output of a previous
//      run of this script) between the backticks of INPUT below.
//   3. DevTools → Console → paste this whole file → Enter.
//   4. All rows are copied back to the clipboard as TSV (also on
//      window.__dealsEstimates). Paste that into INPUT for the next site.
//
// Column names copy scripts/deals/deal-columns.ts — keep in sync.
// ─────────────────────────────────────────────────────────────────────────────
(async () => {
  const INPUT = `
`;
  const DELAY_MS = /(^|\.)propwire\.com$/.test(location.hostname) ? [15000, 25000] : [2500, 5000]; // pause between requests (Propwire returns 429 "Too Many Attempts" after ~3 lookups 6–10 s apart)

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
  const SITE = /(^|\.)redfin\.com$/.test(host) ? "redfin"
    : /(^|\.)realtor\.com$/.test(host) ? "realtor"
    : /(^|\.)propwire\.com$/.test(host) ? "propwire"
    : /(^|\.)greatschools\.org$/.test(host) ? "greatschools" : null;
  const T = `[deals-estimates${SITE ? `-${SITE}` : ""}]`;
  if (!SITE) {
    out.error(`${T} Run this on redfin.com, realtor.com, propwire.com or greatschools.org — this tab is ${host}.`);
    return;
  }
  const MIN_HS_RATING = 3; // copy of scripts/deals/deal-rules.ts
  const COLUMN = { redfin: "Redfin Est", realtor: "Realtor Est", propwire: "Propwire Est", greatschools: "Zillow HS Rating" }[SITE];
  const LINK_COLUMN = { redfin: "Redfin Link", realtor: "Realtor Link", propwire: "Propwire Link" }[SITE];

  // ── Columns and parsing (copy of scripts/deals/deal-columns.ts) ───────────
  const COLUMNS = [
    "Source", "Address", "City", "State", "Zip", "Seller Name", "Seller Phone", "Seller Email",
    "Property Type", "Units", "Beds", "Baths", "Asking Price", "Agreed Price", "Seller ARV", "Link", "Notes",
    "Matched Address", "Zillow Link", "Zillow Status", "Zillow HS Rating", "Zillow Est",
    "Redfin Est", "Realtor Est", "Propwire Est", "Redfin Link", "Realtor Link", "Propwire Link",
    "Deed Transfer Date", "Check Result", "Check Notes",
  ];
  function parseDelimited(text) {
    const clean = text.replace(/^﻿/, "").replace(/^\s*\n/, "");
    const delimiter = (clean.split(/\r?\n/, 1)[0] ?? "").includes("\t") ? "\t" : ",";
    const rows = [];
    let row = [], cell = "", quoted = false;
    for (let i = 0; i < clean.length; i++) {
      const ch = clean[i];
      if (quoted) {
        if (ch === '"' && clean[i + 1] === '"') { cell += '"'; i++; }
        else if (ch === '"') quoted = false;
        else cell += ch;
      } else if (ch === '"' && cell === "") quoted = true;
      else if (ch === delimiter) { row.push(cell); cell = ""; }
      else if (ch === "\n" || ch === "\r") {
        if (ch === "\r" && clean[i + 1] === "\n") i++;
        row.push(cell); cell = "";
        if (row.some((c) => c.trim())) rows.push(row);
        row = [];
      } else cell += ch;
    }
    row.push(cell);
    if (row.some((c) => c.trim())) rows.push(row);
    return rows;
  }
  function readRows(text) {
    const [header, ...body] = parseDelimited(text);
    if (!header) return [];
    const idx = header.map((h) => (COLUMNS.includes(h.trim()) ? h.trim() : null));
    return body.map((cells) => {
      const r = {};
      idx.forEach((col, i) => { const v = cells[i]?.trim(); if (col && v) r[col] = v; });
      return r;
    });
  }

  // ── Address forms (same as deals-zillow-checker.js) ───────────────────────
  function fullAddress(r) {
    const a = (r.Address ?? "").trim();
    if (/\b\d{5}(?:-\d{4})?\s*$/.test(a)) return a;
    const zip = r.Zip?.match(/\d{5}/)?.[0];
    const street = a.split(",")[0].trim();
    return [street, r.City, [r.State, zip].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  }
  function addressVariants(address) {
    const [street, ...rest] = address.split(",");
    const tail = rest.length ? `,${rest.join(",")}` : "";
    const forms = [street.trim()];
    const range = street.trim().match(/^(\d+)[a-z]?\s*(?:-|&|and)\s*(\d+)[a-z]?\s+(.+)$/i);
    if (range) forms.push(`${range[1]} ${range[3]}`, `${range[2]} ${range[3]}`);
    for (const base of [...forms]) {
      const unit = base.match(/^(.*?)\s*(?:#|\bunits?\b|\bapt\.?|\bste\.?)\s*([a-z0-9]+)(?:\s*(?:\/|-|&|and)\s*([a-z0-9]+))?\s*$/i);
      if (!unit) continue;
      const plain = unit[1].trim();
      const units = [unit[2], unit[3]].filter(Boolean);
      forms.push(...units.map((u) => `${plain} #${u}`), ...units.map((u) => `${plain} Unit ${u}`), `${plain} Apt ${units[0]}`, plain);
    }
    return [...new Set(forms)].map((s) => `${s}${tail}`);
  }

  // ── Shared helpers ────────────────────────────────────────────────────────
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const pause = () => sleep(DELAY_MS[0] + Math.random() * (DELAY_MS[1] - DELAY_MS[0]));
  const money = (v) => { const n = Number(String(v ?? "").replace(/[$,\s]/g, "")); return Number.isFinite(n) && n > 0 ? Math.round(n) : undefined; };
  const houseNo = (a) => (String(a).match(/^\s*(\d+)/) ?? [])[1];
  const zipOf = (a) => (String(a).match(/\b(\d{5})(?:-\d{4})?\s*$/) ?? [])[1];
  const sameHome = (asked, got) => {
    const h = houseNo(asked), z = zipOf(asked);
    return (!h || houseNo(got) === h) && (!z || !zipOf(got) || zipOf(got) === z);
  };
  class Blocked extends Error {}
  async function getJson(url, opts = {}) {
    const res = await fetch(url, { credentials: "include", ...opts });
    const text = await res.text();
    if (res.status === 403 || res.status === 429) throw new Blocked(`HTTP ${res.status} — bot check or rate limit; solve it in a tab and run again`);
    if (res.status === 401) throw new Blocked("HTTP 401 — not logged in or the login expired; log in and run again");
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return JSON.parse(text.replace(/^\{\}&&/, ""));
  }

  // ── Redfin ────────────────────────────────────────────────────────────────
  async function redfin(address) {
    const ac = (await getJson(`/stingray/do/location-autocomplete?location=${encodeURIComponent(address)}&v=2&al=1`)).payload ?? {};
    const rows = [ac.exactMatch, ...(ac.sections ?? []).flatMap((s) => s.rows ?? [])].filter((r) => r?.url && /\/home\/\d+/.test(r.url));
    const row = rows.find((r) => sameHome(address, `${r.name ?? ""} ${r.subName ?? ""}`));
    if (!row) return null;
    const propertyId = row.url.match(/\/home\/(\d+)/)[1];
    await pause();
    const info = (await getJson(`/stingray/api/home/details/initialInfo?path=${encodeURIComponent(row.url)}`)).payload ?? {};
    await pause();
    const q = new URLSearchParams({ propertyId: String(info.propertyId ?? propertyId), accessLevel: "1", ...(info.listingId ? { listingId: String(info.listingId) } : {}) });
    const avm = (await getJson(`/stingray/api/home/details/avm?${q}`)).payload ?? {};
    const value = money(avm.predictedValue ?? avm.sectionPreviewText?.match(/\$[\d,]+/)?.[0]);
    // High school rating, used when Zillow's school list was missing
    let hsRating = "";
    try {
      await pause();
      const btf = (await getJson(`/stingray/api/home/details/belowTheFold?${q}`)).payload ?? {};
      hsRating = redfinHighSchoolRating(btf.schoolsAndDistrictsInfo);
    } catch (err) {
      out.warn(`${T} schools for ${address}: ${err.message}`);
    }
    return { value, hsRating, url: `https://www.redfin.com${row.url}`, matched: `${row.name}, ${row.subName ?? ""}`, note: value ? "" : "no Redfin Estimate" };
  }
  /** Best GreatSchools rating among the assigned schools that teach grade 9+, as "7/10" ("" if none). */
  function redfinHighSchoolRating(info) {
    const schools = info?.servingThisHomeSchools?.length ? info.servingThisHomeSchools : info?.schoolsToShowOnDP ?? [];
    const ratings = schools
      .filter((sc) => {
        const [lo, hi] = String(sc.gradeRanges ?? "").toUpperCase().replace(/PREK|PK|K/g, "0").split("-").map(Number);
        return (Number.isNaN(hi) ? lo : hi) >= 9;
      })
      .map((sc) => Number(sc.greatSchoolsRating))
      .filter((n) => n > 0);
    return ratings.length ? `${Math.max(...ratings)}/10` : "";
  }

  // ── Realtor.com ───────────────────────────────────────────────────────────
  const gqlPath = performance.getEntriesByType("resource").map((e) => e.name)
    .find((u) => u.startsWith(location.origin) && /graphql/i.test(u))?.slice(location.origin.length) ?? "/frontdoor/graphql";
  async function gql(query, variables) {
    const operationName = query.match(/^\s*query\s+(\w+)/)?.[1];
    const res = await fetch(gqlPath, {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json", accept: "application/json", "x-is-bot": "false", "Rdc-Client-Name": "WEB_SRP_ORACLE", "Rdc-Client-Version": "0.0.1" },
      body: JSON.stringify({ operationName, query, variables }),
    });
    const text = await res.text();
    if (res.status === 403 || res.status === 429) throw new Blocked(`HTTP ${res.status} — bot check or rate limit; solve it in a tab and run again`);
    let body;
    try { body = JSON.parse(text); } catch { throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`); }
    if (body.errors?.length && !body.data?.home) throw new Error(body.errors.map((e) => e.message).join("; ").slice(0, 300));
    return body.data;
  }
  async function realtor(address) {
    // The site's own search box endpoint (the old parser-external.geo.moveaws.com
    // suggest call is now refused cross-origin; checked live 2026-12-23).
    const s = await getJson("/frontdoor/parser/v1/suggest-filters", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json", "rdc-client-name": "RDC_WEB_SRP_FS_PAGE", "rdc-client-version": "3.0.2515" },
      body: JSON.stringify({ search_input: { search_term: address.replace(/,/g, " ").replace(/\s+/g, " ").slice(0, 120) }, limit: 5, area_types: ["address"] }),
    });
    const hit = (s.data?.location_candidates ?? []).map((c) => c.geo ?? {})
      .find((x) => x.mpr_id && sameHome(address, `${x.line ?? ""} ${x.postal_code ?? ""}`));
    if (!hit) return null;
    await pause();
    const data = await gql(
      `query HomeEstimate($id: ID!) { home(property_id: $id) {
        location { address { line city state_code postal_code } }
        estimates { current_values { estimate isbest_homevalue source { name } } }
      } }`,
      { id: hit.mpr_id },
    );
    const home = data?.home;
    if (!home) return null;
    const a = home.location?.address ?? {};
    const values = home.estimates?.current_values ?? [];
    const best = values.find((v) => v.isbest_homevalue) ?? values.find((v) => money(v.estimate));
    const value = money(best?.estimate);
    return {
      value,
      url: `https://www.realtor.com/realestateandhomes-detail/M${hit.mpr_id}`,
      matched: `${a.line ?? ""}, ${a.city ?? ""}, ${a.state_code ?? ""} ${a.postal_code ?? ""}`,
      note: value ? "" : "no Realtor.com estimate",
    };
  }

  // ── Propwire ──────────────────────────────────────────────────────────────
  // Same login-token lookup as tool1-propwire.js
  function findToken() {
    try {
      const appEl = document.getElementById("app");
      if (appEl?.dataset?.page) {
        const page = JSON.parse(appEl.dataset.page);
        const t = page?.props?.token || page?.props?.auth?.token || page?.token;
        if (t && typeof t === "string" && t.length > 30) return t;
      }
    } catch {}
    for (const store of [sessionStorage, localStorage]) {
      for (const k of ["propwire_token", "token", "auth_token", "jwt", "authToken", "access_token"]) {
        try {
          const v = store.getItem(k);
          if (v) { const clean = v.replace(/^"|"$/g, "").replace(/^Bearer\s+/i, ""); if (clean.length > 30) return clean; }
        } catch {}
      }
      try {
        for (let i = 0; i < store.length; i++) {
          const v = store.getItem(store.key(i));
          if (typeof v === "string" && v.startsWith("eyJ") && v.length > 50) return v;
          const m = typeof v === "string" && v.match(/Bearer\s+(eyJ[\w.-]+)/i);
          if (m) return m[1];
        }
      } catch {}
    }
    return null;
  }
  const cookieValue = (name) => document.cookie.split("; ").reduce((acc, part) => {
    const [k, ...rest] = part.split("=");
    return k === name ? decodeURIComponent(rest.join("=")) : acc;
  }, "");
  let token = null;
  async function propwire(address) {
    const entries = (await getJson("https://api.propwire.com/api/auto_complete", {
      method: "POST",
      credentials: "omit",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/plain, */*", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ search: address, search_types: ["C", "Z", "N", "T", "A"] }),
    }));
    const list = entries?.data ?? entries?.results ?? (Array.isArray(entries) ? entries : []);
    const hit = list.find((e) => e.searchType === "A" && e.id && sameHome(address, `${e.street ?? e.address ?? ""} ${e.zip ?? ""}`));
    if (!hit) return null;
    await pause();
    const xsrf = cookieValue("XSRF-TOKEN");
    const detail = await getJson("https://propwire.com/pw_property_detail", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/plain, */*",
        "x-requested-with": "XMLHttpRequest",
        ...(xsrf ? { "x-xsrf-token": xsrf } : {}),
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ id: Number(hit.id) || hit.id }),
    });
    const p = detail?.data ?? detail?.property ?? detail ?? {};
    // The estimate sits a few levels down (checked live 2026-12-15); take the
    // first numeric estimated_value anywhere in the response.
    const deep = (o, depth = 0) => {
      if (!o || typeof o !== "object" || depth > 7) return undefined;
      for (const [k, v] of Object.entries(o)) if (/^(estimated_value|estimatedValue)$/.test(k) && money(v)) return v;
      for (const v of Object.values(o)) { const hit = deep(v, depth + 1); if (hit !== undefined) return hit; }
      return undefined;
    };
    const value = money(deep(p) ?? p.avm_value);
    const slug = String(hit.street ?? hit.address ?? "").trim().replace(/\s+/g, "-").replace(/[^a-zA-Z0-9-]/g, "");
    return { value, url: `https://propwire.com/realestate/${slug}/${hit.id}/property-details`, matched: `${hit.street ?? hit.address ?? ""}, ${hit.city ?? ""}, ${hit.state ?? ""} ${hit.zip ?? ""}`, note: value ? "" : "no Propwire estimate" };
  }

  // ── GreatSchools ──────────────────────────────────────────────────────────
  // The boundary-map API answers only same-origin requests that carry the
  // page's CSRF token (checked live 2026-12-23: 403 "Not authorized" without
  // it). With boundary_level[]=h&extras=boundaries it returns the high school
  // whose attendance zone holds the point.
  const coordsOf = (r) => {
    const m = String(r["Check Notes"] ?? "").match(/coords\s+(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/);
    return m ? { lat: Number(m[1]), lon: Number(m[2]), how: "Zillow" } : null;
  };
  async function geocode(address) {
    const Geocoder = window.google?.maps?.Geocoder;
    if (!Geocoder) return null;
    const { results } = await new Geocoder().geocode({ address });
    const hit = results?.[0];
    if (!hit || !sameHome(address, hit.formatted_address.replace(/,\s*USA$/, ""))) return null;
    return { lat: hit.geometry.location.lat(), lon: hit.geometry.location.lng(), how: `geocoded, ${hit.geometry.location_type}` };
  }
  async function zonedHighSchool(r) {
    const address = fullAddress(r);
    const pt = coordsOf(r) ?? (await geocode(address));
    if (!pt) return { note: "GreatSchools: no coordinates (none from Zillow, geocoder found no match)" };
    const csrf = document.querySelector('meta[name="csrf-token"]')?.content;
    if (!csrf) throw new Blocked("no CSRF token on this page — open https://www.greatschools.org/ohio/ and run again");
    const q = `lat=${pt.lat}&lon=${pt.lon}&version=1&boundary_level%5B%5D=h&extras=boundaries`;
    const body = await getJson(`/gsr/api/schools/?${q}`, {
      headers: { "X-CSRF-Token": csrf, "X-Requested-With": "XMLHttpRequest", Accept: "application/json" },
    });
    const items = (body.items ?? []).filter((s) => /\bh\b/.test(String(s.levelCode ?? "")));
    const school = items.find((s) => s.schoolType === "public") ?? items[0];
    if (!school) return { note: `GreatSchools: no zoned high school at ${pt.lat.toFixed(5)},${pt.lon.toFixed(5)}` };
    const rating = Number(school.rating) > 0 ? `${Number(school.rating)}/10` : "";
    return { rating, note: `HS: ${school.name}${rating ? ` ${rating}` : " (not rated)"} — GreatSchools zoned school (${pt.how})` };
  }
  /** Turns a passing row into a fail when the high school rating just filled is under the minimum. */
  function applyHsRule(r) {
    const hs = Number(String(r["Zillow HS Rating"] ?? "").split("/")[0]);
    if ((r["Check Result"] ?? "pass") === "pass" && hs > 0 && hs < MIN_HS_RATING) {
      r["Check Result"] = "fail";
      r["Check Notes"] = [`high school rating ${hs}`, r["Check Notes"]].filter(Boolean).join("; ");
      return true;
    }
    return false;
  }
  const dropHsMissingNote = (r) => {
    r["Check Notes"] = String(r["Check Notes"] ?? "").split("; ").filter((n) => n && !/^HS rating missing/.test(n)).join("; ");
  };

  // ── Run ───────────────────────────────────────────────────────────────────
  if (SITE === "propwire") {
    token = findToken();
    if (!token) {
      out.error(`${T} No Propwire login token found. Log in at propwire.com, run one search, then paste this script again.`);
      return;
    }
  }
  const rows = readRows(INPUT);
  if (!rows.length) {
    out.error(`${T} No deals in INPUT — paste the TSV the Zillow checker copied (with its header row) between the backticks.`);
    return;
  }
  // On Redfin, rows without a Zillow high school rating are looked up too (for Redfin's rating).
  const todo = rows.filter((r) => (r["Check Result"] ?? "pass") === "pass" && (!r[COLUMN] || (SITE === "redfin" && !r["Zillow HS Rating"])));
  out.log(`%c${T} Filling "${COLUMN}" for ${todo.length} of ${rows.length} deal(s) (only "pass" rows without one)…`, "font-weight:bold");

  const lookup = { redfin, realtor, propwire }[SITE];
  let filled = 0, stoppedEarly = false;
  if (SITE === "greatschools") {
    for (const [i, r] of todo.entries()) {
      const address = fullAddress(r);
      let found;
      try {
        found = await zonedHighSchool(r);
      } catch (err) {
        out.error(`${T} ${address}: ${err.message}`);
        if (err instanceof Blocked) { stoppedEarly = true; break; }
        found = { note: `GreatSchools error: ${err.message}` };
      }
      if (found.rating) { r["Zillow HS Rating"] = found.rating; filled++; dropHsMissingNote(r); }
      r["Check Notes"] = [r["Check Notes"], found.note].filter(Boolean).join("; ");
      const failed = applyHsRule(r);
      out.log(
        `%c${T} ${i + 1}/${todo.length} ${address}: ${found.rating || "no rating"}${failed ? " → fail" : ""} — ${found.note}`,
        found.rating && !failed ? "color:green" : "color:#b60",
      );
      await sleep(800 + Math.random() * 800);
    }
  }
  for (const [i, r] of (SITE === "greatschools" ? [] : todo).entries()) {
    const address = fullAddress(r);
    let found = null;
    try {
      for (const form of addressVariants(address)) {
        found = await lookup(form);
        await pause();
        if (found?.value) break;
      }
    } catch (err) {
      out.error(`${T} ${address}: ${err.message}`);
      if (err instanceof Blocked) { stoppedEarly = true; break; }
      found = { note: `error: ${err.message}` };
    }
    const note = !found ? `${SITE}: not found` : found.value ? "" : `${SITE}: ${found.note}`;
    if (found?.value && !r[COLUMN]) { r[COLUMN] = String(Math.round(found.value)); filled++; }
    // No school rating on Zillow → use Redfin's high school rating (noted in Check Notes)
    if (found?.hsRating && !r["Zillow HS Rating"]) {
      r["Zillow HS Rating"] = found.hsRating;
      dropHsMissingNote(r);
      r["Check Notes"] = [r["Check Notes"], `HS rating ${found.hsRating} from Redfin (none on Zillow)`].filter(Boolean).join("; ");
      applyHsRule(r);
    }
    if (found?.url && !r[LINK_COLUMN]) r[LINK_COLUMN] = found.url;
    if (note) r["Check Notes"] = [r["Check Notes"], note].filter(Boolean).join("; ");
    out.log(
      `%c${T} ${i + 1}/${todo.length} ${address}: ${found?.value ? `$${found.value.toLocaleString()}` : note}`,
      found?.value ? "color:green" : "color:#b60",
    );
  }

  // ── Output ────────────────────────────────────────────────────────────────
  const estimates = (r) => ["Zillow Est", "Redfin Est", "Realtor Est", "Propwire Est"].filter((c) => money(r[c])).length;
  window.__dealsEstimates = rows;
  out.log(
    `%c${T} Done: filled ${filled} of ${todo.length}` + (stoppedEarly ? " — stopped early; run again to continue" : ""),
    "font-weight:bold",
  );
  out.table(rows.map((r) => ({
    Address: r.Address, Result: r["Check Result"] ?? "", Zillow: r["Zillow Est"] ?? "", Redfin: r["Redfin Est"] ?? "",
    Realtor: r["Realtor Est"] ?? "", Propwire: r["Propwire Est"] ?? "", Estimates: estimates(r),
  })));
  const short = rows.filter((r) => (r["Check Result"] ?? "pass") === "pass" && estimates(r) < 1);
  if (short.length) out.warn(`${T} ${short.length} deal(s) have no estimate yet — run this on another site.`);
  const tsvCell = (v) => String(v ?? "").replace(/[\t\r\n]+/g, " ");
  const tsv = [COLUMNS.join("\t"), ...rows.map((r) => COLUMNS.map((c) => tsvCell(r[c])).join("\t"))].join("\n");
  try {
    if (typeof copy === "function") copy(tsv);
    else await navigator.clipboard.writeText(tsv);
    out.log(`%c${T} ✓ All rows copied to the clipboard (TSV).`, "color:green;font-weight:bold");
  } catch {}
  out.log(tsv);
})();
