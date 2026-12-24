"use client";
import { useState, type ReactNode } from "react";
import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ChartLegend, useSeries, type Series } from "@/components/functions/ChartLegend";
import { heads1 as hc, inr, num } from "@/lib/format";

/** One chart point, labelled on the server; null = missing (a gap, never 0). */
export interface FnChartPoint { label: string; projected: number | null; received: number | null; processed: number | null; issues: number | null;
  idealHeads: number | null; actualHeads: number | null; costPerUnit: number | null; idealCostPerUnit: number | null; overlay: number | null;
  /** people on shift a day: planHeads = what the projection needed, idealHeads = what the processed units needed; roster = people on roll for the plan */
  planHeads?: number | null; planCostPerUnit?: number | null;
  roster?: number | null; planCost?: number | null; actualCost?: number | null;
  lgFwd?: number | null; lgRto?: number | null; lgRet?: number | null; lgTotal?: number | null; lgFrom?: string | null }
/** One month's or day's carrier cost per unit sent, for the cost chart; from = the billed month standing in for one not billed yet */
export interface FnFreight { unit: "item" | "AWB"; ret: string | null; rto: boolean; notes: string[] }

// one hue per meaning (charts.md › Color): volume = blue (bars received, line processed), plan = grey dashed, team cost = violet (solid actual, dashed
// planned), logistics = amber (three strengths, stacked), SLA % = green, issues = red. Units and rupees have a chart each, so neither needs a second scale.
const VOL = "var(--color-info)", REC = "rgb(29 78 216 / 0.16)", PROJ = "var(--color-ink-4)", ISS = "var(--color-bad)";
const CPU = "var(--color-violet)", OVL = "var(--color-ok)", LOG = "var(--color-warn)";
const r2 = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? "—" : `₹${v.toFixed(2)}`);
const SHADE = { lgFwd: 0.9, lgRto: 0.5, lgRet: 0.25 } as const;
const tick = { fontSize: 11, fill: "var(--color-ink-3)" }, pctText = (v: number | null | undefined) => (v == null ? "—" : `${v.toFixed(0)}%`);
const freightRows = (f: FnFreight) => [{ key: "lgFwd" as const, label: "Forward logistics" }, ...(f.rto ? [{ key: "lgRto" as const, label: "RTO" }] : []), ...(f.ret ? [{ key: "lgRet" as const, label: f.ret }] : [])];

type ChartProps = { data: FnChartPoint[]; heads: string; received: string; overlay: string | null; overlayOff?: boolean; freight?: FnFreight | null; /** false = units only; the cost figures stay in the table */ costChart?: boolean };
function Tip({ title, rows }: { title: string; rows: (readonly [string, string])[] }) {
  return <div className="rounded-lg border border-line bg-surface px-3 py-2 text-[12px]" style={{ boxShadow: "var(--shadow-pop)" }}><div className="mb-1 font-medium text-ink">{title}</div>{rows.map(([k, v]) => <Row key={k} k={k} v={v} />)}</div>;
}

/** Two charts on the same dates: units on top, rupees per unit below. Every name in a legend switches its line or bar. */
export function FunctionChart({ data, heads, received, overlay, overlayOff, freight, costChart = true }: ChartProps) {
  const s = useSeries(overlayOff ? ["overlay"] : []);
  if (!data.some((d) => d.received != null || d.processed != null || d.projected != null)) return <p className="py-10 text-center text-[13px] text-ink-3">No volume for these dates and site yet.</p>;
  const hasIssues = data.some((d) => d.issues != null), hasOverlay = overlay != null && data.some((d) => d.overlay != null), pctOn = hasOverlay && s.on("overlay");
  const lg = freight && data.some((d) => d.lgFwd != null) ? freightRows(freight) : [];
  const volume: Series[] = [{ key: "received", label: received, color: REC, box: true, edge: VOL }, { key: "processed", label: "Processed", color: VOL }, { key: "projected", label: "Projected", color: PROJ, dash: true },
    ...(hasIssues ? [{ key: "issues", label: "Issues", color: ISS, box: true }] : []), ...(hasOverlay ? [{ key: "overlay", label: `${overlay} %`, color: OVL }] : [])];
  const cost: Series[] = [...lg.map((k) => ({ ...k, color: LOG, box: true, opacity: SHADE[k.key], edge: LOG })), { key: "costPerUnit", label: "Team, actual", color: CPU }, { key: "planCostPerUnit", label: "Team, planned", color: CPU, dash: true }];
  const x = <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: "var(--color-line)" }} tick={tick} minTickGap={12} />, grid = <CartesianGrid vertical={false} stroke="var(--color-line)" />;
  // both charts keep the same width for the right axis, so the dates line up
  const box = { data, syncId: "fn", margin: { top: 8, right: pctOn ? 0 : 40, bottom: 0, left: 0 }, barCategoryGap: "20%" };
  const line = (key: "projected" | "processed" | "costPerUnit" | "planCostPerUnit", color: string, dash?: boolean) => s.on(key) &&
    <Line key={key} yAxisId="l" dataKey={key} stroke={color} strokeWidth={dash ? 1.5 : 2.25} strokeDasharray={dash ? "5 4" : undefined} dot={{ r: dash ? 1.5 : 2.75, strokeWidth: 0, fill: color }} connectNulls={false} isAnimationActive={false} />;
  return (
    <div className="space-y-4">
      <div>
        <h3 className="mb-1.5 text-[13px] font-semibold">Units</h3>
        <ChartLegend items={volume} s={s} />
        <div className="mt-2"><ResponsiveContainer width="100%" height={220}>
          <ComposedChart {...box}>
            {grid}{x}
            <YAxis yAxisId="l" tickLine={false} axisLine={false} width={56} tick={tick} tickFormatter={(v: number) => num(v)} />
            {pctOn && <YAxis yAxisId="p" orientation="right" domain={[0, 100]} tickLine={false} axisLine={false} width={40} tick={{ fontSize: 11, fill: OVL }} tickFormatter={(v: number) => `${v}%`} />}
            <Tooltip cursor={{ fill: "rgb(127 127 127 / 0.06)" }} content={({ active, payload, label }) => { const p = active ? data.find((d) => d.label === (payload?.[0]?.payload as FnChartPoint | undefined)?.label || d.label === label) : undefined;
              return p ? <Tip title={p.label} rows={[[received, num(p.received)], ["Processed", num(p.processed)], ["Projected", num(p.projected)], ...(hasIssues ? [["Issues", num(p.issues)] as const] : []),
                [`${heads}, present / planned`, `${hc(p.actualHeads)} / ${hc(p.planHeads)}`], ...(hasOverlay ? [[overlay!, pctText(p.overlay)] as const] : [])]} /> : null; }} />
            {s.on("received") && <Bar yAxisId="l" dataKey="received" fill={REC} stroke={VOL} strokeOpacity={0.35} strokeWidth={1} radius={[3, 3, 0, 0]} maxBarSize={28} isAnimationActive={false} />}
            {hasIssues && s.on("issues") && <Bar yAxisId="l" dataKey="issues" fill={ISS} radius={[2, 2, 0, 0]} maxBarSize={8} isAnimationActive={false} />}
            {line("projected", PROJ, true)}{line("processed", VOL)}
            {pctOn && <Line yAxisId="p" dataKey="overlay" stroke={OVL} strokeWidth={1.5} dot={false} connectNulls={false} isAnimationActive={false} />}
          </ComposedChart></ResponsiveContainer></div>
      </div>
      {costChart && <div className="border-t border-line pt-3">
        <h3 className="mb-1.5 text-[13px] font-semibold">Cost, {lg.length && freight!.unit === "AWB" ? "logistics per forward AWB and team per item" : "₹ per item"}</h3>
        <ChartLegend items={cost} s={s} />
        <div className="mt-2"><ResponsiveContainer width="100%" height={220}>
          <ComposedChart {...box} margin={{ ...box.margin, right: 40 }}>
            {grid}{x}
            <YAxis yAxisId="l" tickLine={false} axisLine={false} width={56} tick={tick} tickFormatter={(v: number) => `₹${v}`} />
            <Tooltip cursor={{ fill: "rgb(127 127 127 / 0.06)" }} content={({ active, payload, label }) => { const p = active ? data.find((d) => d.label === (payload?.[0]?.payload as FnChartPoint | undefined)?.label || d.label === label) : undefined;
              return p ? <Tip title={p.label} rows={[...lg.map((k) => [k.label, r2(p[k.key])] as const), ...(lg.length ? [[`Logistics per ${freight!.unit}${p.lgFrom ? `, ${p.lgFrom} rate` : ""}`, r2(p.lgTotal)] as const] : []),
                ["Team per item, actual", r2(p.costPerUnit)], ["Team per item, planned", r2(p.planCostPerUnit)]]} /> : null; }} />
            {lg.filter((k) => s.on(k.key)).map((k) => <Bar key={k.key} yAxisId="l" stackId="lg" dataKey={k.key} fill={LOG} maxBarSize={28} isAnimationActive={false}
              shape={(o: unknown) => { const { x: bx, y, width, height, payload } = o as { x: number; y: number; width: number; height: number; payload: FnChartPoint };
                return height > 0 ? <rect x={bx} y={y} width={width} height={Math.max(0.5, height - 1)} rx={1.5} fill={LOG} fillOpacity={SHADE[k.key] * (payload.lgFrom ? 0.45 : 1)} stroke={LOG} strokeOpacity={payload.lgFrom ? 0.2 : 0.6} /> : <g />; }} />)}
            {line("planCostPerUnit", CPU, true)}{line("costPerUnit", CPU)}
          </ComposedChart></ResponsiveContainer></div>
        {freight && freight.notes.length > 0 && <p className="mt-2 text-[12px] text-ink-3">{freight.notes.join(" ")}</p>}
      </div>}
    </div>
  );
}
type TableRow<P> = { k: string; f: (d: P) => number | null | undefined; fmt?: (v: number | null) => string; total?: boolean };
const Row = ({ k, v }: { k: string; v: string }) => <div className="flex justify-between gap-6 text-ink-2"><span className="text-ink-3">{k}</span><span className="tabular">{v}</span></div>;

/** The chart, or the same points as a table (series down, periods across, like AOP › Logistics month-wise). */
function Panel({ chart, table }: { chart: ReactNode; table: ReactNode }) {
  const [asTable, setTable] = useState(false);
  return (
    <div>
      <div className="mb-2 flex justify-end">
        <div className="seg" role="group" aria-label="Show as">
          <button type="button" onClick={() => setTable(false)} data-on={!asTable} aria-pressed={!asTable} className="seg-item">Chart</button>
          <button type="button" onClick={() => setTable(true)} data-on={asTable} aria-pressed={asTable} className="seg-item">Table</button>
        </div>
      </div>
      {asTable ? table : chart}
    </div>
  );
}
export const FunctionPanel = (p: ChartProps & { periodLabel: string }) => <Panel chart={<FunctionChart {...p} />} table={<FunctionTable {...p} />} />;
function FunctionTable({ data, heads, received, overlay, freight, periodLabel }: ChartProps & { periodLabel: string }) {
  const has = (f: (d: FnChartPoint) => number | null | undefined) => data.some((d) => f(d) != null);
  type R = TableRow<FnChartPoint>;
  const rows = ([{ k: "Projected", f: (d) => d.projected, total: true }, { k: received, f: (d) => d.received, total: true }, { k: "Processed", f: (d) => d.processed, total: true },
      { k: "Issues", f: (d) => d.issues, total: true }, { k: `${heads}, present`, f: (d) => d.actualHeads, fmt: hc }, { k: `${heads}, planned`, f: (d) => d.planHeads, fmt: hc },
      { k: `${heads}, for the work done`, f: (d) => d.idealHeads, fmt: hc }, { k: "Roster for the plan", f: (d) => d.roster, fmt: hc },
      { k: "Team cost", f: (d) => d.actualCost, fmt: inr }, { k: "Staff cost for projected volume", f: (d) => d.planCost, fmt: inr },
      { k: "Above / below plan", f: (d) => (d.actualCost == null || d.planCost == null ? null : d.actualCost - d.planCost), fmt: (v) => inr(v, { sign: true }) },
      { k: "Team ₹ / unit", f: (d) => d.costPerUnit, fmt: r2 }, { k: "Planned ₹ / projected unit", f: (d) => d.planCostPerUnit, fmt: r2 }, { k: "₹ / unit for the work done", f: (d) => d.idealCostPerUnit, fmt: r2 },
      ...(freight ? [...freightRows(freight).map((k) => ({ k: `${k.label} ₹ / ${freight.unit}`, f: (d: FnChartPoint) => d[k.key], fmt: r2 })), { k: `Logistics ₹ / ${freight.unit}`, f: (d: FnChartPoint) => d.lgTotal, fmt: r2 }] : []),
      ...(overlay ? [{ k: overlay, f: (d: FnChartPoint) => d.overlay, fmt: pctText }] : [])] as R[]).filter((r) => has(r.f));
  return <PeriodTable data={data} rows={rows} first={periodLabel} total="Total" />;
}
function PeriodTable<P extends { label: string }>({ data, rows, first, total }: { data: P[]; rows: TableRow<P>[]; first: string; total: string }) {
  const sum = (r: TableRow<P>) => { const xs = data.map(r.f).filter((v): v is number => v != null); return xs.length ? xs.reduce((a, x) => a + x, 0) : null; };
  return (
    <div className="overflow-x-auto">
      <table className="table-base text-[12px]">
        <thead><tr><th className="sticky left-0 z-10 bg-surface">{first}</th>{data.map((d) => <th key={d.label} className="whitespace-nowrap text-right">{d.label}</th>)}<th className="text-right">{total}</th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.k}>
            <td className="sticky left-0 z-10 whitespace-nowrap bg-surface font-medium">{r.k}</td>
            {data.map((d) => { const v = r.f(d) ?? null; return <td key={d.label} className="text-right tabular">{v == null ? <span className="text-ink-4">—</span> : (r.fmt ?? num)(v)}</td>; })}
            <td className="text-right tabular font-medium">{r.total ? num(sum(r)) : ""}</td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}
