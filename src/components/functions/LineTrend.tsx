"use client";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ChartLegend, useSeries } from "./ChartLegend";

// blue, amber and violet; every name is in the legend, which also hides or shows its line
const COLOR = ["var(--color-info)", "var(--color-warn)", "var(--color-violet)"];
const FMT = { rs: (v: number) => `₹${v.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, pct: (v: number) => `${v.toFixed(1)}%` };

/** Every loaded month on one scale; the picked month is marked. A missing month is a gap. `lines` are keys of each row's `v`. */
export function LineTrend({ data, lines, unit, picked, height = 220 }: { data: { label: string; v: Record<string, number | null>; note?: string }[]; lines: string[]; unit: keyof typeof FMT; picked: string; height?: number }) {
  const fmt = FMT[unit], s = useSeries(), shown = lines.filter((l) => s.on(l)), hue = (l: string) => COLOR[lines.indexOf(l)]!;
  if (!data.some((d) => lines.some((l) => d.v[l] != null))) return <p className="py-8 text-center text-[13px] text-ink-3">No month has the figures for this trend.</p>;
  return (
    <div>
      {lines.length > 1 && <div className="mb-2"><ChartLegend s={s} items={lines.map((l) => ({ key: l, label: l, color: hue(l) }))} /></div>}
      <ResponsiveContainer width="100%" height={height}>
        <LineChart data={data} margin={{ top: 22, right: 16, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--color-line)" />
          <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: "var(--color-line)" }} tick={{ fontSize: 11, fill: "var(--color-ink-3)" }} padding={{ left: 16, right: 16 }} />
          <YAxis tickLine={false} axisLine={false} width={52} tick={{ fontSize: 11, fill: "var(--color-ink-3)" }} tickFormatter={(v: number) => (unit === "rs" ? `₹${v}` : `${v}%`)} />
          <ReferenceLine x={picked} stroke="var(--color-ink-4)" strokeDasharray="3 3" />
          <Tooltip content={({ active, payload }) => {
            const p = active ? (payload?.[0]?.payload as (typeof data)[number] | undefined) : undefined;
            return p ? <div className="rounded-lg border border-line bg-surface px-3 py-2 text-[12px]" style={{ boxShadow: "var(--shadow-pop)" }}><div className="mb-1 font-medium text-ink">{p.label}</div>
              {lines.map((l) => <div key={l} className="flex justify-between gap-6"><span className="text-ink-3">{l}</span><span className="tabular">{p.v[l] == null ? "—" : fmt(p.v[l]!)}</span></div>)}
              {p.note && <div className="mt-1 text-ink-3">{p.note}</div>}</div> : null;
          }} />
          {shown.map((l) => <Line key={l} name={l} dataKey={(d: (typeof data)[number]) => d.v[l]} stroke={hue(l)} strokeWidth={2} connectNulls={false} isAnimationActive={false}
            dot={(p: { cx?: number; cy?: number; index?: number; payload?: (typeof data)[number] }) => p.cy == null || p.payload?.v[l] == null ? <g key={p.index} />
              : <g key={p.index}><circle cx={p.cx} cy={p.cy} r={p.payload.label === picked ? 5.5 : 3.5} fill={hue(l)} stroke="var(--color-surface)" strokeWidth={2} />
                {p.payload.label === picked && shown.length < 3 && <text x={(p.cx ?? 0) + (p.index === data.length - 1 && data.length > 1 ? 4 : 0)} y={p.cy + (shown.some((o) => o !== l && (p.payload!.v[o] ?? -Infinity) > p.payload!.v[l]!) ? 20 : -11)} textAnchor={p.index === data.length - 1 && data.length > 1 ? "end" : "middle"}
                  className="fill-ink text-[12px] font-semibold tabular" stroke="var(--color-surface)" strokeWidth={3} paintOrder="stroke">{fmt(p.payload.v[l]!)}</text>}</g>} />)}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
