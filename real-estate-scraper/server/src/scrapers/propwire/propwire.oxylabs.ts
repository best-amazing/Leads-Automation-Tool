// src/scrapers/propwire/propwire.oxylabs.ts
// ─────────────────────────────────────────────────────────────────────────────
// Address → Propwire estimated value, every request through the shared Oxylabs
// client. Needs one signed-in Propwire cookie string, saved by
// `npm run session:propwire` to propwire-session.json (git-ignored).
//
//   1. GET  propwire.com/search with the cookie → the page's data-page props
//      carry a fresh API token (a JWT good for 2 hours)
//   2. POST api.propwire.com/api/auto_complete with that token → property id
//   3. GET  propwire.com/property-details/<id> with the cookie →
//      response[0].equity_details.estimated_value
//
// The token is kept in memory and fetched again shortly before it expires, so
// only the site cookie has to stay valid (it lasts as long as the sign-in).
// ─────────────────────────────────────────────────────────────────────────────
import { logger } from "../../utils/logger";
import * as fs from "fs";
import * as path from "path";
import { oxylabsFetchDetailed, OxylabsFetchOptions } from "../shared/oxylabs";
import { SERVER_ROOT } from "../../utils/server-root";

export const PROPWIRE_SESSION_FILE = path.join(SERVER_ROOT, "propwire-session.json");
const DAY = 24 * 60 * 60 * 1000;

export class PropwireSessionError extends Error {}

export interface PropwireOxylabsEstimate {
  found: boolean;
  propertyId: number | null;
  url: string | null;
  address: string | null;
  estimate: number | null;
  error?: string;
}

function sessionCookie(): string {
  if (!fs.existsSync(PROPWIRE_SESSION_FILE)) {
    throw new PropwireSessionError("no propwire-session.json (run npm run session:propwire)");
  }
  const s = JSON.parse(fs.readFileSync(PROPWIRE_SESSION_FILE, "utf8"));
  const cookie = typeof s.cookie === "string" ? s.cookie.trim() : "";
  if (!cookie) throw new PropwireSessionError("propwire-session.json has no cookie (run npm run session:propwire)");
  return cookie;
}

const xsrfOf = (cookie: string) => {
  const m = cookie.match(/(?:^|;\s*)XSRF-TOKEN=([^;]+)/);
  return m ? decodeURIComponent(m[1]) : undefined;
};

const BASE_OPTS: OxylabsFetchOptions = {
  loggerScope: "propwire",
  render: false,
  minContentLength: 0,
  retryOn403: false,
  maxRetries: 2,
};

/** Headers forced onto the request Oxylabs sends to Propwire. */
// Oxylabs refuses a Cookie header (HTTP 400): cookies go in context.cookies.
function forced(headers: Record<string, string>): Pick<OxylabsFetchOptions, "targetHeaders" | "extraContext"> {
  const { Cookie, ...rest } = headers;
  return { targetHeaders: rest, extraContext: [{ key: "force_headers", value: true }, ...cookieContext(Cookie)] };
}

function cookieContext(cookie: string | undefined) {
  if (!cookie) return [];
  const value = cookie
    .split(";")
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      const i = p.indexOf("=");
      return { key: p.slice(0, i), value: p.slice(i + 1) };
    });
  return [{ key: "cookies", value }];
}

let token: { value: string; exp: number } | null = null;
/** The signed-in account id (sent as x-user-id, as the site does). */
let userId = "";

async function apiToken(): Promise<string> {
  if (token && token.exp - Date.now() > 10 * 60 * 1000) return token.value;
  const cookie = sessionCookie();
  const r = await oxylabsFetchDetailed("https://propwire.com/search", {
    ...BASE_OPTS,
    minContentLength: 5_000,
    ...forced({ Cookie: cookie, Accept: "text/html" }),
  });
  const html = r.content ?? "";
  const raw = html.match(/data-page="([^"]+)"/)?.[1];
  if (!raw) throw new Error(`Propwire page had no data (${r.reason ?? `HTTP ${r.status}`})`);
  const page = JSON.parse(raw.replace(/&quot;/g, '"').replace(/&#039;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&"));
  if (!page?.props?.auth?.user) throw new PropwireSessionError("Propwire session expired (run npm run session:propwire)");
  userId = String(page.props.auth.user.id ?? "");
  const value = String(page.props.token ?? "");
  let exp = Date.now() + 60 * 60 * 1000;
  try {
    exp = JSON.parse(Buffer.from(value.split(".")[1], "base64url").toString()).exp * 1000;
  } catch { /* keep the 1-hour guess */ }
  if (!value) throw new Error("Propwire page had no API token");
  token = { value, exp };
  return value;
}

interface AutoCompleteEntry { id: number; searchType: string; street?: string; address?: string; city?: string; state?: string; zip?: string }

const houseNumber = (s: string | undefined) => (s ?? "").trim().match(/^(\d+)/)?.[1];

/**
 * POST api.propwire.com/api/property_search with the session's API token.
 * Returns the parsed JSON, or null. Cached for `cacheHours` (default 6).
 */
export async function propwirePropertySearch(body: Record<string, unknown>, cacheHours = 6): Promise<any | null> {
  const json = JSON.stringify(body);
  const r = await oxylabsFetchDetailed("https://api.propwire.com/api/property_search", {
    ...BASE_OPTS,
    cacheTtlMs: cacheHours * 60 * 60 * 1000,
    cacheKey: `propwire:property_search:${json}`,
    ...forced({
      Authorization: `Bearer ${await apiToken()}`,
      "Content-Type": "application/json",
      Accept: "application/json, text/plain, */*",
      Origin: "https://propwire.com",
      Referer: "https://propwire.com/",
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-site",
      ...(userId ? { "x-user-id": userId } : {}),
    }),
    extraContext: [
      { key: "force_headers", value: true },
      { key: "http_method", value: "post" },
      { key: "content", value: Buffer.from(json).toString("base64") },
    ],
  });
  if (r.status === 401) { token = null; throw new PropwireSessionError("Propwire API token refused"); }
  if (!r.content) {
    logger.warn(`[propwire] property_search: HTTP ${r.status ?? "?"} (${r.reason ?? "no content"})`);
    return null;
  }
  try {
    return JSON.parse(r.content);
  } catch {
    logger.warn(`[propwire] property_search: not JSON (HTTP ${r.status}): ${r.content.slice(0, 200)}`);
    return null;
  }
}

export async function propwireAutocomplete(address: string): Promise<AutoCompleteEntry | null> {
  const body = JSON.stringify({ search: address, search_types: ["C", "Z", "N", "T", "A"] });
  const r = await oxylabsFetchDetailed("https://api.propwire.com/api/auto_complete", {
    ...BASE_OPTS,
    cacheTtlMs: 30 * DAY,
    cacheKey: `propwire:auto_complete:${address.toLowerCase()}`,
    ...forced({
      Authorization: `Bearer ${await apiToken()}`,
      "Content-Type": "application/json",
      Accept: "application/json",
      Origin: "https://propwire.com",
      Referer: "https://propwire.com/",
    }),
    extraContext: [
      { key: "force_headers", value: true },
      { key: "http_method", value: "post" },
      { key: "content", value: Buffer.from(body).toString("base64") },
    ],
  });
  if (r.status === 401) { token = null; throw new Error("Propwire API token refused"); }
  if (!r.content) return null;
  let entries: AutoCompleteEntry[] = [];
  try {
    const j = JSON.parse(r.content);
    entries = j?.data ?? j?.results ?? (Array.isArray(j) ? j : []);
  } catch {
    return null;
  }
  const num = houseNumber(address);
  const zip = address.match(/\b(\d{5})(?:-\d{4})?\s*$/)?.[1];
  const state = address.match(/\b([A-Z]{2})\s+\d{5}/)?.[1];
  return (
    entries.find(
      (e) =>
        e.searchType === "A" &&
        (!num || houseNumber(e.street ?? e.address) === num) &&
        (!zip || !e.zip || e.zip === zip) &&
        (!state || !e.state || e.state.toUpperCase() === state),
    ) ?? null
  );
}

export async function lookupPropwireViaOxylabs(address: string): Promise<PropwireOxylabsEstimate> {
  const empty: PropwireOxylabsEstimate = { found: false, propertyId: null, url: null, address: null, estimate: null };
  const hit = await propwireAutocomplete(address);
  if (!hit) return { ...empty, error: "address_not_found" };
  const cookie = sessionCookie();
  const xsrf = xsrfOf(cookie);
  const r = await oxylabsFetchDetailed(`https://propwire.com/property-details/${hit.id}`, {
    ...BASE_OPTS,
    cacheTtlMs: 7 * DAY,
    ...forced({
      Cookie: cookie,
      Accept: "application/json",
      "X-Requested-With": "XMLHttpRequest",
      ...(xsrf ? { "X-XSRF-TOKEN": xsrf } : {}),
      Referer: "https://propwire.com/search",
    }),
  });
  const slug = (hit.street ?? hit.address ?? "").trim().replace(/\s+/g, "-").replace(/[^a-zA-Z0-9-]/g, "");
  const url = `https://propwire.com/realestate/${slug}/${hit.id}/property-details`;
  let d: any;
  try {
    d = JSON.parse(r.content ?? "")?.response?.[0];
  } catch {
    /* falls through */
  }
  if (!d) return { ...empty, propertyId: hit.id, url, error: r.status === 401 || r.status === 419 ? "session_expired" : `no_detail (${r.reason ?? `HTTP ${r.status}`})` };
  const a = d.property_details?.address_details ?? {};
  const est = Number(d.equity_details?.estimated_value);
  return {
    found: true,
    propertyId: hit.id,
    url,
    address: a.label ?? ([a.address, a.city, [a.state, a.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ") || null),
    estimate: Number.isFinite(est) && est > 0 ? est : null,
  };
}
