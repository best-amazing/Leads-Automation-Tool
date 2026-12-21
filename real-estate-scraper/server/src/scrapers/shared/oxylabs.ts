// src/scrapers/shared/oxylabs.ts
// ─────────────────────────────────────────────────────────────────────────────
// The one Oxylabs client (Web Scraper API, realtime endpoint) for every scraper
// and deals script. See docs/oxylabs-pipeline-implementation-plan.md (O0).
//
//   oxylabsFetch(url, options)          → page content, or null
//   oxylabsFetchDetailed(url, options)  → { content, via, status, reason }
//   getOxylabsUsage() / logOxylabsUsage()
//
// Accounts: OXYLABS_USERNAME/OXYLABS_PASSWORD (Basic) and OXYLABS_API_KEY
// (Bearer) can sit on different plans. The first one configured in
// OXYLABS_AUTH_ORDER (default "basic,key") is used; when its quota runs out the
// client switches to the other for the rest of the process. When every account
// is out, calls return null at once instead of hammering the API.
//
// Options worth knowing:
//   render            true = JavaScript rendering (default, slower and dearer);
//                     false for JSON endpoints and plain HTML
//   minContentLength  shorter content is treated as a block page (default 5000;
//                     use 0 for small JSON responses)
//   directFirst       try a plain fetch first; use Oxylabs only when it is
//                     blocked (403/429/bot page) or fails
//   cacheTtlMs        reuse a page fetched within this many ms (disk cache)
//
// Daily budget: Oxylabs results are counted per source in the daily-stats
// table (metric "oxylabs_requests", stats day in America/New_York), so every
// process and restart shares one count. Only answers Oxylabs returned (HTTP
// 200) count; refused requests (quota, auth, rate limit) aren't billed and
// don't. Each scope falls in a group with its own allowance, and there is a
// total; once either is reached, calls return null with reason "budget".
// Direct fetches and cache hits don't count.
//   OXYLABS_DAILY_BUDGET     total per day (default 1200; 0 = no limit)
//   OXYLABS_BUDGET_ZILLOW    zillow* scopes (default 550)
//   OXYLABS_BUDGET_DEALS     deals* scopes (default 350)
//   OXYLABS_BUDGET_REDFIN    redfin* scopes (default 200)
//   OXYLABS_BUDGET_OTHER     everything else (default 100)
// The defaults fit the Micro plan (~36k–42k results a month).
//
// An account that answers "out of quota" is skipped for
// OXYLABS_QUOTA_RECHECK_HOURS (default 6) in every process (remembered in
// BackfillCursor as "oxylabs-quota:<account>"), then tried once again, so a
// top-up or the monthly reset is picked up without a redeploy.
// ─────────────────────────────────────────────────────────────────────────────
import * as https from "https";
import * as http from "http";
import * as zlib from "zlib";
import * as fs from "fs";
import * as path from "path";
import * as crypto from "crypto";
import * as dns from "dns";

import { logger } from "../../utils/logger";
import { countStat, flushStats, statsDay } from "../../utils/daily-stats";
import { prisma } from "../../db/client";
import { SERVER_ROOT } from "../../utils/server-root";
import { sleep } from "../../utils/browser";

const OXYLABS_ENDPOINT = "realtime.oxylabs.io";
const OXYLABS_PATH = "/v1/queries";

const DEFAULT_REQUEST_TIMEOUT_MS = 120_000;
const DEFAULT_MAX_RETRIES = 3;
const DEFAULT_MIN_CONTENT_LENGTH = 5_000;
const NETWORK_RETRIES = 3;
// Read each time so tests can shorten it
const networkRetryDelayMs = () => Number(process.env.OXYLABS_NETWORK_RETRY_MS ?? 5_000);
const DIRECT_TIMEOUT_MS = 30_000;
const DIRECT_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

/** Cache and daily-usage folder; OXYLABS_CACHE_DIR overrides it (tests). */
const cacheDir = () => process.env.OXYLABS_CACHE_DIR || path.join(SERVER_ROOT, ".oxylabs-cache");

// ── types ───────────────────────────────────────────────────────────────────

export interface OxylabsFetchOptions {
  /** Log prefix and usage bucket, e.g. "zillow", "redfin", "deals:offermarket". */
  loggerScope?: string;
  sessionId?: string;
  maxRetries?: number;
  requestTimeoutMs?: number;
  /** JavaScript rendering (default true). */
  render?: boolean;
  /** Content shorter than this counts as a block page (default 5000). */
  minContentLength?: number;
  /** Oxylabs user_agent_type (default "desktop"). */
  userAgentType?: string;
  geoLocation?: string;
  /** Ask Oxylabs to follow redirects (render mode only). */
  followRedirects?: boolean;
  /** Inner (target-site) statuses treated as a block; default 403 and 429. */
  blockedStatuses?: number[];
  /** Back off and retry when the site answers 403 (default true). Set false where a 403 is final. */
  retryOn403?: boolean;
  /** Headers Oxylabs should send to the target site (payload.headers). */
  targetHeaders?: Record<string, string>;
  /** Extra Oxylabs context entries, e.g. cookies. */
  extraContext?: Array<{ key: string; value: unknown }>;
  /** Extra top-level payload fields, e.g. wait_for_selector. */
  extraPayload?: Record<string, unknown>;
  /** Cache under this key instead of the URL (needed for POSTs, where the body differs per call). */
  cacheKey?: string;
  /** Try a plain fetch first and fall back to Oxylabs. */
  directFirst?: boolean;
  /** Extra headers for the direct fetch. */
  directHeaders?: Record<string, string>;
  /** Reuse a cached copy younger than this. */
  cacheTtlMs?: number;
  /** One immediate retry on a new session after an empty or bot-check page (default true). */
  freshRetry?: boolean;
}

export type OxylabsVia = "oxylabs" | "direct" | "cache";

export type OxylabsFailure =
  | "no-credentials"
  | "auth"
  | "quota"
  | "budget"
  | "cooldown"
  | "rate-limited"
  | "blocked"
  | "short-content"
  | "http-error"
  | "network";

export interface OxylabsFetchResult {
  content: string | null;
  via?: OxylabsVia;
  /** Target site's status as Oxylabs (or the direct fetch) reported it. */
  status?: number;
  reason?: OxylabsFailure;
}

interface Credential {
  name: "basic" | "key";
  header: string;
}

/** One request to the realtime endpoint. Swappable in tests. */
export type OxylabsTransport = (
  payload: Record<string, unknown>,
  authHeader: string,
  timeoutMs: number,
) => Promise<{ status: number; body: string }>;

/** One plain GET. Swappable in tests. */
export type DirectTransport = (
  url: string,
  headers: Record<string, string>,
  timeoutMs: number,
) => Promise<{ status: number; body: string }>;

// ── credentials ─────────────────────────────────────────────────────────────

function configuredCredentials(): Credential[] {
  const user = process.env.OXYLABS_USERNAME ?? "";
  const pass = process.env.OXYLABS_PASSWORD ?? "";
  const key = process.env.OXYLABS_API_KEY ?? "";
  const all: Record<Credential["name"], Credential | null> = {
    basic:
      user && pass
        ? { name: "basic", header: `Basic ${Buffer.from(`${user}:${pass}`).toString("base64")}` }
        : null,
    key: key ? { name: "key", header: `Bearer ${key}` } : null,
  };
  const order = (process.env.OXYLABS_AUTH_ORDER ?? "basic,key")
    .split(",")
    .map((s) => s.trim())
    .filter((s): s is Credential["name"] => s === "basic" || s === "key");
  const out: Credential[] = [];
  for (const name of [...order, "basic", "key"] as Credential["name"][]) {
    const c = all[name];
    if (c && !out.some((o) => o.name === name)) out.push(c);
  }
  return out;
}

/** Accounts out of quota, with the time to try them again. */
const exhaustedCredentials = new Map<Credential["name"], number>();

const quotaRecheckMs = () => (Number(process.env.OXYLABS_QUOTA_RECHECK_HOURS) || 6) * 3_600_000;

function activeCredential(): Credential | null {
  const now = Date.now();
  return configuredCredentials().find((c) => (exhaustedCredentials.get(c.name) ?? 0) <= now) ?? null;
}

/** The database is used for shared state unless stats are off (tests). */
const sharedStateOn = () => process.env.DAILY_STATS !== "off" && !!process.env.DATABASE_URL;

function markExhausted(name: Credential["name"]) {
  exhaustedCredentials.set(name, Date.now() + quotaRecheckMs());
  if (!sharedStateOn()) return;
  prisma.backfillCursor
    .upsert({
      where: { source: `oxylabs-quota:${name}` },
      create: { source: `oxylabs-quota:${name}`, seenIds: [], processedCount: 0, lastRunAt: new Date() },
      update: { lastRunAt: new Date() },
    })
    .catch((err) => logger.debug(`[oxylabs] couldn't save quota state: ${err.message}`));
}

// ── usage counters and daily budget ─────────────────────────────────────────

export interface OxylabsScopeUsage {
  requests: number;
  ok: number;
  failed: number;
  rateLimited: number;
  direct: number;
  cacheHits: number;
}

const usage = new Map<string, OxylabsScopeUsage>();

function bump(scope: string, field: keyof OxylabsScopeUsage) {
  const u = usage.get(scope) ?? { requests: 0, ok: 0, failed: 0, rateLimited: 0, direct: 0, cacheHits: 0 };
  u[field]++;
  usage.set(scope, u);
}

export function getOxylabsUsage(): Record<string, OxylabsScopeUsage> {
  return Object.fromEntries([...usage.entries()].map(([k, v]) => [k, { ...v }]));
}

/** One line per scope, for run summaries. */
export function logOxylabsUsage(prefix = "[oxylabs]") {
  for (const [scope, u] of usage) {
    logger.info(
      `${prefix} ${scope}: ${u.requests} Oxylabs request(s) (${u.ok} ok, ${u.failed} failed, ${u.rateLimited} rate-limited), ${u.direct} direct, ${u.cacheHits} from cache`,
    );
  }
  const used = [...groupUsed.values()].reduce((x, y) => x + y, 0);
  const total = budgetLimit("total");
  logger.info(`${prefix} today: ${used} Oxylabs result(s)${total ? ` of ${total}` : ""}`);
}

// ── daily budget ────────────────────────────────────────────────────────────

type BudgetGroup = "zillow" | "deals" | "redfin" | "other";

const BUDGET_DEFAULTS: Record<BudgetGroup | "total", number> = { total: 1200, zillow: 550, deals: 350, redfin: 200, other: 100 };

export function budgetGroup(scope: string): BudgetGroup {
  if (scope.startsWith("deals")) return "deals";
  if (scope.startsWith("zillow")) return "zillow";
  if (scope.startsWith("redfin")) return "redfin";
  return "other";
}

/** Today's allowance for a group (or the total); 0 = no limit. */
function budgetLimit(group: BudgetGroup | "total"): number {
  const name = group === "total" ? "OXYLABS_DAILY_BUDGET" : `OXYLABS_BUDGET_${group.toUpperCase()}`;
  const raw = process.env[name];
  const n = raw == null || raw === "" ? BUDGET_DEFAULTS[group] : Number(raw);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

// Today's results per group: read from the database every few minutes (other
// processes count too), plus what this process has used since.
const groupUsed = new Map<BudgetGroup, number>();
let budgetDay = "";
let budgetSyncedAt = 0;
const warnedBudget = new Set<string>();
const BUDGET_SYNC_MS = 5 * 60_000;

async function syncSharedState(): Promise<void> {
  const day = statsDay();
  if (day !== budgetDay) {
    groupUsed.clear();
    warnedBudget.clear();
    budgetDay = day;
    budgetSyncedAt = 0;
  }
  if (!sharedStateOn() || Date.now() - budgetSyncedAt < BUDGET_SYNC_MS) return;
  budgetSyncedAt = Date.now();
  try {
    await flushStats();
    const rows = await prisma.pipelineDailyCount.findMany({
      where: { day, metric: "oxylabs_requests" },
      select: { source: true, count: true },
    });
    groupUsed.clear();
    for (const r of rows) groupUsed.set(budgetGroup(r.source), (groupUsed.get(budgetGroup(r.source)) ?? 0) + r.count);

    const quota = await prisma.backfillCursor.findMany({
      where: { source: { startsWith: "oxylabs-quota:" } },
      select: { source: true, lastRunAt: true },
    });
    for (const q of quota) {
      const name = q.source.slice("oxylabs-quota:".length) as Credential["name"];
      const until = (q.lastRunAt?.getTime() ?? 0) + quotaRecheckMs();
      if (until > Date.now() && until > (exhaustedCredentials.get(name) ?? 0)) exhaustedCredentials.set(name, until);
    }
  } catch (err: any) {
    logger.debug(`[oxylabs] couldn't read shared usage: ${err.message}`);
  }
}

/** Why a request for this scope may not go out today, or null when it may. */
function overBudget(scope: string): string | null {
  const group = budgetGroup(scope);
  const groupLimit = budgetLimit(group);
  if (groupLimit && (groupUsed.get(group) ?? 0) >= groupLimit) return `${group} allowance of ${groupLimit}`;
  const total = budgetLimit("total");
  const used = [...groupUsed.values()].reduce((x, y) => x + y, 0);
  if (total && used >= total) return `daily budget of ${total}`;
  return null;
}

function countResult(scope: string) {
  const group = budgetGroup(scope);
  groupUsed.set(group, (groupUsed.get(group) ?? 0) + 1);
  countStat(scope, "oxylabs_requests");
}

/** Oxylabs results counted for a stats day (YYYY-MM-DD, America/New_York). */
export async function oxylabsRequestsOn(day: string): Promise<number> {
  const rows = await prisma.pipelineDailyCount.findMany({ where: { day, metric: "oxylabs_requests" }, select: { count: true } });
  return rows.reduce((n, r) => n + r.count, 0);
}

// ── page cache ──────────────────────────────────────────────────────────────

function cachePath(url: string, opts: OxylabsFetchOptions): string {
  const key = crypto
    .createHash("sha1")
    .update(`${opts.cacheKey ?? url}|render=${opts.render !== false}`)
    .digest("hex");
  return path.join(cacheDir(), "pages", `${key}.json`);
}

function readCache(url: string, opts: OxylabsFetchOptions): string | null {
  if (!opts.cacheTtlMs) return null;
  try {
    const hit = JSON.parse(fs.readFileSync(cachePath(url, opts), "utf8"));
    if (Date.now() - hit.fetchedAt <= opts.cacheTtlMs && typeof hit.content === "string") return hit.content;
  } catch {}
  return null;
}

function writeCache(url: string, opts: OxylabsFetchOptions, content: string) {
  if (!opts.cacheTtlMs) return;
  try {
    const file = cachePath(url, opts);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ url, fetchedAt: Date.now(), content }));
  } catch (err: any) {
    logger.debug(`[oxylabs] couldn't write cache: ${err.message}`);
  }
}

// ── DNS ─────────────────────────────────────────────────────────────────────
// Some networks' DNS drops Oxylabs' host now and then (it is a CNAME to
// another domain). When the system lookup fails, ask public resolvers.

const publicResolver = new dns.Resolver({ timeout: 5_000, tries: 2 });
publicResolver.setServers(["1.1.1.1", "8.8.8.8", "9.9.9.9"]);

function lookupWithFallback(hostname: string, options: dns.LookupOptions, callback: (...args: any[]) => void) {
  dns.lookup(hostname, options, (err, address, family) => {
    if (!err) return callback(null, address, family);
    publicResolver.resolve4(hostname, (err2, addresses) => {
      if (err2 || !addresses?.length) return callback(err);
      logger.debug(`[oxylabs] system DNS failed for ${hostname} (${err.code}); using ${addresses[0]} from public DNS`);
      if ((options as any)?.all) return callback(null, addresses.map((a) => ({ address: a, family: 4 })));
      callback(null, addresses[0], 4);
    });
  });
}

// ── block detection ─────────────────────────────────────────────────────────

const BLOCK_SIGNALS = [
  /<title[^>]*>\s*(?:access denied|access to this page has been denied|attention required|just a moment|security check|human verification)/i,
  /id=["']_?px-?captcha["']/i,
  /challenges\.cloudflare\.com/i,
  /cf-browser-verification/i,
  /Verifying you are human/i,
  /Enable JavaScript and cookies to continue/i,
];

export function looksBlocked(content: string): boolean {
  // Only the head of the page matters; JSON bodies never match
  const head = content.slice(0, 20_000);
  return BLOCK_SIGNALS.some((re) => re.test(head));
}

// ── cooldown after rate limits (per scope) ─────────────────────────────────

const oxylabsScopeCooldownUntil = new Map<string, number>();

export function markOxylabsRateLimited(
  loggerScope: string,
  attempt: number,
  _targetUrl?: string,
): number {
  const baseDelayMs = Math.min(30_000 * Math.pow(2, attempt - 1), 300_000);
  const delayMs = Math.max(baseDelayMs, 60_000);
  oxylabsScopeCooldownUntil.set(loggerScope, Date.now() + delayMs);
  return delayMs;
}

export function getOxylabsCooldownRemainingMs(loggerScope: string): number {
  const until = oxylabsScopeCooldownUntil.get(loggerScope) ?? 0;
  return Math.max(0, until - Date.now());
}

function retryDelayMs(attempt: number): number {
  return Math.min(8_000 * Math.pow(2, attempt - 1) + Math.random() * 4_000, 45_000);
}

// ── transports ──────────────────────────────────────────────────────────────

function decode(res: http.IncomingMessage): NodeJS.ReadableStream {
  const enc = (res.headers["content-encoding"] ?? "").toLowerCase();
  if (enc === "gzip" || enc === "x-gzip") return res.pipe(zlib.createGunzip());
  if (enc === "deflate") return res.pipe(zlib.createInflate());
  if (enc === "br") return res.pipe(zlib.createBrotliDecompress());
  return res;
}

const httpsTransport: OxylabsTransport = (payload, authHeader, timeoutMs) =>
  new Promise((resolve, reject) => {
    const bodyStr = JSON.stringify(payload);
    let settled = false;
    const done = (err: Error | null, value?: { status: number; body: string }) => {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      err ? reject(err) : resolve(value!);
    };
    // Hard stop even if the socket keeps trickling data
    const deadline = setTimeout(() => {
      try { req.destroy(); } catch {}
      done(new Error(`deadline exceeded (${(timeoutMs + 30_000) / 1000}s)`));
    }, timeoutMs + 30_000);

    let gotResponse = false;
    const req = https.request(
      {
        hostname: OXYLABS_ENDPOINT,
        path: OXYLABS_PATH,
        method: "POST",
        family: 4,
        lookup: lookupWithFallback,
        headers: {
          "Content-Type": "application/json",
          Authorization: authHeader,
          "Content-Length": Buffer.byteLength(bodyStr).toString(),
          "Accept-Encoding": "gzip, deflate, br",
        },
      },
      (res) => {
        gotResponse = true;
        const chunks: Buffer[] = [];
        const stream = decode(res);
        stream.on("data", (c: Buffer) => chunks.push(c));
        stream.on("end", () => done(null, { status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString("utf-8") }));
        stream.on("error", (err: Error) => done(err));
      },
    );
    req.setTimeout(timeoutMs, () => {
      try { req.destroy(); } catch {}
      done(new Error(`timed out after ${timeoutMs / 1000}s`));
    });
    req.on("error", (err) => done(err));
    // A decompressing stream can still be finishing when the socket closes
    req.on("close", () => {
      if (!gotResponse) done(new Error("connection closed before a response"));
    });
    req.write(bodyStr);
    req.end();
  });

const fetchTransport: DirectTransport = async (url, headers, timeoutMs) => {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(timeoutMs), redirect: "follow" });
  return { status: res.status, body: await res.text() };
};

let transport: OxylabsTransport = httpsTransport;
let directTransport: DirectTransport = fetchTransport;

/** Tests only: swap the network layer. Pass nothing to restore it. */
export function __setOxylabsTransportsForTests(t?: { oxylabs?: OxylabsTransport; direct?: DirectTransport }) {
  transport = t?.oxylabs ?? httpsTransport;
  directTransport = t?.direct ?? fetchTransport;
}

/** Tests only: forget switched-off accounts, counters and cooldowns. */
export function __resetOxylabsStateForTests() {
  exhaustedCredentials.clear();
  usage.clear();
  groupUsed.clear();
  warnedBudget.clear();
  oxylabsScopeCooldownUntil.clear();
}

// ── one Oxylabs attempt ─────────────────────────────────────────────────────

type Attempt =
  | { kind: "ok"; content: string; status: number }
  | { kind: "retry"; reason: "rate-limited"; status?: number }
  | { kind: "fail"; reason: OxylabsFailure; status?: number; freshSessionMayHelp?: boolean };

async function attemptOxylabs(
  url: string,
  scope: string,
  opts: Required<Pick<OxylabsFetchOptions, "requestTimeoutMs" | "minContentLength" | "blockedStatuses">> &
    OxylabsFetchOptions,
  sessionId: string | undefined,
): Promise<Attempt> {
  const tag = `[${scope}]`;
  const render = opts.render !== false;
  const payload: Record<string, unknown> = {
    source: "universal",
    url,
    geo_location: opts.geoLocation ?? "United States",
    user_agent_type: opts.userAgentType ?? "desktop",
    ...(render ? { render: "html" } : {}),
    ...(sessionId ? { session_id: sessionId } : {}),
    ...(opts.extraPayload ?? {}),
  };
  // Oxylabs only sends custom headers given as a "headers" context entry with
  // "force_headers"; a top-level `headers` field is silently ignored
  // (checked against httpbin.org/headers 2026-12-17).
  const extra = opts.extraContext ?? [];
  const hasKey = (k: string) => extra.some((c) => c.key === k);
  const context = [
    ...(render && opts.followRedirects ? [{ key: "follow_redirects", value: true }] : []),
    ...(opts.targetHeaders && !hasKey("headers") ? [{ key: "headers", value: opts.targetHeaders }] : []),
    ...(opts.targetHeaders && !hasKey("force_headers") ? [{ key: "force_headers", value: true }] : []),
    ...extra,
    // Oxylabs silently drops context cookies unless force_cookies is set.
    ...(hasKey("cookies") && !hasKey("force_cookies") ? [{ key: "force_cookies", value: true }] : []),
  ];
  if (context.length) payload.context = context;

  await syncSharedState();
  // Loop only to switch accounts when one runs out of quota
  for (;;) {
    const cred = activeCredential();
    if (!cred) {
      return {
        kind: "fail",
        reason: configuredCredentials().length ? "quota" : "no-credentials",
      };
    }
    const over = overBudget(scope);
    if (over) {
      // Once per group a day; later skips go to debug so the log stays readable
      const key = `${budgetGroup(scope)}|${over}`;
      const log = warnedBudget.has(key) ? logger.debug.bind(logger) : logger.warn.bind(logger);
      warnedBudget.add(key);
      log(`${tag} Oxylabs ${over} reached for today — skipping ${url.slice(0, 80)}`);
      return { kind: "fail", reason: "budget" };
    }

    bump(scope, "requests");
    let resp: { status: number; body: string } | undefined;
    // A dropped connection or a DNS hiccup is worth two quick retries; it isn't a rate limit
    for (let netTry = 0; !resp; netTry++) {
      try {
        resp = await transport(payload, cred.header, opts.requestTimeoutMs);
      } catch (err: any) {
        logger.warn(`${tag} Oxylabs request failed: ${err.message}`);
        if (netTry >= NETWORK_RETRIES) {
          bump(scope, "failed");
          return { kind: "fail", reason: "network" };
        }
        await sleep(networkRetryDelayMs() * (netTry + 1));
      }
    }

    if (resp.status === 429 && /quota/i.test(resp.body)) {
      markExhausted(cred.name);
      const next = activeCredential();
      logger.warn(
        `${tag} Oxylabs ${cred.name === "key" ? "API key" : "username/password"} plan is out of quota` +
          (next ? ` — switching to ${next.name === "key" ? "the API key" : "username/password"}` : " — no other Oxylabs account left"),
      );
      if (next) continue;
      bump(scope, "failed");
      return { kind: "fail", reason: "quota" };
    }
    if (resp.status === 401 || resp.status === 403) {
      logger.error(`${tag} Oxylabs ${resp.status} — ${cred.name === "key" ? "OXYLABS_API_KEY" : "OXYLABS_USERNAME/OXYLABS_PASSWORD"} rejected`);
      exhaustedCredentials.set(cred.name, Number.MAX_SAFE_INTEGER); // wrong credentials stay off
      if (activeCredential()) continue;
      bump(scope, "failed");
      return { kind: "fail", reason: "auth" };
    }
    if (resp.status === 429) {
      logger.warn(`${tag} Oxylabs 429 — rate limited`);
      bump(scope, "rateLimited");
      return { kind: "retry", reason: "rate-limited" };
    }
    if (resp.status !== 200) {
      logger.warn(`${tag} Oxylabs HTTP ${resp.status}`);
      logger.debug(`${tag} Body snippet: ${resp.body.slice(0, 300)}`);
      bump(scope, "failed");
      return { kind: "fail", reason: "http-error", status: resp.status };
    }
    // Oxylabs returned a result: this is what the plan is billed for
    countResult(scope);

    let envelope: any;
    try {
      envelope = JSON.parse(resp.body);
    } catch {
      logger.warn(`${tag} Could not parse the Oxylabs response`);
      bump(scope, "failed");
      return { kind: "fail", reason: "http-error" };
    }
    const result = envelope?.results?.[0];
    const content: string = result?.content ?? "";
    const inner: number = result?.status_code ?? 0;

    if (inner === 429) {
      logger.warn(`${tag} ${url.slice(0, 80)} answered 429 via Oxylabs`);
      bump(scope, "rateLimited");
      return { kind: "retry", reason: "rate-limited", status: inner };
    }
    if (opts.blockedStatuses.includes(inner)) {
      logger.warn(`${tag} ${url.slice(0, 80)} answered ${inner} via Oxylabs`);
      bump(scope, "failed");
      // 403 behaves like a soft rate limit on most sites: back off and retry
      return inner === 403 && opts.retryOn403 !== false ? { kind: "retry", reason: "rate-limited", status: inner } : { kind: "fail", reason: "blocked", status: inner };
    }
    if (content.length < opts.minContentLength) {
      logger.warn(`${tag} Short content (${content.length} chars) — possible block`);
      bump(scope, "failed");
      return { kind: "fail", reason: "short-content", status: inner, freshSessionMayHelp: true };
    }
    if (looksBlocked(content)) {
      logger.warn(`${tag} Bot-check page via Oxylabs for ${url.slice(0, 80)}`);
      bump(scope, "failed");
      return { kind: "fail", reason: "blocked", status: inner, freshSessionMayHelp: true };
    }
    bump(scope, "ok");
    return { kind: "ok", content, status: inner };
  }
}

// ── direct fetch ────────────────────────────────────────────────────────────

async function attemptDirect(url: string, scope: string, opts: OxylabsFetchOptions, minLength: number): Promise<string | null> {
  try {
    const { status, body } = await directTransport(
      url,
      { "user-agent": DIRECT_USER_AGENT, accept: "*/*", ...(opts.directHeaders ?? {}) },
      DIRECT_TIMEOUT_MS,
    );
    if (status === 200 && body.length >= minLength && !looksBlocked(body)) {
      bump(scope, "direct");
      return body;
    }
    logger.debug(`[${scope}] direct fetch gave ${status} (${body.length} chars) — using Oxylabs`);
  } catch (err: any) {
    logger.debug(`[${scope}] direct fetch failed (${err.message}) — using Oxylabs`);
  }
  return null;
}

// ── public API ──────────────────────────────────────────────────────────────

export async function oxylabsFetchDetailed(
  targetUrl: string,
  options: OxylabsFetchOptions = {},
): Promise<OxylabsFetchResult> {
  const scope = options.loggerScope ?? "zillow";
  const opts = {
    ...options,
    requestTimeoutMs: options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS,
    minContentLength: options.minContentLength ?? DEFAULT_MIN_CONTENT_LENGTH,
    blockedStatuses: options.blockedStatuses ?? [403, 429],
  };
  const maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;

  const cached = readCache(targetUrl, opts);
  if (cached !== null) {
    bump(scope, "cacheHits");
    return { content: cached, via: "cache" };
  }

  if (opts.directFirst) {
    const direct = await attemptDirect(targetUrl, scope, opts, opts.minContentLength);
    if (direct !== null) {
      writeCache(targetUrl, opts, direct);
      return { content: direct, via: "direct", status: 200 };
    }
  }

  const cooldown = getOxylabsCooldownRemainingMs(scope);
  if (cooldown > 0) {
    logger.warn(`[${scope}] Oxylabs cooldown active for ${Math.ceil(cooldown / 1000)}s — skipping ${targetUrl.slice(0, 80)}`);
    return { content: null, reason: "cooldown" };
  }

  let sessionId = options.sessionId;
  let last: Attempt = { kind: "fail", reason: "network" };
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    last = await attemptOxylabs(targetUrl, scope, opts, sessionId);
    // An empty or bot-check page is often one bad exit IP: try once more right
    // away on a new session (seen on Zillow home pages, 2026-12-18). A status
    // block (403/613) is not retried here, so a site that always blocks
    // doesn't cost double.
    if (last.kind === "fail" && last.freshSessionMayHelp && options.freshRetry !== false) {
      const fresh = `${scope}_${Date.now()}_${Math.floor(Math.random() * 9_999)}`;
      logger.info(`[${scope}] ${last.reason} — one retry on a new session`);
      last = await attemptOxylabs(targetUrl, scope, opts, sessionId ? fresh : undefined);
      if (last.kind === "ok" && sessionId) sessionId = fresh;
    }
    if (last.kind === "ok") {
      // Never cache an error page (404, 410 …) that a caller chose to accept
      if (!last.status || last.status === 200) writeCache(targetUrl, opts, last.content);
      return { content: last.content, via: "oxylabs", status: last.status };
    }
    if (last.kind === "fail") return { content: null, reason: last.reason, status: last.status };

    const cooldownMs = markOxylabsRateLimited(scope, attempt, targetUrl);
    if (attempt < maxRetries) {
      const delay = Math.max(retryDelayMs(attempt), cooldownMs);
      if (sessionId) {
        sessionId = `${scope}_${Date.now()}_${Math.floor(Math.random() * 9_999)}`;
        logger.info(`[${scope}] retry ${attempt}/${maxRetries} — new session ${sessionId}, waiting ${Math.round(delay / 1000)}s`);
      } else {
        logger.warn(`[${scope}] retry ${attempt}/${maxRetries} — waiting ${Math.round(delay / 1000)}s`);
      }
      await sleep(delay);
    } else {
      logger.warn(`[${scope}] all ${maxRetries} attempts rate-limited for ${targetUrl.slice(0, 80)} — cooling down`);
    }
  }
  return { content: null, reason: "rate-limited", status: last.status };
}

/** Page content, or null when it couldn't be fetched (the reason is logged). */
export async function oxylabsFetch(
  targetUrl: string,
  options: OxylabsFetchOptions = {},
): Promise<string | null> {
  return (await oxylabsFetchDetailed(targetUrl, options)).content;
}
