import "server-only";
import { lrGroups, b2cRows, rvpRows } from "../aop/lgAnalysis";
import { billedIn, lrSum, lrUsable, ownMissing, per } from "../aop/lgMath";
import { q } from "../db";
import { memo } from "../memo";
import { requireCostScope } from "../auth/grants";
import { addMonths, fmtMonth, fmtMonths } from "@/lib/dates";
import type { FnKey, FnSite, Freight, FreightCost, FreightMonth } from "./types";

const RETAIL = ["Retail fresh allocation", "Retail replenishment"];
const sum = <T,>(rs: T[], f: (r: T) => number | null) => rs.reduce((a, r) => a + (f(r) ?? 0), 0);
const uniq = (xs: string[]) => [...new Set(xs)].sort();
const total = (m: Pick<FreightCost, "fwd" | "rto" | "ret">) => (m.fwd == null ? null : m.fwd + (m.rto ?? 0) + (m.ret ?? 0));

/**
 * What carriers billed for one unit sent out, forward and returns apart (pre-tax, before credit notes). Return charges are spread over the units sent, so the parts add up:
 *  B2B Retail       ₹ per item: fresh allocation and replenishment LRs, the Logistics page's lead rate; store return pickups, All India only
 *  B2C Shopify      ₹ per forward AWB: every B2C courier bill (they name neither a channel nor a warehouse)
 *  B2B Marketplace  ₹ per item dispatched: the files count boxes, so items come from the Processed feed
 * A month without a bill after the last billed one takes that month's rate and says so (`from`). An earlier gap stays blank.
 */
export async function freightCost(fn: FnKey, site: FnSite, months: string[]): Promise<Freight | null> {
  await requireCostScope(fn); // every page loader checks, not only the page
  return freightCostData(fn, site, months);
}
const freightCostData = memo(async (fn: FnKey, site: FnSite, months: string[]): Promise<Freight | null> => {
  const notes: string[] = [];
  let unit: Freight["unit"] = "item", ret: string | null = "Store returns", rto = false, billed: string[], own: ((ms: string[]) => string) | undefined, calc: (ms: string[]) => Omit<FreightCost, "total">;
  if (fn === "b2b_retail") {
    const [lrs, rvp] = await Promise.all([lrGroups(), rvpRows()]);
    const mine = lrs.filter((r) => RETAIL.includes(r.purpose) && (site === "Both" || r.site === site)), returns = site === "Both" ? rvp.filter((r) => r.flow === "Store returns" && r.amount != null) : [];
    billed = mine.map((r) => r.month);
    calc = (ms) => {
      const t = lrSum(mine.filter((r) => ms.includes(r.month))), items = sum(mine.filter((r) => ms.includes(r.month)), (r) => r.ratedQty), back = returns.filter((r) => ms.includes(r.month)), cost = back.length ? sum(back, (r) => r.amount) : null;
      return { fwd: lrUsable(t) ? t.rate : null, rto: null, ret: per(cost, items), billed: t.freight + (cost ?? 0), perRto: null, perReturn: per(cost, sum(back, (r) => r.qty)), retIn: uniq(back.map((r) => r.month)) };
    };
    if (site !== "North") own = (ms) => { const gone = ownMissing(mine, ms); return gone.length ? `Own vehicle isn’t counted for ${fmtMonths(gone)}: its trips or running cost aren’t loaded.` : "Own vehicle is included at its running cost."; };
    if (site !== "Both") { ret = null; notes.push("Store return bills don’t name a warehouse. Choose Both to include them."); }
  } else if (fn === "b2c_shopify") {
    unit = "AWB"; ret = "Customer returns"; rto = true;
    const rows = await b2cRows();
    billed = rows.map((r) => r.month);
    calc = (ms) => {
      const all = rows.filter((r) => ms.includes(r.month)), t = (k: string) => { const rs = all.filter((r) => r.type === k); return { n: sum(rs, (r) => r.awbs), cost: sum(rs, (r) => r.cost) }; }, f = t("FWD"), r = t("RTO"), d = t("DTO");
      return { fwd: per(f.cost, f.n), rto: per(r.cost, f.n), ret: per(d.cost, f.n), billed: sum(all, (x) => x.cost), perRto: per(r.cost, r.n), perReturn: per(d.cost, d.n), retIn: uniq(all.filter((x) => x.type === "DTO").map((x) => x.month)) };
    };
    notes.push("All India, every B2C channel: courier bills name neither a channel nor a warehouse.");
  } else if (fn === "b2b_marketplace") {
    ret = null; rto = true;
    const [rvp, out] = await Promise.all([rvpRows(), q<{ month: string; items: number }>(`select date_trunc('month', day)::date::text as month, sum(qty)::float8 as items from wcm_stage_output where stream = 'B2B Marketplace' and event = 'dispatched' group by 1`)]);
    const rows = rvp.filter((r) => r.flow === "Marketplace" && r.amount != null);
    billed = rows.map((r) => r.month);
    calc = (ms) => {
      const all = rows.filter((r) => ms.includes(r.month)), items = sum(out.filter((o) => ms.includes(o.month)), (o) => o.items) || null, k = (d: string) => sum(all.filter((r) => r.direction === d), (r) => r.amount);
      return { fwd: per(k("FWD"), items), rto: per(k("RTO"), items), ret: null, billed: sum(all, (r) => r.amount), perRto: null, perReturn: null, retIn: [] };
    };
    notes.push("All India: these bills don’t name a warehouse.");
  } else return null;
  const cost = (ms: string[]): FreightCost => { const p = calc(ms); return { ...p, total: total(p) }; };
  const rows: FreightMonth[] = uniq(billed).map((month) => ({ month, ...cost([month]), from: null })), good = rows.filter((r) => r.total != null).map((r) => r.month), last = rows.find((r) => r.month === good.at(-1));
  const pick = billedIn(months, good, addMonths), over = (ms: string[]) => (ms.length ? { ...cost(ms), months: ms } : null);
  if (last) {
    const firstRet = ret && rows.find((r) => r.ret != null);
    if (firstRet && months.some((m) => m < firstRet.month)) notes.push(`${ret} bills start in ${fmtMonth(firstRet.month)}, so earlier months are forward only.`);
    const late = months.filter((m) => m > last.month);
    if (late.length) notes.push(`${late.map((m) => fmtMonth(m)).join(", ")} not billed yet: lighter bars use ${fmtMonth(last.month)} rates.`);
  }
  return { unit, ret, rto, period: over(pick.months), prior: over(pick.before), inRange: pick.inRange, unbilled: pick.unbilled, own: own && pick.months.length ? own(pick.months) : undefined, notes,
    months: !last ? [] : months.flatMap((m) => rows.find((r) => r.month === m) ?? (m > last.month ? [{ ...last, month: m, billed: null, from: last.month }] : [])) };
});
