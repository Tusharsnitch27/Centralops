import "server-only";
import { q } from "../db";

/**
 * S&OP › Detailed › By category, one month at a time.
 *  Outward: items dispatched per category (fn_category_month, metric 'units', Unicommerce), B2C = Shopify + marketplaces, B2B = retail stores + B2B marketplaces.
 *  Storage: average units on hand per category (wcm_inv_cat, snitch_final_inventory_wh2: the warehouse-team stock formula, pre-packs in pieces), South / North — stock is one pool, not held per channel.
 */
const B2C = ["B2C Shopify", "B2C Marketplace"], B2B = ["B2B Retail", "B2B Marketplace"];
export type CatRow = { category: string; a: number; b: number };
export type CatMix = { months: string[]; month: string | null; rows: CatRow[] };

export async function categoryMix(kind: "outward" | "storage", month: string | undefined): Promise<CatMix> {
  const months = (await q<{ m: string }>(kind === "outward"
    ? `select distinct month::text as m from fn_category_month where metric = 'units' and stream = any($1::text[]) order by 1 desc`
    : `select distinct month::text as m from wcm_inv_cat order by 1 desc`, kind === "outward" ? [[...B2C, ...B2B]] : [])).map((r) => r.m);
  const m = month && months.includes(month) ? month : months[0] ?? null;
  if (!m) return { months, month: null, rows: [] };
  const rows = await q<CatRow>(kind === "outward"
    ? `select category, coalesce(sum(value) filter (where stream = any($2::text[])), 0)::float8 as a, coalesce(sum(value) filter (where stream = any($3::text[])), 0)::float8 as b
       from fn_category_month where metric = 'units' and month = $1 group by 1`
    : `select category, coalesce(sum(avg_units) filter (where site = 'South'), 0)::float8 as a, coalesce(sum(avg_units) filter (where site = 'North'), 0)::float8 as b
       from wcm_inv_cat where month = $1 group by 1`, kind === "outward" ? [m, B2C, B2B] : [m]);
  return { months, month: m, rows: rows.filter((r) => r.a + r.b > 0).sort((x, y) => y.a + y.b - (x.a + x.b)) };
}
