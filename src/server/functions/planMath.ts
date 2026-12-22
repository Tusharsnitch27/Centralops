// Pure maths for Cost Control's day on day and the warehouse plan (no server imports; scripts/check-functions.mjs runs it).
import { timingSafeEqual } from "node:crypto";

/**
 * Availability: the share of the people on roll who are on shift on a day, once weekly offs, leave, absence and attrition are out. `set` holds the shares by the
 * month they start from ({"2026-12": 0.7}); the latest one at or before the month applies. Before the first, 23 working days ÷ the month's days (set = false).
 * It is used once, between roster and shift: on shift = roster × share, roster = on shift ÷ share. Never on top of another buffer.
 */
export function availabilityOn(set: Record<string, number>, day: string): { share: number; set: boolean } {
  const m = day.slice(0, 7), from = Object.keys(set).filter((k) => k <= m).sort().at(-1);
  return from ? { share: set[from]!, set: true } : { share: 23 / new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).getUTCDate(), set: false };
}
export const onShift = (roster: number, share: number) => roster * share;
export const rosterFor = (heads: number | null, share: number) => (heads == null || !share ? null : heads / share);

/** People the projection needs on shift for a day: projection ÷ units per head + the minimum crew's daily presence. No projection or norm → null, never 0;
 *  a day the plan leaves without work (0 in a planned month) needs the crew only. (Needed for actual work = the same formula on items handled.) */
export const planDayHeads = (projected: number | null, uph: number | null, crewDaily = 0): number | null =>
  projected == null || !uph ? null : projected / uph + crewDaily;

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

/**
 * The staffing comparison, on one set of days. days = each day's cells of the functions in view. A day is compared when every function has attendance, a rate, volume,
 * a projection and a norm (basis "plan"). When no day has a projection the plan is missing and team and actual work are compared ("work"); when there is no norm
 * either, only the team cost stands ("team"). Days left out are counted and costed apart, never mixed in. All ₹ are people on shift × the same site-month rate:
 *  team − work = (team − plan) + (plan − work). over = team − plan (signed: + above plan, − below). lower = plan − work (+ the volume needed fewer people than projected).
 *  extra / short / shared split team − work another way: days above and below the actual work, and staff the channels of one department lend each other.
 */
export function staffing(days: DodCell[][]) {
  const team = (c: DodCell) => c.heads != null && c.cost != null && c.txn != null, work = (c: DodCell) => team(c) && c.neededCost != null, plan = (c: DodCell) => work(c) && c.planCost != null;
  const pick = (f: (c: DodCell) => boolean) => days.map((cells) => cells.length > 0 && cells.every(f));
  const tries = ([["plan", plan], ["work", work], ["team", team]] as const).map(([basis, f]) => ({ basis, on: pick(f) }));
  const { basis, on } = tries.find((t) => t.on.some(Boolean)) ?? { basis: null, on: days.map(() => false) };
  const ok = days.filter((_, i) => on[i]), off = days.filter((cells, i) => !on[i] && cells.some((c) => c.cost != null)), n = ok.length;
  const sum = (key: keyof DodCell) => sumAll(ok.flat().map((c) => c[key])), avg = (key: keyof DodCell) => { const t = sum(key); return t == null ? null : t / n; };
  const minus = (x: number | null, y: number | null) => (x == null || y == null ? null : x - y);
  const cost = sum("cost"), planCost = basis === "plan" ? sum("planCost") : null, workCost = sum("neededCost"), extra = sum("idleCost"), short = sum("shortCost"), net = minus(cost, workCost);
  return {
    basis, on, days: n, of: days.length, actual: sum("txn"), team: cost, plan: planCost, work: workCost, over: minus(cost, planCost), lower: minus(planCost, workCost), net,
    extra, short, shared: net == null || extra == null || short == null ? null : net - extra + short, perUnit: perTxn(cost, sum("txn")),
    planHeads: basis === "plan" ? avg("planHeads") : null, roster: basis === "plan" ? avg("roster") : null, neededHeads: avg("neededHeads"), actualHeads: avg("heads"),
    unmatchedDays: off.length, unmatchedCost: sumKnown(off.flat().map((c) => c.cost)).sum,
  };
}
export type Staffing = ReturnType<typeof staffing>;
export const simpleRow = (cells: DodCell[]) => staffing(cells.map((c) => [c]));

/** Rows added up; only rows with the figure count, so pass rows of one basis when the columns must subtract. */
export function rowTotals(rows: Staffing[]) {
  const sum = (key: keyof Staffing) => sumKnown(rows.map((row) => row[key] as number | null)).sum;
  const team = sum("team"), actual = sum("actual");
  return { team, actual, perUnit: perTxn(team, actual), plan: sum("plan"), work: sum("work"), over: sum("over"), lower: sum("lower"),
    actualHeads: sum("actualHeads"), planHeads: sum("planHeads"), neededHeads: sum("neededHeads"), roster: sum("roster"), unmatchedCost: sum("unmatchedCost") };
}

/** What recorded causes explain of the cost above plan, in a fixed order and never beyond it; at or below plan nothing is left to explain. rest = the balance. */
export function overPlanCauses(over: number, held: number | null, adhoc: number | null) {
  let balance = Math.max(0, over);
  const take = (estimate: number | null) => { if (estimate == null) return null; const amount = Math.min(balance, Math.max(0, estimate)); balance -= amount; return amount; };
  const h = take(held), a = take(adhoc);
  return { held: h, adhoc: a, rest: over - (h ?? 0) - (a ?? 0) };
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
