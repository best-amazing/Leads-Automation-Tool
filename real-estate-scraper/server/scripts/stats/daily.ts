// npm run stats:daily -- [YYYY-MM-DD] [--days N]
// Prints the daily pipeline counts saved in the PipelineDailyCount table
// (src/utils/daily-stats.ts): new listings, full checks, rows written and held
// back per tab, and Oxylabs requests, per site. Defaults to today (New York time).
import "dotenv/config";
import { prisma } from "../../src/db/client";
import { readStats, statsDay } from "../../src/utils/daily-stats";

const TABS: Record<string, string> = { main: "Tool 1", strict: "Tool 2", creative: "List #5", deals: "Deals" };
const label = (metric: string) => {
  const [m, tab] = metric.split(":");
  const name = { new_listings: "new listings", checked: "full checks", written: "written", held_back: "held back", oxylabs_requests: "Oxylabs requests" }[m] ?? m;
  return tab ? `${name} (${TABS[tab] ?? tab})` : name;
};

async function main() {
  const args = process.argv.slice(2);
  const daysIdx = args.indexOf("--days");
  const days = daysIdx >= 0 ? Math.max(1, Number(args[daysIdx + 1]) || 1) : 1;
  const start = args.find((a) => /^\d{4}-\d{2}-\d{2}$/.test(a)) ?? statsDay();
  for (let i = 0; i < days; i++) {
    const d = new Date(`${start}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() - i);
    const day = d.toISOString().slice(0, 10);
    const rows = await readStats(day);
    console.log(`\n${day}`);
    if (!rows.length) {
      console.log("  (nothing counted)");
      continue;
    }
    const bySource = new Map<string, string[]>();
    for (const r of rows) {
      const list = bySource.get(r.source) ?? [];
      list.push(`${label(r.metric)}: ${r.count}`);
      bySource.set(r.source, list);
    }
    for (const [source, list] of bySource) console.log(`  ${source.padEnd(22)} ${list.join(" · ")}`);
    const total = (prefix: string) => rows.filter((r) => r.metric.startsWith(prefix)).reduce((n, r) => n + r.count, 0);
    console.log(
      `  ${"TOTAL".padEnd(22)} new listings: ${total("new_listings")} · full checks: ${total("checked")} · written: ${total("written")} · held back: ${total("held_back")} · Oxylabs requests: ${total("oxylabs_requests")}`,
    );
  }
  await prisma.$disconnect();
}

main().catch(async (err) => {
  console.error(err);
  await prisma.$disconnect();
  process.exitCode = 1;
});
