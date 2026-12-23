"use client";
import { useState, type ReactNode } from "react";
import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { heads1 as hc, inr, num } from "@/lib/format";

/** One chart point, labelled on the server; null = missing (a gap, never 0). */
export interface FnChartPoint { label: string; projected: number | null; received: number | null; processed: number | null; issues: number | null;
  idealHeads: number | null; actualHeads: number | null; costPerUnit: number | null; idealCostPerUnit: number | null; overlay: number | null;
  /** people on shift a day: planHeads = what the projection needed, idealHeads = what the processed units needed; roster = people on roll for the plan */
  planHeads?: number | null; planCostPerUnit?: number | null;
  roster?: number | null; planCost?: number | null; actualCost?: number | null }
/** Rulebook followed: the same store orders on the shift that dispatched them and on their rulebook shift; placed is for reference. Heads only by day. */
export interface RulebookPoint { label: string; placed: number | null; processed: number | null; rulebook: number | null; asIsHeads?: number | null; heads?: number | null }

// one hue per meaning, shape inside it (charts.md › Color): volume = blue (bars received, line processed), plan = grey dashed,
// cost = violet (solid actual, dashed needed), overlay % = green, issues = red, rulebook heads = amber. Axis ticks carry their series' hue.
const VOL = "var(--color-info)", REC = "rgb(29 78 216 / 0.16)", PROJ = "var(--color-ink-4)", PROC = VOL, ISS = "var(--color-bad)";
const CPU = "var(--color-violet)", OVL = "var(--color-ok)", NEED = "var(--color-warn)";
const r2 = (v: number | null) => (v == null || !Number.isFinite(v) ? "—" : `₹${v.toFixed(2)}`);

/** Units on the left (projected, received, processed, issues), manpower ₹ per unit on the right, overlay % on its own hidden 0–100 axis. */
export function FunctionChart({ data, heads, received, overlay, height = 300 }: {
  data: FnChartPoint[]; heads: string; received: string; overlay: string | null; height?: number;
}) {
  if (!data.some((d) => d.received != null || d.processed != null || d.projected != null)) return <p className="py-10 text-center text-[13px] text-ink-3">No volume for these dates and site yet.</p>;
  const hasIssues = data.some((d) => d.issues != null), hasOverlay = overlay != null && data.some((d) => d.overlay != null);
  const maxIss = Math.max(1, ...data.map((d) => d.issues ?? 0));
  type K = { label: string; line?: string; box?: string; edge?: string; dash?: boolean };
  const groups: { title: string; items: K[] }[] = [
    { title: "Volume", items: [{ label: "Projected", line: PROJ, dash: true }, { label: received, box: REC, edge: VOL }, { label: "Processed", line: PROC },
      ...(hasIssues ? [{ label: "Issues", box: ISS }] : [])] },
    { title: "Cost", items: [{ label: "Team ₹ / unit", line: CPU }, { label: "Planned ₹ / unit", line: CPU, dash: true }] },
    ...(hasOverlay ? [{ title: "Other", items: [{ label: overlay!, line: OVL }] }] : []),
  ];
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-x-6 gap-y-1.5 text-[12px] text-ink-3">
        {groups.map((g) => (
          <span key={g.title} className="flex flex-wrap items-center gap-x-3.5 gap-y-1">
            <span className="text-[10.5px] font-medium uppercase tracking-wide text-ink-4">{g.title}</span>
            {g.items.map((k) => (
              <span key={k.label} className="flex items-center gap-1.5">
                {k.box ? <span className="inline-block h-2.5 w-2.5 rounded-[3px]" style={{ background: k.box, boxShadow: k.edge ? `inset 0 0 0 1px ${k.edge}` : undefined }} />
                  : <span className="inline-block w-4 border-t-2" style={{ borderColor: k.line, borderTopStyle: k.dash ? "dashed" : "solid" }} />}
                {k.label}
              </span>
            ))}
          </span>
        ))}
      </div>
      <ResponsiveContainer width="100%" height={height}>
        <ComposedChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: 0 }} barGap={2} barCategoryGap="20%">
          <CartesianGrid vertical={false} stroke="var(--color-line)" />
          <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: "var(--color-line)" }} tick={{ fontSize: 11, fill: "var(--color-ink-3)" }} minTickGap={12} />
          <YAxis yAxisId="u" tickLine={false} axisLine={false} width={62} label={{ value: "Units", angle: -90, position: "insideLeft", style: { fontSize: 11, fill: VOL, textAnchor: "middle" } }} tick={{ fontSize: 11, fill: VOL, fillOpacity: 0.75 }} tickFormatter={(v: number) => num(v)} />
          <YAxis yAxisId="r" orientation="right" tickLine={false} axisLine={false} width={58} label={{ value: "₹ per unit", angle: 90, position: "insideRight", style: { fontSize: 11, fill: CPU, textAnchor: "middle" } }} tick={{ fontSize: 11, fill: CPU, fillOpacity: 0.75 }} tickFormatter={(v: number) => `₹${v}`} />
          {/* issues sit low on their own scale; overlay on 0–100 % */}
          <YAxis yAxisId="i" hide width={0} domain={[0, maxIss * 4]} />
          <YAxis yAxisId="p" hide width={0} domain={[0, 100]} />
          <Tooltip cursor={{ fill: "rgb(127 127 127 / 0.06)" }} content={({ active, payload }) => {
            if (!active || !payload?.length) return null;
            const p = payload[0]!.payload as FnChartPoint;
            return (
              <div className="rounded-lg border border-line bg-surface px-3 py-2 text-[12px]" style={{ boxShadow: "var(--shadow-pop)" }}>
                <div className="mb-1 font-medium text-ink">{p.label}</div>
                <Row k="Projected" v={num(p.projected)} />
                <Row k={`${received} / processed`} v={`${num(p.received)} / ${num(p.processed)}`} />
                {hasIssues && <Row k="Issues" v={num(p.issues)} />}
                <Row k={`${heads}, present / planned`} v={`${hc(p.actualHeads)} / ${hc(p.planHeads)}`} />
                <Row k={`${heads}, for the work done`} v={hc(p.idealHeads)} />
                <Row k="₹ / unit, team / planned" v={`${r2(p.costPerUnit)} / ${r2(p.planCostPerUnit ?? null)}`} />
                {hasOverlay && <Row k={overlay!} v={p.overlay == null ? "—" : `${p.overlay.toFixed(0)}%`} />}
              </div>
            );
          }} />
          <Bar yAxisId="u" dataKey="received" fill={REC} stroke={VOL} strokeOpacity={0.35} strokeWidth={1} radius={[3, 3, 0, 0]} maxBarSize={28} isAnimationActive={false} />
          {hasIssues && <Bar yAxisId="i" dataKey="issues" fill={ISS} radius={[2, 2, 0, 0]} maxBarSize={8} isAnimationActive={false} />}
          <Line yAxisId="u" dataKey="projected" stroke={PROJ} strokeWidth={1.5} strokeDasharray="5 4" dot={{ r: 1.5, strokeWidth: 0, fill: PROJ }} connectNulls={false} isAnimationActive={false} />
          <Line yAxisId="u" dataKey="processed" stroke={PROC} strokeWidth={2.25} dot={{ r: 2.75, strokeWidth: 0, fill: PROC }} connectNulls={false} isAnimationActive={false} />
          <Line yAxisId="r" dataKey="costPerUnit" stroke={CPU} strokeWidth={2} dot={{ r: 2.5, strokeWidth: 0, fill: CPU }} connectNulls={false} isAnimationActive={false} />
          <Line yAxisId="r" dataKey="planCostPerUnit" stroke={CPU} strokeWidth={1.5} strokeDasharray="5 4" dot={{ r: 1.5, strokeWidth: 0, fill: CPU }} connectNulls={false} isAnimationActive={false} />
          {hasOverlay && <Line yAxisId="p" dataKey="overlay" stroke={OVL} strokeWidth={1.5} strokeOpacity={0.8} dot={false} connectNulls={false} isAnimationActive={false} />}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
/** Rulebook followed, kept to the one question: which days the work fell on (line) against the days the rulebook plans it (bars), units left; and by day
 *  the heads each needs (amber: solid on rulebook days, dashed as processed), right. */
function RulebookChart({ data, average }: { data: RulebookPoint[]; average: boolean }) {
  const key = (k: { label: string; line?: string; box?: string; dash?: boolean }) => (
    <span key={k.label} className="flex items-center gap-1.5">
      {k.box ? <span className="inline-block h-2.5 w-2.5 rounded-[3px]" style={{ background: k.box, boxShadow: `inset 0 0 0 1px ${VOL}` }} />
        : <span className="inline-block w-4 border-t-2" style={{ borderColor: k.line, borderTopStyle: k.dash ? "dashed" : "solid" }} />}
      {k.label}
    </span>
  );
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12px] text-ink-3">
        {[{ label: "Due by the rulebook", box: REC }, { label: "Processed", line: PROC },
          ...(average ? [] : [{ label: "Staff needed, rulebook", line: NEED }, { label: "Staff needed, as processed", line: NEED, dash: true }])].map(key)}
        {average && <span className="text-ink-4">Average units for each weekday</span>}
      </div>
      <ResponsiveContainer width="100%" height={300}>
        <ComposedChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: 0 }} barCategoryGap="20%">
          <CartesianGrid vertical={false} stroke="var(--color-line)" />
          <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: "var(--color-line)" }} tick={{ fontSize: 11, fill: "var(--color-ink-3)" }} minTickGap={12} />
          <YAxis yAxisId="u" tickLine={false} axisLine={false} width={62} label={{ value: "Units", angle: -90, position: "insideLeft", style: { fontSize: 11, fill: VOL, textAnchor: "middle" } }} tick={{ fontSize: 11, fill: VOL, fillOpacity: 0.75 }} tickFormatter={(v: number) => num(v)} />
          {!average && <YAxis yAxisId="h" orientation="right" tickLine={false} axisLine={false} width={52} label={{ value: "Staff", angle: 90, position: "insideRight", style: { fontSize: 11, fill: NEED, textAnchor: "middle" } }} tick={{ fontSize: 11, fill: NEED, fillOpacity: 0.9 }} tickFormatter={(v: number) => num(v)} />}
          <Tooltip cursor={{ fill: "rgb(127 127 127 / 0.06)" }} content={({ active, payload }) => {
            if (!active || !payload?.length) return null;
            const p = payload[0]!.payload as RulebookPoint;
            return (
              <div className="rounded-lg border border-line bg-surface px-3 py-2 text-[12px]" style={{ boxShadow: "var(--shadow-pop)" }}>
                <div className="mb-1 font-medium text-ink">{p.label}</div>
                {rulebookRows(average).map((r) => <Row key={r.k} k={r.k} v={(r.fmt ?? num)(r.f(p) ?? null)} />)}
              </div>
            );
          }} />
          <Bar yAxisId="u" dataKey="rulebook" fill={REC} stroke={VOL} strokeOpacity={0.35} strokeWidth={1} radius={[3, 3, 0, 0]} maxBarSize={average ? 64 : 28} isAnimationActive={false} />
          <Line yAxisId="u" dataKey="processed" stroke={PROC} strokeWidth={2.25} dot={{ r: 2.75, strokeWidth: 0, fill: PROC }} connectNulls={false} isAnimationActive={false} />
          {!average && <Line yAxisId="h" dataKey="asIsHeads" stroke={NEED} strokeWidth={1.5} strokeDasharray="5 4" dot={false} connectNulls={false} isAnimationActive={false} />}
          {!average && <Line yAxisId="h" dataKey="heads" stroke={NEED} strokeWidth={2} dot={false} connectNulls={false} isAnimationActive={false} />}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
type TableRow<P> = { k: string; f: (d: P) => number | null | undefined; fmt?: (v: number | null) => string; total?: boolean };
const rulebookRows = (average: boolean): TableRow<RulebookPoint>[] => [{ k: "Due by the rulebook", f: (d) => d.rulebook, total: true }, { k: "Processed", f: (d) => d.processed, total: true }, { k: "Orders placed, for reference", f: (d) => d.placed, total: true },
  ...(average ? [] : [{ k: "Staff needed, rulebook", f: (d: RulebookPoint) => d.heads, fmt: hc }, { k: "Staff needed, as processed", f: (d: RulebookPoint) => d.asIsHeads, fmt: hc }])];
const Row = ({ k, v }: { k: string; v: string }) => <div className="flex justify-between gap-6 text-ink-2"><span className="text-ink-3">{k}</span><span className="tabular">{v}</span></div>;

type ChartProps = Parameters<typeof FunctionChart>[0];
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
export const RulebookPanel = (p: { data: RulebookPoint[]; average: boolean }) => <Panel chart={<RulebookChart {...p} />}
  table={<PeriodTable data={p.data} rows={rulebookRows(p.average)} first={p.average ? "Average day" : "Day"} total={p.average ? "Week" : "Total"} />} />;

function FunctionTable({ data, heads, received, overlay, periodLabel }: ChartProps & { periodLabel: string }) {
  const has = (f: (d: FnChartPoint) => number | null | undefined) => data.some((d) => f(d) != null);
  const pct = (v: number | null | undefined) => (v == null ? "—" : `${v.toFixed(0)}%`);
  type R = TableRow<FnChartPoint>;
  const rows = ([{ k: "Projected", f: (d) => d.projected, total: true }, { k: received, f: (d) => d.received, total: true }, { k: "Processed", f: (d) => d.processed, total: true },
      { k: "Issues", f: (d) => d.issues, total: true }, { k: `${heads}, present`, f: (d) => d.actualHeads, fmt: hc }, { k: `${heads}, planned`, f: (d) => d.planHeads, fmt: hc },
      { k: `${heads}, for the work done`, f: (d) => d.idealHeads, fmt: hc }, { k: "Roster for the plan", f: (d) => d.roster, fmt: hc },
      { k: "Team cost", f: (d) => d.actualCost, fmt: inr }, { k: "Staff cost for projected volume", f: (d) => d.planCost, fmt: inr },
      { k: "Above / below plan", f: (d) => (d.actualCost == null || d.planCost == null ? null : d.actualCost - d.planCost), fmt: (v) => inr(v, { sign: true }) },
      { k: "Team ₹ / unit", f: (d) => d.costPerUnit, fmt: r2 }, { k: "Planned ₹ / projected unit", f: (d) => d.planCostPerUnit, fmt: r2 }, { k: "₹ / unit for the work done", f: (d) => d.idealCostPerUnit, fmt: r2 },
      ...(overlay ? [{ k: overlay, f: (d: FnChartPoint) => d.overlay, fmt: pct }] : [])] as R[]).filter((r) => has(r.f));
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
