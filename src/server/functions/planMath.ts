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

/** The same pool rule the other way round: heads the site-day was short of its actual workload, shared to the members that were short. */
export const poolShortfall = (members: { heads: number | null; needed: number | null }[]) => poolExcess(members.map((m) => ({ heads: m.needed, needed: m.heads })));

import { perTxn, sumAll, sumKnown } from "./overviewMath.ts";
import type { DodCell } from "./dayOnDay";

/** Attendance and output determine coverage. A missing projection only affects the plan. */
export function simpleRow(cells: DodCell[]) {
  const ok = cells.filter(c => c.heads != null && c.cost != null && c.txn != null);
  const sum = (key: keyof DodCell) => sumAll(ok.map(c => c[key]));
  const avg = (key: keyof DodCell) => {
    const total = sum(key);
    return total == null ? null : total / ok.length;
  };
  const cost = sum("cost"), actual = sum("txn");
  return {
    days: ok.length, actual, cost, perUnit: perTxn(cost, actual), neededCost: sum("neededCost"),
    planHeads: avg("planHeads"), neededHeads: avg("neededHeads"), actualHeads: avg("heads"),
    excessHeads: avg("excessHeads"), idleCost: sum("idleCost"),
  };
}

/**
 * Why team cost − workload cost is not the extra staffing cost: extra days and short days offset each other in the difference, and a channel can lend
 * staff to (+) or borrow from (−) the channel it shares a department with. days = that day's cells of the functions in view. Every figure uses the same
 * days: attendance, a rate and actual workload known for each function (and, for Both, each site). Other paid days are returned apart, never mixed in.
 * net = team − work = extra − short + shared.
 */
export function bridge(days: DodCell[][]) {
  const on = days.map((cells) => cells.length > 0 && cells.every((c) => c.cost != null && c.neededCost != null && c.idleCost != null && c.shortCost != null));
  const ok = days.filter((_, i) => on[i]).flat(), off = days.filter((cells, i) => !on[i] && cells.some((c) => c.cost != null));
  const sum = (key: "cost" | "neededCost" | "idleCost" | "shortCost") => sumAll(ok.map((c) => c[key]));
  const team = sum("cost"), work = sum("neededCost"), extra = sum("idleCost"), short = sum("shortCost");
  const net = team == null ? null : team - work!;
  return { on, days: on.filter(Boolean).length, of: days.length, team, work, extra, short, net, shared: net == null ? null : net - extra! + short!,
    unmatchedDays: off.length, unmatchedCost: sumKnown(off.flat().map((c) => c.cost)).sum };
}

export function rowTotals(rows: ReturnType<typeof simpleRow>[]) {
  const sum = (key: keyof ReturnType<typeof simpleRow>) => sumKnown(rows.map(row => row[key])).sum;
  const cost = sum("cost"), actual = sum("actual");
  return {
    cost, actual, perUnit: perTxn(cost, actual), idleCost: sum("idleCost"),
    actualHeads: sum("actualHeads"), excessHeads: sum("excessHeads"),
    neededHeads: sum("neededHeads"), planHeads: sum("planHeads"),
  };
}

/** Allocate each site's measured extra cost once. Unknown drivers leave a balance for review. */
export function extraBreakdown(extra: number, held: number | null, adhoc: number | null, projection: number | null) {
  let balance = extra;
  function take(estimate: number | null) {
    if (estimate == null) return null;
    const amount = Math.min(balance, Math.max(0, estimate));
    balance -= amount;
    return amount;
  }
  return { held: take(held), adhoc: take(adhoc), volume: take(projection), review: balance };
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
