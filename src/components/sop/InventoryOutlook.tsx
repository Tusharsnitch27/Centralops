import { forwardLook } from "@/server/sop/brief";
import { cn } from "@/lib/cn";

const pc = (v: number | null | undefined) => (v == null ? "—" : `${Math.round(v * 100)}%`);
const L = (v: number | null | undefined) => (v == null ? "—" : Math.abs(v) >= 100000 ? `${(v / 100000).toFixed(2)}L` : new Intl.NumberFormat("en-IN").format(Math.round(v)));
const MON = (p: string) => new Date(`${p}T00:00:00Z`).toLocaleString("en-IN", { month: "short", year: "2-digit", timeZone: "UTC" });

/** Stock rolled forward from today on the projections, per warehouse (moved here from the S&OP summary). */
export async function InventoryOutlook() {
  const fwd = await forwardLook(2);
  return (
      <section className="mt-6">
        <h2 className="label-caps mb-2 px-1">Inventory outlook · if projections hold</h2>
        <div className="grid gap-3 xl:grid-cols-2">
          {fwd.outlook.map((o) => (
            <div key={o.wh} className="card overflow-x-auto">
              <div className="flex items-baseline justify-between border-b border-line px-4 py-2.5"><span className="text-[13.5px] font-semibold">{o.wh} WH</span><span className="text-[11.5px] text-ink-4">capacity {L(o.capacity)}</span></div>
              <table className="table-base min-w-[520px]">
                <thead><tr><th></th>{o.rows.map((r) => <th key={r.period} className="text-right">{MON(r.period)}{r.partial ? ` · ${fwd.through + 1}–end` : ""}</th>)}</tr></thead>
                <tbody>
                  <tr><td className="text-ink-3">Opening</td>{o.rows.map((r) => <td key={r.period} className="text-right tabular">{L(r.opening)}</td>)}</tr>
                  <tr><td className="text-ink-3">+ Inward &amp; returns</td>{o.rows.map((r) => <td key={r.period} className="text-right tabular text-ok">{L(r.inward)}</td>)}</tr>
                  <tr><td className="text-ink-3">− All outward</td>{o.rows.map((r) => <td key={r.period} className="text-right tabular text-bad">{L(r.outward)}</td>)}</tr>
                  <tr className="bg-subtle/50 font-semibold"><td>Closing (est.)</td>{o.rows.map((r) => <td key={r.period} className="text-right tabular">{L(r.closing)}{r.missing.length > 0 && <span className="text-[10.5px] font-normal text-warn"> *</span>}</td>)}</tr>
                  <tr><td className="font-semibold">Utilisation</td>{o.rows.map((r) => <td key={r.period} className={cn("text-right font-semibold tabular", r.missingOut ? "text-ink-4" : (r.util ?? 0) >= 1 ? "text-bad" : (r.util ?? 0) >= 0.9 ? "text-warn" : "text-ok")}>{r.missingOut ? <span className="text-[11px] font-normal">needs projections</span> : pc(r.util)}</td>)}</tr>
                </tbody>
              </table>
              {o.rows.some((r) => r.missing.length) && (
                <p className="border-t border-line px-4 py-2 text-[11.5px] text-warn">* Not projected yet: {[...new Set(o.rows.flatMap((r) => r.missing))].map((m) => `${m} (${o.rows.filter((r) => r.missing.includes(m)).map((r) => MON(r.period).split(" ")[0]).join(", ")})`).join(" · ")}. Missing outward makes closing stock look higher than it will be.</p>
              )}
            </div>
          ))}
        </div>
        <p className="mt-2 px-1 text-[11.5px] text-ink-4">Starts from {fwd.startSource}. This month counts only the days still to come (day {fwd.through + 1} onward); later months roll forward. Flows without a South/North split use their latest planned split. Stock counts both areas — main racks plus the floor area (non-apparel and pre-packs in pieces) — against both capacities.</p>
      </section>
  );
}
