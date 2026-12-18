// src/utils/daily-stats.ts
// ─────────────────────────────────────────────────────────────────────────────
// Daily pipeline counts, stored in the PipelineDailyCount table: one row per
// day (America/New_York, DAILY_SUMMARY_TIMEZONE), source and metric.
//
// countStat() only adds to an in-memory tally; it is written to the database
// every 30 seconds (and by flushStats()), as one upsert that adds to the
// stored count. So every process (the pipelines, the worker, a deals run) can
// count without a database call per listing, and the rows always hold the
// day's total. Counting never throws: a database error is logged and the
// tally for that flush is dropped.
//
// Metrics:
//   new_listings        listings seen for the first time (marked seen)
//   checked             listings given a full check in the description worker
//   written:<tab>       rows written to main (Tool 1), strict (Tool 2),
//                       creative (List #5) or deals
//   held_back:<tab>     leads past the daily cap, kept for the next day
//   oxylabs_requests    Oxylabs requests (source = the Oxylabs scope)
// ─────────────────────────────────────────────────────────────────────────────
import { Prisma } from "@prisma/client";
import { prisma } from "../db/client";
import { logger } from "./logger";

const FLUSH_MS = 30_000;
const pending = new Map<string, number>();
let timer: NodeJS.Timeout | null = null;
let warned = false;

/** The stats day for a time: YYYY-MM-DD in the pipelines' timezone. */
export function statsDay(d = new Date()): string {
  return d.toLocaleDateString("en-CA", { timeZone: process.env.DAILY_SUMMARY_TIMEZONE || "America/New_York" });
}

/** Adds n to today's count for (source, metric). */
export function countStat(source: string | undefined, metric: string, n = 1): void {
  // Tests set DAILY_STATS=off so they never count into the real table
  if (!n || !Number.isFinite(n) || process.env.DAILY_STATS === "off") return;
  const key = `${statsDay()}\u0000${source || "unknown"}\u0000${metric}`;
  pending.set(key, (pending.get(key) ?? 0) + n);
  if (!timer) {
    timer = setTimeout(() => void flushStats(), FLUSH_MS);
    timer.unref?.();
  }
}

/** Writes the pending counts to the database. */
export async function flushStats(): Promise<void> {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  if (!pending.size) return;
  const rows = [...pending.entries()].map(([key, n]) => [...key.split("\u0000"), n] as [string, string, string, number]);
  pending.clear();
  try {
    await prisma.$executeRaw`
      INSERT INTO "PipelineDailyCount" ("day", "source", "metric", "count", "updatedAt")
      VALUES ${Prisma.join(rows.map(([day, source, metric, n]) => Prisma.sql`(${day}, ${source}, ${metric}, ${n}, NOW())`))}
      ON CONFLICT ("day", "source", "metric")
      DO UPDATE SET "count" = "PipelineDailyCount"."count" + EXCLUDED."count", "updatedAt" = NOW()`;
  } catch (err) {
    if (!warned) {
      warned = true;
      logger.warn(`[daily-stats] Could not save the daily counts: ${err instanceof Error ? err.message : err}`);
    }
  }
}

export interface DailyCount {
  day: string;
  source: string;
  metric: string;
  count: number;
}

/** Every count for a day (YYYY-MM-DD). */
export async function readStats(day: string): Promise<DailyCount[]> {
  return prisma.pipelineDailyCount.findMany({
    where: { day },
    select: { day: true, source: true, metric: true, count: true },
    orderBy: [{ source: "asc" }, { metric: "asc" }],
  });
}

/** Today's count for one (source, metric), including counts not yet saved. */
export async function todayCount(source: string, metric: string): Promise<number> {
  await flushStats();
  const rows = await prisma.pipelineDailyCount.findMany({ where: { day: statsDay(), source, metric }, select: { count: true } });
  return rows.reduce((n, r) => n + r.count, 0);
}

// On a normal exit (scripts such as the deals runs): save what is pending, then
// close the database connection, which would otherwise keep the process alive.
// Long-running processes never reach this; their 30-second flush covers them.
process.once("beforeExit", async () => {
  if (!pending.size) return;
  await flushStats();
  await prisma.$disconnect().catch(() => {});
});
