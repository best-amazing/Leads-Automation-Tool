// scripts/oxylabs-check.ts
// Live smoke test for the shared Oxylabs client: two real requests, then usage.
//   npm run oxylabs:check
// 1. Zillow search page, rendered, through Oxylabs (counts zpids)
// 2. Redfin search JSON, direct first, Oxylabs only if Redfin blocks the server
import "dotenv/config";
import { logOxylabsUsage, oxylabsFetchDetailed } from "../../src/scrapers/shared/oxylabs";

(async () => {
  const z = await oxylabsFetchDetailed("https://www.zillow.com/columbus-oh/duplex/", {
    loggerScope: "check:zillow",
  });
  const zpids = new Set(z.content?.match(/"zpid":"?(\d+)/g) ?? []).size;
  console.log(`zillow  via=${z.via ?? "-"} status=${z.status ?? "-"} ${z.reason ?? ""} ${z.content?.length ?? 0} chars, ${zpids} listings`);

  const r = await oxylabsFetchDetailed(
    "https://www.redfin.com/stingray/api/gis?al=1&market=columbus&num_homes=20&region_id=4664&region_type=6&status=9&uipt=1,2,3,4&v=8",
    { loggerScope: "check:redfin", render: false, minContentLength: 0, directFirst: true },
  );
  const homes = (() => {
    try { return JSON.parse((r.content ?? "").replace(/^\{\}&&/, "")).payload?.homes?.length ?? 0; } catch { return 0; }
  })();
  console.log(`redfin  via=${r.via ?? "-"} status=${r.status ?? "-"} ${r.reason ?? ""} ${homes} homes`);

  logOxylabsUsage();
  process.exitCode = z.content && r.content ? 0 : 1;
})();
