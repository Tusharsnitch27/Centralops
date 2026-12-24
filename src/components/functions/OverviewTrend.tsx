"use client";
import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { heads1, num } from "@/lib/format";
import { ChartLegend, useSeries, type Series } from "./ChartLegend";

/** One trend point, labelled on the server; null = not covered (a gap, never 0). partial = the period's feeds did not cover every day. */
export interface TrendPoint { label: string; txn: number | null; heads: number | null; /** people the projection needed on shift */ plan?: number | null; partial: boolean; perTxn: number | null }

// as the function charts: volume blue (bars), cost violet (₹ per item, right axis, tinted to match), heads grey (own scale)
const TXN = "var(--color-info)", TXN_SOFT = "rgb(29 78 216 / 0.22)", COST = "var(--color-violet)", HEADS = "var(--color-ink-4)";

/** Items handled (bars, left axis), ₹ per item (line, right axis) and people present and planned (grey lines, own scale). Partial periods are lighter. */
export function OverviewTrend({ data, height = 260 }: { data: TrendPoint[]; height?: number }) {
  const s = useSeries();
  if (!data.some((d) => d.txn != null || d.heads != null)) return <p className="py-10 text-center text-[13px] text-ink-3">No attendance or volume for these dates and site yet.</p>;
  const planned = data.some((d) => d.plan != null);
  const items: Series[] = [{ key: "txn", label: "Items handled", color: TXN, box: true }, { key: "perTxn", label: "Team ₹ per item", color: COST }, { key: "heads", label: "People present a day", color: HEADS },
    ...(planned ? [{ key: "plan", label: "People planned a day", color: HEADS, dash: true }] : [])];
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-ink-3">
        <ChartLegend items={items} s={s} />
        {data.some((d) => d.partial) && <span>Lighter bars: some days missing</span>}
      </div>
      <ResponsiveContainer width="100%" height={height}>
        <ComposedChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: 0 }} barCategoryGap="22%">
          <CartesianGrid vertical={false} stroke="var(--color-line)" />
          <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: "var(--color-line)" }} tick={{ fontSize: 11, fill: "var(--color-ink-3)" }} minTickGap={10} />
          <YAxis yAxisId="t" tickLine={false} axisLine={false} width={62} label={{ value: "Items", angle: -90, position: "insideLeft", style: { fontSize: 11, fill: TXN, textAnchor: "middle" } }} tick={{ fontSize: 11, fill: TXN, fillOpacity: 0.8 }} tickFormatter={(v: number) => num(v)} />
          <YAxis yAxisId="c" orientation="right" tickLine={false} axisLine={false} width={58} label={{ value: "₹ per item", angle: 90, position: "insideRight", style: { fontSize: 11, fill: COST, textAnchor: "middle" } }} tick={{ fontSize: 11, fill: COST, fillOpacity: 0.8 }} tickFormatter={(v: number) => `₹${v}`} />
          <YAxis yAxisId="h" hide width={0} domain={[0, (max: number) => max * 1.6]} />
          <Tooltip cursor={{ fill: "rgb(127 127 127 / 0.06)" }} content={({ active, payload }) => {
            if (!active || !payload?.length) return null;
            const p = payload[0]!.payload as TrendPoint;
            return (
              <div className="rounded-lg border border-line bg-surface px-3 py-2 text-[12px]" style={{ boxShadow: "var(--shadow-pop)" }}>
                <div className="mb-1 font-medium text-ink">{p.label}{p.partial && <span className="ml-1.5 text-warn">partial</span>}</div>
                <Row k="Items handled" v={num(p.txn)} />
                <Row k="People present a day" v={heads1(p.heads)} />
                {planned && <Row k="People planned a day" v={heads1(p.plan ?? null)} />}
                <Row k="₹ per item" v={p.perTxn == null ? "—" : `₹${p.perTxn.toFixed(2)}`} />
              </div>
            );
          }} />
          {s.on("txn") && <Bar yAxisId="t" dataKey="txn" radius={[3, 3, 0, 0]} maxBarSize={34} isAnimationActive={false}
            shape={(props: unknown) => { const { x, y, width, height: h, payload } = props as { x: number; y: number; width: number; height: number; payload: TrendPoint };
              return <rect x={x} y={y} width={width} height={Math.max(0, h)} rx={3} fill={payload.partial ? TXN_SOFT : TXN} stroke={payload.partial ? TXN : "none"} strokeOpacity={0.6} />; }} />}
          {s.on("heads") && <Line yAxisId="h" dataKey="heads" stroke={HEADS} strokeWidth={1.75} dot={false} connectNulls={false} isAnimationActive={false} />}
          {planned && s.on("plan") && <Line yAxisId="h" dataKey="plan" stroke={HEADS} strokeWidth={1.5} strokeDasharray="4 3" dot={false} connectNulls={false} isAnimationActive={false} />}
          {s.on("perTxn") && <Line yAxisId="c" dataKey="perTxn" stroke={COST} strokeWidth={2.25} dot={{ r: 2.75, strokeWidth: 0, fill: COST }} connectNulls={false} isAnimationActive={false} />}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
const Row = ({ k, v }: { k: string; v: string }) => <div className="flex justify-between gap-6 text-ink-2"><span className="text-ink-3">{k}</span><span className="tabular">{v}</span></div>;
