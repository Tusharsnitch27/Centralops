import "server-only";
import { requireCostControl } from "../auth/grants";
import { q } from "../db";
import { addDays, addMonths, monthStart } from "@/lib/dates";
import { categoryView } from "./category";
import { splitSavings } from "./math";
import { sumAll } from "./overviewMath";
import { functionView, fnWindow } from "./view";
import type { simpleRow } from "./planMath";
import type { FnRange } from "@/lib/functions";
import { heads1 } from "@/lib/format";
import type { FnKey, FnSite, FnMode } from "./types";

/** One row of the overview's "Where to save": ₹ a month (null = needs input) and the function page where the number lives. */
export type Lever = { label: string; rupees: number | null; fn: FnKey; note?: string };

/** A source that fails drops only its rows. */
const safe = <T,>(name: string, p: Promise<T>) => p.catch((e) => { console.error(`[levers] ${name}`, e instanceof Error ? e.message : e); return null; });

/** Reuse the visible function rows. A monthly bill cannot price an arbitrary slice of a month. */
export async function savingsLevers(site: FnSite, mode: FnMode, range: FnRange | undefined,
  rows: (ReturnType<typeof simpleRow> & { fn: FnKey })[]): Promise<Lever[]> {
  await requireCostControl();
  const { from, to, months } = fnWindow(mode, range);
  const out: Lever[] = [];
  for (const row of rows) {
    if (row.over != null && row.over > 0) {
      out.push({ fn: row.fn, rupees: row.over, label: `Staff above plan · ${heads1(row.actualHeads! - row.planHeads!)} people a day` });
    }
  }
  const retail = await safe("scenario", functionView("b2b_retail", site, mode, range));
  const scenario = retail?.scenario;
  if (scenario) {
    out.push({ label: "Store order timing", rupees: scenario.deltaManpower, fn: "b2b_retail", note: "Scenario overlaps with Retail staffing. Count once." });
    out.push({ label: "Cross-zone freight", rupees: scenario.deltaFreight, fn: "b2b_retail" });
  }
  if (from === monthStart(from) && to === addDays(addMonths(monthStart(to), 1), -1)) {
    const sites = site === "Both" ? ["South", "North"] : [site];
    const splits = await safe("splitting", q<{ m: string; orders: number; packages: number; cps: number | null }>(
      `select c.month::text as m, sum(c.value) filter (where c.metric = 'orders')::float8 as orders,
        sum(c.value) filter (where c.metric = 'packages')::float8 as packages,
        (select sum(cost)::float8 / nullif(sum(awbs) filter (where type = 'FWD'), 0) from lg_b2c_month where month = c.month) as cps
       from fn_category_month c where c.stream = 'B2C Shopify' and c.category = '(all)' and c.metric in ('orders', 'packages')
       and c.site = any($1::text[]) and c.month = any($2::date[]) group by c.month`, [sites, months]));
    const amount = sumAll(months.map(m => {
      const row = splits?.find(x => x.m === m);
      return row?.orders && row.packages && row.cps != null ? splitSavings(row.orders, row.packages, row.cps).rupees : null;
    }));
    out.push({ fn: "b2c_shopify", label: "Split orders at billed cost per forward AWB", rupees: amount, note: "May overlap with packaging." });
    for (const fn of ["b2c_shopify", "b2c_marketplace"] as const) {
      const courier = (await safe("category", categoryView(fn, site, months)))?.courier;
      if (site === "Both" && courier && !courier.unpriced) out.push({ fn, label: "Non-apparel packaging above apparel", rupees: sumAll(months.map(m => courier.premium[courier.months.indexOf(m)] ?? null)) });
    }
  }
  return out.filter(l => l.rupees == null || l.rupees > 0).sort((a, b) => (b.rupees ?? -1) - (a.rupees ?? -1));
}
