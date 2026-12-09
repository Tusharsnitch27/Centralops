// Pure maths for Cost Control's day on day and the warehouse plan (no server imports; scripts/check-functions.mjs runs it).
import { timingSafeEqual } from "node:crypto";

/** Heads on the floor a day needs: projection ÷ units per head + the minimum crew's daily presence. No projection or norm → null, never 0. */
export const idealDayHeads = (projected: number | null, uph: number | null, crewDaily = 0): number | null =>
  !projected || !uph ? null : projected / uph + crewDaily;

/** The average-day ideal: month projection ÷ calendar days ÷ units per head. */
export const avgDayHeads = (monthProjected: number | null, calendarDays: number, uph: number | null): number | null =>
  !monthProjected || !uph || !calendarDays ? null : monthProjected / calendarDays / uph;

/** Split a department's need by its Day / Night mix of present heads; no mix (or all zero) → all Day. */
export function shiftSplit(need: number, mix: { Day: number; Night: number } | null): { Day: number; Night: number } {
  const tot = mix ? mix.Day + mix.Night : 0;
  return tot ? { Day: (need * mix!.Day) / tot, Night: (need * mix!.Night) / tot } : { Day: need, Night: 0 };
}

/** Idle heads on a day: heads present beyond what the day's actual volume needed at the norm (required). Never below 0; unknown → null. */
export const idleHeads = (actual: number | null, required: number | null): number | null =>
  actual == null || required == null ? null : Math.max(0, actual - required);

/**
 * The simple cross-functional row (Malhar, 9 Dec 2026), one function over a window, from its day-on-day cells. A day counts when actual heads,
 * required heads, ideal (projection) heads and cost are all known, so every column is on the same days:
 *  ideal heads = projected volume ÷ norm + crew (planHeads), required = actual volume ÷ norm + crew (idealHeads), actual = present (heads),
 *  heads columns are averages a day; idle = Σ max(0, actual − required) per site-day; idle ₹ = idle heads × that day's ₹ per head-day;
 *  ₹ per unit = Σ cost ÷ Σ actual volume.
 */
export type SimpleDay = { heads: number | null; idealHeads: number | null; planHeads: number | null; txn: number | null; projected: number | null; cost: number | null; idleHeads: number | null; idleCost: number | null };
export function simpleRow(cells: SimpleDay[]) {
  const ok = cells.filter((c) => c.heads != null && c.idealHeads != null && c.planHeads != null && c.cost != null);
  const sum = (f: (c: SimpleDay) => number | null) => ok.reduce((a, c) => a + (f(c) ?? 0), 0);
  const avg = (f: (c: SimpleDay) => number | null) => (ok.length ? sum(f) / ok.length : null);
  const actualVol = ok.length ? sum((c) => c.txn) : null, cost = ok.length ? sum((c) => c.cost) : null;
  return { days: ok.length, projected: ok.length ? sum((c) => c.projected) : null, actual: actualVol, idealHeads: avg((c) => c.planHeads), requiredHeads: avg((c) => c.idealHeads),
    actualHeads: avg((c) => c.heads), idleHeads: avg((c) => c.idleHeads), idleCost: ok.length ? sum((c) => c.idleCost) : null, cost, perUnit: cost == null || !actualVol ? null : cost / actualVol };
}

/** Both = South + North; any site missing makes it missing. */
export { sumAll as sumSites } from "./overviewMath.ts";

/** Bearer-token check for the plan endpoint: constant-time; unset secret or different length → false. */
export function planAuth(header: string | null, secret: string | undefined): boolean {
  if (!header || !secret) return false;
  if (!/^Bearer\s/i.test(header)) return false;
  const a = Buffer.from(header.replace(/^Bearer\s+/i, ""));
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}
