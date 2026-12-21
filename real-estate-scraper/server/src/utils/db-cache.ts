// src/utils/db-cache.ts
// ─────────────────────────────────────────────────────────────────────────────
// A small key → JSON cache in Postgres for lookup results that cost Oxylabs
// requests (deal checks, Redfin school ratings). Render's disk is wiped on
// every restart, so the on-disk page cache doesn't survive one; these results
// do.
//
// Entries are rows of BackfillCursor ("cache:<name>:<sha1 of key>", value in
// seenIds, time in lastRunAt), so no schema change is needed. Entries older
// than 30 days are pruned once per process per cache. Without a database (or
// with DAILY_STATS=off, as in tests) the cache is simply off.
// ─────────────────────────────────────────────────────────────────────────────
import * as crypto from "crypto";
import { prisma } from "../db/client";
import { logger } from "./logger";

const PRUNE_AFTER_MS = 30 * 24 * 3_600_000;
const pruned = new Set<string>();

const enabled = () => !!process.env.DATABASE_URL && process.env.DAILY_STATS !== "off";
const rowId = (name: string, key: string) =>
  `cache:${name}:${crypto.createHash("sha1").update(key).digest("hex")}`;

/** The value stored for key, if it is younger than maxAgeMs. */
export async function dbCacheGet<T>(name: string, key: string, maxAgeMs: number): Promise<{ value: T; at: Date } | undefined> {
  if (!enabled() || maxAgeMs <= 0) return undefined;
  try {
    const row = await prisma.backfillCursor.findUnique({
      where: { source: rowId(name, key) },
      select: { seenIds: true, lastRunAt: true },
    });
    if (!row?.lastRunAt || Date.now() - row.lastRunAt.getTime() > maxAgeMs) return undefined;
    return { value: row.seenIds as T, at: row.lastRunAt };
  } catch (err: any) {
    logger.debug(`[db-cache] ${name} read failed: ${err.message}`);
    return undefined;
  }
}

/** Stores value for key (JSON-serialisable). Failures are logged, never thrown. */
export async function dbCacheSet(name: string, key: string, value: unknown): Promise<void> {
  if (!enabled()) return;
  const source = rowId(name, key);
  const json = JSON.parse(JSON.stringify(value ?? null));
  try {
    await prisma.backfillCursor.upsert({
      where: { source },
      create: { source, seenIds: json, processedCount: 0, lastRunAt: new Date() },
      update: { seenIds: json, lastRunAt: new Date() },
    });
    if (!pruned.has(name)) {
      pruned.add(name);
      await prisma.backfillCursor.deleteMany({
        where: { source: { startsWith: `cache:${name}:` }, lastRunAt: { lt: new Date(Date.now() - PRUNE_AFTER_MS) } },
      });
    }
  } catch (err: any) {
    logger.debug(`[db-cache] ${name} write failed: ${err.message}`);
  }
}
