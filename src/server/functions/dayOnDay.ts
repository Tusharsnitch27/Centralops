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
import { idealDayHeads, idleHeads, shiftSplit, sumSites } from "./planMath";
import type { FnKey, FnSite } from "./types";

const SITES: Site[] = ["South", "North"];
const FNS = Object.keys(OVERVIEW_FN) as FnKey[];
const KEYS: Key[] = [...FNS, "support", "total"];
const mk = (d: string) => d.slice(0, 7);

/** ideal = the heads that day's items handled needed at the norm (items ÷ units per head + the crew's daily presence); plan = the same for the
 *  day's projection — what the attendance app staffs to. Both cost the site-month rate, as actual. */
export type DodCell = { heads: number | null; idealHeads: number | null; cost: number | null; idealCost: number | null; txn: number | null; perTxn: number | null; projected: number | null; planHeads: number | null;
  idleHeads: number | null; idleCost: number | null }; // idle = max(0, heads − idealHeads) per site-day (planMath.idleHeads), × that site-month's rate
export type Deploy = { day: string; site: Site; fromDept: string; toDept: string; heads: number };
export type DodData = { days: string[]; rows: Record<string, Record<Key, DodCell>>; deploys: Deploy[] };

const monthsOf = (from: string, to: string) => { const ms: string[] = []; for (let m = monthStart(from); m <= to; m = addMonths(m, 1)) ms.push(m); return ms; };

/** Per function × site × day: plan heads (that day's projection ÷ units per head + the minimum crew's daily presence, crew × 23 ÷ days in month),
 *  and the units per head and crew presence the ideal is sized with. */
async function planHeadsBy(sites: Site[], from: string, to: string, months: string[], proj?: Map<string, number | null>) {
  const out = new Map<string, number | null>(), norm = new Map<string, { uph: number | null; crew: number }>(); // `${fn}|${site}|${day}`
  await Promise.all(FNS.map(async (fn) => {
    const [rows, n] = await Promise.all([dailyRows(fn, from, to, sites), norms(fn, months, sites)]);
    for (const r of rows) {
      const crew = (crewOf(fn, r.site) ?? 0) * WD / daysIn(r.day), uph = n.uph[`${r.site}|${mk(r.day)}`] ?? null, k = `${fn}|${r.site}|${r.day}`;
      out.set(k, idealDayHeads(r.projected, uph, crew));
      norm.set(k, { uph, crew });
      proj?.set(k, r.projected);
    }
  }));
  return Object.assign(out, { norm });
}

/** Actual vs ideal heads and ₹ per function per day. ₹ = heads × the site-month rate (costBase), ₹ per item only over covered days (the Overview's rule). */
export async function dayOnDay(site: FnSite, from: string, to: string): Promise<DodData> {
  await requireCostControl(); // Cost Control entitlement: every page loader checks, not only the page
  const sites = site === "Both" ? SITES : [site], months = monthsOf(from, to);
  const proj = new Map<string, number | null>();
  const [cb, ideal, deploys] = await Promise.all([costBase(sites, from, to, months), planHeadsBy(sites, from, to, months, proj), deploymentsFor(sites, from, to)]);
  const days: string[] = [], rows: DodData["rows"] = {};
  for (let d = from; d <= to; d = addDays(d, 1)) {
    days.push(d);
    const cells = {} as Record<Key, DodCell>;
    for (const k of KEYS) {
      const per = sites.map((s) => {
        const c = cb.at(s, d)[k], rate = cb.monthCost.get(`${s}|${cb.mOf(d)}`)?.rate ?? null, h = cb.costedHeads(k, s, d); // h: covered-day rule, for ₹ per item only
        const fnRow = k !== "support" && k !== "total", nm = fnRow ? ideal.norm.get(`${k}|${s}|${d}`) : undefined;
        const ih = c.txn == null || !nm?.uph ? null : c.txn / nm.uph + nm.crew; // the items handled that day at the norm (none handled → the crew)
        const ph = fnRow ? ideal.get(`${k}|${s}|${d}`) ?? null : null, idle = idleHeads(c.heads, ih);
        return { heads: c.heads, txn: c.txn, cost: c.heads == null || rate == null ? null : c.heads * rate, covered: h == null || rate == null ? null : h * rate, idealHeads: ih, idealCost: ih == null || rate == null ? null : ih * rate, planHeads: ph,
          idleHeads: idle, idleCost: idle == null || rate == null ? null : idle * rate,
          projected: k === "support" || k === "total" ? null : proj.get(`${k}|${s}|${d}`) ?? null };
      });
      const sum = (f: (p: (typeof per)[number]) => number | null) => sumSites(per.map(f));
      const cost = sum((p) => p.cost), txn = sum((p) => p.txn);
      cells[k] = { heads: sum((p) => p.heads), idealHeads: sum((p) => p.idealHeads), cost, idealCost: sum((p) => p.idealCost), txn, perTxn: perTxn(sum((p) => p.covered), txn), projected: sum((p) => p.projected), planHeads: sum((p) => p.planHeads),
        idleHeads: sum((p) => p.idleHeads), idleCost: sum((p) => p.idleCost) };
    }
    // total ideal = the 7 functions' ideals + support as it was, only when every function's ideal is known
    const t = cells.total, sup = cells.support;
    t.idealHeads = sumAll([...FNS.map((f) => cells[f].idealHeads), sup.heads]);
    t.idealCost = sumAll([...FNS.map((f) => cells[f].idealCost), sup.cost]);
    t.planHeads = sumAll([...FNS.map((f) => cells[f].planHeads), sup.heads]);
    rows[d] = cells;
  }
  return { days, rows, deploys };
}

/** Deployments per day, receiving site and department pair (attendance strings mapped through mp_site_map / mp_func_map). */
export const deploymentsFor = (sites: Site[], from: string, to: string) =>
  q<Deploy>(`select d.day::text as day, sm.warehouse as site, coalesce(ff.department, d.from_func) as "fromDept", coalesce(tf.department, d.to_func) as "toDept", sum(d.heads)::float8 as heads
     from mp_deploy_daily d join mp_site_map sm on sm.site = d.to_site left join mp_func_map ff on ff.func = d.from_func left join mp_func_map tf on tf.func = d.to_func
     where d.day between $1 and $2 and sm.warehouse = any($3::text[]) group by 1, 2, 3, 4 order by 1, 2, 3, 4`, [from, to, sites]);

/** Heads needed per department × shift for a site-day: Σ its functions' ideal heads, split by the department's Day / Night mix of present
 *  heads over the 14 days before. A function without a projection or norm makes its department's need null. */
export async function planFor(site: Site, day: string): Promise<{ dept: string; shift: "Day" | "Night"; needed: number | null }[]> {
  const [ideal, mix] = await Promise.all([
    planHeadsBy([site], day, day, [monthStart(day)]),
    q<{ dept: string; shift: string; heads: number }>(`select coalesce(fm.department, d.func) as dept, d.shift, sum(d.heads)::float8 as heads
       from mp_daily_shift d join mp_site_map sm on sm.site = d.site and sm.warehouse = $1 left join mp_func_map fm on fm.func = d.func
       where d.day between $2 and $3 group by 1, 2`, [site, addDays(day, -14), addDays(day, -1)]),
  ]);
  const depts = [...new Set(FNS.map((f) => OVERVIEW_FN[f].dept))];
  return depts.flatMap((dept) => {
    const need = sumAll(FNS.filter((f) => OVERVIEW_FN[f].dept === dept).map((f) => ideal.get(`${f}|${site}|${day}`) ?? null));
    const h = (s: string) => mix.filter((m) => m.dept === dept && m.shift === s).reduce((a, m) => a + m.heads, 0);
    const split = need == null ? null : shiftSplit(need, { Day: h("Day"), Night: h("Night") });
    return (["Day", "Night"] as const).map((shift) => ({ dept, shift, needed: split ? split[shift] : null }));
  });
}
