// Oxylabs client for the deal-sourcing scripts (task T0.6).
//
// Two APIs, one key:
//   search(query)    → Search API   POST OXYLABS_SEARCH_URL   (finds property pages)
//   fetchPage(url)   → Web Scraper  via src/scrapers/shared/oxylabs.ts
//
// Auth: the Search API needs OXYLABS_API_KEY (Bearer). Page fetches use the
// shared client, which tries OXYLABS_USERNAME/PASSWORD and the key in turn.
//
// Behaviour:
//   - Concurrency cap (OXYLABS_CONCURRENCY, default 3).
//   - Retries on network errors, 5xx and rate-limit 429s with backoff.
//     A quota 429 is NOT retried: it throws OxylabsQuotaError so a run stops at once.
//   - Per-day disk cache in .oxylabs-cache/YYYY-MM-DD/ so re-runs cost nothing.
//   - Request counts in stats() for the end-of-run summary.

import "dotenv/config";
import * as crypto from "crypto";
import * as fs from "fs";
import * as path from "path";
import { oxylabsFetchDetailed } from "../../src/scrapers/shared/oxylabs";
import { SERVER_ROOT } from "../../src/utils/server-root";

const SEARCH_URL =
  process.env.OXYLABS_SEARCH_URL || "https://webapi.oxylabs.io/v1/search";
const API_KEY = process.env.OXYLABS_API_KEY || "";
const CONCURRENCY = Number(process.env.OXYLABS_CONCURRENCY || 3);
const CACHE_ROOT = path.join(SERVER_ROOT, ".oxylabs-cache");
const PAGE_CACHE_TTL_MS = 24 * 60 * 60 * 1_000;
/**
 * Cache for search and list pages. Short, because deals:run runs back-to-back
 * like Tool 1/Tool 2 and has to see new listings; detail pages keep the day's cache.
 */
export const LIST_CACHE_TTL_MS = Number(process.env.DEALS_LIST_CACHE_MINUTES ?? 60) * 60 * 1_000;

export class OxylabsQuotaError extends Error {
  constructor(detail: string) {
    super(`Oxylabs quota reached: ${detail}`);
    this.name = "OxylabsQuotaError";
  }
}
export class OxylabsAuthError extends Error {
  constructor(detail: string) {
    super(`Oxylabs rejected the credentials: ${detail}`);
    this.name = "OxylabsAuthError";
  }
}

export interface SearchResult {
  url: string;
  title?: string;
  snippet?: string;
  [k: string]: unknown;
}

export interface PageResult {
  url: string;
  /** Status the target site returned to Oxylabs (200, 403, 404 …). */
  statusCode: number;
  html: string;
  fromCache: boolean;
}

export interface FetchOptions {
  /** Render JavaScript in a headless browser (costs more). Default true. */
  render?: boolean;
  /** Reuse the same exit IP across requests. */
  sessionId?: string;
  /** Skip the disk cache. */
  noCache?: boolean;
  /** Cache lifetime (default 24 h; list pages use LIST_CACHE_TTL_MS). */
  cacheTtlMs?: number;
  timeoutMs?: number;
  /** Try a plain request first and spend an Oxylabs request only when the site refuses it. */
  directFirst?: boolean;
  /** Extra headers for the plain request (directFirst). */
  directHeaders?: Record<string, string>;
}

const counts = { search: 0, fetch: 0, cacheHits: 0, retries: 0, failures: 0 };
export function stats() {
  return { ...counts };
}

// ── concurrency gate ────────────────────────────────────────────────────────
let active = 0;
const waiting: Array<() => void> = [];
async function withSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= CONCURRENCY) await new Promise<void>((r) => waiting.push(r));
  active++;
  try {
    return await fn();
  } finally {
    active--;
    waiting.shift()?.();
  }
}

// ── cache ───────────────────────────────────────────────────────────────────
function cacheFile(kind: string, key: string): string {
  const day = new Date().toISOString().slice(0, 10);
  const hash = crypto.createHash("sha1").update(key).digest("hex");
  return path.join(CACHE_ROOT, day, `${kind}-${hash}.json`);
}
function readCache<T>(file: string): T | null {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as T;
  } catch {
    return null;
  }
}
function writeCache(file: string, value: unknown) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value));
}

// ── HTTP with retries (Search API only; pages go through the shared client) ──
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function post(
  url: string,
  body: unknown,
  auth: string,
  timeoutMs: number,
  maxAttempts = 3,
): Promise<any> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (attempt > 1) {
      counts.retries++;
      await sleep(Math.min(5_000 * 2 ** (attempt - 2), 30_000));
    }
    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: auth },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      lastErr = err;
      continue; // network error / timeout → retry
    }
    const text = await res.text();
    if (res.ok) return JSON.parse(text);

    if (res.status === 401 || res.status === 403)
      throw new OxylabsAuthError(`HTTP ${res.status} ${text.slice(0, 200)}`);
    if (res.status === 429 && /quota/i.test(text)) {
      throw new OxylabsQuotaError(text.slice(0, 200));
    }
    if (res.status === 429 || res.status >= 500) {
      lastErr = new Error(`HTTP ${res.status} ${text.slice(0, 200)}`);
      continue;
    }
    throw new Error(`Oxylabs HTTP ${res.status}: ${text.slice(0, 300)}`);
  }
  counts.failures++;
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

// ── public API ──────────────────────────────────────────────────────────────

/** Search the web. Returns result URLs with titles and snippets. */
export async function search(
  query: string,
  maxResults = 10,
  opts: { noCache?: boolean } = {},
): Promise<SearchResult[]> {
  if (!API_KEY)
    throw new OxylabsAuthError("the Search API needs OXYLABS_API_KEY in .env");
  const file = cacheFile("search", `${query}|${maxResults}`);
  if (!opts.noCache) {
    const hit = readCache<SearchResult[]>(file);
    if (hit) {
      counts.cacheHits++;
      return hit;
    }
  }
  const data = await withSlot(() => {
    counts.search++;
    return post(
      SEARCH_URL,
      { query, max_results: maxResults },
      `Bearer ${API_KEY}`,
      60_000,
    );
  });
  const results = normaliseSearch(data);
  writeCache(file, results);
  return results;
}

/** The Search API's response shape isn't documented here yet, so accept the common ones. */
function normaliseSearch(data: any): SearchResult[] {
  const list: any[] =
    data?.results ??
    data?.data ??
    data?.organic ??
    data?.results?.[0]?.content?.results?.organic ??
    (Array.isArray(data) ? data : []);
  return (Array.isArray(list) ? list : [])
    .map((r) => ({
      ...r,
      url: r.url ?? r.link ?? r.href ?? "",
      title: r.title ?? r.name,
      snippet: r.snippet ?? r.description ?? r.desc,
    }))
    .filter((r) => r.url);
}

/**
 * Fetch a page through the Web Scraper API, using the shared client in
 * src/scrapers/shared/oxylabs.ts (credential fallback, daily budget, usage log).
 * Pages the target refused come back with their status and empty html.
 */
export async function fetchPage(
  url: string,
  opts: FetchOptions = {},
): Promise<PageResult> {
  const render = opts.render ?? true;
  const result = await withSlot(() => {
    counts.fetch++;
    return oxylabsFetchDetailed(url, {
      loggerScope: "deals",
      render,
      sessionId: opts.sessionId,
      requestTimeoutMs: opts.timeoutMs ?? 180_000,
      // Callers read statusCode themselves; only 2,000+ char pages are real
      minContentLength: 0,
      blockedStatuses: [],
      maxRetries: 3,
      directFirst: opts.directFirst,
      directHeaders: opts.directHeaders,
      cacheTtlMs: opts.noCache ? undefined : (opts.cacheTtlMs ?? PAGE_CACHE_TTL_MS),
    });
  });
  if (result.via === "cache") counts.cacheHits++;
  if (result.reason === "quota" || result.reason === "budget") {
    counts.failures++;
    throw new OxylabsQuotaError(result.reason === "budget" ? "OXYLABS_DAILY_BUDGET reached" : "every Oxylabs account is out of quota");
  }
  if (result.reason === "auth" || result.reason === "no-credentials") {
    counts.failures++;
    throw new OxylabsAuthError(
      result.reason === "auth" ? "every Oxylabs account was rejected" : "no OXYLABS_API_KEY or OXYLABS_USERNAME/OXYLABS_PASSWORD in .env",
    );
  }
  if (result.content === null) {
    counts.failures++;
    if (result.reason === "network" || result.reason === "http-error" || result.reason === "rate-limited" || result.reason === "cooldown") {
      throw new Error(`Oxylabs fetch failed (${result.reason}) for ${url}`);
    }
  }
  return {
    url,
    statusCode:
      result.content === null
        ? result.status && result.status !== 200 ? result.status : 403
        : result.status ?? 200,
    html: result.content ?? "",
    fromCache: result.via === "cache",
  };
}
