import Link from "next/link";
import { EmptyState } from "@/components/ui";
import { AopHeader, carry, pickedMonth } from "@/components/aop/AopNav";
import { Section } from "@/components/aop/processing/bits";
import { entitledUser } from "@/server/auth/grants";
import { NoAccess } from "@/components/ui";
import { q } from "@/server/db";
import { listCycles, resolveCycle } from "@/server/aop/model";
import { b2bBy, b2bCategories, b2cRows, lgMonths, minCharge, retailCorrelation, storeTop, zoneLanes, type B2bAgg, type LgSite } from "@/server/aop/lgAnalysis";
import { inrFull } from "@/lib/format";
import { OneBoxTrend } from "@/components/aop/OneBoxTrend";
import { cn } from "@/lib/cn";

export const metadata = { title: "Cost Control · Logistics" };
type SP = { cycle?: string; site?: string; cat?: string; month?: string; from?: string; to?: string; mode?: string };
const n0 = (v: number | null | undefined) => (v == null ? "—" : new Intl.NumberFormat("en-IN").format(Math.round(v)));
const r2 = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? "—" : `₹${v.toFixed(2)}`);
const pc = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? "—" : `${(v * 100).toFixed(1)}%`);
const div = (a: number, b: number | null | undefined) => (b ? a / b : null);
const mon = (m: string) => new Date(`${m}T00:00:00Z`).toLocaleString("en-IN", { month: "short", year: "2-digit", timeZone: "UTC" });
const SITE_ZONE: Record<string, string> = { South: "SOUTH", North: "NORTH" };

/**
 * Cost Control › Logistics: the imported working files (billed, before credit notes) — B2C courier CPS / RTO, B2B LR economics
 * (1-box, minimum charge, type, partner, zone lanes) and freight against retail dispatch volume from the journey spine.
 */
export default async function LogisticsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const u = await entitledUser("cost_control");
  if (!u) return <NoAccess what="Cost Control" />;
  const [cycles, cycle, all, cats] = await Promise.all([listCycles(), resolveCycle(sp.cycle), lgMonths(), b2bCategories()]);
  const header = <AopHeader analysis keep={sp} active="logistics" cycleId={cycle?.id ?? null} cycles={cycles} title="Logistics" subtitle="B2C courier cost includes all pre-tax forward and return charges divided by forward AWBs, before credits." />;
  if (!all.length) return <div className="animate-fade-in">{header}<div className="card"><EmptyState title="No logistics files loaded" body="Upload them on AOP › Data." /></div></div>;
  const site: LgSite = sp.site === "South" || sp.site === "North" ? sp.site : "Both";
  // dispatch categories: several can be picked (comma list); none = all
  const picked = [sp.cat ?? ""].flat().join(",").split(",").filter((x) => cats.includes(x)), cat = picked.length ? picked : null;
  const toggle = (x: string) => { const n = picked.includes(x) ? picked.filter((y) => y !== x) : [...picked, x]; return n.length ? n.join(",") : undefined; };
  const months = sp.month && /^\d{4}-(0[1-9]|1[0-2])-01$/.test(sp.month) ? [sp.month] : all;
  const href = (o: Partial<SP>) => `/functions/logistics?${new URLSearchParams(Object.entries({ ...carry(sp), site, cat: cat?.join(","), month: sp.month, ...o }).filter(([, v]) => v) as [string, string][])}`;

  const rvp = await q<{ month: string; partner: string; flow: string; lrs: number | null; boxes: number | null; qty: number | null; amount: number | null; adhoc: number | null; kg: number | null }>(
    `select month::text as month, partner, flow, lrs::float8 as lrs, boxes::float8 as boxes, qty::float8 as qty, amount::float8 as amount, adhoc::float8 as adhoc, kg::float8 as kg
     from lg_rvp_month where month = any($1::date[]) order by flow, partner, month`, [all]);
  const rvpPartners = [...new Set(rvp.map((r) => `${r.flow}|${r.partner}`))];
  const [courierRows, byMonth, byCat, byType, byPartner, floor, lanes, corr, stores, southM, northM, bothM] = await Promise.all([
    b2cRows(months), b2bBy("month", months, site, cat), b2bBy("category", months, site, null), b2bBy("type", months, site, cat),
    b2bBy("partner", months, site, cat), minCharge(months, site, cat), zoneLanes(months, "Both", cat), retailCorrelation(months, site), storeTop(months, site),
    b2bBy("month", all, "South", cat), b2bBy("month", all, "North", cat), b2bBy("month", all, "Both", cat),
  ]);
  // 1-box share trend, every month, split by warehouse (the site filter does not apply: the split is the point)
  const share = (rs: B2bAgg[], m: string) => { const r = rs.find((x) => x.key === m); return r?.lrs ? (100 * r.oneBoxLrs) / r.lrs : null; };
  const oneBox = all.map((m) => ({ label: mon(m), both: share(bothM, m), South: share(southM, m), North: share(northM, m) }));
  const tot = byMonth.reduce((a, r) => ({ lrs: a.lrs + r.lrs, qty: a.qty + r.qty, freight: a.freight + r.freight, oneBoxLrs: a.oneBoxLrs + r.oneBoxLrs, oneBoxFreight: a.oneBoxFreight + r.oneBoxFreight }),
    { lrs: 0, qty: 0, freight: 0, oneBoxLrs: 0, oneBoxFreight: 0 });
  const quickCommerce = courierRows.filter(r => r.courier === "Blitz Hyperlocal (Q-Com)");
  const b2c = courierRows.filter(r => r.courier !== "Blitz Hyperlocal (Q-Com)");
  const couriers = [...new Set(b2c.map((r) => r.courier))];
  const c = (courier: string, type: string, m?: string) => b2c.filter((r) => r.courier === courier && r.type === type && (!m || r.month === m))
    .reduce((a, r) => ({ awbs: a.awbs + (r.awbs ?? 0), cost: a.cost + (r.cost ?? 0), qty: a.qty + (r.qty ?? 0) }), { awbs: 0, cost: 0, qty: 0 });
  const b2cTot = b2c.filter((r) => ["FWD", "RTO", "DTO"].includes(r.type)).reduce((a, r) => ({ awbs: a.awbs + (r.awbs ?? 0), cost: a.cost + (r.cost ?? 0) }), { awbs: 0, cost: 0 });
  const fwdAll = couriers.reduce((a, k) => a + c(k, "FWD").awbs, 0);
  const visibleLanes = lanes.filter((l) => site === "Both" || l.site === site);
  const zoneTot = visibleLanes.reduce((a, l) => a + l.freight, 0);

  const aggRow = (r: B2bAgg, label: string) => (
    <tr key={r.key}>
      <td className="font-medium">{label}</td><td className="text-right tabular">{n0(r.lrs)}</td><td className="text-right tabular">{n0(r.boxes)}</td><td className="text-right tabular">{n0(r.qty)}</td>
      <td className="text-right tabular">{inrFull(r.freight)}</td><td className="text-right tabular">{r2(div(r.freight, r.qty))}</td><td className="text-right tabular">{r2(div(r.freight, r.lrs))}</td>
      <td className="text-right tabular">{r.kg ? (r.kg / r.boxes).toFixed(1) : "—"}</td><td className="text-right tabular">{pc(div(r.oneBoxLrs, r.lrs))}</td>
      <td className="text-right tabular">{pc(div(r.oneBoxFreight, r.freight))}</td><td className="text-right tabular">{r2(div(r.oneBoxFreight, r.oneBoxQty))} / {r2(div(r.freight - r.oneBoxFreight, r.qty - r.oneBoxQty))}</td>
    </tr>);
  const aggHead = (first: string) => (
    <thead><tr><th>{first}</th><th className="text-right">LRs</th><th className="text-right">Boxes</th><th className="text-right">Qty</th><th className="text-right">Freight</th>
      <th className="text-right">₹ / unit</th><th className="text-right">₹ / LR</th><th className="text-right">kg / box</th><th className="text-right">1-box LRs</th><th className="text-right">1-box ₹ share</th><th className="text-right">₹ / unit 1-box / multi</th></tr></thead>);

  return (
    <div className="animate-fade-in">
      {header}
      {months.length === 1 && !all.includes(months[0]!) &&
        <p className="mb-3 text-warn">{mon(months[0]!)} · No logistics bills loaded.</p>}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="seg"><span className="seg-label">B2B site</span>{(["Both", "South", "North"] as const).map((s) => <Link scroll={false} key={s} href={href({ site: s })} data-on={site === s} className="seg-item">{s}</Link>)}</div>
        <div className="flex flex-wrap gap-1"><Link scroll={false} href={href({ month: undefined })} className={cn("rounded-md px-2 py-1 text-[12px]", !sp.month ? "bg-ink text-white" : "text-ink-3 ring-1 ring-inset ring-line")}>{[...new Set([all[0], all[all.length - 1]])].map(mon).join(" – ")}</Link>
          {all.map((m) => <Link scroll={false} key={m} href={href({ month: m })} className={cn("rounded-md px-2 py-1 text-[12px]", sp.month === m ? "bg-ink text-white" : "text-ink-3 ring-1 ring-inset ring-line")}>{mon(m)}</Link>)}</div>
      </div>

      <div className="mb-4 grid grid-cols-2 gap-2 md:grid-cols-4">
        {([["B2C courier cost per forward AWB", r2(div(b2cTot.cost, fwdAll)), !b2c.length ? "Not booked" : `${inrFull(b2cTot.cost)} billed · ${n0(fwdAll)} forward AWBs`],
          ["B2B freight", byMonth.length ? inrFull(tot.freight) : "not booked", byMonth.length ? `${n0(tot.lrs)} LRs · ${r2(div(tot.freight, tot.qty))} / unit` : "No LR data"],
          ["1-box LRs", pc(div(tot.oneBoxLrs, tot.lrs)), `${pc(div(tot.oneBoxFreight, tot.freight))} of B2B freight`],
          ["Blitz Hyperlocal · Q-Com", quickCommerce.length ? inrFull(quickCommerce.reduce((sum, row) => sum + row.cost, 0)) : "Not booked", "Pre-tax billed charges"]] as const).map(([l, v, s]) => (
          <div key={l} className="card px-3 py-2.5"><div className="text-[11px] text-ink-4">{l}</div><div className="text-[20px] font-semibold leading-tight tabular">{v}</div><div className="text-[11px] text-ink-4">{s}</div></div>))}
      </div>

      <div className="space-y-3">
        {!b2c.length ? <EmptyState compact title="B2C courier bills not booked" /> : <Section open title="B2C · courier cost and RTO" sub="Both sites">
          <div className="overflow-x-auto"><table className="table-base min-w-[1000px]">
            <thead><tr><th>Courier</th><th className="text-right">FWD AWBs</th><th className="text-right">Share</th><th className="text-right">₹ / forward AWB</th><th className="text-right">FWD CPI</th><th className="text-right">RTO %</th><th className="text-right">RTO CPS</th><th className="text-right">DTO AWBs</th><th className="text-right">DTO CPS</th><th className="text-right">Billed ₹</th></tr></thead>
            <tbody>{couriers.map((k) => { const f = c(k, "FWD"), r = c(k, "RTO"), d = c(k, "DTO"); const rto = div(r.awbs, f.awbs);
              return <tr key={k}><td className="font-medium">{k}</td><td className="text-right tabular">{n0(f.awbs)}</td><td className="text-right tabular">{pc(div(f.awbs, fwdAll))}</td><td className="text-right tabular">{r2(div(f.cost + r.cost + d.cost, f.awbs))}</td><td className="text-right tabular">{r2(div(f.cost, f.qty))}</td>
                <td className={cn("text-right tabular", rto != null && rto > 0.08 && "text-bad")}>{pc(rto)}</td><td className="text-right tabular">{r2(div(r.cost, r.awbs))}</td><td className="text-right tabular">{n0(d.awbs || null)}</td><td className="text-right tabular">{r2(div(d.cost, d.awbs))}</td>
                <td className="text-right tabular">{inrFull(f.cost + r.cost + d.cost)}</td></tr>; })}
              {(() => { const t = (type: string) => couriers.reduce((a, k) => { const x = c(k, type); return { awbs: a.awbs + x.awbs, cost: a.cost + x.cost, qty: a.qty + x.qty }; }, { awbs: 0, cost: 0, qty: 0 });
                const f = t("FWD"), r = t("RTO"), d = t("DTO");
                return <tr className="border-t-2 border-line font-medium"><td>Total</td><td className="text-right tabular">{n0(f.awbs)}</td><td className="text-right tabular">{pc(div(f.awbs, fwdAll))}</td><td className="text-right tabular">{r2(div(f.cost + r.cost + d.cost, f.awbs))}</td><td className="text-right tabular">{r2(div(f.cost, f.qty))}</td>
                  <td className="text-right tabular">{pc(div(r.awbs, f.awbs))}</td><td className="text-right tabular">{r2(div(r.cost, r.awbs))}</td><td className="text-right tabular">{n0(d.awbs || null)}</td><td className="text-right tabular">{r2(div(d.cost, d.awbs))}</td>
                  <td className="text-right tabular">{inrFull(f.cost + r.cost + d.cost)}</td></tr>; })()}
            </tbody></table></div>
          <div className="mt-3 overflow-x-auto"><table className="table-base min-w-[760px]">
            <thead><tr><th>Courier ₹ / forward AWB by month</th>{months.map((m) => <th key={m} className="text-right">{mon(m)}</th>)}</tr></thead>
            <tbody>{couriers.map((k) => <tr key={k}><td className="font-medium">{k}</td>{months.map((m) => { const f = c(k, "FWD", m), r = c(k, "RTO", m), d = c(k, "DTO", m); return <td key={m} className="text-right tabular">{r2(div(f.cost + r.cost + d.cost, f.awbs))}</td>; })}</tr>)}
              <tr className="font-medium border-t-2 border-line"><td>Total including returns</td>{months.map((m) => {
                const fwd = couriers.reduce((a, k) => a + c(k, "FWD", m).awbs, 0), cost = couriers.reduce((a, k) => a + c(k, "FWD", m).cost + c(k, "RTO", m).cost + c(k, "DTO", m).cost, 0);
                return <td key={m} className="text-right tabular">{r2(div(cost, fwd))}</td>; })}</tr>
            </tbody></table></div>
        </Section>}

        <Section open title="B2B · by month" sub={`${cat ? cat.join(", ") : "All dispatch categories"} · ${site}`}>
          <div className="mb-2 flex flex-wrap gap-1"><Link scroll={false} href={href({ cat: undefined })} className={cn("rounded-md px-2 py-1 text-[12px]", !cat ? "bg-ink text-white" : "text-ink-3 ring-1 ring-inset ring-line")}>All categories</Link>
            {cats.map((x) => <Link scroll={false} key={x} href={href({ cat: toggle(x) })} aria-pressed={picked.includes(x)} className={cn("rounded-md px-2 py-1 text-[12px]", picked.includes(x) ? "bg-ink text-white" : "text-ink-3 ring-1 ring-inset ring-line")}>{x}</Link>)}
            <span className="self-center pl-1 text-[11px] text-ink-4">pick several to combine</span></div>
          <OneBoxTrend data={oneBox} />
          <div className="overflow-x-auto"><table className="table-base min-w-[1100px]">{aggHead("Month")}<tbody>{byMonth.map((r) => aggRow(r, mon(r.key)))}</tbody></table></div>
        </Section>

        <Section title="B2B · by dispatch category and by type">
          <div className="overflow-x-auto"><table className="table-base min-w-[1100px]">{aggHead("Dispatch category")}<tbody>{byCat.map((r) => aggRow(r, r.key))}</tbody></table></div>
          <div className="mt-3 overflow-x-auto"><table className="table-base min-w-[1100px]">{aggHead("Type")}<tbody>{byType.map((r) => aggRow(r, r.key))}</tbody></table></div>
        </Section>

        <Section title="B2B · partners and minimum charge" sub="1-box LRs billed at the minimum slab">
          <div className="overflow-x-auto"><table className="table-base min-w-[1000px]">
            <thead><tr><th>Partner</th><th className="text-right">LRs</th><th className="text-right">Freight</th><th className="text-right">₹ / kg</th><th className="text-right">₹ / unit</th><th className="text-right">1-box LRs</th><th className="text-right">Floor kg</th><th className="text-right">LRs at floor</th><th className="text-right">₹ at floor</th></tr></thead>
            <tbody>{byPartner.map((p) => { const f = floor.find((x) => x.partner === p.key);
              return <tr key={p.key}><td className="font-medium">{p.key}</td><td className="text-right tabular">{n0(p.lrs)}</td><td className="text-right tabular">{inrFull(p.freight)}</td><td className="text-right tabular">{r2(div(p.freight, p.kg))}</td><td className="text-right tabular">{r2(div(p.freight, p.qty))}</td>
                <td className="text-right tabular">{n0(p.oneBoxLrs)} <span className="text-ink-4">({pc(div(p.oneBoxLrs, p.lrs))})</span></td><td className="text-right tabular">{f?.floor_kg ?? "—"}</td>
                <td className="text-right tabular">{n0(f?.at_floor)}</td><td className="text-right tabular">{inrFull(f?.at_floor_freight)}</td></tr>; })}</tbody></table></div>
        </Section>

        <Section title="B2B · store returns (RVP) and marketplace shipments" sub="Pre-GST, incl. ad-hoc · both sites">
          {rvp.length ? <div className="overflow-x-auto"><table className="table-base min-w-[900px]">
            <thead><tr><th>Flow · partner</th>{all.map((m) => <th key={m} className="text-right">{mon(m)}</th>)}<th className="text-right">Total ₹</th><th className="text-right">LRs</th><th className="text-right">Qty</th><th className="text-right">₹ / unit</th><th className="text-right">Ad-hoc share</th></tr></thead>
            <tbody>{rvpPartners.map((k) => { const [flow, partner] = k.split("|"); const rs = rvp.filter((r) => r.flow === flow && r.partner === partner);
              const t = rs.reduce((a, r) => ({ amt: a.amt + (r.amount ?? 0), lrs: a.lrs + (r.lrs ?? 0), qty: a.qty + (r.qty ?? 0), adhoc: a.adhoc + (r.adhoc ?? 0) }), { amt: 0, lrs: 0, qty: 0, adhoc: 0 });
              return <tr key={k}><td className="font-medium">{partner}<div className="text-[11px] text-ink-4">{flow}</div></td>
                {all.map((m) => { const r = rs.find((x) => x.month === m); return <td key={m} className="text-right tabular">{r?.amount == null ? <span className="text-ink-4">—</span> : inrFull(r.amount)}</td>; })}
                <td className="text-right tabular font-medium">{inrFull(t.amt)}</td><td className="text-right tabular">{n0(t.lrs)}</td><td className="text-right tabular">{n0(t.qty)}</td>
                <td className="text-right tabular">{r2(div(t.amt, t.qty))}</td><td className="text-right tabular">{pc(div(t.adhoc, t.amt))}</td></tr>; })}</tbody></table></div>
            : <p className="p-4 text-[13px] text-ink-3">Not loaded.</p>}
        </Section>

        <Section title="B2B · zone lanes (site → store zone)" sub="East and West compare freight per unit from both sites when both have volume.">
          <div className="overflow-x-auto"><table className="table-base min-w-[860px]">
            <thead><tr><th>Site → store zone</th><th className="text-right">LRs</th><th className="text-right">Boxes</th><th className="text-right">Qty</th><th className="text-right">Freight</th><th className="text-right">Share of ₹</th><th className="text-right">₹ / unit</th><th className="text-right">₹ / box</th></tr></thead>
            <tbody>{visibleLanes.map((l) => {
              const other = lanes.find((r) => r.zone === l.zone && r.site !== l.site);
              const compare = ["EAST", "WEST"].includes(l.zone);
              const cross = compare
                ? other && other.qty > 0 && l.qty > 0 && l.freight / l.qty > other.freight / other.qty
                : ["NORTH", "SOUTH"].includes(l.zone) && l.zone !== SITE_ZONE[l.site];
              return <tr key={l.site + l.zone}><td className="font-medium">{l.site} → {l.zone}{cross && <span className="ml-1 text-[11px] text-warn">cross-zone</span>}</td><td className="text-right tabular">{n0(l.lrs)}</td><td className="text-right tabular">{n0(l.boxes)}</td><td className="text-right tabular">{n0(l.qty)}</td>
                <td className="text-right tabular">{inrFull(l.freight)}</td><td className="text-right tabular">{pc(div(l.freight, zoneTot))}</td><td className="text-right tabular">{r2(div(l.freight, l.qty))}</td><td className="text-right tabular">{r2(div(l.freight, l.boxes))}</td></tr>; })}</tbody></table></div>
        </Section>

        <Section title="Retail stores · freight">
          <div className="overflow-x-auto"><table className="table-base min-w-[640px]">
            <thead><tr><th>Month · site</th><th className="text-right">Freight</th><th className="text-right">LR qty</th><th className="text-right">LR boxes</th><th className="text-right">₹ / unit</th><th className="text-right">₹ / box</th></tr></thead>
            <tbody>{corr.map((r) => <tr key={r.month + r.site}><td className="font-medium">{mon(r.month)} · {r.site}</td><td className="text-right tabular">{inrFull(r.freight)}</td><td className="text-right tabular">{n0(r.lr_qty)}</td>
              <td className="text-right tabular">{n0(r.lr_boxes)}</td><td className="text-right tabular">{r2(div(r.freight, r.lr_qty))}</td><td className="text-right tabular">{r2(div(r.freight, r.lr_boxes))}</td></tr>)}</tbody></table></div>
          <div className="mt-3 overflow-x-auto"><table className="table-base min-w-[860px]">
            <thead><tr><th>Top stores by freight</th><th>Zone</th><th className="text-right">Freight</th><th className="text-right">LRs</th><th className="text-right">1-box LRs</th><th className="text-right">LR qty</th><th className="text-right">₹ / unit</th></tr></thead>
            <tbody>{stores.map((s) => <tr key={s.store + s.site}><td className="font-medium">{s.store}<div className="text-[11px] text-ink-4">{s.site}</div></td><td className="text-[12px]">{s.zone ?? <span className="text-ink-4">—</span>}</td><td className="text-right tabular">{inrFull(s.freight)}</td>
              <td className="text-right tabular">{n0(s.lrs)}</td><td className="text-right tabular">{n0(s.one_box)}</td><td className="text-right tabular">{n0(s.lr_qty)}</td><td className="text-right tabular">{r2(div(s.freight, s.lr_qty))}</td></tr>)}</tbody></table></div>
        </Section>
      </div>
    </div>
  );
}
