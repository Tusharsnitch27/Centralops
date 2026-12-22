import type { ReactNode } from "react";
import Link from "next/link";
import { EmptyState, NoAccess } from "@/components/ui";
import { AopHeader, carry, pickedMonth } from "@/components/aop/AopNav";
import { ExpandRow } from "@/components/functions/ExpandRow";
import { Drivers, FreightTiles, More, n0, Note, pc, r2, Table } from "@/components/functions/Freight";
import { LineTrend } from "@/components/functions/LineTrend";
import { MultiPick } from "@/components/functions/MultiPick";
import { entitledUser } from "@/server/auth/grants";
import { listCycles, resolveCycle } from "@/server/aop/model";
import { b2cRows, categoryRows, lrGroups, oneBoxSlab, pendingRows, rvpRows, storeTop, unpricedLrs, zoneLanes, type LgSite, type LrGroup } from "@/server/aop/lgAnalysis";
import { b2cBridge, per, priceBridge, thinForward, type CourierRow } from "@/server/aop/lgMath";
import { dearerWh, zoneClass } from "@/server/functions/math";
import { addMonths, fmtMonth } from "@/lib/dates";
import { inrFull } from "@/lib/format";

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
type Shown = { filters: ReactNode; body: ReactNode };

/** Cost Control › Logistics: what carriers billed (pre-tax, before credit notes) for one month, why it moved, and what the bills leave out. Budgets and booking stay in AOP. */
export default async function LogisticsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  if (!(await entitledUser("cost_control"))) return <NoAccess what="Cost Control" />;
  const view: View = VIEWS.find(([k]) => k === sp.view)?.[0] ?? "b2c";
  const [cycles, cycle] = await Promise.all([listCycles(), resolveCycle(sp.cycle)]);
  const header = <AopHeader analysis keep={sp} active="logistics" cycleId={cycle?.id ?? null} cycles={cycles} title="Logistics" subtitle="Carrier bills, before tax and credit notes. Budgets and booking status are in AOP." />;
  const data = view === "b2c" ? { b2c: await b2cRows() } : view === "b2b" ? { b2b: await lrGroups() } : { rvp: (await rvpRows()).filter((r) => (r.flow === "Marketplace") === (view === "marketplace")) };
  const all = uniq(Object.values(data)[0]!.map((r: { month: string }) => r.month));
  const want = pickedMonth(sp), month = want && all.includes(want) ? want : all.filter((m) => !want || m <= want).at(-1) ?? all.at(-1);
  const href = (o: Record<string, string | undefined>) => { const p = new URLSearchParams({ ...carry(sp), view, ...(month && { month }) }); for (const [k, v] of Object.entries(o)) if (v) p.set(k, v); else p.delete(k); return `/functions/logistics?${p}`; };
  const tabs = <nav aria-label="Logistics view" className="seg mb-3 flex-wrap">{VIEWS.map(([k, l]) => <Link key={k} scroll={false} href={href({ view: k, month: want ?? month })} data-on={view === k} aria-current={view === k ? "page" : undefined} className="seg-item">{l}</Link>)}</nav>;
  if (!month) return <div className="animate-fade-in">{header}{tabs}<div className="card"><EmptyState title={`No ${VIEWS.find(([k]) => k === view)![1]} bills loaded`} body="Upload them in AOP, under Data." /></div></div>;
  const mon = (m: string) => fmtMonth(m), ctx: Ctx = { month, prior: addMonths(month, -1), all, sp, mon };
  const { filters, body } = data.b2c ? await b2cView(ctx, data.b2c) : data.b2b ? await b2bView(ctx, data.b2b, href) : await rvpView(ctx, data.rvp!, view === "marketplace");
  return (
    <div className="animate-fade-in">
      {header}{tabs}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="seg flex-wrap"><span className="seg-label">Bill month</span>{all.map((m) => <Link key={m} scroll={false} href={href({ month: m })} data-on={m === month} aria-current={m === month ? "true" : undefined} className="seg-item">{mon(m)}</Link>)}</div>
        {filters}
      </div>
      {want && want !== month && <p className="mb-3 text-[13px] text-warn">{mon(want)} bills aren’t loaded yet. Showing {mon(month)}.</p>}
      {body}
    </div>
  );
}

const Trend = ({ title, sub, children }: { title: string; sub: string; children: ReactNode }) => (
  <section aria-label={title} className="card mb-3 px-4 py-3"><h2 className="font-semibold">{title}</h2><p className="mb-2 mt-0.5 text-[12.5px] text-ink-3">{sub}</p>{children}</section>);

/* ---------- B2C ---------- */
type B2c = Awaited<ReturnType<typeof b2cRows>>[number];
async function b2cView({ month, prior, all, sp, mon }: Ctx, every: B2c[]): Promise<Shown> {
  const [cats, pending] = await Promise.all([categoryRows(month), pendingRows(month, "b2c")]);
  const names = uniq(every.map((r) => r.courier)), pick = many(sp.carrier).filter((x) => names.includes(x)), rows = every.filter((r) => !pick.length || pick.includes(r.courier));
  const of = (m: string, courier?: string) => rows.filter((r) => r.month === m && (!courier || r.courier === courier));
  const calc = (rs: CourierRow[]) => {
    const t = (k: string) => rs.filter((r) => r.type === k), f = t("FWD"), fwd = add(f, (r) => r.awbs), cost = add(rs, (r) => r.cost), back = add(rs.filter((r) => r.type === "RTO" || r.type === "DTO"), (r) => r.awbs);
    const one = (k: string) => ({ awbs: add(t(k), (r) => r.awbs), cost: add(t(k), (r) => r.cost) });
    const fq = f.filter((r) => r.qty != null);
    return { cost, fwd, back, rate: per(cost, fwd), F: one("FWD"), R: one("RTO"), D: one("DTO"), perItem: per(add(fq, (r) => r.cost), add(fq, (r) => r.qty)), itemCover: per(add(fq, (r) => r.awbs), fwd) };
  };
  const cur = calc(of(month)), was = of(prior).length ? calc(of(prior)) : null, now = uniq(of(month).map((r) => r.courier));
  const by = now.map((c) => ({ c, a: calc(of(month, c)), b: of(prior, c).length ? calc(of(prior, c)) : null })).sort((x, y) => y.a.cost - x.a.cost);
  const gaps = [
    ...pending.filter((p) => !pick.length || pick.some((c) => p.label.startsWith(c))).map((p) => `${p.label}: ${n0(p.items)} AWBs have no price yet. ${p.reason}. They are left out of every figure here.`),
    ...by.filter((x) => !x.a.fwd && x.a.back).map((x) => `${x.c}: only returns are billed (${n0(x.a.back)} AWBs)${x.b?.fwd ? `, against ${n0(x.b.fwd)} forward AWBs in ${mon(prior)}` : ""}. Ask for the forward bill.`),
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
    filters: <><MultiPick key={`c${pick}`} label="Carrier" param="carrier" options={names.map((value) => ({ value }))} picked={pick} /><span className="text-[12px] text-ink-3">All India. The bills don’t name a warehouse.</span></>,
    body: <>
      <FreightTiles month={mon(month)} prior={mon(prior)} billed={cur.cost} was={was?.cost ?? null} billedFoot={`${n0(cur.fwd)} forward, ${n0(cur.R.awbs)} RTO, ${n0(cur.D.awbs)} return pickups`} rate={cur.rate} rateWas={was?.rate ?? null}
        rateLabel="Courier cost per forward AWB" rateFoot="All forward, RTO and return charges ÷ forward AWBs" gaps={gaps} />
      <Trend title="Courier cost per forward AWB" sub={`Every loaded month, All India${pick.length ? `, ${pick.join(", ")}` : ""}. The dashed line marks ${mon(month)}.`}>
        <LineTrend unit="rs" lines={["Cost per forward AWB"]} picked={mon(month)} data={all.map((m) => { const x = calc(of(m)); return { label: mon(m), v: { "Cost per forward AWB": x.rate }, note: `${inrFull(x.cost)} billed` }; })} /></Trend>
      <Drivers b={was && b2cBridge(of(prior), of(month))} from={mon(prior)} to={mon(month)} unit="AWB" shown="A carrier’s rate covers its forward, RTO and return charges together; the rate shown is the forward one where there is one." />
      <section className="card mb-3"><div className="px-4 py-3"><h2 className="font-semibold">Carriers, {mon(month)}</h2><p className="mt-0.5 text-[12.5px] text-ink-3">Open a carrier to see forward and return charges apart.</p></div>
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Carriers"><table className="table-base min-w-[860px]"><thead><tr><th className="pl-11">Carrier</th><th className="text-right">Billed</th><th className="text-right">Forward AWBs</th><th className="text-right">RTO</th><th className="text-right">Return pickups</th><th className="text-right">Per forward AWB</th><th className="text-right">{mon(prior)}</th></tr></thead>
          <tbody>{by.map((x) => <ExpandRow key={x.c} name={x.c} label={<span className="font-medium">{x.c}</span>} cols={7} cells={<><td className={right}>{inrFull(x.a.cost)}</td><td className={right}>{n0(x.a.fwd)}</td><td className={right}>{pc(per(x.a.R.awbs, x.a.fwd))}</td><td className={right}>{n0(x.a.D.awbs)}</td>
            <td className={right}>{x.a.fwd ? cell(x.c, month) : <span className="text-warn">Returns only</span>}</td><td className={`${right} text-ink-3`}>{x.b ? cell(x.c, prior) : "—"}</td></>}>{about(x)}</ExpandRow>)}
            <tr className="border-t-2 border-line font-semibold"><td className="pl-11">Total</td><td className={right}>{inrFull(cur.cost)}</td><td className={right}>{n0(cur.fwd)}</td><td className={right}>{pc(per(cur.R.awbs, cur.fwd))}</td><td className={right}>{n0(cur.D.awbs)}</td><td className={right}>{r2(cur.rate)}</td><td className={`${right} text-ink-3`}>{r2(was?.rate)}</td></tr></tbody></table></div></section>
      <div className="space-y-3">
        <More title="Cost per forward AWB by carrier, every month" sub="All India">
          <Table label="Cost per forward AWB by carrier and month" min={820} head={["Carrier", ...all.map(mon)]} rows={uniq(rows.map((r) => r.courier)).map((c) => [c, ...all.map((m) => cell(c, m))])} total={["All carriers", ...all.map((m) => r2(calc(of(m)).rate))]} />
          <Note>“Check count” means the carrier billed over ten returns for each forward AWB that month, so its rate isn’t usable. It still counts in the total.</Note></More>
        <More title={`What the package held, ${mon(month)}`} sub="Forward shipments with a known product group">
          {cats.length ? <><Table label="Cost by product group" min={640} head={["Product group", "Shipments", "Share", "Billed", "Per shipment", "Against apparel"]}
            rows={cats.map((c) => { const r = per(c.cost, c.ships), b0 = per(base?.cost, base?.ships); return [c.grp, n0(c.ships), pc(per(c.ships, ships)), inrFull(c.cost), r2(r), c === base || r == null || b0 == null ? "—" : `${r >= b0 ? "+" : ""}${r2(r - b0)}`]; })} total={["Total", n0(ships), "100.0%", inrFull(add(cats, (c) => c.cost)), r2(per(add(cats, (c) => c.cost), ships)), "—"]} />
            <Note>These are the same shipments as the carrier bills above, sorted another way. Don’t add the two. The carrier filter doesn’t apply here.</Note></> : <Note>No product group file is loaded for {mon(month)}.</Note>}</More>
      </div></>,
  };
}

/* ---------- B2B dispatch ---------- */
async function b2bView({ month, prior, all, sp, mon }: Ctx, every: LrGroup[], href: (o: Record<string, string | undefined>) => string): Promise<Shown> {
  const site: LgSite = sp.site === "South" || sp.site === "North" ? sp.site : "Both";
  const [lanes, slab, stores, unpriced, held] = await Promise.all([zoneLanes(month), oneBoxSlab(month, site), storeTop(month, site), unpricedLrs(month, site), pendingRows(month, "b2b")]);
  const here = every.filter((r) => site === "Both" || r.site === site), dims = [["purpose", "Purpose"], ["how", "Transport"], ["carrier", "Carrier"], ["label", "Label in the file"]] as const;
  const val = (r: LrGroup, k: string) => (k === "how" ? r.mode : k === "carrier" ? r.partner : k === "label" ? r.label : r.purpose);
  const picks = Object.fromEntries(dims.map(([k]) => [k, many(sp[k]).filter((x) => every.some((r) => val(r, k) === x))])) as Record<string, string[]>;
  const filtered = dims.some(([k]) => picks[k]!.length), rows = here.filter((r) => dims.every(([k]) => !picks[k]!.length || picks[k]!.includes(val(r, k)))), inM = (m: string, rs = rows) => rs.filter((r) => r.month === m);
  const calc = (rs: LrGroup[]) => ({ lrs: add(rs, (r) => r.lrs), freight: add(rs, (r) => r.freight), qty: add(rs, (r) => r.ratedQty), rate: per(add(rs, (r) => r.ratedFreight), add(rs, (r) => r.ratedQty)), rated: add(rs, (r) => r.ratedLrs), own: add(rs, (r) => r.ownLrs), unpriced: add(rs, (r) => r.unpriced),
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
  const line = (key: ReactNode, a: ReturnType<typeof calc>, b: ReturnType<typeof calc> | null) => [key, n0(a.lrs), inrFull(a.freight), a.lrs && !usable(a) ? <span className="text-warn">Not comparable</span> : r2(a.rate), b && b.lrs && !usable(b) ? "Not comparable" : r2(b?.rate), a.rated === a.lrs ? "All" : `${n0(a.rated)} of ${n0(a.lrs)}`, pc(a.one)];
  const head = (k: string) => [k, "LRs", "Billed", "Per item", mon(prior), "LRs in the rate", "One-box LRs"];
  const sites = (["South", "North"] as const).map((s) => ({ s, a: lead(month, every.filter((r) => r.month === month && r.site === s && dims.every(([k]) => !picks[k]!.length || picks[k]!.includes(val(r, k))))) }));
  const like = sites.every((x) => x.a.rate != null && x.a.rated / x.a.lrs >= 0.95);
  const lane = (s: string, z: string) => lanes.find((l) => l.site === s && l.zone === z), laneRate = (s: string, z: string) => per(lane(s, z)?.freight, lane(s, z)?.qty);
  const zones = uniq(lanes.map((l) => l.zone)).filter((z) => ["NORTH", "SOUTH", "EAST", "WEST"].includes(z)), otherZ = lanes.filter((l) => !zones.includes(l.zone));
  const scope = `${site === "Both" ? "Both sites" : site}${filtered ? ", filters applied" : ""}`, rateName = picks.purpose!.length ? "Freight per item" : "Freight per item, store orders";
  return {
    filters: <><div className="seg"><span className="seg-label">Site</span>{(["Both", "South", "North"] as const).map((s) => { const p = new URLSearchParams(href({ site: s }).split("?")[1]); for (const [k] of dims) picks[k]!.forEach((v) => p.append(k, v)); return <Link key={s} scroll={false} href={`/functions/logistics?${p}`} data-on={site === s} className="seg-item">{s}</Link>; })}</div>
      {dims.map(([k, l]) => <MultiPick key={`${k}${picks[k]}`} label={l} param={k} picked={picks[k]!} options={[...Map.groupBy(inM(month, here), (r) => val(r, k))].map(([value, rs]) => ({ value, note: `${n0(add(rs, (r) => r.lrs))} LRs` })).concat(picks[k]!.filter((x) => !inM(month, here).some((r) => val(r, k) === x)).map((value) => ({ value, note: "0 LRs" }))).filter((o) => o.value).sort((x, y) => x.value.localeCompare(y.value))} />)}</>,
    body: <>
      <FreightTiles month={mon(month)} prior={mon(prior)} billed={cur.lrs ? cur.freight : null} was={was?.freight ?? null} billedFoot={`${n0(cur.lrs)} LRs. ${scope}`} rate={rate.rate} rateWas={rateWas.rate} rateLabel={rateName}
        rateFoot={`${picks.purpose!.length ? "" : "Fresh allocation and replenishment. "}Billed LRs with a quantity${rate.rated === rate.lrs ? "" : `, ${n0(rate.rated)} of ${n0(rate.lrs)}`}`} gaps={gaps} />
      <Trend title={rateName} sub={`Every loaded month. ${scope}. Own vehicle, ₹0 and missing-quantity LRs are left out. The dashed line marks ${mon(month)}.`}>
        <LineTrend unit="rs" lines={site === "Both" ? ["South", "North"] : [site]} picked={mon(month)} data={all.map((m) => ({ label: mon(m), v: Object.fromEntries(["South", "North"].map((s) => [s, lead(m, inM(m).filter((r) => r.site === s)).rate])), note: `${inrFull(calc(inM(m)).freight)} billed in total` }))} /></Trend>
      <Drivers b={was && priceBridge(cells(prior), cells(month))} from={mon(prior)} to={mon(month)} unit="item" among="purposes" label={(k) => k.split("|").slice(0, 2).join(" ").replace("Other", "Site not stated,")} shown="A purpose’s rate also moves with carrier, distance and box size." />
      <section className="card mb-3"><div className="px-4 py-3"><h2 className="font-semibold">By purpose, {mon(month)}</h2><p className="mt-0.5 text-[12.5px] text-ink-3">{scope}. “To review” has labels that disagree or don’t say what the LR was for. “Not comparable” has a price and quantity on under 95% of LRs.</p></div>
        <Table label="By purpose" min={820} head={head("Purpose")} rows={group("purpose").map((x) => line(x.key, x.a, x.b))} total={line("Total", cur, was)} /></section>
      <div className="space-y-3">
        <More title={`Carriers and transport, ${mon(month)}`} sub={scope}><Table label="By carrier" min={820} head={head("Carrier")} rows={group("carrier").map((x) => line(x.key, x.a, x.b))} />
          <Table label="By transport" min={820} head={head("Transport")} rows={group("how").map((x) => line(x.key, x.a, x.b))} /><Note>Transport is shown only where the file or invoice states it.</Note></More>
        <More title={`South and North, ${mon(month)}`} sub={rateName}><Table label="Sites" min={680} head={["Site", "Billed LRs in the rate", "Coverage", "Items", "Per item"]} rows={sites.map(({ s, a }) => [s, n0(a.rated), pc(per(a.rated, a.lrs)), n0(a.qty), r2(a.rate)])} />
          <Note>{like ? "At least 95% of LRs on both sides have a price and quantity, so the averages can be read together. They still include different store regions, so judge a site on the shared routes below." : "One side has a price and quantity on under 95% of its LRs, so don’t compare these averages."}</Note></More>
        <More title={`Routes to store regions, ${mon(month)}`} sub="Fresh allocation and replenishment, both sites. The purpose and carrier filters don’t apply">
          <Table label="Routes" min={820} left={[5]} head={["Store region", "South per item", "North per item", "South items", "North items", "Reading"]} rows={zones.map((z) => {
            const s = laneRate("South", z), n = laneRate("North", z), d = dearerWh({ South: s, North: n }, { South: lane("South", z)?.qty ?? 0, North: lane("North", z)?.qty ?? 0 }), away = zoneClass("South", z) === "cross" ? "South" : "North";
            const read = ["EAST", "WEST"].includes(z) ? (!d ? "One site has no comparable LRs" : !d.cheaper ? "Same cost from both sites" : <span className="text-warn">{d.cheaper === "South" ? "North" : "South"} costs more: {inrFull(d.rupees)} above {d.cheaper}’s rate</span>)
              : <>{away} to {z === "NORTH" ? "North" : "South"} is cross-zone{lane(away, z) ? `: ${n0(lane(away, z)!.qty)} items` : ", none sent"}</>;
            return [z[0] + z.slice(1).toLowerCase(), r2(s), r2(n), n0(lane("South", z)?.qty), n0(lane("North", z)?.qty), read]; })} />
          <Note>East and West have no home warehouse, so only the costlier origin is flagged.{otherZ.length ? ` ${n0(add(otherZ, (l) => l.lrs))} LRs go to stores without a region and aren’t compared.` : ""}</Note></More>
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
      </div></>,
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
    filters: <><MultiPick key={`c${pick}`} label="Carrier" param="carrier" options={names.map((value) => ({ value }))} picked={pick} />{mp && <MultiPick key={`d${dir}`} label="Direction" param="direction" options={dirs.map((d) => ({ value: DIR[d]! }))} picked={dir} />}<span className="text-[12px] text-ink-3">All India. The bills don’t name a warehouse.</span></>,
    body: <>
      <FreightTiles month={mon(month)} prior={mon(prior)} billed={cur.cost} was={was?.cost ?? null} billedFoot={`${n0(cur.lrs)} LRs, ${n0(cur.boxes)} boxes${cur.qty == null ? "" : `, ${n0(cur.qty)} items`}`} rate={cur.rate} rateWas={was?.rate ?? null} rateLabel={`Cost per ${unit}`}
        rateFoot={mp ? "Forward and RTO charges ÷ boxes. The files have no item count" : "Return pickup charges ÷ items returned"} gaps={gaps} />
      <Trend title={mp ? "Marketplace cost per box" : "Store return cost per item"} sub={`Every loaded month, All India. The dashed line marks ${mon(month)}.`}><LineTrend unit="rs" lines={[`Cost per ${unit}`]} picked={mon(month)} data={all.map((m) => { const x = calc(inM(m)); return { label: mon(m), v: { [`Cost per ${unit}`]: x.rate }, note: `${inrFull(x.cost)} billed` }; })} /></Trend>
      <Drivers b={was && priceBridge(cells(prior), cells(month))} from={mon(prior)} to={mon(month)} unit={unit} label={(k) => { const [p, d] = k.split("|") as [string, string]; return mp ? `${p}, ${way(d)}` : p; }} owner={{ volume: mp ? "Marketplace team" : "Returns team" }} />
      <section className="card mb-3"><h2 className="px-4 py-3 font-semibold">{mp ? "Carriers and direction" : "Carriers"}, {mon(month)}</h2>
        <Table label="Carriers" min={820} left={mp ? [1] : []} head={["Carrier", ...(mp ? ["Direction"] : []), "LRs", "Boxes", ...(mp ? [] : ["Items"]), "Billed", "Ad hoc part", `Per ${unit}`, mon(prior)]}
          rows={inM(month).sort((a, b) => (b.amount ?? 0) - (a.amount ?? 0)).map((r) => { const b = calc(inM(prior).filter((x) => x.partner === r.partner && x.direction === r.direction)); return [r.partner, ...(mp ? [DIR[r.direction]!] : []), n0(r.lrs), n0(r.boxes), ...(mp ? [] : [n0(r.qty)]), inrFull(r.amount), r.adhoc == null ? "Not stated" : inrFull(r.adhoc), r2(per(r.amount, units(r))), r2(b.rate)]; })}
          total={["Total", ...(mp ? [""] : []), n0(cur.lrs), n0(cur.boxes), ...(mp ? [] : [n0(cur.qty)]), inrFull(cur.cost), cur.adhoc == null ? "Not stated" : inrFull(cur.adhoc), r2(cur.rate), r2(was?.rate)]} /></section>
      <div className="space-y-3"><More title="Billed by month" sub="All India">{months}</More>
        {pending.length > 0 && <More title={`Waiting for proof of direction, ${mon(month)}`} sub={`${pending.length} LRs, in the total as not resolved`}><Table label="Waiting for proof" min={680} left={[1, 3]} head={["Carrier", "LR", "Amount", "Note in the file"]} rows={pending.map((p) => [p.label, p.ref, r2(p.amount), p.reason])} /></More>}</div></>,
  };
}
