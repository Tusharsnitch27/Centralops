import "server-only";
import { requireCostControl } from "../auth/grants";
import { q } from "../db";
import { addDays, monthStart, today } from "@/lib/dates";
import { dayOnDay } from "./dayOnDay";
import { crossZone } from "./retail";
import { categoryView } from "./category";
import { excessOver, splitSavings } from "./math";
import { FN_LABEL } from "./overview";
import { OVERVIEW_FN, sumAll } from "./overviewMath";
import { functionView } from "./view";
import { memo } from "./sources";
import type { FnKey, FnSite } from "./types";

/** One row of the overview's "Where to save": ₹ a month (null = needs input) and the function page where the number lives. */
export type Lever = { label: string; rupees: number | null; fn: FnKey; note?: string };

const FNS = Object.keys(OVERVIEW_FN) as FnKey[];

/** Levers for the last full month, ₹ a month, biggest first; needs-input rows last. A source with no number drops its row. */
export async function savingsLevers(site: FnSite): Promise<Lever[]> {
  await requireCostControl(); // Cost Control entitlement: every page loader checks, not only the page
  try { return await cached(site, monthStart(today())); } catch (e) { console.error("[levers]", e instanceof Error ? e.message : e); return []; }
}

/** Memo by site and the month (so the last full month rolls over); a failed build is dropped and retried, not cached. */
const cached = memo((site: FnSite, _month: string) => build(site));

/** A source that fails drops only its rows. */
const safe = <T,>(name: string, p: Promise<T>) => p.catch((e) => { console.error(`[levers] ${name}`, e instanceof Error ? e.message : e); return null; });

async function build(site: FnSite): Promise<Lever[]> {
  const to = addDays(monthStart(today()), -1), from = monthStart(to), sites = site === "Both" ? ["South", "North"] : [site];
  const [dod, view, cz, cats, cps] = await Promise.all([
    safe("dayOnDay", dayOnDay(site, from, to)), safe("scenario", functionView("b2b_retail", site, "month")), safe("crossZone", crossZone(site, [from])),
    Promise.all((["b2c_shopify", "b2c_marketplace"] as const).map((fn) => safe(`category ${fn}`, categoryView(fn, site, [from])))),
    safe("splitting", q<{ orders: number | null; packages: number | null; cps: number | null }>(
      `select sum(c.value) filter (where c.metric = 'orders')::float8 as orders, sum(c.value) filter (where c.metric = 'packages')::float8 as packages,
         (select (sum(cost) filter (where type = 'FWD') / nullif(sum(awbs) filter (where type = 'FWD'), 0))::float8 from lg_b2c_month m where m.month = $2::date) as cps
       from fn_category_month c where c.stream = 'B2C Shopify' and c.category = '(all)' and c.metric in ('orders', 'packages') and c.site = any($1::text[]) and c.month = $2::date`, [sites, from])),
  ]);
  const out: Lever[] = [];
  // one row per department: functions sharing a pool (B2C / B2B Forward) are one team, so their (cost − ideal) is summed per day
  if (dod) for (const dept of new Set(FNS.map((f) => OVERVIEW_FN[f].dept))) {
    const pool = FNS.filter((f) => OVERVIEW_FN[f].dept === dept), sum = (d: string, k: "heads" | "idealHeads" | "cost" | "idealCost") => sumAll(pool.map((f) => dod.rows[d]![f][k]));
    const e = excessOver(dod.days.map((d) => ({ heads: sum(d, "heads"), idealHeads: sum(d, "idealHeads"), cost: sum(d, "cost"), idealCost: sum(d, "idealCost") })));
    if (e && e.rupees > 0) out.push({ label: `Excess heads · ${pool.length > 1 ? dept : FN_LABEL(pool[0]!)} (≈ ${Math.round(e.heads)} heads a day)`, rupees: e.rupees, fn: pool[0]! });
  }
  const nd = view?.scenario?.needed.find((x) => x.key.slice(0, 7) === from.slice(0, 7));
  if (nd?.asIsCost != null && nd.cost != null) out.push({ label: "Rulebook staffing", rupees: nd.asIsCost - nd.cost, fn: "b2b_retail" });
  if (cz?.byMonth[from] != null) out.push({ label: "B2B cross-zone freight", rupees: cz.byMonth[from], fn: "b2b_retail" });
  if (cz?.eastWest.rupees != null) out.push({ label: "B2B East / West freight", rupees: cz.eastWest.rupees, fn: "b2b_retail" });
  (["b2c_shopify", "b2c_marketplace"] as const).forEach((fn, i) => {
    const p = cats[i]?.courier?.premium[cats[i]!.courier!.months.indexOf(from)] ?? null;
    if (p != null) out.push({ label: `Long-tail courier premium · ${FN_LABEL(fn)}`, rupees: p, fn });
  });
  const s = cps?.[0];
  if (s?.orders && s.packages && s.cps != null) { const x = splitSavings(s.orders, s.packages, s.cps); if (x.rupees > 0) out.push({ label: `B2C order splitting (${Math.round(x.extra).toLocaleString("en-IN")} extra shipments)`, rupees: x.rupees, fn: "b2c_shopify" }); }
  out.splice(0, out.length, ...out.filter((l) => l.rupees! > 0));
  out.sort((a, b) => b.rupees! - a.rupees!);
  return [...out,
    { label: "Own vehicle, Delhi — needs the vehicle's monthly cost", rupees: null, fn: "b2b_retail" },
    { label: "Credit notes — needs the credit-note file by courier", rupees: null, fn: "b2c_shopify", note: "≈ 6 % of B2C freight in Oct" }];
}
