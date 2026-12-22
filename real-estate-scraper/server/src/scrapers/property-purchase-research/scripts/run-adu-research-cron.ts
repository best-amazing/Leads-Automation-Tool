// src/scrapers/property-purchase-research/run-adu-research-cron.ts
// ─────────────────────────────────────────────────────────────────────────────
// Runs every pipeline in one process (`npm run pipelines`, or inside
// src/server.ts when deployed):
//   - Tool 1 and Tool 2 sheets: the ADU research run below, on boot and then
//     whenever the previous run has finished (checked every 10 minutes).
//   - Deals sheet: deal sourcing, run like Tool 1/Tool 2 (startDealsJob, DEALS_CRON_*).
//   - A morning summary alert with yesterday's counts (startDailySummary, DAILY_SUMMARY_*).
//   - The description worker that writes queued rows to the sheets.
//
// Long-lived watchdog for the ADU research scraper.
//
// Deploy as a background worker (e.g. Render worker service) — no HTTP port
// needed. It runs the scraper immediately on boot, then checks every
// ADU_CRON_SCHEDULE (default: every 10 minutes) whether a run is already in
// progress. If idle, it starts a new run — so new listings are caught within
// minutes and the worker stays perpetually active. All logs go to stdout so
// the host's log terminal shows them live.
//
// Env:
//   ADU_CRON_SCHEDULE  cron expression (default: every 10 minutes)
//   ADU_CRON_TIMEZONE  IANA timezone       (default: Africa/Lagos)
//   ADU_ALERT_NTFY_TOPIC   ntfy.sh topic for phone push on failure (e.g. my-adu-scraper)
//   ADU_ALERT_WEBHOOK_URL  alternative generic webhook (Slack/Discord-style)
//   ADU_ALERT_ON_SUCCESS   "true" to also notify on successful runs (default: off)
// ─────────────────────────────────────────────────────────────────────────────

import "dotenv/config";
import "../../../utils/env-files-init";
import { CronJob } from "cron";
import axios from "axios";
import { logger } from "../../../utils/logger";
import { SERVER_ROOT } from "../../../utils/server-root";
import { nodeScriptArgs } from "../../../utils/node-script";
import { runAduResearch } from "./run-adu-research";
import { aduRunState } from "../core/adu-run-state";

// ── BullMQ description worker ─────────────────────────────────────────────
// Importing the worker module starts the BullMQ consumer in this same process.
// It listens to the Redis-backed description queue and processes jobs that the
// scrapers enqueue (detail-page fetches, Google Sheets writes, etc.).
// No separate terminal / process needed.
import { worker as descriptionWorker } from "./description-worker";
logger.info(`[adu-cron] BullMQ description worker attached (id: ${descriptionWorker.name})`);


const SCHEDULE = process.env.ADU_CRON_SCHEDULE || "*/10 * * * *";
const TIMEZONE = process.env.ADU_CRON_TIMEZONE || "Africa/Lagos";

// Fire-and-forget alert so a slow/blocked notification never stalls the run.
function sendAlert(message: string): void {
  const ntfyTopic = process.env.ADU_ALERT_NTFY_TOPIC;
  const webhook = process.env.ADU_ALERT_WEBHOOK_URL;

  const req = ntfyTopic
    ? axios.post(`https://ntfy.sh/${ntfyTopic}`, message, {
        headers: { Title: "ADU Scraper" },
        timeout: 10_000,
      })
    : webhook
      ? axios.post(webhook, { text: message }, { timeout: 10_000 })
      : null;

  if (req) {
    req.catch((err: any) => {
      logger.warn(
        `[adu-cron] Failed to send alert: ${err instanceof Error ? err.message : err}`,
      );
    });
  }
}

// Guard against overlapping runs — a single batch can take hours.
let running = false;
let watchdogStarted = false;

export function startAduWatchdog(): void {
  if (watchdogStarted) return;
  watchdogStarted = true;

  const job = new CronJob(
    SCHEDULE,
    async () => {
      if (running) {
        logger.info(
          "[adu-cron] Previous run still in progress — skipping this tick.",
        );
        return;
      }

      // Daily cap (ADU_DAILY_CAP, default 30 rows per tab): once every tab
      // this run writes is full for today, don't spend requests on a run.
      try {
        const { isDailyCapReached, isSheetTargetConfigured } = await import("../../../utils/google-sheets");
        const targets = (["main", "strict", "creative"] as const).filter((t) => isSheetTargetConfigured(t));
        const full = await Promise.all(targets.map((t) => isDailyCapReached(t)));
        if (targets.length && full.every((f) => f === true)) {
          logger.info(`[adu-cron] Daily cap reached on ${targets.join(", ")} — no run until tomorrow.`);
          return;
        }
      } catch (err) {
        logger.warn(`[adu-cron] Could not check the daily cap: ${err instanceof Error ? err.message : err}`);
      }

      running = true;
      aduRunState.running = true;
      aduRunState.startedAt = Date.now();
      aduRunState.lastProgressAt = Date.now();
      aduRunState.listingsProcessed = 0;
      aduRunState.skippedSeen = 0;
      aduRunState.matched = 0;
      const start = Date.now();
      logger.info("[adu-cron] Starting ADU research run...");

      // Self-ping to prevent Render hibernation during long runs
      const selfPing = setInterval(
        () => {
          const pingUrl = process.env.RENDER_EXTERNAL_URL
            ? `${process.env.RENDER_EXTERNAL_URL}/api/healthcheck`
            : "http://localhost:10000/api/healthcheck";
          axios.get(pingUrl).catch(() => {});
        },
        5 * 60 * 1000,
      ); // Ping every 5 minutes

      try {
        await runAduResearch();
        const mins = Math.round((Date.now() - start) / 60000);
        logger.info(`[adu-cron] ADU research run completed in ${mins} min`);
        if (process.env.ADU_ALERT_ON_SUCCESS === "true") {
          sendAlert(`ADU research run completed in ${mins} min`);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.error(`[adu-cron] ADU research run failed: ${msg}`);
        sendAlert(`ADU research run FAILED: ${msg}`);
      } finally {
        clearInterval(selfPing);
        running = false;
        aduRunState.running = false;
        if (global.gc) global.gc();
      }
    },
    null, // onComplete
    true, // start immediately
    TIMEZONE, // timeZone
    undefined, // context
    true, // runOnInit — first run now, then on schedule
  );

  logger.info(
    `[adu-cron] Watchdog started — schedule "${SCHEDULE}" (${TIMEZONE}), first run now.`,
  );
  // 12/22/2026: deal sourcing is off — every source and lookup in it goes
  // through Oxylabs (used up until Jan 16). The deals tab is filled with the
  // browser scripts (scripts/browser-scrape/automated-deal-sourcing) instead.
  // startDealsJob();
  void startDealsJob;
  startDailySummary();
}

// ── Deal sourcing (task O4.1) ───────────────────────────────────────────────
// Runs `scripts/deals/run.ts` (scrape → lookup → import) in a child process,
// so it shares the Oxylabs daily budget (kept in the database) but not this
// process's state. A tick starts a run unless the previous one is still going.
// Every run re-scrapes all sources, so it runs once a day by default: every 10
// minutes used most of the Oxylabs plan by itself.
//   DEALS_CRON_ENABLED   "true" to run it (default off)
//   DEALS_CRON_SCHEDULE  when to run (default "0 7 * * *", 7am daily)
//   DEALS_CRON_TIMEZONE  default ADU_CRON_TIMEZONE
//   DEALS_CRON_SOURCES   sources argument (default "all")
//   DEALS_CRON_WRITE     "true" to write the deals tab; otherwise a dry run
//   DEALS_CRON_RUN_ON_START "true" to also run at start-up (default off: a
//                        restart, including a memory restart, would start one)
// An alert (ntfy topic / webhook) goes out when a run fails or finds new
// qualified deals; ADU_ALERT_ON_SUCCESS=true sends one after every run.

let dealsRunning = false;

/** Lines of a deals:run log worth putting in the daily summary. */
export function dealsSummary(log: string): string {
  const keep = log.split(/\r?\n/).filter((l) => !/^\[deals:lookup\] \d+\/\d+ /.test(l) &&
    /New qualified deals:|qualified deal\(s\) recorded today|★|pass, \d+ fail|today: \d+ Oxylabs|candidate\(s\) →|failed:|session|refused the|token|expired/i.test(l),
  );
  return [...new Set(keep.map((l) => l.replace(/\x1b\[[0-9;]*m/g, "").trim()))].slice(0, 25).join("\n");
}

function startDealsJob(): void {
  if (process.env.DEALS_CRON_ENABLED !== "true") {
    logger.info("[deals-cron] off (set DEALS_CRON_ENABLED=true to run deal sourcing)");
    return;
  }
  const schedule = process.env.DEALS_CRON_SCHEDULE || "0 7 * * *";
  const tz = process.env.DEALS_CRON_TIMEZONE || TIMEZONE;
  const write = process.env.DEALS_CRON_WRITE === "true";
  const sources = process.env.DEALS_CRON_SOURCES || "all";
  const runOnStart = process.env.DEALS_CRON_RUN_ON_START === "true";
  new CronJob(
    schedule,
    async () => {
      if (dealsRunning) {
        logger.info("[deals-cron] Previous run still in progress — skipping this tick.");
        return;
      }
      dealsRunning = true;
      const start = Date.now();
      logger.info(`[deals-cron] starting deals:run ${sources}${write ? " --write" : " (dry run)"}`);
      try {
        const { spawn } = await import("child_process");
        const child = spawn(process.execPath, nodeScriptArgs("scripts/deals/run", [sources, ...(write ? ["--write"] : [])]), {
          cwd: SERVER_ROOT,
          env: process.env,
        });
        let log = "";
        const onData = (d: Buffer) => {
          const s = d.toString();
          log += s;
          if (log.length > 2_000_000) log = log.slice(-1_000_000);
          s.split(/\r?\n/).filter(Boolean).forEach((l) => logger.info(`[deals] ${l}`));
        };
        child.stdout.on("data", onData);
        child.stderr.on("data", onData);
        const code: number = await new Promise((resolve) => child.on("close", (c) => resolve(c ?? 1)));
        const mins = Math.round((Date.now() - start) / 60000);
        const summary = dealsSummary(log);
        logger.info(`[deals-cron] finished in ${mins} min (exit ${code})`);
        const newDeals = Number(log.match(/New qualified deals:\s*(\d+)/)?.[1] ?? 0);
        if (code !== 0 || newDeals > 0 || process.env.ADU_ALERT_ON_SUCCESS === "true") {
          sendAlert(`Deal sourcing ${code === 0 ? "done" : `FAILED (exit ${code})`} in ${mins} min${write ? "" : " (dry run)"}\n${summary}`);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.error(`[deals-cron] failed: ${msg}`);
        sendAlert(`Deal sourcing FAILED: ${msg}`);
      } finally {
        dealsRunning = false;
      }
    },
    null,
    true,
    tz,
    undefined,
    runOnStart,
  );
  logger.info(`[deals-cron] scheduled "${schedule}" (${tz})${write ? ", writes the deals tab" : ", dry run"}${runOnStart ? ", first run now" : ""}`);
}

// ── Morning summary (task O4.2) ─────────────────────────────────────────────
// Once a day, an alert (ntfy topic / webhook) with yesterday's numbers:
// Tool 1 rows, Tool 2 rows, qualified deals and Oxylabs requests.
//   DAILY_SUMMARY_ENABLED   "false" to turn it off (default on)
//   DAILY_SUMMARY_SCHEDULE  default "0 8 * * *" (8:00 every morning)
//   DAILY_SUMMARY_TIMEZONE  default America/New_York

async function dealsQualifiedOn(day: string): Promise<string> {
  const { spawn } = await import("child_process");
  return new Promise((resolve) => {
    let out = "";
    const child = spawn(process.execPath, nodeScriptArgs("scripts/deals/import-deals-csv", ["--check-cap", "--date", day]), {
      cwd: SERVER_ROOT,
      env: process.env,
    });
    child.stdout.on("data", (d: Buffer) => (out += d.toString()));
    child.on("close", () => {
      const m = out.match(/(\d+) of (\d+) qualified/);
      resolve(m ? `${m[1]} of ${m[2]}` : "unknown");
    });
    child.on("error", () => resolve("unknown"));
  });
}

export async function buildDailySummary(now = new Date()): Promise<string> {
  const { countAduRowsForDate } = await import("../../../utils/google-sheets");
  const { oxylabsRequestsOn } = await import("../../shared/oxylabs");
  const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const tz = process.env.DAILY_SUMMARY_TIMEZONE || "America/New_York";
  const easternDay = yesterday.toLocaleDateString("en-CA", { timeZone: tz }); // YYYY-MM-DD
  const [tool1, tool2, deals, oxylabs] = await Promise.all([
    countAduRowsForDate("main", yesterday),
    countAduRowsForDate("strict", yesterday),
    dealsQualifiedOn(easternDay),
    oxylabsRequestsOn(easternDay).then(String, () => "unknown"),
  ]);
  const n = (v: number | null) => (v == null ? "unknown" : String(v));
  return [
    `Summary for ${easternDay}`,
    `Tool 1 rows: ${n(tool1)}`,
    `Tool 2 rows: ${n(tool2)}`,
    `Qualified deals: ${deals}`,
    `Oxylabs results: ${oxylabs}`,
  ].join("\n");
}

function startDailySummary(): void {
  if (process.env.DAILY_SUMMARY_ENABLED === "false") return;
  const schedule = process.env.DAILY_SUMMARY_SCHEDULE || "0 8 * * *";
  const tz = process.env.DAILY_SUMMARY_TIMEZONE || "America/New_York";
  new CronJob(
    schedule,
    async () => {
      try {
        const text = await buildDailySummary();
        logger.info(`[daily-summary]\n${text}`);
        sendAlert(text);
      } catch (err) {
        logger.error(`[daily-summary] failed: ${err instanceof Error ? err.message : err}`);
      }
    },
    null,
    true,
    tz,
  );
  logger.info(`[daily-summary] scheduled "${schedule}" (${tz})`);
}

// ── Direct execution ────────────────────────────────────────────────────────
// When run as the cron worker entry point, start immediately. When imported by
// the web server (src/server.ts) the watchdog runs inside that process instead
// — this is how the free-tier Web Service hosts the cron without a paid worker.
if (require.main === module) {
  startAduWatchdog();
}
