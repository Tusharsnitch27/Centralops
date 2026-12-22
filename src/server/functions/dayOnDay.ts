import "server-only";
import { requireCostControl } from "../auth/grants";
import { q } from "../db";
import { addDays, addMonths, monthStart } from "@/lib/dates";
import { costBase, WD, type Key } from "./costBase";
import { dailyRows } from "./sources";
import { norms } from "./view";
import { crewOf } from "./teams";
import { daysIn } from "./aggregate";
import { OVERVIEW_FN, perTxn, sumAll, type Site } from "./overviewMath";
import { extraBreakdown, planDayHeads, poolExcess, poolShortfall, shiftSplit, sumSites } from "./planMath";
import type { FnKey, FnSite } from "./types";

const SITES: Site[] = ["South", "North"];
const FNS = Object.keys(OVERVIEW_FN) as FnKey[];
const KEYS: Key[] = [...FNS, "support", "total"];
const mk = (d: string) => d.slice(0, 7);

/** needed heads = what that day's items handled needed at the norm (items ÷ units per head + the crew's daily presence); plan heads = the same
 *  for the day's projection — what the attendance app staffs to. Both cost the site-month rate, as actual. excess heads = the department pool's
 *  excess for the site-day shared back to its functions (planMath.poolExcess); idle cost = excess × that site-month's rate. */
export type DodCell = { heads: number | null; neededHeads: number | null; cost: number | null; neededCost: number | null; txn: number | null; perTxn: number | null; projected: number | null; planHeads: number | null;
  excessHeads: number | null; idleCost: number | null;
  /** cost of the heads the department pool was short that site-day (planMath.poolShortfall); an equivalent, not money saved */
  shortCost: number | null };
export type Deploy = { day: string; site: Site; fromDept: string; toDept: string; heads: number };
export type Allocation = ReturnType<typeof extraBreakdown> & { day: string };
export type DodData = { pay: { site: Site; month: string; basis: "booked" | "calculated" | null; rate: number | null }[]; allocations: Record<FnKey, Allocation[]>; inventory: (number | null)[]; days: string[]; rows: Record<string, Record<Key, DodCell>>; deploys: Deploy[] };

const monthsOf = (from: string, to: string) => { const ms: string[] = []; for (let m = monthStart(from); m <= to; m = addMonths(m, 1)) ms.push(m); return ms; };

/** Per function × site × day: plan heads (that day's projection ÷ units per head + the minimum crew's daily presence, crew × 23 ÷ days in month),
 *  and the units per head and crew presence needed heads are sized with. */
async function planHeadsBy(sites: Site[], from: string, to: string, months: string[], proj?: Map<string, number | null>) {
  const out = new Map<string, number | null>(), norm = new Map<string, { uph: number | null; crew: number; heldUnits: number | null }>(); // `${fn}|${site}|${day}`
  await Promise.all(FNS.map(async (fn) => {
    const [rows, n] = await Promise.all([dailyRows(fn, from, to, sites), norms(fn, months, sites)]);
    for (const r of rows) {
      const crew = (crewOf(fn, r.site) ?? 0) * WD / daysIn(r.day), uph = n.uph[`${r.site}|${mk(r.day)}`] ?? null, k = `${fn}|${r.site}|${r.day}`;
      out.set(k, planDayHeads(r.projected, uph, crew));
      const heldUnits = r.issues == null || r.received == null || r.processed == null ? null
        : r.issues > 0 ? Math.max(0, r.received - r.processed) : 0;
      norm.set(k, { uph, crew, heldUnits });
      proj?.set(k, r.projected);
    }
  }));
  return Object.assign(out, { norm });
}

/** Actual vs needed heads and ₹ per function per day. ₹ = heads × the site-month rate (costBase), ₹ per item only over covered days (the Overview's rule). */
export async function dayOnDay(site: FnSite, from: string, to: string): Promise<DodData> {
  await requireCostControl(); // Cost Control entitlement: every page loader checks, not only the page
  const sites = site === "Both" ? SITES : [site], months = monthsOf(from, to);
  const proj = new Map<string, number | null>();
  const [cb, plan, deploys, work] = await Promise.all([
    costBase(sites, from, to, months), planHeadsBy(sites, from, to, months, proj), deploymentsFor(sites, from, to),
    q<{ key: string; days: number }>(
      `select fn || '|' || site || '|' || month::text as key, sum(man_days)::float8 as days
       from fn_adhoc where site = any($1::text[]) and month = any($2::date[]) group by 1`, [sites, months]),
  ]);
  const adhoc = new Map(work.map(row => [row.key, row.days]));
  const allocations = Object.fromEntries(FNS.map(fn => [fn, [] as Allocation[]])) as DodData["allocations"];
  const inventory: DodData["inventory"] = [];
  const depts = [...new Set(FNS.map((f) => OVERVIEW_FN[f].dept))];
  const days: string[] = [], rows: DodData["rows"] = {};
  for (let d = from; d <= to; d = addDays(d, 1)) {
    days.push(d);
    inventory.push(sumSites(sites.map(site => {
      const heads = cb.hBy.get(`${site}|${d}`)?.find(h => h.dept === "Inventory")?.heads;
      const rate = cb.monthCost.get(`${site}|${cb.mOf(d)}`)?.rate;
      return heads == null || rate == null ? null : heads * rate;
    })));
    const cells = {} as Record<Key, DodCell>;
    const perK = {} as Record<Key, ReturnType<typeof siteCell>[]>;
    const siteCell = (k: Key, s: Site) => {
      const c = cb.at(s, d)[k], rate = cb.monthCost.get(`${s}|${cb.mOf(d)}`)?.rate ?? null, h = cb.costedHeads(k, s, d); // h: covered-day rule, for ₹ per item only
      const fnRow = k !== "support" && k !== "total", nm = fnRow ? plan.norm.get(`${k}|${s}|${d}`) : undefined;
      const nh = c.txn == null || !nm?.uph ? null : c.txn / nm.uph + nm.crew; // the items handled that day at the norm (none handled → the crew)
      return { heads: c.heads, txn: c.txn, rate, cost: c.heads == null || rate == null ? null : c.heads * rate, covered: h == null || rate == null ? null : h * rate, neededHeads: nh, neededCost: nh == null || rate == null ? null : nh * rate,
        planHeads: fnRow ? plan.get(`${k}|${s}|${d}`) ?? null : null, excessHeads: null as number | null, idleCost: null as number | null, shortCost: null as number | null,
        projected: fnRow ? proj.get(`${k}|${s}|${d}`) ?? null : null };
    };
    for (const k of KEYS) perK[k] = sites.map((s) => siteCell(k, s));
    // excess per department pool and site-day, shared back to its functions; idle ₹ on the same basis
    sites.forEach((_, i) => {
      for (const dept of depts) {
        const fns = FNS.filter((f) => OVERVIEW_FN[f].dept === dept), members = fns.map((f) => ({ heads: perK[f][i]!.heads, needed: perK[f][i]!.neededHeads }));
        const xs = poolExcess(members), short = poolShortfall(members);
        fns.forEach((f, j) => { const p = perK[f][i]!, rs = (h: number | null) => (h == null || p.rate == null ? null : h * p.rate); p.excessHeads = xs[j]!; p.idleCost = rs(xs[j]!); p.shortCost = rs(short[j]!); });
      }
    });
    for (const k of KEYS) {
      const per = perK[k], sum = (f: (p: (typeof per)[number]) => number | null) => sumSites(per.map(f));
      const cost = sum((p) => p.cost), txn = sum((p) => p.txn);
      cells[k] = { heads: sum((p) => p.heads), neededHeads: sum((p) => p.neededHeads), cost, neededCost: sum((p) => p.neededCost), txn, perTxn: perTxn(sum((p) => p.covered), txn), projected: sum((p) => p.projected), planHeads: sum((p) => p.planHeads),
        excessHeads: sum((p) => p.excessHeads), idleCost: sum((p) => p.idleCost), shortCost: sum((p) => p.shortCost) };
    }
    for (const fn of FNS) {
      const cell = cells[fn];
      if (cell.cost == null || cell.txn == null || cell.idleCost == null) continue;
      sites.forEach((site, i) => {
        const p = perK[fn][i]!;
        const norm = plan.norm.get(`${fn}|${site}|${d}`)!;
        const days = adhoc.get(`${fn}|${site}|${cb.mOf(d)}`);
        const held = norm.heldUnits == null ? null : norm.heldUnits / norm.uph! * p.rate!;
        const workCost = days == null ? null : days / daysIn(d) * p.rate!;
        // Retail's rulebook plan is awaiting validation. Never infer a planning charge from it.
        const volume = fn === "b2b_retail" || p.planHeads == null ? null : (p.planHeads - p.neededHeads!) * p.rate!;
        allocations[fn].push({ day: d, ...extraBreakdown(p.idleCost!, held, workCost, volume) });
      });
    }
    // total needed = the 7 functions' needed heads + support as it was, only when every function's is known; total excess = Σ functions'
    const t = cells.total, sup = cells.support;
    t.neededHeads = sumAll([...FNS.map((f) => cells[f].neededHeads), sup.heads]);
    t.neededCost = sumAll([...FNS.map((f) => cells[f].neededCost), sup.cost]);
    t.planHeads = sumAll([...FNS.map((f) => cells[f].planHeads), sup.heads]);
    t.excessHeads = sumAll(FNS.map((f) => cells[f].excessHeads));
    t.idleCost = sumAll(FNS.map((f) => cells[f].idleCost));
    t.shortCost = sumAll(FNS.map((f) => cells[f].shortCost));
    rows[d] = cells;
  }
  const pay = sites.flatMap((site) => months.map((month) => { const m = cb.monthCost.get(`${site}|${month}`); return { site, month, basis: m?.basis ?? null, rate: m?.rate ?? null }; }));
  return { pay, days, rows, deploys, allocations, inventory };
}

/** Deployments per day, receiving site and department pair (attendance strings mapped through mp_site_map / mp_func_map). */
export const deploymentsFor = (sites: Site[], from: string, to: string) =>
  q<Deploy>(`select d.day::text as day, sm.warehouse as site, coalesce(ff.department, d.from_func) as "fromDept", coalesce(tf.department, d.to_func) as "toDept", sum(d.heads)::float8 as heads
     from mp_deploy_daily d join mp_site_map sm on sm.site = d.to_site left join mp_func_map ff on ff.func = d.from_func left join mp_func_map tf on tf.func = d.to_func
     where d.day between $1 and $2 and sm.warehouse = any($3::text[]) group by 1, 2, 3, 4 order by 1, 2, 3, 4`, [from, to, sites]);

/** Plan heads per department × shift for a site-day (what the attendance app staffs to): Σ its functions' plan heads, split by the department's Day / Night mix of present
 *  heads over the 14 days before. A function without a projection or norm makes its department's need null. */
export async function planFor(site: Site, day: string): Promise<{ dept: string; shift: "Day" | "Night"; needed: number | null }[]> {
  const [plan, mix] = await Promise.all([
    planHeadsBy([site], day, day, [monthStart(day)]),
    q<{ dept: string; shift: string; heads: number }>(`select coalesce(fm.department, d.func) as dept, d.shift, sum(d.heads)::float8 as heads
       from mp_daily_shift d join mp_site_map sm on sm.site = d.site and sm.warehouse = $1 left join mp_func_map fm on fm.func = d.func
       where d.day between $2 and $3 group by 1, 2`, [site, addDays(day, -14), addDays(day, -1)]),
  ]);
  const depts = [...new Set(FNS.map((f) => OVERVIEW_FN[f].dept))];
  return depts.flatMap((dept) => {
    const need = sumAll(FNS.filter((f) => OVERVIEW_FN[f].dept === dept).map((f) => plan.get(`${f}|${site}|${day}`) ?? null));
    const h = (s: string) => mix.filter((m) => m.dept === dept && m.shift === s).reduce((a, m) => a + m.heads, 0);
    const split = need == null ? null : shiftSplit(need, { Day: h("Day"), Night: h("Night") });
    return (["Day", "Night"] as const).map((shift) => ({ dept, shift, needed: split ? split[shift] : null }));
  });
}
