import "server-only";
import { lrGroups, b2cRows, rvpRows } from "../aop/lgAnalysis";
import { per } from "../aop/lgMath";
import { q } from "../db";
import { memo } from "../memo";
import { addMonths, fmtMonth } from "@/lib/dates";
import type { FnKey, FnSite, Freight, FreightMonth } from "./types";

const RETAIL = ["Retail fresh allocation", "Retail replenishment"];
const sum = <T,>(rs: T[], f: (r: T) => number | null) => rs.reduce((a, r) => a + (f(r) ?? 0), 0);
const total = (m: Pick<FreightMonth, "fwd" | "rto" | "ret">) => (m.fwd == null ? null : m.fwd + (m.rto ?? 0) + (m.ret ?? 0));

/**
 * What carriers billed for one unit sent out, forward and returns apart (pre-tax, before credit notes). Return charges are spread over the units sent, so the parts add up:
 *  B2B Retail       ₹ per item: fresh allocation and replenishment LRs, the Logistics page's lead rate; store return pickups, All India only
 *  B2C Shopify      ₹ per forward AWB: every B2C courier bill (they name neither a channel nor a warehouse)
 *  B2B Marketplace  ₹ per item dispatched: the files count boxes, so items come from the Processed feed
 * A month without a bill after the last billed one takes that month's rate and says so (`from`). An earlier gap stays blank.
 */
export const freightCost = memo(async (fn: FnKey, site: FnSite, months: string[]): Promise<Freight | null> => {
  const rows: FreightMonth[] = [], notes: string[] = [];
  let unit: Freight["unit"] = "item", ret: string | null = "Store returns", rto = false;
  const push = (month: string, p: Pick<FreightMonth, "fwd" | "rto" | "ret" | "billed" | "perReturn" | "perRto">) => rows.push({ month, ...p, total: total(p), from: null });
  if (fn === "b2b_retail") {
    const [lrs, rvp] = await Promise.all([lrGroups(), rvpRows()]);
    for (const [month, all] of Map.groupBy(lrs.filter((r) => RETAIL.includes(r.purpose) && (site === "Both" || r.site === site)), (r) => r.month)) {
      const items = sum(all, (r) => r.ratedQty), priced = sum(all, (r) => r.ratedLrs) >= 0.95 * (sum(all, (r) => r.lrs) - sum(all, (r) => r.ownLrs)); // as Logistics: no rate on patchy bills
      const back = site === "Both" ? rvp.filter((r) => r.month === month && r.flow === "Store returns" && r.amount != null) : [], cost = back.length ? sum(back, (r) => r.amount) : null;
      push(month, { fwd: priced ? per(sum(all, (r) => r.ratedFreight), items) : null, rto: null, ret: per(cost, items), billed: sum(all, (r) => r.freight) + (cost ?? 0), perRto: null, perReturn: per(cost, sum(back, (r) => r.qty)) });
    }
    if (site !== "Both") { ret = null; notes.push("Store return bills don’t name a warehouse. Choose Both to include them."); }
  } else if (fn === "b2c_shopify") {
    unit = "AWB"; ret = "Customer returns"; rto = true;
    for (const [month, all] of Map.groupBy(await b2cRows(), (r) => r.month)) {
      const t = (k: string) => { const rs = all.filter((r) => r.type === k); return { n: sum(rs, (r) => r.awbs), cost: sum(rs, (r) => r.cost) }; }, f = t("FWD"), r = t("RTO"), d = t("DTO");
      push(month, { fwd: per(f.cost, f.n), rto: per(r.cost, f.n), ret: per(d.cost, f.n), billed: sum(all, (x) => x.cost), perRto: per(r.cost, r.n), perReturn: per(d.cost, d.n) });
    }
    notes.push("All India, every B2C channel: courier bills name neither a channel nor a warehouse.");
  } else if (fn === "b2b_marketplace") {
    ret = null; rto = true;
    const [rvp, out] = await Promise.all([rvpRows(), q<{ month: string; items: number }>(`select date_trunc('month', day)::date::text as month, sum(qty)::float8 as items from wcm_stage_output where stream = 'B2B Marketplace' and event = 'dispatched' group by 1`)]);
    for (const [month, all] of Map.groupBy(rvp.filter((r) => r.flow === "Marketplace" && r.amount != null), (r) => r.month)) {
      const items = out.find((o) => o.month === month)?.items ?? null, c = (k: string) => sum(all.filter((r) => r.direction === k), (r) => r.amount);
      push(month, { fwd: per(c("FWD"), items), rto: per(c("RTO"), items), ret: null, billed: sum(all, (r) => r.amount), perRto: null, perReturn: null });
    }
    notes.push("All India: these bills don’t name a warehouse.");
  } else return null;
  rows.sort((a, b) => a.month.localeCompare(b.month));
  const last = rows.findLast((r) => r.total != null);
  if (!last) return { unit, ret, rto, months: [], latest: null, prior: null, notes };
  const firstRet = ret && rows.find((r) => r.ret != null);
  if (firstRet && months.some((m) => m < firstRet.month)) notes.push(`${ret} bills start in ${fmtMonth(firstRet.month)}, so earlier months are forward only.`);
  const late = months.filter((m) => m > last.month);
  if (late.length) notes.push(`${late.map((m) => fmtMonth(m)).join(", ")} not billed yet: lighter bars use ${fmtMonth(last.month)} rates.`);
  return { unit, ret, rto, latest: last, prior: rows.find((r) => r.month === addMonths(last.month, -1) && r.total != null) ?? null, notes,
    months: months.flatMap((m) => rows.find((r) => r.month === m) ?? (m > last.month ? [{ ...last, month: m, billed: null, from: last.month }] : [])) };
});
