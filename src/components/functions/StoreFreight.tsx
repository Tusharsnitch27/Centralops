import type { ReactNode } from "react";
import { lrGroups, zoneLanes, type LgSite, type LrGroup } from "@/server/aop/lgAnalysis";
import { billedIn, lrSum, lrUsable, ownMissing, per } from "@/server/aop/lgMath";
import { dearerWh } from "@/server/functions/math";
import { addMonths, fmtMonth, fmtMonths } from "@/lib/dates";
import { inr, inrFull } from "@/lib/format";
import { Bar, n0, Note, pc, r2, Table } from "./Freight";
import { LineTrend } from "./LineTrend";

type LaneSite = "South" | "North";
const add = <T,>(rs: T[], f: (r: T) => number | null) => rs.reduce((a, r) => a + (f(r) ?? 0), 0);
const ORDERS = ["Retail fresh allocation", "Retail replenishment"];
/** Store freight by purpose. Accessories and unlabelled LRs count only when they went to a store: a destination with a store region, so not a warehouse, HQ or a vendor. */
export const purposeOf = (r: LrGroup) => (ORDERS.includes(r.purpose) || r.purpose === "New store opening" ? r.purpose : !r.toStore ? null : r.purpose === "Accessories and non-trading" ? r.purpose : r.purpose === "To review" ? "Other" : null);

/** Store orders sent from the other warehouse, against the home warehouse's rate. Each month at its own rates, then added up. */
export function CrossZone({ lanes, months, period }: { lanes: Awaited<ReturnType<typeof zoneLanes>>; months: string[]; period: string }) {
  const routes = months.flatMap((m) => {
    const lane = (s: LaneSite, z: string) => lanes.find((l) => l.month === m && l.site === s && l.zone === z);
    return ["EAST", "NORTH", "SOUTH", "WEST"].filter((z) => lanes.some((l) => l.month === m && l.zone === z)).map((z) => {
      const q = { South: lane("South", z)?.qty ?? 0, North: lane("North", z)?.qty ?? 0 }, rt = { South: per(lane("South", z)?.freight, q.South), North: per(lane("North", z)?.freight, q.North) };
      const home: LaneSite | null = z === "SOUTH" ? "South" : z === "NORTH" ? "North" : null, d = home ? null : dearerWh(rt, q), base: LaneSite | null = home ?? d?.cheaper ?? null, away: LaneSite | null = base && (base === "South" ? "North" : "South");
      const items = away ? q[away] : 0, extra = home ? (!items ? 0 : rt.South == null || rt.North == null ? null : items * (rt[away!]! - rt[home]!)) : d && (d.cheaper ? d.rupees : 0);
      return { z: z[0] + z.slice(1).toLowerCase(), home, away, base, items, paid: away && items ? items * (rt[away] ?? 0) : 0, at: base && items ? items * (rt[base] ?? 0) : 0, extra };
    });
  }), routeSum = !routes.length || routes.some((x) => x.extra == null) ? null : add(routes, (x) => x.extra);
  const route = [...Map.groupBy(routes, (x) => `${x.z}|${x.away}`)].map(([, xs]) => ({ ...xs[0]!, items: add(xs, (x) => x.items), paid: add(xs, (x) => x.paid), at: add(xs, (x) => x.at), extra: xs.some((x) => x.extra == null) ? null : add(xs, (x) => x.extra) })).sort((x, y) => x.z.localeCompare(y.z));
  const otherZ = lanes.filter((l) => !["NORTH", "SOUTH", "EAST", "WEST"].includes(l.zone));
  return (
      <section className="card mb-3"><div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 px-4 py-3"><div><h2 className="font-semibold">Cross-zone freight, {period}</h2><p className="mt-0.5 text-[12.5px] text-ink-3">Store orders sent from the other warehouse, against the home warehouse’s rate to the same region. Both sites, carriers only.</p></div>
        <p className="whitespace-nowrap text-[12.5px] text-ink-3"><span title={inrFull(routeSum)} className="text-[18px] font-semibold tabular text-ink">{routeSum == null ? "Not known" : inr(routeSum)}</span> {routeSum == null ? "" : routeSum >= 0 ? "extra" : "less"}</p></div>
        <Table label="Cross-zone freight" min={860} left={[1]} head={["Store region", "Sent from", "Items", "Rate paid", "Rate from the other site", "Extra freight"]} rows={route.map((x) => [x.z, !x.away ? "Same rate from both sites" : x.home ? (x.items ? `${x.away}. Home is ${x.home}` : `${x.home} only`) : `${x.away}. ${x.base} costs less`,
          x.items ? n0(x.items) : "—", r2(per(x.paid, x.items)), r2(per(x.at, x.items)), x.extra == null ? "Not known" : x.extra ? inrFull(x.extra) : "—"])} />
        <Note>East and West have no home warehouse, so they count only what the costlier site sent.{otherZ.length ? ` ${n0(add(otherZ, (l) => l.lrs))} LRs go to stores without a region and aren’t compared.` : ""}</Note></section>
  );
}

/** B2B Retail's freight, moved here from Logistics: store orders month on month, then the billed months in the dates picked by purpose and across zones. `children` sit between the two. */
export async function StoreFreight({ site, window, children }: { site: LgSite; window: string[]; children?: ReactNode }) {
  const every = await lrGroups(), all = [...new Set(every.map((r) => r.month))].sort(), { months, before } = billedIn(window, all, addMonths);
  if (!months.length) return children;
  const lanes = await zoneLanes(months), now = fmtMonths(months), was = before.length ? fmtMonths(before) : "Before", scope = site === "Both" ? "Both sites" : site;
  const rows = every.filter((r) => (site === "Both" || r.site === site) && purposeOf(r)), sites = site === "Both" ? ["South", "North"] : [site];
  const inM = (ms: string[], p?: string) => rows.filter((r) => ms.includes(r.month) && (!p || purposeOf(r) === p)), cur = lrSum(inM(months));
  const shown = (a: ReturnType<typeof lrSum>) => (lrUsable(a) ? r2(a.rate) : "—");
  const line = (k: ReactNode, a: typeof cur, b: typeof cur) => [k, n0(a.lrs), a.items ? n0(a.items) : "—", <>{inrFull(a.freight)}{a !== cur && <Bar v={a.freight} max={cur.freight} />}</>, shown(a), shown(b), pc(a.one)];
  const gone = ownMissing(rows, all);
  const purposes = [...new Set(inM(months).map((r) => purposeOf(r)!))].map((p) => ({ p, a: lrSum(inM(months, p)), b: lrSum(inM(before, p)) })).sort((x, y) => y.a.freight - x.a.freight);
  return <div id="freight" className="scroll-mt-28">
    <section aria-label="Freight per item, store orders" className="card mb-3 px-4 py-3"><h2 className="font-semibold">Freight per item, store orders</h2>
      <p className="mb-2 mt-0.5 text-[12.5px] text-ink-3">Every billed month, {scope}. Fresh allocation and replenishment.{site !== "North" && ` South includes own vehicle at its running cost${gone.length ? `, except ${fmtMonths(gone)}` : ""}.`}</p>
      <LineTrend unit="rs" lines={sites} picked={fmtMonth(months.at(-1)!)} data={all.map((m) => ({ label: fmtMonth(m), v: Object.fromEntries(sites.map((s) => [s, lrSum(rows.filter((r) => r.month === m && r.site === s && ORDERS.includes(r.purpose))).rate])), note: `${inrFull(add(inM([m]).filter((r) => ORDERS.includes(r.purpose)), (r) => r.freight))} billed` }))} /></section>
    {children}
    <section className="card mb-3"><div className="px-4 py-3"><h2 className="font-semibold">Store freight by purpose, {now}</h2><p className="mt-0.5 text-[12.5px] text-ink-3">{scope}. Only what went to retail stores.</p></div>
      <Table label="Store freight by purpose" min={760} head={["Purpose", "LRs", "Items", "Billed", "Per item", was, "One-box LRs"]} rows={purposes.map((x) => line(x.p, x.a, x.b))} total={line("Total", cur, lrSum(inM(before)))} /></section>
    <CrossZone lanes={lanes} months={months} period={now} />
  </div>;
}
