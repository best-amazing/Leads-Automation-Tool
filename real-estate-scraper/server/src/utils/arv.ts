// src/utils/arv.ts
// ─────────────────────────────────────────────────────────────────────────────
// ARV (after-repair value) rule shared by the main pipeline's scoring
// (src/runner.ts) and the off-market deals importer (scripts/deals).
//
// ARV = the first available estimate, in this order. Keep the order here only,
// so the two can't drift apart.
// ─────────────────────────────────────────────────────────────────────────────

export const ARV_ESTIMATE_ORDER = ["zillow", "redfin", "realtor", "propwire"] as const;
export type EstimateSite = (typeof ARV_ESTIMATE_ORDER)[number];
export type Estimates = Partial<Record<EstimateSite, number | null | undefined>>;

const usable = (v: unknown): v is number => typeof v === "number" && !Number.isNaN(v);

/** The ARV and which site it came from, or undefined when no estimate exists. */
export function pickArv(estimates: Estimates): { value: number; site: EstimateSite } | undefined {
  for (const site of ARV_ESTIMATE_ORDER) {
    const value = estimates[site];
    if (usable(value)) return { value, site };
  }
  return undefined;
}
