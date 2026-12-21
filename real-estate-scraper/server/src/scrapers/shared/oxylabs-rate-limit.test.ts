// Tests for the shared Oxylabs client (no network: both transports are fakes).
//   npx ts-node --transpile-only src/scrapers/shared/oxylabs-rate-limit.test.ts
import assert from "node:assert/strict";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";

process.env.OXYLABS_CACHE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "oxylabs-test-"));
process.env.OXYLABS_NETWORK_RETRY_MS = "1";
process.env.OXYLABS_USERNAME = "user";
process.env.OXYLABS_PASSWORD = "pass";
process.env.OXYLABS_API_KEY = "key";
delete process.env.OXYLABS_AUTH_ORDER;
delete process.env.OXYLABS_DAILY_BUDGET;

import {
  __resetOxylabsStateForTests,
  __setOxylabsTransportsForTests,
  getOxylabsCooldownRemainingMs,
  getOxylabsUsage,
  looksBlocked,
  markOxylabsRateLimited,
  oxylabsFetchDetailed,
} from "./oxylabs";
process.env.DAILY_STATS = "off"; // never count test runs into the real daily table

const PAGE = `<html><head><title>Homes</title></head><body>${"x".repeat(6_000)}</body></html>`;
const ok = (content: string, status = 200) => ({ status: 200, body: JSON.stringify({ results: [{ content, status_code: status }] }) });
const QUOTA = { status: 429, body: '{"message":"Your current plan\'s quota has been reached."}' };

type Call = { auth: string; payload: Record<string, unknown> };

function fake(responses: Array<{ status: number; body: string }>) {
  const calls: Call[] = [];
  __setOxylabsTransportsForTests({
    oxylabs: async (payload, auth) => {
      calls.push({ auth, payload });
      const r = responses.shift();
      if (!r) throw new Error("unexpected Oxylabs call");
      return r;
    },
    direct: async () => {
      throw new Error("unexpected direct call");
    },
  });
  return calls;
}

async function test(name: string, fn: () => Promise<void> | void) {
  __resetOxylabsStateForTests();
  for (const k of ["OXYLABS_DAILY_BUDGET", "OXYLABS_BUDGET_ZILLOW", "OXYLABS_BUDGET_DEALS", "OXYLABS_BUDGET_REDFIN", "OXYLABS_BUDGET_OTHER", "OXYLABS_QUOTA_RECHECK_HOURS"]) delete process.env[k];
  await fn();
  console.log(`  ✓ ${name}`);
}

(async () => {
  await test("a 429 starts a cooldown of at least 45s", () => {
    const delayMs = markOxylabsRateLimited("zillow", 1, "https://www.zillow.com/in/");
    assert.ok(delayMs >= 45_000, `expected backoff >= 45s, got ${delayMs}`);
    assert.ok(getOxylabsCooldownRemainingMs("zillow") > 0);
  });

  await test("uses username/password first by default", async () => {
    const calls = fake([ok(PAGE)]);
    const r = await oxylabsFetchDetailed("https://a.test/1", { loggerScope: "t" });
    assert.equal(r.content, PAGE);
    assert.equal(r.via, "oxylabs");
    assert.match(calls[0].auth, /^Basic /);
  });

  await test("switches to the API key when username/password is out of quota, and stays switched", async () => {
    const calls = fake([QUOTA, ok(PAGE), ok(PAGE)]);
    assert.equal((await oxylabsFetchDetailed("https://a.test/2", { loggerScope: "t" })).content, PAGE);
    assert.equal((await oxylabsFetchDetailed("https://a.test/3", { loggerScope: "t" })).content, PAGE);
    assert.deepEqual(calls.map((c) => c.auth.split(" ")[0]), ["Basic", "Bearer", "Bearer"]);
  });

  await test("OXYLABS_AUTH_ORDER=key,basic tries the key first and falls back", async () => {
    process.env.OXYLABS_AUTH_ORDER = "key,basic";
    try {
      const calls = fake([QUOTA, ok(PAGE)]);
      assert.equal((await oxylabsFetchDetailed("https://a.test/4", { loggerScope: "t" })).content, PAGE);
      assert.deepEqual(calls.map((c) => c.auth.split(" ")[0]), ["Bearer", "Basic"]);
    } finally {
      delete process.env.OXYLABS_AUTH_ORDER;
    }
  });

  await test("with every account out of quota it stops calling Oxylabs", async () => {
    const calls = fake([QUOTA, QUOTA]);
    assert.equal((await oxylabsFetchDetailed("https://a.test/5", { loggerScope: "t" })).reason, "quota");
    assert.equal((await oxylabsFetchDetailed("https://a.test/6", { loggerScope: "t" })).reason, "quota");
    assert.equal(calls.length, 2);
  });

  await test("render:false leaves out rendering; minContentLength:0 accepts small JSON", async () => {
    const calls = fake([ok('{"homes":[]}')]);
    const r = await oxylabsFetchDetailed("https://a.test/7", { loggerScope: "t", render: false, minContentLength: 0 });
    assert.equal(r.content, '{"homes":[]}');
    assert.equal(calls[0].payload.render, undefined);
  });

  await test("short content is refused by default, after one retry", async () => {
    const calls = fake([ok("tiny"), ok("tiny")]);
    assert.equal((await oxylabsFetchDetailed("https://a.test/8", { loggerScope: "t" })).reason, "short-content");
    assert.equal(calls.length, 2);
  });

  await test("an empty page gets one retry on a new session, which can succeed", async () => {
    const calls = fake([ok(""), ok(PAGE)]);
    const r = await oxylabsFetchDetailed("https://a.test/8b", { loggerScope: "t", sessionId: "s1" });
    assert.equal(r.content, PAGE);
    assert.equal(calls.length, 2);
    assert.equal(calls[0].payload.session_id, "s1");
    assert.notEqual(calls[1].payload.session_id, "s1");
  });

  await test("freshRetry:false keeps a single request", async () => {
    const calls = fake([ok("tiny")]);
    await oxylabsFetchDetailed("https://a.test/8c", { loggerScope: "t", freshRetry: false });
    assert.equal(calls.length, 1);
  });

  await test("a bot-check page counts as blocked", async () => {
    const captcha = `<html><head><title>Just a moment...</title></head><body>${"y".repeat(6_000)}</body></html>`;
    assert.ok(looksBlocked(captcha));
    assert.ok(!looksBlocked(PAGE));
    fake([ok(captcha), ok(captcha)]);
    assert.equal((await oxylabsFetchDetailed("https://a.test/9", { loggerScope: "t" })).reason, "blocked");
  });

  await test("an inner 404 the caller lists as blocked fails without retrying", async () => {
    const calls = fake([ok(PAGE, 404)]);
    const r = await oxylabsFetchDetailed("https://a.test/10", { loggerScope: "t", blockedStatuses: [403, 404, 429] });
    assert.equal(r.reason, "blocked");
    assert.equal(calls.length, 1);
  });

  await test("directFirst uses the plain fetch when it works", async () => {
    let oxy = 0;
    __setOxylabsTransportsForTests({
      oxylabs: async () => { oxy++; return ok(PAGE); },
      direct: async () => ({ status: 200, body: PAGE }),
    });
    const r = await oxylabsFetchDetailed("https://a.test/11", { loggerScope: "t", directFirst: true });
    assert.equal(r.via, "direct");
    assert.equal(oxy, 0);
    assert.equal(getOxylabsUsage().t.direct, 1);
  });

  await test("directFirst falls back to Oxylabs on a 403", async () => {
    __setOxylabsTransportsForTests({
      oxylabs: async () => ok(PAGE),
      direct: async () => ({ status: 403, body: "denied" }),
    });
    const r = await oxylabsFetchDetailed("https://a.test/12", { loggerScope: "t", directFirst: true });
    assert.equal(r.via, "oxylabs");
  });

  await test("cacheTtlMs serves a repeat fetch from disk", async () => {
    const calls = fake([ok(PAGE)]);
    const url = "https://a.test/13";
    assert.equal((await oxylabsFetchDetailed(url, { loggerScope: "t", cacheTtlMs: 60_000 })).via, "oxylabs");
    const again = await oxylabsFetchDetailed(url, { loggerScope: "t", cacheTtlMs: 60_000 });
    assert.equal(again.via, "cache");
    assert.equal(again.content, PAGE);
    assert.equal(calls.length, 1);
  });

  await test("retryOn403:false makes a 403 final (Redfin, Propwire)", async () => {
    const calls = fake([ok(PAGE, 403)]);
    const r = await oxylabsFetchDetailed("https://a.test/15", { loggerScope: "t403", retryOn403: false, maxRetries: 3 });
    assert.equal(r.reason, "blocked");
    assert.equal(r.status, 403);
    assert.equal(calls.length, 1);
  });

  await test("targetHeaders, extraPayload and extraContext reach the payload", async () => {
    const calls = fake([ok(PAGE)]);
    await oxylabsFetchDetailed("https://a.test/16", {
      loggerScope: "t",
      followRedirects: true,
      targetHeaders: { Referer: "https://a.test/" },
      extraPayload: { wait_for_selector: "#app" },
      extraContext: [{ key: "cookies", value: [{ key: "s", value: "1" }] }],
    });
    const p = calls[0].payload;
    // Oxylabs ignores a top-level `headers`; they go in context with force_headers
    assert.equal(p.headers, undefined);
    assert.equal(p.wait_for_selector, "#app");
    assert.deepEqual(p.context, [
      { key: "follow_redirects", value: true },
      { key: "headers", value: { Referer: "https://a.test/" } },
      { key: "force_headers", value: true },
      { key: "cookies", value: [{ key: "s", value: "1" }] },
      { key: "force_cookies", value: true },
    ]);
  });

  await test("an accepted non-200 page is returned but not cached", async () => {
    const calls = fake([ok(PAGE, 404), ok(PAGE, 404)]);
    const url = "https://a.test/17";
    const first = await oxylabsFetchDetailed(url, { loggerScope: "t", blockedStatuses: [], cacheTtlMs: 60_000 });
    assert.equal(first.status, 404);
    assert.equal(first.content, PAGE);
    assert.equal((await oxylabsFetchDetailed(url, { loggerScope: "t", blockedStatuses: [], cacheTtlMs: 60_000 })).via, "oxylabs");
    assert.equal(calls.length, 2);
  });

  await test("a network error is retried, then reported as network", async () => {
    let calls = 0;
    __setOxylabsTransportsForTests({
      oxylabs: async () => { calls++; if (calls < 3) throw new Error("getaddrinfo ENOTFOUND"); return ok(PAGE); },
      direct: async () => { throw new Error("unexpected direct call"); },
    });
    assert.equal((await oxylabsFetchDetailed("https://a.test/18", { loggerScope: "tnet" })).via, "oxylabs");
    assert.equal(calls, 3);
    calls = -10; // always fails
    assert.equal((await oxylabsFetchDetailed("https://a.test/19", { loggerScope: "tnet" })).reason, "network");
    assert.equal(calls, -6);
  });

  await test("OXYLABS_DAILY_BUDGET stops requests once today's count reaches it", async () => {
    process.env.OXYLABS_DAILY_BUDGET = "1";
    const calls = fake([ok(PAGE)]);
    assert.equal((await oxylabsFetchDetailed("https://a.test/14", { loggerScope: "t" })).content, PAGE);
    assert.equal((await oxylabsFetchDetailed("https://a.test/15", { loggerScope: "t" })).reason, "budget");
    assert.equal(calls.length, 1);
  });

  await test("each group has its own allowance; other groups keep going", async () => {
    process.env.OXYLABS_BUDGET_ZILLOW = "1";
    const calls = fake([ok(PAGE), ok(PAGE)]);
    assert.equal((await oxylabsFetchDetailed("https://a.test/20", { loggerScope: "zillow" })).content, PAGE);
    assert.equal((await oxylabsFetchDetailed("https://a.test/21", { loggerScope: "zillow" })).reason, "budget");
    assert.equal((await oxylabsFetchDetailed("https://a.test/22", { loggerScope: "deals:zillow" })).content, PAGE);
    assert.equal(calls.length, 2);
  });

  await test("budget defaults apply when nothing is set (other: 100 a day)", async () => {
    const calls = fake(Array.from({ length: 100 }, () => ok(PAGE)));
    for (let i = 0; i < 100; i++) {
      assert.equal((await oxylabsFetchDetailed(`https://a.test/d${i}`, { loggerScope: "t" })).via, "oxylabs");
    }
    assert.equal((await oxylabsFetchDetailed("https://a.test/d100", { loggerScope: "t" })).reason, "budget");
    assert.equal(calls.length, 100);
  });

  await test("refused requests (out of quota) don't count against the budget", async () => {
    process.env.OXYLABS_DAILY_BUDGET = "1";
    const calls = fake([QUOTA, ok(PAGE)]);
    assert.equal((await oxylabsFetchDetailed("https://a.test/23", { loggerScope: "t" })).content, PAGE);
    assert.equal(calls.length, 2);
  });

  await test("an account out of quota is tried again after OXYLABS_QUOTA_RECHECK_HOURS", async () => {
    process.env.OXYLABS_QUOTA_RECHECK_HOURS = "0.000001"; // ~4 ms
    const calls = fake([QUOTA, QUOTA, ok(PAGE)]);
    assert.equal((await oxylabsFetchDetailed("https://a.test/24", { loggerScope: "t" })).reason, "quota");
    await new Promise((r) => setTimeout(r, 20));
    assert.equal((await oxylabsFetchDetailed("https://a.test/25", { loggerScope: "t" })).content, PAGE);
    assert.equal(calls.length, 3);
  });

  __setOxylabsTransportsForTests();
  fs.rmSync(process.env.OXYLABS_CACHE_DIR!, { recursive: true, force: true });
  console.log("oxylabs client tests passed");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
