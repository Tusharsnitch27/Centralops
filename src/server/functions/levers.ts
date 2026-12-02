import "server-only";
import { q } from "../db";
import { addDays, monthStart, today } from "@/lib/dates";
import { dayOnDay } from "./dayOnDay";
import { crossZone } from "./retail";
import { categoryView } from "./category";
import { excessOver, splitSavings } from "./math";
import { FN_LABEL } from "./overview";
import { OVERVIEW_FN } from "./overviewMath";
import { fnWindow, functionView } from "./view";
import type { FnKey, FnSite } from "./types";

/** One row of the overview's "Where to save": ₹ a month (null = needs input) and the function page where the number lives. */
export type Lever = { label: string; rupees: number | null; fn: FnKey; note?: string };

const last = (xs: (number | null)[]) => xs.filter((x): x is number => x != null).at(-1) ?? null;
const FNS = Object.keys(OVERVIEW_FN) as FnKey[];

/** Levers for the last full month, ₹ a month, biggest first; needs-input rows last. A source with no number drops its row. */
export async function savingsLevers(site: FnSite): Promise<Lever[]> {
  const to = addDays(monthStart(today()), -1), from = monthStart(to), win = fnWindow("month").months, sites = site === "Both" ? ["South", "North"] : [site];
  const [dod, view, cz, cats, cps] = await Promise.all([
    dayOnDay(site, from, to), functionView("b2b_retail", site, "month"), crossZone(site, win),
    Promise.all((["b2c_shopify", "b2c_marketplace"] as const).map((fn) => categoryView(fn, site, win))),
    q<{ month: string; orders: number | null; packages: number | null; cps: number | null }>(
      `select c.month::text as month, sum(c.value) filter (where c.metric = 'orders')::float8 as orders, sum(c.value) filter (where c.metric = 'packages')::float8 as packages,
         (select (sum(cost) / nullif(sum(awbs) filter (where type = 'FWD'), 0))::float8 from lg_b2c_month m where m.month = c.month) as cps
       from fn_category_month c where c.stream = 'B2C Shopify' and c.category = '(all)' and c.metric in ('orders', 'packages') and c.site = any($1::text[]) group by 1 order by 1`, [sites]),
  ]);
  const out: Lever[] = [];
  for (const fn of FNS) {
    const e = excessOver(dod.days.map((d) => dod.rows[d][fn]));
    if (e && e.rupees > 0) out.push({ label: `Excess heads · ${FN_LABEL(fn)} (≈ ${Math.round(e.heads)} heads a day)`, rupees: e.rupees, fn });
  }
  const sc = view.scenario, months = sc?.points.length || 1, priced = Object.values(cz.byMonth).filter((x) => x != null).length || 1;
  if (sc?.deltaManpower != null) out.push({ label: "Rulebook staffing", rupees: sc.deltaManpower / months, fn: "b2b_retail" });
  if (sc?.deltaFreight != null) out.push({ label: "B2B cross-zone freight", rupees: sc.deltaFreight / months, fn: "b2b_retail" });
  if (cz.eastWest.rupees != null) out.push({ label: "B2B East / West freight", rupees: cz.eastWest.rupees / priced, fn: "b2b_retail" });
  (["b2c_shopify", "b2c_marketplace"] as const).forEach((fn, i) => {
    const p = last(cats[i]?.courier?.premium ?? []);
    if (p != null) out.push({ label: `Long-tail courier premium · ${FN_LABEL(fn)}`, rupees: p, fn });
  });
  const s = cps.filter((r) => r.orders && r.packages && r.cps != null).at(-1);
  if (s) { const x = splitSavings(s.orders!, s.packages!, s.cps!); if (x.rupees > 0) out.push({ label: `B2C order splitting (${Math.round(x.extra).toLocaleString("en-IN")} extra shipments)`, rupees: x.rupees, fn: "b2c_shopify" }); }
  out.sort((a, b) => b.rupees! - a.rupees!);
  return [...out,
    { label: "Own vehicle, Delhi — needs the vehicle's monthly cost", rupees: null, fn: "b2b_retail" },
    { label: "Credit notes — needs the credit-note file by courier", rupees: null, fn: "b2c_shopify", note: "≈ 6 % of B2C freight in Oct" }];
}
