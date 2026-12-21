// src/scrapers/redfin/redfin.schools.ts
// ─────────────────────────────────────────────────────────────────────────────
// School ratings from a Redfin home page.
//
// Zillow's home pages don't carry school ratings in their page data (the
// "Nearby schools" section loads later in the browser). Redfin's home page,
// fetched plain through Oxylabs, embeds its schoolsAndDistrictsInfo response
// with each school's GreatSchools rating: the same rating Zillow shows.
// ─────────────────────────────────────────────────────────────────────────────
import { oxylabsFetchDetailed } from "../shared/oxylabs";
import { dbCacheGet, dbCacheSet } from "../../utils/db-cache";

export interface RedfinSchool {
  name: string;
  grades: string;
  rating: number;        // GreatSchools 1–10; 0 = not rated
  servesHome: boolean;
  miles?: number;
}

/** Schools from the schoolsAndDistrictsInfo response embedded in a Redfin home page. */
export function parseRedfinSchools(html: string): RedfinSchool[] {
  const key = html.search(/belowTheFold(?:\\u002F|\/)schoolsAndDistrictsInfo/);
  if (key < 0) return [];
  const textAt = html.indexOf('"text":"', key);
  if (textAt < 0) return [];
  // The response is a JSON string inside the page's JSON: read it to its closing quote
  let i = textAt + 8;
  for (; i < html.length; i++) {
    if (html[i] === "\\") { i++; continue; }
    if (html[i] === '"') break;
  }
  try {
    const text: string = JSON.parse(html.slice(textAt + 7, i + 1));
    const payload = JSON.parse(text.replace(/^\{\}&&/, ""))?.payload ?? {};
    const lists = [payload.servingThisHomeSchools, payload.elementarySchools, payload.middleSchools, payload.highSchools, payload.nearbySchools, payload.schoolsToShowOnDP];
    const seen = new Set<string>();
    const schools: RedfinSchool[] = [];
    for (const list of lists) {
      for (const s of Array.isArray(list) ? list : []) {
        const name = String(s?.name ?? "").trim();
        if (!name || seen.has(name)) continue;
        seen.add(name);
        schools.push({
          name,
          grades: String(s.gradeRanges ?? ""),
          rating: Number(s.greatSchoolsRating) || 0,
          servesHome: s.servesHome === true,
          miles: Number(s.distanceInMiles) || undefined,
        });
      }
    }
    return schools;
  } catch {
    return [];
  }
}

// "Franklin Junior High School" (grades 7-8) is not a high school
const isHighSchool = (s: RedfinSchool) =>
  /(^|[-,\s])12\b/.test(s.grades) || (/\bhigh\b/i.test(s.name) && !/\b(?:junior|jr\.?)\s+high\b/i.test(s.name));

/**
 * The high school's rating: the one serving the home if Redfin says so, else
 * the best-rated nearby high school (as the Zillow checker did).
 */
export function highSchoolOf(schools: RedfinSchool[]): RedfinSchool | undefined {
  const high = schools.filter(isHighSchool);
  const serving = high.filter((s) => s.servesHome);
  const pool = serving.length ? serving : high;
  return pool.reduce<RedfinSchool | undefined>((best, s) => (!best || s.rating > best.rating ? s : best), undefined);
}

const SCHOOLS_CACHE_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * A home's schools from Redfin. Found lists are kept 30 days in the database
 * (school ratings rarely change, and Render's disk cache doesn't survive a
 * restart); otherwise the page is fetched (see fetchRedfinSchoolsPage).
 */
export async function fetchRedfinSchools(homeUrl: string): Promise<RedfinSchool[]> {
  const hit = await dbCacheGet<RedfinSchool[]>("redfin-schools", homeUrl, SCHOOLS_CACHE_MS);
  if (hit && Array.isArray(hit.value) && hit.value.length) return hit.value;
  const schools = await fetchRedfinSchoolsPage(homeUrl);
  if (schools.length) await dbCacheSet("redfin-schools", homeUrl, schools);
  return schools;
}

/** Fetches a Redfin home page and returns its schools. Two Oxylabs requests at most. */
async function fetchRedfinSchoolsPage(homeUrl: string): Promise<RedfinSchool[]> {
  const base = {
    loggerScope: "redfin-schools",
    userAgentType: "desktop_chrome" as const,
    minContentLength: 3_000,
    retryOn403: false,
    maxRetries: 1,
    cacheTtlMs: 7 * 24 * 60 * 60 * 1000,
  };
  // The plain page is cheaper, but Redfin often answers it with a bot check
  // (405, or a ~2 KB stub); the rendered page gets through.
  const plain = await oxylabsFetchDetailed(homeUrl, { ...base, render: false });
  const schools = plain.content ? parseRedfinSchools(plain.content) : [];
  if (schools.length) return schools;
  const rendered = await oxylabsFetchDetailed(homeUrl, { ...base, render: true });
  return rendered.content ? parseRedfinSchools(rendered.content) : [];
}
