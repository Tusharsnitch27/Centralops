import type { ReactNode } from "react";
import { EmptyState, NoAccess } from "@/components/ui";
import { AopHeader, carry, pickedMonth } from "@/components/aop/AopNav";
import { ExpandRow } from "@/components/functions/ExpandRow";
import { Bar, Drivers, FreightTiles, More, Mores, n0, Note, pc, r2, Table } from "@/components/functions/Freight";
import { LineTrend } from "@/components/functions/LineTrend";
import { FilterRow, type Pick } from "@/components/functions/FilterRow";
import { entitledUser } from "@/server/auth/grants";
import { listCycles, resolveCycle } from "@/server/aop/model";
import { b2cRows, categoryRows, lrGroups, oneBoxSlab, rvpRows, shippedRows, zoneLanes, type LgSite, type LrGroup } from "@/server/aop/lgAnalysis";
import { b2cBridge, per, priceBridge, thinForward, type CourierRow } from "@/server/aop/lgMath";
import { dearerWh } from "@/server/functions/math";
import { addMonths, fmtMonth } from "@/lib/dates";
import { inr, inrFull } from "@/lib/format";

export const metadata = { title: "Cost Control · Logistics" };
type Many = string | string[] | undefined;
type SP = { cycle?: string; site?: string; month?: string; span?: string; from?: string; to?: string; mode?: string; view?: string; carrier?: Many; purpose?: Many; label?: Many; how?: Many; direction?: Many };
const VIEWS = [["b2c", "B2C"], ["b2b", "B2B dispatch"], ["returns", "Store returns"], ["marketplace", "Marketplace"]] as const;
type View = (typeof VIEWS)[number][0];
const many = (v: Many) => [v ?? []].flat().filter(Boolean);
const uniq = (xs: string[]) => [...new Set(xs)].sort();
const add = <T,>(rs: T[], f: (r: T) => number | null) => rs.reduce((a, r) => a + (f(r) ?? 0), 0);
const known = <T,>(rs: T[], f: (r: T) => number | null) => { const xs = rs.map(f).filter((x) => x != null); return xs.length ? xs.reduce((a, x) => a + x, 0) : null; };
const DIR: Record<string, string> = { FWD: "Forward", RTO: "RTO", RVP: "Store return", UNRESOLVED: "Direction not stated", UNKNOWN: "Not stated" };
const way = (d: string) => (d === "RTO" ? "RTO" : DIR[d]!.toLowerCase());
const RETAIL = ["Retail fresh allocation", "Retail replenishment"];
/** months = the bills shown; before = the same number of months just before them, empty when any isn’t loaded. now and was name the two periods. */
type Ctx = { month: string; months: string[]; before: string[]; now: string; was: string; all: string[]; sp: SP; mon: (m: string) => string };
type LaneSite = "South" | "North";
type Shown = { site?: LgSite; picks: Pick[]; note?: string; body: ReactNode };

/** Cost Control › Logistics: what carriers billed (pre-tax, before credit notes) for one month, and why it moved. Read across teams, so bill checks live in AOP › Data (lgChecks), not here. */
export default async function LogisticsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  if (!(await entitledUser("cost_control"))) return <NoAccess what="Cost Control" />;
  const view: View = VIEWS.find(([k]) => k === sp.view)?.[0] ?? "b2c";
  const [cycles, cycle] = await Promise.all([listCycles(), resolveCycle(sp.cycle)]);
  const data = view === "b2c" ? { b2c: await b2cRows() } : view === "b2b" ? { b2b: await lrGroups() } : { rvp: (await rvpRows()).filter((r) => (r.flow === "Marketplace") === (view === "marketplace")) };
  const all = uniq(Object.values(data)[0]!.map((r: { month: string }) => r.month));
  const want = pickedMonth(sp), last = all.at(-1), span = sp.span === "3" || sp.span === "all" ? sp.span : null, month = span ? last : want && all.includes(want) ? want : all.filter((m) => !want || m <= want).at(-1) ?? last;
  const href = (o: Record<string, string | undefined>) => { const p = new URLSearchParams({ ...carry(sp), view, ...(month && { month }), ...(span && { span }) }); for (const [k, v] of Object.entries(o)) if (v) p.set(k, v); else p.delete(k); return `/functions/logistics?${p}`; };
  const header = <AopHeader analysis keep={sp} active="logistics" cycleId={cycle?.id ?? null} cycles={cycles} title="Logistics" subtitle="Carrier bills, before tax and credit notes. Budgets and booking status are in AOP."
    sub={{ label: "Logistics", items: VIEWS.map(([k, label]) => ({ label, on: view === k, href: href({ view: k, ...(span ? { span } : { month: want ?? month }) }) })) }} />;
  if (!month) return <div className="animate-fade-in">{header}<div className="card"><EmptyState title={`No ${VIEWS.find(([k]) => k === view)![1]} bills loaded`} body="Upload them in AOP, under Data." /></div></div>;
  const mon = (m: string) => fmtMonth(m), months = span === "all" ? all : span ? all.slice(-3) : [month];
  const back = months.map((m) => addMonths(m, -months.length)), before = back.every((m) => all.includes(m)) ? back : [];
  const range = (ms: string[]) => (ms.length === 1 ? mon(ms[0]!) : `${mon(ms[0]!)} to ${mon(ms.at(-1)!)}`);
  const ctx: Ctx = { month, months, before, now: range(months), was: range(back), all, sp, mon };
  const { body, ...bar } = data.b2c ? await b2cView(ctx, data.b2c) : data.b2b ? await b2bView(ctx, data.b2b) : await rvpView(ctx, data.rvp!, view === "marketplace");
  return (
    <div className="animate-fade-in">
      {header}
      <FilterRow {...bar} months={all.map((m) => ({ value: m, label: mon(m) }))} month={month} span={span} spans={[...(all.length > 3 ? [{ value: "3", label: `${mon(all.at(-3)!)} to ${mon(month)}` }] : []), ...(all.length > 1 ? [{ value: "all", label: `${mon(all[0]!)} to ${mon(month)}` }] : [])]} sites={bar.site && ["Both", "South", "North"]} />
      {!span && want && want !== month && <p className="mb-3 text-[13px] text-warn">{mon(want)} bills aren’t loaded yet. Showing {mon(month)}.</p>}
      <div className="transition-opacity duration-150 peer-data-[pending]:pointer-events-none peer-data-[pending]:opacity-50">{body}</div>
    </div>
  );
}

const Trend = ({ title, sub, children }: { title: string; sub: string; children: ReactNode }) => (
  <section aria-label={title} className="card mb-3 px-4 py-3"><h2 className="font-semibold">{title}</h2><p className="mb-2 mt-0.5 text-[12.5px] text-ink-3">{sub}</p>{children}</section>);

/* ---------- B2C ---------- */
type B2c = Awaited<ReturnType<typeof b2cRows>>[number];
async function b2cView({ month, months, before, now: period, was: prior, all, sp, mon }: Ctx, every: B2c[]): Promise<Shown> {
  const [cats, moved] = await Promise.all([categoryRows(months), shippedRows()]);
  const names = uniq(every.map((r) => r.courier)), pick = many(sp.carrier).filter((x) => names.includes(x)), rows = every.filter((r) => !pick.length || pick.includes(r.courier));
  const of = (ms: string[], courier?: string) => rows.filter((r) => ms.includes(r.month) && (!courier || r.courier === courier));
  const calc = (rs: CourierRow[]) => {
    const t = (k: string) => rs.filter((r) => r.type === k), f = t("FWD"), fwd = add(f, (r) => r.awbs), cost = add(rs, (r) => r.cost), back = add(rs.filter((r) => r.type === "RTO" || r.type === "DTO"), (r) => r.awbs);
    const one = (k: string) => ({ awbs: add(t(k), (r) => r.awbs), cost: add(t(k), (r) => r.cost) });
    const fq = f.filter((r) => r.qty != null);
    return { cost, fwd, back, rate: per(cost, fwd), F: one("FWD"), R: one("RTO"), D: one("DTO"), perItem: per(add(fq, (r) => r.cost), add(fq, (r) => r.qty)), itemCover: per(add(fq, (r) => r.awbs), fwd) };
  };
  // items for each AWB, from cp_1's pickups of the same months
  const perAwb = (ms: string[], courier: string) => { const rs = moved.filter((r) => ms.includes(r.month) && r.type === "FWD" && r.courier === courier); return per(known(rs, (r) => r.qty), add(rs, (r) => r.awbs)); };
  // billed AWBs × each carrier's own items per AWB; nothing when a carrier with forward AWBs isn't in cp_1
  const itemCost = (ms: string[], couriers = uniq(of(ms).map((r) => r.courier))) => { const xs = couriers.map((k) => ({ f: calc(of(ms, k)).fwd, i: perAwb(ms, k) })).filter((x) => x.f); return xs.length && xs.every((x) => x.i != null) ? per(add(couriers, (k) => calc(of(ms, k)).cost), add(xs, (x) => x.f * x.i!)) : null; };
  const cur = calc(of(months)), was = of(before).length ? calc(of(before)) : null, now = uniq(of(months).map((r) => r.courier));
  const by = now.map((c) => ({ c, a: calc(of(months, c)), b: of(before, c).length ? calc(of(before, c)) : null })).sort((x, y) => y.a.cost - x.a.cost);
  // a handful of forward AWBs under thousands of returns gives no usable rate
  const cell = (c: string, ms: string[]) => { const x = calc(of(ms, c)); return thinForward(x.fwd, x.back) ? <span title={`${n0(x.back)} returns on ${n0(x.fwd)} forward AWBs, so there is no usable rate`}>—</span> : r2(x.rate); };
  const about = (x: (typeof by)[number]) => {
    const { a, b } = x, back = (y: typeof a) => per(y.R.cost + y.D.cost, y.fwd), fw = (y: typeof a) => per(y.F.cost, y.fwd);
    return <div className="max-w-3xl space-y-1.5 pr-4 text-[12.5px] text-ink-2">
      {a.fwd ? <p>All-in {r2(a.rate)} = forward {r2(fw(a))} + returns {r2(back(a))} per forward AWB.{b?.fwd ? ` In ${prior}: ${r2(b.rate)} = ${r2(fw(b))} + ${r2(back(b))}.` : ""}</p> : <p>No forward AWBs billed, so there is no cost per forward AWB.</p>}
      {a.fwd > 0 && b && b.fwd > 0 && Math.abs(back(a)! - back(b)!) > Math.abs(fw(a)! - fw(b)!) && <p>Most of the change is returns: {n0(a.D.awbs)} return pickups and {n0(a.R.awbs)} RTO on {n0(a.fwd)} forward AWBs, against {n0(b.D.awbs)} and {n0(b.R.awbs)} on {n0(b.fwd)}. The forward charge moved {r2(fw(a)! - fw(b)!)}.</p>}
      <p className="text-ink-3">{a.perItem == null ? "Item counts aren’t in this month’s file, so there is no cost per item." : `Forward charge per item: ${r2(a.perItem)}${a.itemCover! < 0.995 ? `, on ${pc(a.itemCover)} of forward AWBs` : ""}. Returns aren’t in it.`} RTO {r2(per(a.R.cost, a.R.awbs))} and return pickup {r2(per(a.D.cost, a.D.awbs))} per AWB.</p></div>;
  };
  const right = "whitespace-nowrap text-right tabular", ships = add(cats, (c) => c.ships), base = cats.find((c) => c.grp === "Apparel only");
  return {
    picks: [{ label: "Carrier", param: "carrier", options: names.map((value) => ({ value })), picked: pick }], note: "All India. The bills don’t name a warehouse.",
    body: <>
      <FreightTiles month={period} prior={prior} billed={cur.cost} was={was?.cost ?? null} billedFoot={`${n0(cur.fwd)} forward, ${n0(cur.R.awbs)} RTO, ${n0(cur.D.awbs)} return pickups`} rate={cur.rate} rateWas={was?.rate ?? null}
        rateLabel="Courier cost per forward AWB" rateFoot={itemCost(months) == null ? "All forward, RTO and return charges ÷ forward AWBs" : `Forward, RTO and returns together. About ${r2(itemCost(months))} per item`} />
      <Trend title="Courier cost per forward AWB" sub={`Every loaded month, All India${pick.length ? `, ${pick.join(", ")}` : ""}. The dashed line marks ${mon(month)}.`}>
        <LineTrend unit="rs" lines={["Cost per forward AWB"]} picked={mon(month)} data={all.map((m) => { const x = calc(of([m])); return { label: mon(m), v: { "Cost per forward AWB": x.rate }, note: `${inrFull(x.cost)} billed` }; })} /></Trend>
      <section className="card mb-3"><div className="px-4 py-3"><h2 className="font-semibold">Carriers, {period}</h2><p className="mt-0.5 text-[12.5px] text-ink-3">Open a carrier to see forward and return charges apart. Items per AWB is from cp_1, so cost per item is close, not billed.</p></div>
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Carriers"><table className="table-base min-w-[900px]"><thead><tr><th className="pl-11">Carrier</th><th className="text-right">Billed</th><th className="text-right">Forward</th><th className="text-right">RTO</th><th className="text-right">Returns</th><th className="text-right">Per fwd AWB</th><th className="text-right">{prior}</th><th className="text-right">Items / AWB</th><th className="text-right">Per item</th></tr></thead>
          <tbody>{by.map((x) => <ExpandRow key={x.c} name={x.c} label={<span className="font-medium">{x.c}</span>} cols={9} cells={<><td className={right}>{inrFull(x.a.cost)}<Bar v={x.a.cost} max={by[0]!.a.cost} /></td><td className={right}>{n0(x.a.fwd)}</td><td className={right}>{pc(per(x.a.R.awbs, x.a.fwd))}</td><td className={right}>{n0(x.a.D.awbs)}</td>
            <td className={right}>{x.a.fwd ? cell(x.c, months) : <span className="text-ink-3">Returns only</span>}</td><td className={`${right} text-ink-3`}>{x.b ? cell(x.c, before) : "—"}</td><td className={right}>{perAwb(months, x.c)?.toFixed(2) ?? "—"}</td><td className={right}>{x.a.fwd && !thinForward(x.a.fwd, x.a.back) ? r2(itemCost(months, [x.c])) : "—"}</td></>}>{about(x)}</ExpandRow>)}
            <tr className="border-t-2 border-line font-semibold"><td className="pl-11">Total</td><td className={right}>{inrFull(cur.cost)}</td><td className={right}>{n0(cur.fwd)}</td><td className={right}>{pc(per(cur.R.awbs, cur.fwd))}</td><td className={right}>{n0(cur.D.awbs)}</td><td className={right}>{r2(cur.rate)}</td><td className={`${right} text-ink-3`}>{r2(was?.rate)}</td><td /><td className={right}>{r2(itemCost(months))}</td></tr></tbody></table></div></section>
      <Drivers b={was && b2cBridge(of(before), of(months))} from={prior} to={period} unit="AWB" shown="A carrier’s rate covers its forward, RTO and return charges together; the rate shown is the forward one where there is one." />
      <Mores>
        <More title="Cost per forward AWB by carrier, every month" sub="All India">
          <Table label="Cost per forward AWB by carrier and month" min={820} head={["Carrier", ...all.map(mon)]} rows={uniq(rows.map((r) => r.courier)).map((c) => [c, ...all.map((m) => cell(c, [m]))])} total={["All carriers", ...all.map((m) => r2(calc(of([m])).rate))]} />
          <Note>A dash means no forward AWBs, or over ten returns billed for each one, so there is no usable rate. The cost still counts in the total.</Note></More>
        <More title={`What the package held, ${period}`} sub="Forward shipments with a known product group">
          {cats.length ? <><Table label="Cost by product group" min={640} head={["Product group", "Shipments", "Share", "Billed", "Per shipment", "Against apparel"]}
            rows={cats.map((c) => { const r = per(c.cost, c.ships), b0 = per(base?.cost, base?.ships); return [c.grp, n0(c.ships), pc(per(c.ships, ships)), inrFull(c.cost), r2(r), c === base || r == null || b0 == null ? "—" : `${r >= b0 ? "+" : ""}${r2(r - b0)}`]; })} total={["Total", n0(ships), "100.0%", inrFull(add(cats, (c) => c.cost)), r2(per(add(cats, (c) => c.cost), ships)), "—"]} />
            <Note>These are the same shipments as the carrier bills above, sorted another way. Don’t add the two. The carrier filter doesn’t apply here.</Note></> : <Note>No product group file is loaded for {period}.</Note>}</More>
      </Mores></>,
  };
}

/* ---------- B2B dispatch ---------- */
/** The bill names a dedicated vehicle, PTL or FTL, or nothing more: that is the carrier's standard service, not a missing carrier. */
const how = (r: LrGroup) => (r.mode === "Not stated" ? "Standard" : r.mode);
async function b2bView({ month, months, before, now, was: prior, all, sp, mon }: Ctx, every: LrGroup[]): Promise<Shown> {
  const site: LgSite = sp.site === "South" || sp.site === "North" ? sp.site : "Both";
  const [lanes, slab] = await Promise.all([zoneLanes(months), oneBoxSlab(months, site)]);
  const here = every.filter((r) => site === "Both" || r.site === site), dims = [["purpose", "Purpose"], ["how", "Transport"], ["carrier", "Carrier"], ["label", "File label"]] as const;
  const val = (r: LrGroup, k: string) => (k === "how" ? how(r) : k === "carrier" ? r.partner : k === "label" ? r.label : r.purpose === "To review" ? "Other" : r.purpose);
  const picks = Object.fromEntries(dims.map(([k]) => [k, many(sp[k]).filter((x) => every.some((r) => val(r, k) === x))])) as Record<string, string[]>;
  const filtered = dims.some(([k]) => picks[k]!.length), fits = (r: LrGroup) => dims.every(([k]) => !picks[k]!.length || picks[k]!.includes(val(r, k))), rows = here.filter(fits), inM = (ms: string[], rs = rows) => rs.filter((r) => ms.includes(r.month));
  const calc = (rs: LrGroup[]) => ({ lrs: add(rs, (r) => r.lrs), freight: add(rs, (r) => r.freight), items: add(rs, (r) => r.qty), rated: add(rs, (r) => r.ratedLrs), own: add(rs, (r) => r.ownLrs), rate: per(add(rs, (r) => r.ratedFreight), add(rs, (r) => r.ratedQty)),
    one: per(add(rs, (r) => r.oneLrs), add(rs, (r) => r.lrs)), oneF: per(add(rs, (r) => r.oneFreight), add(rs, (r) => r.freight)) });
  type Sum = ReturnType<typeof calc>;
  const cur = calc(inM(months)), was = inM(before).length ? calc(inM(before)) : null;
  // accessories go hundreds to a box, so the lead rate is store orders unless a purpose is picked
  const lead = (ms: string[], rs = rows) => calc(inM(ms, rs).filter((r) => picks.purpose!.length || RETAIL.includes(r.purpose))), rate = lead(months), rateWas = lead(before);
  // a rate is shown only when nearly every carrier LR has a price and a quantity
  const usable = (a: Sum) => a.rated > 0 && a.rated >= 0.95 * (a.lrs - a.own), shown = (a: Sum | null) => (a && usable(a) ? r2(a.rate) : "—");
  const cells = (ms: string[]) => [...Map.groupBy(inM(ms), (r) => `${r.site}|${val(r, "purpose")}`)].flatMap(([k, rs]) => {
    const both = [months, before].every((x) => usable(calc(inM(x).filter((r) => `${r.site}|${val(r, "purpose")}` === k)))), f = add(rs, (r) => r.freight), rated = add(rs, (r) => r.ratedFreight);
    return both ? [{ k, units: add(rs, (r) => r.ratedQty), cost: rated }, { k: `${k}|rest`, units: null, cost: f - rated }] : [{ k: `${k}|rest`, units: null, cost: f }];
  });
  const group = (key: (r: LrGroup) => string) => [...Map.groupBy(inM(months), key)].map(([k, rs]) => ({ k, a: calc(rs), b: calc(inM(before).filter((r) => key(r) === k)) })).sort((x, y) => y.a.freight - x.a.freight);
  const line = (k: ReactNode, a: Sum, b: Sum | null) => [k, n0(a.lrs), a.items ? n0(a.items) : "—", <>{inrFull(a.freight)}{a !== cur && <Bar v={a.freight} max={cur.freight} />}</>, shown(a), shown(b), pc(a.one)];
  const head = (k: string) => [k, "LRs", "Items", "Billed", "Per item", prior, "One-box LRs"];
  const sites = (["South", "North"] as const).map((s) => { const rs = every.filter((r) => r.site === s && fits(r)); return { s, a: lead(months, rs), b: lead(before, rs) }; });
  // cross-zone: each month at its own rates, then added up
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
  const scope = `${site === "Both" ? "Both sites" : site}${filtered ? ", filters applied" : ""}`, rateName = picks.purpose!.length ? "Freight per item" : "Freight per item, store orders", lines = site === "Both" ? ["South", "North"] : [site];
  return {
    site, picks: dims.map(([k, label]) => ({ label, param: k, picked: picks[k]!, options: [...Map.groupBy(inM(months, here), (r) => val(r, k))].map(([value, rs]) => ({ value, note: `${n0(add(rs, (r) => r.lrs))} LRs` }))
      .concat(picks[k]!.filter((x) => !inM(months, here).some((r) => val(r, k) === x)).map((value) => ({ value, note: "0 LRs" }))).filter((o) => o.value).sort((x, y) => x.value.localeCompare(y.value)) })),
    body: <>
      <FreightTiles month={now} prior={prior} billed={cur.lrs ? cur.freight : null} was={was?.freight ?? null} billedFoot={`${n0(cur.lrs)} LRs. ${scope}`} rate={rate.rate} rateWas={rateWas.rate} rateLabel={rateName}
        rateFoot={picks.purpose!.length ? "Billed freight ÷ items" : "Fresh allocation and replenishment freight ÷ items"} />
      <Trend title={rateName} sub={`Every loaded month. ${scope}. Own vehicle isn’t included. The dashed line marks ${mon(month)}.`}>
        <LineTrend unit="rs" lines={lines} picked={mon(month)} data={all.map((m) => ({ label: mon(m), v: Object.fromEntries(lines.map((s) => [s, lead([m], rows.filter((r) => r.site === s)).rate])), note: `${inrFull(calc(inM([m])).freight)} billed in total` }))} /></Trend>
      <section className="card mb-3"><div className="px-4 py-3"><h2 className="font-semibold">By purpose, {now}</h2><p className="mt-0.5 text-[12.5px] text-ink-3">{scope}. When one charge covers a truck carrying several LRs, it is split across them by boxes.</p></div>
        <Table label="By purpose" min={760} head={head("Purpose")} rows={group((r) => val(r, "purpose")).map((x) => line(x.k, x.a, x.b))} total={line("Total", cur, was)} /></section>
      <Drivers b={was && priceBridge(cells(before), cells(months))} from={prior} to={now} unit="item" among="purposes" label={(k) => k.split("|").slice(0, 2).join(" ").replace(/^Other /, "Site not stated, ")} shown="A purpose’s rate also moves with carrier, distance and box size." />
      <section className="card mb-3"><div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 px-4 py-3"><div><h2 className="font-semibold">Cross-zone freight, {now}</h2><p className="mt-0.5 text-[12.5px] text-ink-3">Store orders sent from the other warehouse, against the home warehouse’s rate to the same region. Both sites; the other filters don’t apply.</p></div>
        <p className="whitespace-nowrap text-[12.5px] text-ink-3"><span title={inrFull(routeSum)} className="text-[18px] font-semibold tabular text-ink">{routeSum == null ? "Not known" : inr(routeSum)}</span> {routeSum == null ? "" : routeSum >= 0 ? "extra" : "less"}</p></div>
        <Table label="Cross-zone freight" min={860} left={[1]} head={["Store region", "Sent from", "Items", "Rate paid", "Rate from the other site", "Extra freight"]} rows={route.map((x) => [x.z, !x.away ? "Same rate from both sites" : x.home ? (x.items ? `${x.away}. Home is ${x.home}` : `${x.home} only`) : `${x.away}. ${x.base} costs less`,
          x.items ? n0(x.items) : "—", r2(per(x.paid, x.items)), r2(per(x.at, x.items)), x.extra == null ? "Not known" : x.extra ? inrFull(x.extra) : "—"])} />
        <Note>East and West have no home warehouse, so they count only what the costlier site sent.{otherZ.length ? ` ${n0(add(otherZ, (l) => l.lrs))} LRs go to stores without a region and aren’t compared.` : ""}</Note></section>
      <Mores>
        <More title={`Carriers and transport, ${now}`} sub={scope}><Table label="Carriers and transport" min={760} head={head("Carrier")} rows={group((r) => (how(r) === "Standard" ? r.partner : `${r.partner}, ${/TL$/.test(r.mode) ? r.mode : r.mode.toLowerCase()}`)).map((x) => line(x.k, x.a, x.b))} total={line("Total", cur, was)} />
          <Note>Dedicated, PTL and FTL are shown where the bill names them. The rest is the carrier’s standard service, including Movemate’s trucks for store openings.</Note></More>
        <More title={`South and North, ${now}`} sub={rateName}><Table label="Sites" min={680} head={["Site", "LRs", "Items", "Billed", "Per item", prior]} rows={sites.map(({ s, a, b }) => [s, n0(a.lrs), n0(a.items), inrFull(a.freight), shown(a), shown(b)])} />
          <Note>The two sites serve different store regions, so compare them on the cross-zone table above.</Note></More>
        <More title={`One-box LRs, ${now}`} sub={`${pc(cur.one)} of LRs, ${pc(cur.oneF)} of freight. ${scope}`}>
          <div className="px-4 py-3"><LineTrend unit="pct" height={180} picked={mon(month)} lines={lines} data={all.map((m) => ({ label: mon(m), v: Object.fromEntries(lines.map((s) => { const x = calc(inM([m]).filter((r) => r.site === s)).one; return [s, x == null ? null : x * 100]; })) }))} /></div>
          <Table label="Most common weight" min={680} head={["Carrier", "One-box LRs", "Most common charged weight", "LRs at that weight", "Freight at that weight"]} rows={slab.map((x) => [x.partner, n0(x.oneBox), x.kg == null ? "—" : `${x.kg} kg`, n0(x.lrs), inrFull(x.freight)])} />
          <Note>Many one-box LRs at one weight can point to a minimum charge. The weight table covers all purposes.</Note></More>
      </Mores></>,
  };
}

/* ---------- Store returns and Marketplace ---------- */
type Rvp = Awaited<ReturnType<typeof rvpRows>>[number];
async function rvpView({ month, months: picked, before, now, was: prior, all, sp, mon }: Ctx, every: Rvp[], mp: boolean): Promise<Shown> {
  const names = uniq(every.map((r) => r.partner)), dirs = uniq(every.map((r) => r.direction));
  const pick = many(sp.carrier).filter((x) => names.includes(x)), dir = mp ? many(sp.direction).filter((x) => dirs.some((d) => DIR[d] === x)) : [];
  const rows = every.filter((r) => (!pick.length || pick.includes(r.partner)) && (!dir.length || dir.includes(DIR[r.direction]!))), inM = (ms: string[]) => rows.filter((r) => ms.includes(r.month));
  // items for store returns; the marketplace files give boxes only
  const units = (r: Rvp) => (mp ? r.boxes : r.qty), unit = mp ? "box" : "item";
  const calc = (rs: Rvp[]) => { const ok = rs.filter((r) => units(r) && r.amount != null); return { cost: known(rs, (r) => r.amount), lrs: known(rs, (r) => r.lrs), boxes: known(rs, (r) => r.boxes), qty: known(rs, (r) => r.qty), rate: per(add(ok, (r) => r.amount), add(ok, units)), adhoc: known(rs, (r) => r.adhoc) }; };
  const cur = calc(inM(picked)), was = inM(before).length ? calc(inM(before)) : null, cells = (ms: string[]) => inM(ms).map((r) => ({ k: `${r.partner}|${r.direction}`, units: units(r), cost: r.amount ?? 0 }));
  const name = (r: Rvp) => (mp ? `${r.partner}, ${way(r.direction)}` : r.partner);
  const months = <Table label="Billed by month" min={820} head={["Carrier", ...all.map(mon)]} rows={uniq(rows.map(name)).map((k) => [k, ...all.map((m) => inrFull(known(inM([m]).filter((r) => name(r) === k), (r) => r.amount)))])} total={["Total", ...all.map((m) => inrFull(calc(inM([m])).cost))]} />;
  return {
    picks: [{ label: "Carrier", param: "carrier", options: names.map((value) => ({ value })), picked: pick }, ...(mp ? [{ label: "Direction", param: "direction", options: dirs.map((d) => ({ value: DIR[d]! })), picked: dir }] : [])], note: "All India. The bills don’t name a warehouse.",
    body: <>
      <FreightTiles month={now} prior={prior} billed={cur.cost} was={was?.cost ?? null} billedFoot={`${n0(cur.lrs)} LRs, ${n0(cur.boxes)} boxes${cur.qty == null ? "" : `, ${n0(cur.qty)} items`}`} rate={cur.rate} rateWas={was?.rate ?? null} rateLabel={`Cost per ${unit}`}
        rateFoot={mp ? "Forward and RTO charges ÷ boxes. The files have no item count" : "Return pickup charges ÷ items returned"} />
      <Trend title={mp ? "Marketplace cost per box" : "Store return cost per item"} sub={`Every loaded month, All India. The dashed line marks ${mon(month)}.`}><LineTrend unit="rs" lines={[`Cost per ${unit}`]} picked={mon(month)} data={all.map((m) => { const x = calc(inM([m])); return { label: mon(m), v: { [`Cost per ${unit}`]: x.rate }, note: `${inrFull(x.cost)} billed` }; })} /></Trend>
      <Drivers b={was && priceBridge(cells(before), cells(picked))} from={prior} to={now} unit={unit} label={(k) => { const [p, d] = k.split("|") as [string, string]; return mp ? `${p}, ${way(d)}` : p; }} owner={{ volume: mp ? "Marketplace team" : "Returns team" }} />
      <section className="card mb-3"><h2 className="px-4 py-3 font-semibold">{mp ? "Carriers and direction" : "Carriers"}, {now}</h2>
        <Table label="Carriers" min={820} left={mp ? [1] : []} head={["Carrier", ...(mp ? ["Direction"] : []), "LRs", "Boxes", ...(mp ? [] : ["Items"]), "Billed", "Ad hoc part", `Per ${unit}`, prior]}
          rows={[...Map.groupBy(inM(picked), (r) => `${r.partner}|${r.direction}`)].map(([k, rs]) => ({ r: rs[0]!, a: calc(rs), b: calc(inM(before).filter((x) => `${x.partner}|${x.direction}` === k)) })).sort((x, y) => (y.a.cost ?? 0) - (x.a.cost ?? 0)).map(({ r, a, b }) => [r.partner, ...(mp ? [DIR[r.direction]!] : []), n0(a.lrs), n0(a.boxes), ...(mp ? [] : [n0(a.qty)]), inrFull(a.cost), a.adhoc == null ? "Not stated" : inrFull(a.adhoc), r2(a.rate), r2(b.rate)])}
          total={["Total", ...(mp ? [""] : []), n0(cur.lrs), n0(cur.boxes), ...(mp ? [] : [n0(cur.qty)]), inrFull(cur.cost), cur.adhoc == null ? "Not stated" : inrFull(cur.adhoc), r2(cur.rate), r2(was?.rate)]} /></section>
      <Mores><More title="Billed by month" sub="All India">{months}</More></Mores></>,
  };
}
