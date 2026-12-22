import Link from "next/link";
import { Badge } from "@/components/ui";
import { AopHeader, carry, pickedMonth } from "@/components/aop/AopNav";
import { Section } from "@/components/aop/processing/bits";
import { entitledUser } from "@/server/auth/grants";
import { NoAccess } from "@/components/ui";
import { ChannelTable } from "@/components/aop/ChannelTable";
import { Economics } from "@/components/aop/Economics";
import { processingMonths } from "@/components/aop/processing/months";
import { warehouseAttribution } from "@/server/aop/processing";
import { logisticsAttribution } from "@/server/aop/logistics";
import { monLabel } from "@/components/aop/processing/bits";
import { listCycles, resolveCycle } from "@/server/aop/model";
import { dayCost, monthHistory, type DaySite } from "@/server/wcm/dayCost";
import { lineCoverage, type Basis } from "@/server/wcm/dayMath";
import { inrFull } from "@/lib/format";
import { addDays, diffDays, fmtDate } from "@/lib/dates";
import { dayRange } from "@/lib/functions";
import { cn } from "@/lib/cn";

export const metadata = { title: "Cost Control · Unit costs" };
type SP = { cycle?: string; site?: string; days?: string; month?: string; from?: string; to?: string; mode?: string };
const r0 = (v: number | null | undefined) => (v == null ? "—" : inrFull(v));
const r2 = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? "—" : `₹${v.toFixed(2)}`);
const n0 = (v: number | null | undefined) => (v == null ? "—" : new Intl.NumberFormat("en-IN").format(Math.round(v)));
const BASIS: Record<Basis, [string, "green" | "amber" | "red" | "neutral"]> = { measured: ["Measured", "green"], booked: ["Booked", "green"], "run-rate": ["This month's rate", "green"], estimate: ["Estimate", "amber"], none: ["None reported", "neutral"], missing: ["Missing", "red"] };
const istDay = (offset = 0) => new Date(Date.now() + 5.5 * 36e5 - offset * 864e5).toISOString().slice(0, 10);
const ATTENDANCE_FROM = "2026-10-29";

/**
 * Cost Control › Cost per day: the D-1 cost of doing business per site, line by line with how each line was priced, rolled up to B2C and
 * B2B CPS; then the monthly history from booked figures (true-up) with the JAS'26 baseline.
 */
export default async function CostPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  if (!(await entitledUser("cost_control"))) return <NoAccess what="AOP Cost per day (it shows payroll and packaging cost)" />;
  const site: DaySite = sp.site === "South" || sp.site === "North" ? sp.site : "Both";
  // the dates picked elsewhere in Cost Control, at most their last 31 days; a Days button counts back from the same end date
  const picked = dayRange(sp.from, sp.to), to = picked.to, preset = [7, 14, 31].find((d) => d === Number(sp.days));
  const span = preset ?? (sp.from || sp.to ? Math.min(31, diffDays(to, picked.from) + 1) : 14);
  const fromWanted = addDays(to, 1 - span), from = fromWanted < ATTENDANCE_FROM ? ATTENDANCE_FROM : fromWanted;
  const [cycles, cycle, rows, hist, pmonths] = await Promise.all([listCycles(), resolveCycle(sp.cycle), from <= to ? dayCost(from, to, site) : [], monthHistory(), processingMonths()]);
  const curMonth = `${istDay(0).slice(0, 7)}-01`;
  const econMonths = pmonths.filter((x) => x < curMonth).slice(0, 6).reverse();
  const chMonth = econMonths.find((m) => m === pickedMonth(sp)) ?? econMonths.at(-1);
  const [whAttr, logAttr] = econMonths.length ? await Promise.all([warehouseAttribution(econMonths), logisticsAttribution(econMonths)]) : [[], []];
  const attr = [...whAttr, ...logAttr].filter((r) => (r.warehouse === "All" ? site === "Both" : site === "Both" || r.warehouse === site));
  const header = <AopHeader analysis keep={sp} active="cost" cycleId={cycle?.id ?? null} cycles={cycles} title="Unit costs" subtitle="Two sources: carrier bills by month, All India, and daily estimates by site. Each figure names its period and source." />;
  const href = (o: Partial<SP>) => `/functions/cost?${new URLSearchParams(Object.entries({ ...carry(sp), site, days: preset ? String(preset) : undefined, ...o }).filter(([, v]) => v) as [string, string][])}`;
  const d1 = rows.at(-1), coverage = lineCoverage(rows);
  // a line missing on every day is in the coverage table; a day's own row names only what is different about that day
  const always = new Set(coverage.filter((c) => !c.priced).map((c) => c.label));
  const exceptions = (r: (typeof rows)[number]) => coverage.filter((c) => !always.has(c.label) && c.gap.includes(r.day)).map((c) => (c.optional ? "OT not final" : `no ${c.label}`));
  const pricedOf = (r: (typeof rows)[number]) => coverage.filter((c) => !c.optional && !c.gap.includes(r.day)).length, basics = coverage.filter((c) => !c.optional).length;
  const bill = hist.find(h => h.month === chMonth);
  // a day with almost no B2B dispatch (e.g. 9 Nov, after Diwali: 15 units) puts a whole day's fixed cost on a handful of units
  const medB2b = [...rows.map((r) => r.items.b2b)].sort((a, b) => a - b)[Math.floor(rows.length / 2)] ?? 0;
  const thinB2b = (r: (typeof rows)[number]) => r.items.b2b < 0.1 * medB2b;
  const jas = hist.filter((h) => ["2026-07-01", "2026-08-01", "2026-09-01"].includes(h.month));
  const jasComplete = jas.filter((h) => h.complete);
  // baseline = Σ cost ÷ Σ volume over the complete JAS months (never an average of monthly ratios). It includes freight, so a single site, which has none, is not compared with it
  const baseB2b = site === "Both" && jasComplete.length ? jasComplete.reduce((a, h) => a + (h.b2b ?? 0), 0) / jasComplete.reduce((a, h) => a + (h.b2bItems ?? 0), 0) : null;

  return (
    <div className="animate-fade-in">
      {header}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="seg"><span className="seg-label">Site</span>{(["Both", "South", "North"] as const).map((s) => <Link key={s} href={href({ site: s })} data-on={site === s} className="seg-item">{s}</Link>)}</div>
        <div className="seg"><span className="seg-label">Days</span>{[7, 14, 31].map((d) => <Link key={d} href={href({ days: String(d) })} data-on={span === d} className="seg-item">{d}</Link>)}</div>
      </div>

      {d1 && (
        <div className="mb-4 grid grid-cols-2 gap-2 md:grid-cols-4">
          {([["Courier cost per forward AWB, billed", bill?.cpsB2c == null ? "Not booked" : r2(bill.cpsB2c),
              `Carrier bills, ${chMonth ? monLabel(chMonth) : "no month selected"}, All India. ${n0(bill?.forwardAwbs)} forward AWBs`],
            ["B2B cost per unit, estimated", d1.cpuB2b == null ? "Not complete" : r2(d1.cpuB2b), `Daily estimate, ${fmtDate(d1.day)}, ${site === "Both" ? "both sites" : site}. ${n0(d1.items.b2b)} units${site !== "Both" ? " · warehouse only" : baseB2b == null ? "" : ` · Jul to Sept ${r2(baseB2b)}`}`],
            [d1.partial ? "Estimated cost, partial" : "Estimated cost", r0(d1.total), `Daily estimate, ${fmtDate(d1.day)}. ${pricedOf(d1)} of ${basics} cost lines priced${site === "Both" ? "" : ` · ${site} warehouse only, no freight or packaging`}`],
            ["B2C part of that cost", r0(d1.b2c), `Daily estimate, ${fmtDate(d1.day)}, incl. ${d1.shareB2c == null ? "—" : Math.round(d1.shareB2c * 100) + "%"} of shared`]] as const).map(([l, v, s]) => (
            <div key={l} className="card px-3 py-2.5"><div className="text-[11px] text-ink-4">{l}</div><div className="text-[20px] font-semibold leading-tight tabular">{v}</div><div className="text-[11px] text-ink-4">{s}</div></div>))}
        </div>)}

      <div className="space-y-3">
        {!d1 && <p className="card p-4 text-[13px] text-ink-3">Daily costs start on {fmtDate(ATTENDANCE_FROM, { year: true })}, when attendance does. Pick later dates.</p>}
        {d1 && <Section open title={`How ${fmtDate(d1.day)} is priced`} sub="Estimate, replaced by booked bills in the monthly table">
          <div className="overflow-x-auto"><table className="table-base min-w-[860px]">
            <thead><tr><th>Cost line</th><th>Side</th><th className="text-right">₹</th><th>Basis</th><th>How it is priced</th></tr></thead>
            <tbody>{d1.lines.map((l) => <tr key={l.key}><td className="font-medium">{l.label}</td><td className="text-[12px]">{l.side === "shared" ? "Shared" : l.side}</td><td className="text-right tabular">{r0(l.amount)}</td>
              <td className="whitespace-nowrap"><Badge tone={l.optional && l.amount == null ? "neutral" : BASIS[l.basis][1]}>{l.optional && l.amount == null ? "Not final" : BASIS[l.basis][0]}</Badge>{!!l.unpriced && <Badge tone="amber" className="ml-1">Partial</Badge>}</td><td className="text-[12px] text-ink-3">{l.note}</td></tr>)}
              <tr className="font-semibold"><td>{d1.partial ? "Total of the priced lines" : "Total"}</td><td /><td className="text-right tabular">{r0(d1.total)}</td><td colSpan={2} className="text-[12px] font-normal text-ink-4">
                B2C {r0(d1.b2c)} · B2B {r0(d1.b2b)}, with shared cost of {r0(d1.shared)} split {d1.shareB2c == null ? "—" : `${Math.round(d1.shareB2c * 100)} / ${100 - Math.round(d1.shareB2c * 100)}`} by items dispatched</td></tr></tbody>
          </table></div>
        </Section>}

        {d1 && <Section open title="What the daily estimate covers" sub={`${site} · ${fmtDate(from)} to ${fmtDate(to)}`}>
          <div className="overflow-x-auto"><table className="table-base min-w-[860px]">
            <thead><tr><th>Cost line</th><th className="text-right">Days priced</th><th className="text-right">Days on an estimate</th><th className="text-right">Shipments with no rate</th><th>Days not priced</th></tr></thead>
            <tbody>{coverage.map((c) => <tr key={c.key}><td className="font-medium">{c.label}</td>
              <td className={cn("text-right tabular", c.priced < c.of && !c.optional && "text-warn")}>{c.priced} of {c.of}</td><td className="text-right tabular">{c.estimated || "—"}</td><td className="text-right tabular">{c.unpriced ? n0(c.unpriced) : "—"}</td>
              <td className="text-[12px] text-ink-3">{!c.gap.length ? "—" : c.priced ? c.gap.map((d) => fmtDate(d)).join(", ") : c.note}</td></tr>)}</tbody>
          </table></div>
          <p className="px-4 py-3 text-[12px] text-ink-4">{site === "Both" ? "Overtime that is not final does not hold back the rest of the estimate." : "Freight and packaging are measured for both sites together, so they are left out of a single site."}</p>
        </Section>}

        {d1 && <Section open title="Day by day · estimates" sub={`${site} · ${fmtDate(from)} to ${fmtDate(to)}`}>
          <div className="overflow-x-auto"><table className="table-base min-w-[980px]">
            <thead><tr><th>Day</th><th className="text-right">Estimated cost</th><th className="text-right">Lines priced</th><th className="text-right">B2C ₹</th><th className="text-right">B2B ₹</th><th className="text-right">B2C shipments</th><th className="text-right">B2B units</th>
              <th className="text-right">B2B ₹ / unit</th><th>Different that day</th></tr></thead>
            <tbody>{[...rows].reverse().map((r) => <tr key={r.day}>
              <td className="tabular">{fmtDate(r.day)}</td><td className="text-right tabular">{r0(r.total)}</td><td className={cn("text-right tabular", pricedOf(r) < basics && "text-warn")}>{pricedOf(r)} of {basics}</td><td className="text-right tabular">{r0(r.b2c)}</td><td className="text-right tabular">{r0(r.b2b)}</td>
              <td className="text-right tabular">{n0(r.shipments.b2c)}</td><td className="text-right tabular">{n0(r.items.b2b)}</td>
              <td className={cn("text-right tabular", thinB2b(r) ? "text-ink-4" : baseB2b != null && r.cpuB2b != null && r.cpuB2b > baseB2b * 1.1 && "text-bad")}>{thinB2b(r) ? "—" : r2(r.cpuB2b)}</td>
              <td className="text-[11.5px] text-ink-3">{[...exceptions(r), ...(thinB2b(r) ? ["almost no B2B dispatch"] : [])].join(", ")}</td></tr>)}</tbody>
          </table></div>
        </Section>}

        <Section open title="Month by month · booked" sub="Booked bills and Cost Master, All India">
          <div className="overflow-x-auto"><table className="table-base min-w-[900px]">
            <thead><tr><th>Month</th><th className="text-right">Warehouse (booked)</th><th className="text-right">B2C logistics</th><th className="text-right">B2B logistics</th><th className="text-right">Total</th>
              <th className="text-right">Forward AWBs</th><th className="text-right">B2B units</th><th className="text-right">Courier ₹ / forward AWB</th><th className="text-right">B2B ₹ / unit</th><th>Coverage</th></tr></thead>
            <tbody>{hist.map((h) => <tr key={h.month} className={cn(["2026-07-01", "2026-08-01", "2026-09-01"].includes(h.month) && "bg-subtle/60")}>
              <td className="font-medium">{h.month.slice(0, 7)}</td><td className="text-right tabular">{r0(h.warehouse)}</td><td className="text-right tabular">{h.b2cLogistics == null ? "not booked" : r0(h.b2cLogistics)}</td><td className="text-right tabular">{r0(h.b2bLogistics)}</td>
              <td className="text-right tabular">{r0(h.total)}</td><td className="text-right tabular">{n0(h.forwardAwbs)}</td><td className="text-right tabular">{n0(h.b2bItems)}</td>
              <td className="text-right tabular">{h.cpsB2c == null ? "not booked" : r2(h.cpsB2c)}</td>
              <td className="text-right tabular">{h.complete ? r2(h.cpuB2b) : <span className="text-ink-4">{r2(h.cpuB2b)}{h.cpuB2b != null && " *"}</span>}</td>
              <td className="text-[11.5px]">{h.complete ? <span className="text-ok">complete</span> : <span className="text-warn">{[h.missing ? `${h.missing} booked line(s) missing` : "", h.b2cLogistics == null || h.b2bLogistics == null ? "logistics file missing" : "", !h.volOk ? "no S&OP daily volume (workbook month)" : ""].filter(Boolean).join(" · ")}</span>}</td></tr>)}</tbody>
          </table></div>
        </Section>

        {chMonth && <Section open title={`Cost per item by channel · ${monLabel(chMonth)}`} sub={site}>
          <div className="flex flex-wrap gap-1 px-4 pt-3">{econMonths.map((p) => <Link key={p} href={href({ month: p })} className={cn("rounded-md px-2 py-1 text-[12px]", p === chMonth ? "bg-ink text-white" : "text-ink-3 ring-1 ring-inset ring-line")}>{monLabel(p)}</Link>)}</div>
          <ChannelTable rows={attr.filter((r) => r.period === chMonth)} />
        </Section>}

        <Section title="Warehouse and logistics ₹ per item by month" sub={site}>
          <Economics months={econMonths} rows={attr} />
        </Section>
      </div>
    </div>
  );
}
