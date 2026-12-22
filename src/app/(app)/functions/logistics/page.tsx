import type { ReactNode } from "react";
import { EmptyState, NoAccess } from "@/components/ui";
import { AopHeader, carry, pickedMonth } from "@/components/aop/AopNav";
import { ExpandRow } from "@/components/functions/ExpandRow";
import { Bar, Drivers, FreightTiles, More, Mores, n0, Note, pc, r2, Table } from "@/components/functions/Freight";
import { LineTrend } from "@/components/functions/LineTrend";
import { FilterRow, type Pick } from "@/components/functions/FilterRow";
import { entitledUser } from "@/server/auth/grants";
import { listCycles, resolveCycle } from "@/server/aop/model";
import { b2cRows, categoryRows, lrGroups, oneBoxSlab, orderGaps, pendingRows, reviewTypes, rvpRows, shippedRows, storeTop, unpricedLrs, zoneLanes, type LgSite, type LrGroup } from "@/server/aop/lgAnalysis";
import { b2cBridge, per, priceBridge, thinForward, type CourierRow } from "@/server/aop/lgMath";
import { dearerWh } from "@/server/functions/math";
import { addMonths, fmtMonth } from "@/lib/dates";
import { inr, inrFull } from "@/lib/format";

export const metadata = { title: "Cost Control · Logistics" };
type Many = string | string[] | undefined;
type SP = { cycle?: string; site?: string; month?: string; from?: string; to?: string; mode?: string; view?: string; carrier?: Many; purpose?: Many; label?: Many; how?: Many; direction?: Many };
const VIEWS = [["b2c", "B2C"], ["b2b", "B2B dispatch"], ["returns", "Store returns"], ["marketplace", "Marketplace"]] as const;
type View = (typeof VIEWS)[number][0];
const many = (v: Many) => [v ?? []].flat().filter(Boolean);
const uniq = (xs: string[]) => [...new Set(xs)].sort();
const add = <T,>(rs: T[], f: (r: T) => number | null) => rs.reduce((a, r) => a + (f(r) ?? 0), 0);
const known = <T,>(rs: T[], f: (r: T) => number | null) => { const xs = rs.map(f).filter((x) => x != null); return xs.length ? xs.reduce((a, x) => a + x, 0) : null; };
const DIR: Record<string, string> = { FWD: "Forward", RTO: "RTO", RVP: "Store return", UNRESOLVED: "Not resolved", UNKNOWN: "Not stated" };
const way = (d: string) => (d === "RTO" ? "RTO" : DIR[d]!.toLowerCase());
const RETAIL = ["Retail fresh allocation", "Retail replenishment"];
type Ctx = { month: string; prior: string; all: string[]; sp: SP; mon: (m: string) => string };
const TYPE: Record<string, string> = { FRESH: "fresh allocation", RPL: "replenishment", OTHER: "“other”" };
type LaneSite = "South" | "North";
type Shown = { site?: LgSite; picks: Pick[]; note?: string; body: ReactNode };

/** Cost Control › Logistics: what carriers billed (pre-tax, before credit notes) for one month, why it moved, and what the bills leave out. Budgets and booking stay in AOP. */
export default async function LogisticsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  if (!(await entitledUser("cost_control"))) return <NoAccess what="Cost Control" />;
  const view: View = VIEWS.find(([k]) => k === sp.view)?.[0] ?? "b2c";
  const [cycles, cycle] = await Promise.all([listCycles(), resolveCycle(sp.cycle)]);
  const data = view === "b2c" ? { b2c: await b2cRows() } : view === "b2b" ? { b2b: await lrGroups() } : { rvp: (await rvpRows()).filter((r) => (r.flow === "Marketplace") === (view === "marketplace")) };
  const all = uniq(Object.values(data)[0]!.map((r: { month: string }) => r.month));
  const want = pickedMonth(sp), month = want && all.includes(want) ? want : all.filter((m) => !want || m <= want).at(-1) ?? all.at(-1);
  const href = (o: Record<string, string | undefined>) => { const p = new URLSearchParams({ ...carry(sp), view, ...(month && { month }) }); for (const [k, v] of Object.entries(o)) if (v) p.set(k, v); else p.delete(k); return `/functions/logistics?${p}`; };
  const header = <AopHeader analysis keep={sp} active="logistics" cycleId={cycle?.id ?? null} cycles={cycles} title="Logistics" subtitle="Carrier bills, before tax and credit notes. Budgets and booking status are in AOP."
    sub={{ label: "Logistics", items: VIEWS.map(([k, label]) => ({ label, on: view === k, href: href({ view: k, month: want ?? month }) })) }} />;
  if (!month) return <div className="animate-fade-in">{header}<div className="card"><EmptyState title={`No ${VIEWS.find(([k]) => k === view)![1]} bills loaded`} body="Upload them in AOP, under Data." /></div></div>;
  const mon = (m: string) => fmtMonth(m), ctx: Ctx = { month, prior: addMonths(month, -1), all, sp, mon };
  const { body, ...bar } = data.b2c ? await b2cView(ctx, data.b2c) : data.b2b ? await b2bView(ctx, data.b2b) : await rvpView(ctx, data.rvp!, view === "marketplace");
  return (
    <div className="animate-fade-in">
      {header}
      <FilterRow {...bar} months={all.map((m) => ({ value: m, label: mon(m) }))} month={month} sites={bar.site && ["Both", "South", "North"]} />
      {want && want !== month && <p className="mb-3 text-[13px] text-warn">{mon(want)} bills aren’t loaded yet. Showing {mon(month)}.</p>}
      <div className="transition-opacity duration-150 peer-data-[pending]:pointer-events-none peer-data-[pending]:opacity-50">{body}</div>
    </div>
  );
}

const Trend = ({ title, sub, children }: { title: string; sub: string; children: ReactNode }) => (
  <section aria-label={title} className="card mb-3 px-4 py-3"><h2 className="font-semibold">{title}</h2><p className="mb-2 mt-0.5 text-[12.5px] text-ink-3">{sub}</p>{children}</section>);

/* ---------- B2C ---------- */
type B2c = Awaited<ReturnType<typeof b2cRows>>[number];
async function b2cView({ month, prior, all, sp, mon }: Ctx, every: B2c[]): Promise<Shown> {
  const [cats, pending, moved] = await Promise.all([categoryRows(month), pendingRows(month, "b2c"), shippedRows()]);
  const names = uniq(every.map((r) => r.courier)), pick = many(sp.carrier).filter((x) => names.includes(x)), rows = every.filter((r) => !pick.length || pick.includes(r.courier));
  const of = (m: string, courier?: string) => rows.filter((r) => r.month === m && (!courier || r.courier === courier));
  const calc = (rs: CourierRow[]) => {
    const t = (k: string) => rs.filter((r) => r.type === k), f = t("FWD"), fwd = add(f, (r) => r.awbs), cost = add(rs, (r) => r.cost), back = add(rs.filter((r) => r.type === "RTO" || r.type === "DTO"), (r) => r.awbs);
    const one = (k: string) => ({ awbs: add(t(k), (r) => r.awbs), cost: add(t(k), (r) => r.cost) });
    const fq = f.filter((r) => r.qty != null);
    return { cost, fwd, back, rate: per(cost, fwd), F: one("FWD"), R: one("RTO"), D: one("DTO"), perItem: per(add(fq, (r) => r.cost), add(fq, (r) => r.qty)), itemCover: per(add(fq, (r) => r.awbs), fwd) };
  };
  // what cp_1 says was picked up: items for each AWB, and AWBs no carrier has billed
  const shipped = (m: string, courier: string, site?: string) => { const rs = moved.filter((r) => r.month === m && r.type === "FWD" && r.courier === courier && (!site || r.site === site)); return { awbs: add(rs, (r) => r.awbs), items: known(rs, (r) => r.qty) }; };
  const perAwb = (m: string, courier: string) => { const x = shipped(m, courier); return per(x.items, x.awbs); };
  // billed AWBs × each carrier's own items per AWB; nothing when a carrier with forward AWBs isn't in cp_1
  const itemCost = (m: string, couriers = uniq(of(m).map((r) => r.courier))) => { const xs = couriers.map((k) => ({ f: calc(of(m, k)).fwd, i: perAwb(m, k) })).filter((x) => x.f); return xs.length && xs.every((x) => x.i != null) ? per(add(couriers, (k) => calc(of(m, k)).cost), add(xs, (x) => x.f * x.i!)) : null; };
  const cur = calc(of(month)), was = of(prior).length ? calc(of(prior)) : null, now = uniq(of(month).map((r) => r.courier));
  const by = now.map((c) => ({ c, a: calc(of(month, c)), b: of(prior, c).length ? calc(of(prior, c)) : null })).sort((x, y) => y.a.cost - x.a.cost);
  const gaps = [
    ...pending.filter((p) => !pick.length || pick.some((c) => p.label.startsWith(c))).map((p) => `${p.label}: ${n0(p.items)} AWBs have no price yet. ${p.reason}. They are left out of every figure here.`),
    ...by.filter((x) => !x.a.fwd && x.a.back).map((x) => `${x.c}: only returns are billed (${n0(x.a.back)} AWBs)${x.b?.fwd ? `, against ${n0(x.b.fwd)} forward AWBs in ${mon(prior)}` : ""}.${shipped(month, x.c).awbs ? ` It picked up ${n0(shipped(month, x.c).awbs)} forward AWBs in ${mon(month)}.` : ""} Ask for the forward bill.`),
    ...uniq(moved.filter((r) => r.month === month && r.type === "FWD").map((r) => r.courier)).filter((k) => !now.includes(k) && (!pick.length || pick.includes(k)) && shipped(month, k).awbs >= 100).map((k) => `${k}: picked up ${n0(shipped(month, k).awbs)} forward AWBs and has no ${mon(month)} bill.`),
    ...(was ? uniq(of(prior).map((r) => r.courier)).filter((c) => !now.includes(c)).map((c) => `${c}: billed in ${mon(prior)}, no ${mon(month)} bill.`) : []),
    ...by.filter((x) => thinForward(x.a.fwd, x.a.back)).map((x) => `${x.c}: ${n0(x.a.back)} returns on ${n0(x.a.fwd)} forward AWBs. Cost per forward AWB (${r2(x.a.rate)}) isn’t usable until the forward count is checked.`),
  ];
  const cell = (c: string, m: string) => { const x = calc(of(m, c)); return thinForward(x.fwd, x.back) ? <span className="text-warn" title={`${r2(x.rate)}: ${n0(x.back)} returns on ${n0(x.fwd)} forward AWBs`}>Check count</span> : r2(x.rate); };
  const about = (x: (typeof by)[number]) => {
    const { a, b } = x, back = (y: typeof a) => per(y.R.cost + y.D.cost, y.fwd), fw = (y: typeof a) => per(y.F.cost, y.fwd);
    return <div className="max-w-3xl space-y-1.5 pr-4 text-[12.5px] text-ink-2">
      {a.fwd ? <p>All-in {r2(a.rate)} = forward {r2(fw(a))} + returns {r2(back(a))} per forward AWB.{b?.fwd ? ` In ${mon(prior)}: ${r2(b.rate)} = ${r2(fw(b))} + ${r2(back(b))}.` : ""}</p> : <p>No forward AWBs billed, so there is no cost per forward AWB.</p>}
      {a.fwd > 0 && b && b.fwd > 0 && Math.abs(back(a)! - back(b)!) > Math.abs(fw(a)! - fw(b)!) && <p>Most of the change is returns: {n0(a.D.awbs)} return pickups and {n0(a.R.awbs)} RTO on {n0(a.fwd)} forward AWBs, against {n0(b.D.awbs)} and {n0(b.R.awbs)} on {n0(b.fwd)}. The forward charge moved {r2(fw(a)! - fw(b)!)}.</p>}
      <p className="text-ink-3">{a.perItem == null ? "Item counts aren’t in this month’s file, so there is no cost per item." : `Forward charge per item: ${r2(a.perItem)}${a.itemCover! < 0.995 ? `, on ${pc(a.itemCover)} of forward AWBs` : ""}. Returns aren’t in it.`} RTO {r2(per(a.R.cost, a.R.awbs))} and return pickup {r2(per(a.D.cost, a.D.awbs))} per AWB.</p></div>;
  };
  const right = "whitespace-nowrap text-right tabular", ships = add(cats, (c) => c.ships), base = cats.find((c) => c.grp === "Apparel only");
  return {
    picks: [{ label: "Carrier", param: "carrier", options: names.map((value) => ({ value })), picked: pick }], note: "All India. The bills don’t name a warehouse.",
    body: <>
      <FreightTiles month={mon(month)} prior={mon(prior)} billed={cur.cost} was={was?.cost ?? null} billedFoot={`${n0(cur.fwd)} forward, ${n0(cur.R.awbs)} RTO, ${n0(cur.D.awbs)} return pickups`} rate={cur.rate} rateWas={was?.rate ?? null}
        rateLabel="Courier cost per forward AWB" rateFoot={itemCost(month) == null ? "All forward, RTO and return charges ÷ forward AWBs" : `Forward, RTO and returns together. About ${r2(itemCost(month))} per item`} gaps={gaps} />
      <Trend title="Courier cost per forward AWB" sub={`Every loaded month, All India${pick.length ? `, ${pick.join(", ")}` : ""}. The dashed line marks ${mon(month)}.`}>
        <LineTrend unit="rs" lines={["Cost per forward AWB"]} picked={mon(month)} data={all.map((m) => { const x = calc(of(m)); return { label: mon(m), v: { "Cost per forward AWB": x.rate }, note: `${inrFull(x.cost)} billed` }; })} /></Trend>
      <Drivers b={was && b2cBridge(of(prior), of(month))} from={mon(prior)} to={mon(month)} unit="AWB" shown="A carrier’s rate covers its forward, RTO and return charges together; the rate shown is the forward one where there is one." />
      <section className="card mb-3"><div className="px-4 py-3"><h2 className="font-semibold">Carriers, {mon(month)}</h2><p className="mt-0.5 text-[12.5px] text-ink-3">Open a carrier to see forward and return charges apart. Items per AWB is from cp_1, so cost per item is close, not billed.</p></div>
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Carriers"><table className="table-base min-w-[900px]"><thead><tr><th className="pl-11">Carrier</th><th className="text-right">Billed</th><th className="text-right">Forward</th><th className="text-right">RTO</th><th className="text-right">Returns</th><th className="text-right">Per fwd AWB</th><th className="text-right">{mon(prior)}</th><th className="text-right">Items / AWB</th><th className="text-right">Per item</th></tr></thead>
          <tbody>{by.map((x) => <ExpandRow key={x.c} name={x.c} label={<span className="font-medium">{x.c}</span>} cols={9} cells={<><td className={right}>{inrFull(x.a.cost)}<Bar v={x.a.cost} max={by[0]!.a.cost} /></td><td className={right}>{n0(x.a.fwd)}</td><td className={right}>{pc(per(x.a.R.awbs, x.a.fwd))}</td><td className={right}>{n0(x.a.D.awbs)}</td>
            <td className={right}>{x.a.fwd ? cell(x.c, month) : <span className="text-warn">Returns only</span>}</td><td className={`${right} text-ink-3`}>{x.b ? cell(x.c, prior) : "—"}</td><td className={right}>{perAwb(month, x.c)?.toFixed(2) ?? "—"}</td><td className={right}>{x.a.fwd && !thinForward(x.a.fwd, x.a.back) ? r2(itemCost(month, [x.c])) : "—"}</td></>}>{about(x)}</ExpandRow>)}
            <tr className="border-t-2 border-line font-semibold"><td className="pl-11">Total</td><td className={right}>{inrFull(cur.cost)}</td><td className={right}>{n0(cur.fwd)}</td><td className={right}>{pc(per(cur.R.awbs, cur.fwd))}</td><td className={right}>{n0(cur.D.awbs)}</td><td className={right}>{r2(cur.rate)}</td><td className={`${right} text-ink-3`}>{r2(was?.rate)}</td><td /><td className={right}>{r2(itemCost(month))}</td></tr></tbody></table></div></section>
      <Mores>
        <More title={`Picked up against billed, ${mon(month)}`} sub="Forward AWBs. Quick commerce left out">
          {moved.some((r) => r.month === month) ? <><Table label="Picked up against billed" min={860} head={["Carrier", "Picked up", "Billed", "Difference", "Items", "From South", "From North", "Site not stated"]}
            rows={uniq([...now, ...moved.filter((r) => r.month === month && r.type === "FWD").map((r) => r.courier)]).filter((k) => !pick.length || pick.includes(k)).map((k) => ({ k, s: shipped(month, k), b: calc(of(month, k)).fwd })).filter((x) => x.s.awbs || x.b).sort((x, y) => y.s.awbs - x.s.awbs)
              .map(({ k, s, b }) => [k, n0(s.awbs), b ? n0(b) : <span className="text-warn">None</span>, `${s.awbs >= b ? "+" : "−"}${n0(Math.abs(s.awbs - b))}`, n0(s.items), ...["South", "North", "Not stated"].map((x) => n0(shipped(month, k, x).awbs))])} />
            <Note>cp_1 counts AWBs by pickup date and carriers bill on their own cut-off, so small differences are expected. A carrier with pickups and no bill needs its invoice.</Note></> : <Note>No pickups are loaded for {mon(month)}. They come from cp_1 with the daily refresh.</Note>}</More>
        <More title="Cost per forward AWB by carrier, every month" sub="All India">
          <Table label="Cost per forward AWB by carrier and month" min={820} head={["Carrier", ...all.map(mon)]} rows={uniq(rows.map((r) => r.courier)).map((c) => [c, ...all.map((m) => cell(c, m))])} total={["All carriers", ...all.map((m) => r2(calc(of(m)).rate))]} />
          <Note>“Check count” means the carrier billed over ten returns for each forward AWB that month, so its rate isn’t usable. It still counts in the total.</Note></More>
        <More title={`What the package held, ${mon(month)}`} sub="Forward shipments with a known product group">
          {cats.length ? <><Table label="Cost by product group" min={640} head={["Product group", "Shipments", "Share", "Billed", "Per shipment", "Against apparel"]}
            rows={cats.map((c) => { const r = per(c.cost, c.ships), b0 = per(base?.cost, base?.ships); return [c.grp, n0(c.ships), pc(per(c.ships, ships)), inrFull(c.cost), r2(r), c === base || r == null || b0 == null ? "—" : `${r >= b0 ? "+" : ""}${r2(r - b0)}`]; })} total={["Total", n0(ships), "100.0%", inrFull(add(cats, (c) => c.cost)), r2(per(add(cats, (c) => c.cost), ships)), "—"]} />
            <Note>These are the same shipments as the carrier bills above, sorted another way. Don’t add the two. The carrier filter doesn’t apply here.</Note></> : <Note>No product group file is loaded for {mon(month)}.</Note>}</More>
      </Mores></>,
  };
}

/* ---------- B2B dispatch ---------- */
async function b2bView({ month, prior, all, sp, mon }: Ctx, every: LrGroup[]): Promise<Shown> {
  const site: LgSite = sp.site === "South" || sp.site === "North" ? sp.site : "Both";
  const [lanes, gapsQty, types, slab, stores, unpriced, held] = await Promise.all([zoneLanes(month), orderGaps(month, site), reviewTypes(month, site), oneBoxSlab(month, site), storeTop(month, site), unpricedLrs(month, site), pendingRows(month, "b2b")]);
  const here = every.filter((r) => site === "Both" || r.site === site), dims = [["purpose", "Purpose"], ["how", "Transport"], ["carrier", "Carrier"], ["label", "File label"]] as const;
  const val = (r: LrGroup, k: string) => (k === "how" ? r.mode : k === "carrier" ? r.partner : k === "label" ? r.label : r.purpose);
  const picks = Object.fromEntries(dims.map(([k]) => [k, many(sp[k]).filter((x) => every.some((r) => val(r, k) === x))])) as Record<string, string[]>;
  const filtered = dims.some(([k]) => picks[k]!.length), rows = here.filter((r) => dims.every(([k]) => !picks[k]!.length || picks[k]!.includes(val(r, k)))), inM = (m: string, rs = rows) => rs.filter((r) => r.month === m);
  const calc = (rs: LrGroup[]) => ({ lrs: add(rs, (r) => r.lrs), freight: add(rs, (r) => r.freight), qty: add(rs, (r) => r.ratedQty), rate: per(add(rs, (r) => r.ratedFreight), add(rs, (r) => r.ratedQty)), rated: add(rs, (r) => r.ratedLrs), own: add(rs, (r) => r.ownLrs), unpriced: add(rs, (r) => r.unpriced), items: add(rs, (r) => r.qty), linked: add(rs, (r) => r.linked), orders: add(rs, (r) => r.orders), both: add(rs, (r) => r.bothLrs), orderQty: add(rs, (r) => r.orderQty), billQty: add(rs, (r) => r.billQty), bothFreight: add(rs, (r) => r.bothFreight), packs: add(rs, (r) => r.packs), differ: add(rs, (r) => r.differ),
    one: per(add(rs, (r) => r.oneLrs), add(rs, (r) => r.lrs)), oneF: per(add(rs, (r) => r.oneFreight), add(rs, (r) => r.freight)) });
  const cur = calc(inM(month)), was = inM(prior).length ? calc(inM(prior)) : null;
  // accessories go hundreds to a box, so the lead rate is store orders unless a purpose is picked
  const lead = (m: string, rs = inM(m)) => calc(picks.purpose!.length ? rs : rs.filter((r) => RETAIL.includes(r.purpose))), rate = lead(month), rateWas = lead(prior);
  // a rate stands only when nearly every carrier LR has a price and a quantity: ₹0 LRs may ride on a billed one, whose own rate then reads far too high
  const usable = (a: ReturnType<typeof calc>) => a.rated >= 0.95 * (a.lrs - a.own);
  const cells = (m: string) => [...Map.groupBy(inM(m), (r) => `${r.site}|${r.purpose}`)].flatMap(([k, rs]) => {
    const both = [month, prior].every((x) => usable(calc(inM(x).filter((r) => `${r.site}|${r.purpose}` === k)))), f = add(rs, (r) => r.freight), rated = add(rs, (r) => r.ratedFreight);
    return both ? [{ k, units: add(rs, (r) => r.ratedQty), cost: rated }, { k: `${k}|rest`, units: null, cost: f - rated }] : [{ k: `${k}|rest`, units: null, cost: f }];
  });
  const heldSum = add(held, (h) => h.amount), gaps = [
    ...(cur.unpriced ? [`${n0(cur.unpriced)} LRs are on the bills at ₹0. They may share a trip with a billed LR, but no trip or invoice number links them, so nothing is allocated.`] : []),
    ...(held.length ? [`${inrFull(heldSum)} is held outside the total until it is matched. Listed under “Held and unpriced charges”.`] : []),
    ...(was && was.own && !cur.own ? [`${mon(prior)} had ${n0(was.own)} own-vehicle LRs without a freight charge. ${mon(month)} has none, so LR counts don’t compare. The rate per item leaves them out.`] : []),
    ...(site !== "South" && every.some((r) => r.ownLrs && r.site === "South") && !every.some((r) => r.ownLrs && r.site === "North") ? ["No own-vehicle LRs are loaded for North (NCR) in any month. Own-vehicle runs there aren’t in these figures."] : []),
  ];
  const group = (k: string) => [...Map.groupBy(inM(month), (r) => val(r, k))].map(([key, rs]) => ({ key, a: calc(rs), b: calc(inM(prior).filter((r) => val(r, k) === key)) })).sort((x, y) => y.a.freight - x.a.freight);
  const line = (key: ReactNode, a: ReturnType<typeof calc>, b: ReturnType<typeof calc> | null) => [key, n0(a.lrs), a.linked ? n0(a.orders) : "—", n0(a.items), <>{inrFull(a.freight)}{a !== cur && <Bar v={a.freight} max={cur.freight} />}</>, a.lrs && !usable(a) ? <span className="text-warn">Not comparable</span> : r2(a.rate), b && b.lrs && !usable(b) ? "Not comparable" : r2(b?.rate), a.rated === a.lrs ? "All" : `${n0(a.rated)} of ${n0(a.lrs)}`, pc(a.one)];
  const head = (k: string) => [k, "LRs", "Orders", "Items", "Billed", "Per item", mon(prior), "LRs in rate", "One-box"];
  const sites = (["South", "North"] as const).map((s) => ({ s, a: lead(month, every.filter((r) => r.month === month && r.site === s && dims.every(([k]) => !picks[k]!.length || picks[k]!.includes(val(r, k))))) }));
  const like = sites.every((x) => x.a.rate != null && x.a.rated / x.a.lrs >= 0.95);
  const lane = (s: string, z: string) => lanes.find((l) => l.site === s && l.zone === z), laneRate = (s: string, z: string, by: "qty" | "orderQty") => per(lane(s, z)?.freight, lane(s, z)?.[by]);
  const zones = uniq(lanes.map((l) => l.zone)).filter((z) => ["NORTH", "SOUTH", "EAST", "WEST"].includes(z)), otherZ = lanes.filter((l) => !zones.includes(l.zone));
  const routes = (by: "qty" | "orderQty") => zones.map((z) => {
    const q = { South: lane("South", z)?.[by] ?? 0, North: lane("North", z)?.[by] ?? 0 }, rate = { South: laneRate("South", z, by), North: laneRate("North", z, by) }, home: LaneSite | null = z === "SOUTH" ? "South" : z === "NORTH" ? "North" : null, d = home ? null : dearerWh(rate, q);
    const away: LaneSite | null = home ? (home === "South" ? "North" : "South") : d?.cheaper ? (d.cheaper === "South" ? "North" : "South") : null, base: LaneSite | null = home ?? d?.cheaper ?? null;
    const extra = home ? (!q[away!] ? 0 : rate.South == null || rate.North == null ? null : q[away!] * (rate[away!]! - rate[home]!)) : !d ? null : d.cheaper ? d.rupees : 0;
    return { z: z[0] + z.slice(1).toLowerCase(), home, away, base, q, rate, extra, items: away ? q[away] : 0 };
  }), extraOf = (rs: ReturnType<typeof routes>) => (rs.some((x) => x.extra == null) ? null : add(rs, (x) => x.extra)), route = routes("qty"), routeSum = extraOf(route), routeOrders = extraOf(routes("orderQty"));
  const onOrders = (a: ReturnType<typeof calc>) => per(a.bothFreight, a.orderQty), onBill = per(rate.bothFreight, rate.billQty), byOrder = onOrders(rate);
  if (rate.packs && onBill != null && byOrder != null && onBill - byOrder >= 0.02 * byOrder) gaps.push(`${n0(rate.packs)} store-order LRs carry about six items on the order for each one on the bill, so the bill may be counting packs. With order quantities, store-order freight is ${r2(byOrder)} per item against ${r2(onBill)} on the same LRs${onOrders(rateWas) == null ? "" : ` (${mon(prior)}: ${r2(onOrders(rateWas))})`}. Check the count with the carrier before acting on a rate change.`);
  const scope = `${site === "Both" ? "Both sites" : site}${filtered ? ", filters applied" : ""}`, rateName = picks.purpose!.length ? "Freight per item" : "Freight per item, store orders";
  return {
    site, picks: dims.map(([k, label]) => ({ label, param: k, picked: picks[k]!, options: [...Map.groupBy(inM(month, here), (r) => val(r, k))].map(([value, rs]) => ({ value, note: `${n0(add(rs, (r) => r.lrs))} LRs` }))
      .concat(picks[k]!.filter((x) => !inM(month, here).some((r) => val(r, k) === x)).map((value) => ({ value, note: "0 LRs" }))).filter((o) => o.value).sort((x, y) => x.value.localeCompare(y.value)) })),
    body: <>
      <FreightTiles month={mon(month)} prior={mon(prior)} billed={cur.lrs ? cur.freight : null} was={was?.freight ?? null} billedFoot={`${n0(cur.lrs)} LRs. ${scope}`} rate={rate.rate} rateWas={rateWas.rate} rateLabel={rateName}
        rateFoot={`${picks.purpose!.length ? "" : "Fresh allocation and replenishment. "}Billed LRs with a quantity${rate.rated === rate.lrs ? "" : `, ${n0(rate.rated)} of ${n0(rate.lrs)}`}`} gaps={gaps} />
      <Trend title={rateName} sub={`Every loaded month. ${scope}. Own vehicle, ₹0 and missing-quantity LRs are left out. The dashed line marks ${mon(month)}.`}>
        <LineTrend unit="rs" lines={site === "Both" ? ["South", "North"] : [site]} picked={mon(month)} data={all.map((m) => ({ label: mon(m), v: Object.fromEntries(["South", "North"].map((s) => [s, lead(m, inM(m).filter((r) => r.site === s)).rate])), note: `${inrFull(calc(inM(m)).freight)} billed in total` }))} /></Trend>
      <Drivers b={was && priceBridge(cells(prior), cells(month))} from={mon(prior)} to={mon(month)} unit="item" among="purposes" label={(k) => k.split("|").slice(0, 2).join(" ").replace("Other", "Site not stated,")} shown="A purpose’s rate also moves with carrier, distance and box size." />
      <section className="card mb-3"><div className="px-4 py-3"><h2 className="font-semibold">By purpose, {mon(month)}</h2><p className="mt-0.5 text-[12.5px] text-ink-3">{scope}. “To review” has labels that disagree or don’t say what the LR was for. “Not comparable” has a price and quantity on under 95% of LRs.</p></div>
        <Table label="By purpose" min={880} head={head("Purpose")} rows={group("purpose").map((x) => line(x.key, x.a, x.b))} total={line("Total", cur, was)} /></section>
      <section className="card mb-3"><div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 px-4 py-3"><div><h2 className="font-semibold">Cross-zone freight, {mon(month)}</h2><p className="mt-0.5 text-[12.5px] text-ink-3">Store orders sent from the other warehouse, against the home warehouse’s rate to the same region. Both sites; the other filters don’t apply.</p></div>
        <p className="whitespace-nowrap text-[12.5px] text-ink-3"><span title={inrFull(routeSum)} className="text-[18px] font-semibold tabular text-ink">{routeSum == null ? "Not known" : inr(routeSum)}</span> {routeSum == null ? "" : routeSum >= 0 ? "extra" : "less"}</p></div>
        <Table label="Cross-zone freight" min={860} left={[1]} head={["Store region", "Sent from", "Items", "Rate paid", "Rate from the other site", "Extra freight"]} rows={route.map((x) => [x.z, !x.away ? (x.extra == null ? "One site has no comparable LRs" : "Same rate from both sites") : x.home ? (x.items ? `${x.away}. Home is ${x.home}` : `${x.home} only`) : `${x.away}. ${x.base} costs less`,
          x.items ? n0(x.items) : "—", x.items ? r2(x.rate[x.away!]) : "—", x.items ? r2(x.rate[x.base!]) : "—", x.extra == null ? "Not known" : x.extra ? <span className={x.extra > 0 ? "font-medium text-warn" : ""}>{inrFull(x.extra)}</span> : "—"])} />
        <Note>East and West have no home warehouse, so they count only what the costlier site sent.{routeSum != null && routeOrders != null && Math.abs(routeSum - routeOrders) >= 0.02 * Math.abs(routeSum) ? ` With item counts from the store orders instead of the bill, the total is ${inrFull(routeOrders)}.` : ""}{otherZ.length ? ` ${n0(add(otherZ, (l) => l.lrs))} LRs go to stores without a region and aren’t compared.` : ""}</Note></section>
      <Mores>
        <More title={`Store orders behind these LRs, ${mon(month)}`} sub={`${pc(per(cur.linked, cur.lrs))} of LRs found, ${n0(cur.differ)} with a different item count. ${scope}`}>
          <Table label="Store orders by purpose" min={860} head={["Purpose", "LRs", "Found", "Orders", "Bill items", "Order items", "₹ per bill item", "₹ per order item", "Over 5% apart"]} rows={group("purpose").map(({ key, a }) => [key, n0(a.lrs), pc(per(a.linked, a.lrs)), a.linked ? n0(a.orders) : "—", a.both ? n0(a.billQty) : "—", a.both ? n0(a.orderQty) : "—", a.both ? r2(per(a.bothFreight, a.billQty)) : "—", a.both ? r2(onOrders(a)) : "—", a.both ? n0(a.differ) : "—"])}
            total={["Total", n0(cur.lrs), pc(per(cur.linked, cur.lrs)), n0(cur.orders), n0(cur.billQty), n0(cur.orderQty), r2(per(cur.bothFreight, cur.billQty)), r2(onOrders(cur)), n0(cur.differ)]} />
          <Note>LRs are matched on tracking number to the retail journey spine, then to eShipz, which gives a reference but no item count. Items and rates compare only billed LRs with both counts. Every other rate on this page uses the billed items.</Note>
          {gapsQty.length > 0 && <><Table label="Largest item differences" min={860} left={[1, 2, 3]} head={["LR", "Carrier", "Store", "Order", "Items on the bill", "Items on the order", "Billed"]} rows={gapsQty.map((g) => [g.lr, g.partner, g.store ?? "—", g.orders > 1 ? `${g.ref} and ${g.orders - 1} more` : g.ref ?? "—", n0(g.bill), n0(g.ordered), inrFull(g.freight)])} />
            <Note>The 25 largest, {site === "Both" ? "both sites" : site}. {gapsQty.filter((g) => g.ordered / g.bill > 5 && g.ordered / g.bill < 7).length} of them have about six times the billed items on the order. The bill may count packs of six as one item, which makes their cost per item read too high.</Note></>}
          {types.length > 0 && <Note>{n0(add(types, (t) => t.lrs))} LRs are “To review” on the bill. Their store orders say: {types.map((t) => `${n0(t.lrs)} ${t.type ? TYPE[t.type] ?? t.type.toLowerCase() : "with no order type"}`).join(", ")}. The bill’s own labels aren’t changed.</Note>}</More>
        <More title={`Carriers and transport, ${mon(month)}`} sub={scope}><Table label="By carrier" min={880} head={head("Carrier")} rows={group("carrier").map((x) => line(x.key, x.a, x.b))} />
          <Table label="By transport" min={880} head={head("Transport")} rows={group("how").map((x) => line(x.key, x.a, x.b))} /><Note>Transport is shown only where the file or invoice states it.</Note></More>
        <More title={`South and North, ${mon(month)}`} sub={rateName}><Table label="Sites" min={680} head={["Site", "Billed LRs in the rate", "Coverage", "Items", "Per item"]} rows={sites.map(({ s, a }) => [s, n0(a.rated), pc(per(a.rated, a.lrs)), n0(a.qty), r2(a.rate)])} />
          <Note>{like ? "At least 95% of LRs on both sides have a price and quantity, so the averages can be read together. They still include different store regions, so judge a site on the cross-zone table above." : "One side has a price and quantity on under 95% of its LRs, so don’t compare these averages."}</Note></More>
        <More title={`One-box LRs, ${mon(month)}`} sub={`${pc(cur.one)} of LRs, ${pc(cur.oneF)} of freight. ${scope}`}>
          <div className="px-4 py-3"><LineTrend unit="pct" height={180} picked={mon(month)} lines={site === "Both" ? ["South", "North"] : [site]} data={all.map((m) => ({ label: mon(m), v: Object.fromEntries(["South", "North"].map((s) => { const x = calc(inM(m).filter((r) => r.site === s)).one; return [s, x == null ? null : x * 100]; })) }))} /></div>
          <Table label="Possible minimum charge" min={680} head={["Carrier", "One-box LRs", "Most common charged weight", "LRs at that weight", "Freight at that weight"]} rows={slab.map((s) => [s.partner, n0(s.oneBox), s.kg == null ? "—" : `${s.kg} kg`, n0(s.lrs), inrFull(s.freight)])} />
          <Note>A high one-box share doesn’t prove a minimum charge. The table shows where many one-box LRs were charged at the same weight, which can point to one. No minimum is confirmed until the carrier’s rate card is checked. The table uses all purposes.</Note></More>
        <More title={`Held and unpriced charges, ${mon(month)}`} sub={`${inrFull(heldSum)} held, ${n0(unpriced.length)} LRs at ₹0`}>
          <Table label="Billed and allocated" min={560} left={[2]} head={["Freight", "Amount", "Where it is"]} rows={[["Billed on LRs", inrFull(calc(every.filter((r) => r.month === month)).freight), "In the totals, both sites"], ["Allocated to ₹0 LRs", inrFull(0), "Needs a trip or invoice number"], ["Held", inrFull(heldSum), "Outside the totals, both sites"]]} />
          {held.length > 0 && <Table label="Held charges" min={820} left={[1, 3]} head={["Held charge", "Reference", "Amount", "Why"]} rows={held.map((h) => [h.label, h.ref || "—", r2(h.amount), h.reason])} />}
          {unpriced.length > 0 && <div className="max-h-96 overflow-y-auto"><Table label="LRs at ₹0" min={820} left={[1, 2, 3, 4]} head={["LR", "Carrier", "Site", "Store", "Purpose", "Boxes", "Items"]} rows={unpriced.map((u) => [u.lr ?? "—", u.partner, u.site, u.store ?? "—", u.purpose, n0(u.boxes), n0(u.qty)])} /></div>}
          <Note>The purpose, transport and carrier filters don’t apply here.</Note></More>
        <More title={`Stores with the most freight, ${mon(month)}`} sub={`${site === "Both" ? "Both sites" : site}. Other filters don’t apply`}><Table label="Stores" min={760} left={[1, 2]} head={["Store", "From", "Region", "Billed", "LRs", "Per item"]}
          rows={stores.map((s) => [s.store, s.site, s.zone ? s.zone[0] + s.zone.slice(1).toLowerCase() : "Not known", inrFull(s.freight), n0(s.lrs), r2(per(s.rated, s.ratedQty))])} /></More>
      </Mores></>,
  };
}

/* ---------- Store returns and Marketplace ---------- */
type Rvp = Awaited<ReturnType<typeof rvpRows>>[number];
async function rvpView({ month, prior, all, sp, mon }: Ctx, every: Rvp[], mp: boolean): Promise<Shown> {
  const pending = mp ? await pendingRows(month, "rvp") : [], names = uniq(every.map((r) => r.partner)), dirs = uniq(every.map((r) => r.direction));
  const pick = many(sp.carrier).filter((x) => names.includes(x)), dir = mp ? many(sp.direction).filter((x) => dirs.some((d) => DIR[d] === x)) : [];
  const rows = every.filter((r) => (!pick.length || pick.includes(r.partner)) && (!dir.length || dir.includes(DIR[r.direction]!))), inM = (m: string) => rows.filter((r) => r.month === m);
  // items for store returns; the marketplace files give boxes only
  const units = (r: Rvp) => (mp ? r.boxes : r.qty), unit = mp ? "box" : "item";
  const calc = (rs: Rvp[]) => { const ok = rs.filter((r) => units(r) && r.amount != null); return { cost: known(rs, (r) => r.amount), lrs: known(rs, (r) => r.lrs), boxes: known(rs, (r) => r.boxes), qty: known(rs, (r) => r.qty), rate: per(add(ok, (r) => r.amount), add(ok, units)), adhoc: known(rs, (r) => r.adhoc) }; };
  const cur = calc(inM(month)), was = inM(prior).length ? calc(inM(prior)) : null, cells = (m: string) => inM(m).map((r) => ({ k: `${r.partner}|${r.direction}`, units: units(r), cost: r.amount ?? 0 }));
  const open = inM(month).filter((r) => r.direction === "UNRESOLVED"), openWas = inM(prior).filter((r) => r.direction === "UNRESOLVED" && /not split/.test(r.partner));
  const gaps = [
    ...(open.length ? [`${inrFull(add(open, (r) => r.amount))} on ${n0(add(open, (r) => r.lrs))} LRs has no confirmed ${open.some((r) => /not split/.test(r.partner)) ? "carrier or direction" : "direction"}. It is in the total, never split by guess.`] : []),
    ...(openWas.length ? [`${mon(prior)}’s file puts all marketplace carriers under one label, so carriers can’t be compared with it.`] : []),
    ...(was ? uniq(inM(prior).map((r) => r.partner)).filter((c) => !/not split/.test(c) && !inM(month).some((r) => r.partner === c)).map((c) => `${c}: billed in ${mon(prior)}, no ${mon(month)} bill.`) : []),
  ];
  const name = (r: Rvp) => (mp ? `${r.partner}, ${way(r.direction)}` : r.partner);
  const months = <Table label="Billed by month" min={820} head={["Carrier", ...all.map(mon)]} rows={uniq(rows.map(name)).map((k) => [k, ...all.map((m) => inrFull(known(inM(m).filter((r) => name(r) === k), (r) => r.amount)))])} total={["Total", ...all.map((m) => inrFull(calc(inM(m)).cost))]} />;
  return {
    picks: [{ label: "Carrier", param: "carrier", options: names.map((value) => ({ value })), picked: pick }, ...(mp ? [{ label: "Direction", param: "direction", options: dirs.map((d) => ({ value: DIR[d]! })), picked: dir }] : [])], note: "All India. The bills don’t name a warehouse.",
    body: <>
      <FreightTiles month={mon(month)} prior={mon(prior)} billed={cur.cost} was={was?.cost ?? null} billedFoot={`${n0(cur.lrs)} LRs, ${n0(cur.boxes)} boxes${cur.qty == null ? "" : `, ${n0(cur.qty)} items`}`} rate={cur.rate} rateWas={was?.rate ?? null} rateLabel={`Cost per ${unit}`}
        rateFoot={mp ? "Forward and RTO charges ÷ boxes. The files have no item count" : "Return pickup charges ÷ items returned"} gaps={gaps} />
      <Trend title={mp ? "Marketplace cost per box" : "Store return cost per item"} sub={`Every loaded month, All India. The dashed line marks ${mon(month)}.`}><LineTrend unit="rs" lines={[`Cost per ${unit}`]} picked={mon(month)} data={all.map((m) => { const x = calc(inM(m)); return { label: mon(m), v: { [`Cost per ${unit}`]: x.rate }, note: `${inrFull(x.cost)} billed` }; })} /></Trend>
      <Drivers b={was && priceBridge(cells(prior), cells(month))} from={mon(prior)} to={mon(month)} unit={unit} label={(k) => { const [p, d] = k.split("|") as [string, string]; return mp ? `${p}, ${way(d)}` : p; }} owner={{ volume: mp ? "Marketplace team" : "Returns team" }} />
      <section className="card mb-3"><h2 className="px-4 py-3 font-semibold">{mp ? "Carriers and direction" : "Carriers"}, {mon(month)}</h2>
        <Table label="Carriers" min={820} left={mp ? [1] : []} head={["Carrier", ...(mp ? ["Direction"] : []), "LRs", "Boxes", ...(mp ? [] : ["Items"]), "Billed", "Ad hoc part", `Per ${unit}`, mon(prior)]}
          rows={inM(month).sort((a, b) => (b.amount ?? 0) - (a.amount ?? 0)).map((r) => { const b = calc(inM(prior).filter((x) => x.partner === r.partner && x.direction === r.direction)); return [r.partner, ...(mp ? [DIR[r.direction]!] : []), n0(r.lrs), n0(r.boxes), ...(mp ? [] : [n0(r.qty)]), inrFull(r.amount), r.adhoc == null ? "Not stated" : inrFull(r.adhoc), r2(per(r.amount, units(r))), r2(b.rate)]; })}
          total={["Total", ...(mp ? [""] : []), n0(cur.lrs), n0(cur.boxes), ...(mp ? [] : [n0(cur.qty)]), inrFull(cur.cost), cur.adhoc == null ? "Not stated" : inrFull(cur.adhoc), r2(cur.rate), r2(was?.rate)]} /></section>
      <Mores><More title="Billed by month" sub="All India">{months}</More>
        {pending.length > 0 && <More title={`Waiting for proof of direction, ${mon(month)}`} sub={`${pending.length} LRs, in the total as not resolved`}><Table label="Waiting for proof" min={680} left={[1, 3]} head={["Carrier", "LR", "Amount", "Note in the file"]} rows={pending.map((p) => [p.label, p.ref, r2(p.amount), p.reason])} /></More>}</Mores></>,
  };
}
