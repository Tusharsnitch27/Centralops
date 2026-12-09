// Pure maths for Cost Control's day on day and the warehouse plan (no server imports; scripts/check-functions.mjs runs it).
import { timingSafeEqual } from "node:crypto";

/** Plan heads for a day: projection ÷ units per head + the minimum crew's daily presence. No projection or norm → null, never 0.
 *  (Vocabulary: plan heads = from the projection; needed heads = from actual volume, the same formula on items handled.) */
export const planDayHeads = (projected: number | null, uph: number | null, crewDaily = 0): number | null =>
  !projected || !uph ? null : projected / uph + crewDaily;

/** The average-day ideal: month projection ÷ calendar days ÷ units per head. */
export const avgDayHeads = (monthProjected: number | null, calendarDays: number, uph: number | null): number | null =>
  !monthProjected || !uph || !calendarDays ? null : monthProjected / calendarDays / uph;

/** Split a department's need by its Day / Night mix of present heads; no mix (or all zero) → all Day. */
export function shiftSplit(need: number, mix: { Day: number; Night: number } | null): { Day: number; Night: number } {
  const tot = mix ? mix.Day + mix.Night : 0;
  return tot ? { Day: (need * mix!.Day) / tot, Night: (need * mix!.Night) / tot } : { Day: need, Night: 0 };
}

/** Excess heads for one function on a day: heads present beyond the needed heads (actual volume at the norm). Never below 0; unknown → null. */
export const excessHeads = (actual: number | null, needed: number | null): number | null =>
  actual == null || needed == null ? null : Math.max(0, actual - needed);

/**
 * The one overstaffing measure: excess heads at department-pool level for one site-day. Functions sharing a department (B2C / B2B Forward)
 * are one team, so the pool's excess is max(0, Σ present − Σ needed) over its members with both known — one channel's spare heads cover the
 * other's shortfall before anything counts as excess. The pooled figure is shared back to the members in proportion to their own excess, so
 * members add up to the pool and each is ≤ its per-channel excess. Members with unknown heads or need get null. Idle cost = excess × rate.
 */
export function poolExcess(members: { heads: number | null; needed: number | null }[]): (number | null)[] {
  const known = members.filter((m) => m.heads != null && m.needed != null);
  const own = members.map((m) => excessHeads(m.heads, m.needed));
  const pooled = Math.max(0, known.reduce((a, m) => a + m.heads! - m.needed!, 0)), raw = own.reduce<number>((a, x) => a + (x ?? 0), 0);
  return own.map((x) => (x == null ? null : raw ? (pooled * x) / raw : 0));
}

/**
 * The simple cross-functional row (Malhar, 9 Dec 2026), one function over a window, from its day-on-day cells. A day counts when actual heads,
 * needed heads, plan heads and cost are all known, so every column is on the same days:
 *  plan heads = projected volume ÷ norm + crew, needed heads = actual volume ÷ norm + crew, actual = present; heads are averages a day.
 *  excess heads = the pooled excess (poolExcess) averaged a day; idle ₹ = Σ excess × that day's ₹ per head-day, so idle ₹ = excess heads ×
 *  days × rate; ₹ per unit = Σ cost ÷ Σ actual volume.
 */
export type SimpleDay = { heads: number | null; neededHeads: number | null; planHeads: number | null; txn: number | null; projected: number | null; cost: number | null; excessHeads: number | null; idleCost: number | null };
export function simpleRow(cells: SimpleDay[]) {
  const ok = cells.filter((c) => c.heads != null && c.neededHeads != null && c.planHeads != null && c.cost != null);
  const sum = (f: (c: SimpleDay) => number | null) => ok.reduce((a, c) => a + (f(c) ?? 0), 0);
  const avg = (f: (c: SimpleDay) => number | null) => (ok.length ? sum(f) / ok.length : null);
  const actualVol = ok.length ? sum((c) => c.txn) : null, cost = ok.length ? sum((c) => c.cost) : null;
  return { days: ok.length, projected: ok.length ? sum((c) => c.projected) : null, actual: actualVol, planHeads: avg((c) => c.planHeads), neededHeads: avg((c) => c.neededHeads),
    actualHeads: avg((c) => c.heads), excessHeads: avg((c) => c.excessHeads), idleCost: ok.length ? sum((c) => c.idleCost) : null, cost, perUnit: cost == null || !actualVol ? null : cost / actualVol };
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
