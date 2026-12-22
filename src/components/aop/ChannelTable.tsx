// Cost per item by channel: warehouse ₹ (booked) + logistics ₹ per channel; a channel opens to its processes, South and North apart. Used on Unit costs.
import { EmptyState } from "@/components/ui";
import { cpi, n0 } from "@/components/aop/processing/bits";
import { channelProcesses, type SiteCost } from "./channelProcesses";
import { ExpandRow } from "@/components/functions/ExpandRow";
import { CHANNELS, type AttributionRow } from "@/server/aop/processingTypes";
import { inr } from "@/lib/format";

export function ChannelTable({ rows }: { rows: AttributionRow[] }) {
  if (!rows.length) return <EmptyState compact title="No cost attributed for this month yet" />;
  const by = (ch: string, fam: AttributionRow["family"]) => rows.filter((r) => r.channel === ch && r.family === fam);
  // units repeat per process row of a channel; take the largest, not the sum. ponytail: assumes one unit basis per channel × family
  // …within a warehouse; South + North are then added
  const units = (rs: AttributionRow[]) => {
    const per = new Map<string, number>();
    for (const r of rs) per.set(r.warehouse, Math.max(per.get(r.warehouse) ?? 0, r.units ?? 0));
    return [...per.values()].reduce((a, n) => a + n, 0) || null;
  };
  // logistics rows are per vendor (disjoint AWBs) → sum
  const sumUnits = (rs: AttributionRow[]) => rs.reduce((a, r) => a + (r.units ?? 0), 0) || null;
  const channels = [...CHANNELS.filter((c) => rows.some((r) => r.channel === c)), ...[...new Set(rows.map((r) => r.channel))].filter((c) => !(CHANNELS as readonly string[]).includes(c))];
  const data = channels.map((ch) => {
    const w = by(ch, "warehouse"), l = by(ch, "logistics");
    const wAmt = w.reduce((a, r) => a + r.amount, 0), lAmt = l.reduce((a, r) => a + r.amount, 0);
    const wU = units(w), lU = sumUnits(l);
    const basis = l.some((r) => r.basis === "pending") ? "pending" : l.some((r) => r.basis === "allocated") ? "allocated" : l.length ? "direct" : null;
    return { ch, w, wAmt, wU, lAmt, lU, basis, keys: [...new Set(l.map((r) => r.key))].join(" · "), procs: channelProcesses(w) };
  }).filter((d) => d.w.length || d.basis);
  // Shared (storage & handling) is carried by every item processed, not by the inventory-capacity line
  const items = data.filter((d) => d.ch !== "Shared").reduce((a, d) => a + (d.wU ?? 0), 0) || null;
  for (const d of data) if (d.ch === "Shared") d.wU = items;
  const totW = data.reduce((a, d) => a + d.wAmt, 0), totL = data.reduce((a, d) => a + d.lAmt, 0);
  return (
    <div className="overflow-x-auto">
      <table className="table-base min-w-[880px]">
        <thead><tr><th>Channel</th><th className="text-right">Warehouse ₹</th><th className="text-right">Units</th><th className="text-right">Warehouse ₹ / item</th><th className="text-right">Logistics ₹</th><th className="text-right">Shipments</th><th className="text-right" title="(warehouse ₹ + logistics ₹) ÷ items">Total ₹ / item</th></tr></thead>
        <tbody>
          {data.map((d) => {
            const wc = d.wU ? d.wAmt / d.wU : null;
            const cells = <>
              <td className="text-right tabular">{d.w.length ? inr(d.wAmt) : "not booked"}</td>
              <td className="text-right tabular text-ink-3">{d.wU ? n0(d.wU) : "not measured"}</td>
              <td className="text-right tabular">{cpi(wc)}</td>
              <td className="text-right tabular">{d.basis === "pending" ? "no split yet" : d.basis ? inr(d.lAmt) : d.ch === "Shared" ? "—" : "not booked"}</td>
              <td className="text-right tabular text-ink-3">{d.lU ? n0(d.lU) : d.ch === "Shared" ? "—" : "not measured"}</td>
              <td className="text-right font-semibold tabular">{d.wU && d.basis && d.basis !== "pending" ? cpi((d.wAmt + d.lAmt) / d.wU) : "—"}</td>
            </>;
            const label = d.ch === "Shared" ? "Shared · storage, inward & site overhead" : d.ch;
            if (!d.procs.length) return <tr key={d.ch}><td className="pl-11 font-medium">{label}</td>{cells}</tr>;
            return (
              <ExpandRow key={d.ch} name={label} label={<span className="font-medium">{label}</span>} cells={cells} cols={7}>
                <table className="w-full max-w-[760px] text-[12.5px]">
                  <thead className="text-ink-4"><tr><th className="py-1 text-left font-medium">Process</th>{SITES.flatMap((s) => [`${s} ₹`, `${s} units`, `${s} ₹ / unit`]).map((h) => <th key={h} className="py-1 pl-4 text-right font-medium">{h}</th>)}</tr></thead>
                  <tbody>{d.procs.map((p) => <tr key={p.label} className="border-t border-line/60"><td className="py-1.5">{p.label}</td>{SITES.map((s) => <SiteCells key={s} v={p[s]} />)}</tr>)}</tbody>
                </table>
              </ExpandRow>
            );
          })}
          <tr className="bg-subtle/70 font-semibold"><td>Total</td><td className="text-right tabular">{data.some((d) => d.w.length) ? inr(totW) : "not booked"}</td><td /><td /><td className="text-right tabular">{data.some((d) => d.basis) ? inr(totL) : "not booked"}</td><td /><td /></tr>
        </tbody>
      </table>
    </div>
  );
}

const SITES = ["South", "North"] as const;
function SiteCells({ v }: { v: SiteCost | null }) {
  if (!v) return <><td className="pl-4 text-right text-ink-4">—</td><td /><td /></>;
  return <><td className="pl-4 text-right tabular">{inr(v.amount)}</td><td className="pl-4 text-right tabular text-ink-3">{v.units ? n0(v.units) : "not measured"}</td><td className="pl-4 text-right tabular">{v.units ? cpi(v.amount / v.units) : "—"}</td></>;
}
