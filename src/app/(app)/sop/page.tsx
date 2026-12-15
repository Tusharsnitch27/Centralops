import { requireSopOverview } from "@/server/sop/access";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { EmptyState } from "@/components/ui";
import { PeriodPicker } from "@/components/sop/PeriodPicker";
import { ProblemsList } from "@/components/sop/LeaderBits";
import { requireUser } from "@/server/auth";
import { resolvePeriod } from "@/server/sop/period";
import { forwardLook, leaderBrief } from "@/server/sop/brief";
import { cn } from "@/lib/cn";

export const metadata = { title: "S&OP · Summary" };

const pc = (v: number | null | undefined) => (v == null ? "—" : `${Math.round(v * 100)}%`);
const L = (v: number | null | undefined) => (v == null ? "—" : Math.abs(v) >= 100000 ? `${(v / 100000).toFixed(2)}L` : new Intl.NumberFormat("en-IN").format(Math.round(v)));
const MON = (p: string) => new Date(`${p}T00:00:00Z`).toLocaleString("en-IN", { month: "short", year: "2-digit", timeZone: "UTC" });

function Kpi({ label, value, sub, tone }: { label: string; value: string; sub?: React.ReactNode; tone?: "bad" | "warn" | "ok" }) {
  return (
    <div className="card p-4">
      <div className="text-[11.5px] font-medium text-ink-3">{label}</div>
      <div className={cn("mt-1 text-[24px] font-semibold tabular leading-none", tone === "bad" ? "text-bad" : tone === "warn" ? "text-warn" : tone === "ok" ? "text-ok" : "text-ink")}>{value}</div>
      {sub && <div className="mt-1.5 text-[11.5px] text-ink-4">{sub}</div>}
    </div>
  );
}
const accTone = (a: number | null | undefined) => (a == null ? undefined : a >= 0.9 ? "ok" : a >= 0.75 ? "warn" : "bad");

export default async function SopSummary({ searchParams }: { searchParams: Promise<{ grain?: string; p?: string }> }) {
  await requireSopOverview();
  const per = await resolvePeriod(await searchParams);
  if (!per.sel) return <EmptyState title="No S&OP data yet" />;
  const [b, fwd] = await Promise.all([leaderBrief(per.sel.months, per.label), forwardLook(2)]);
  const { d, outward, inward } = b;
  const outDaily = b.daily.views.filter((v) => v.flow === "Outwards" && v.metric !== "orders").reduce((a, v) => ({ off: a.off + v.total.up + v.total.down, n: a.n + v.total.judged }), { off: 0, n: 0 });
  const wh = (w: "South" | "North") => d.wh[w].filter((p) => p.util != null && per.sel.months.includes(p.period)).at(-1) ?? d.wh[w].filter((p) => p.util != null).at(-1);
  const s = wh("South"), n = wh("North");
  // all stock (main + floor area, pre-packs in pieces) against both capacities — as the monthly inventory flow counts it
  const all = (p?: (typeof s)) => (p && p.inventory != null ? (p.inventory + (p.spUsed ?? 0)) / (p.capacity + (p.spCap ?? 0)) : null);
  const su = all(s), nu = all(n);
  return (
    <div>
      <PeriodPicker base="/sop" grain={per.grain} options={per.options} selected={per.sel.key} partial={per.partial} />

      {b.headline && (
        <div className="card mb-4 border-l-4 border-l-bad px-5 py-4">
          <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-4">{per.label}{d.mtd && !d.multi ? ` · 1–${d.through}` : ""} · headline</div>
          <p className="mt-1 text-[15px] font-semibold text-ink">{b.headline}</p>
        </div>
      )}

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Outward accuracy" value={pc(outward?.acc)} tone={accTone(outward?.acc)} sub={outward ? <>plan {L(outward.tp)} · actual {L(outward.ta)}</> : null} />
        <Kpi label="Inward accuracy" value={pc(inward?.acc)} tone={accTone(inward?.acc)} sub={inward ? <>plan {L(inward.tp)} · actual {L(inward.ta)}</> : null} />
        <Kpi label="Outward days off plan (>20%, items)" value={outDaily.n ? `${outDaily.off} / ${outDaily.n}` : "—"} tone={outDaily.n ? (outDaily.off / outDaily.n >= 0.4 ? "bad" : outDaily.off / outDaily.n >= 0.2 ? "warn" : "ok") : undefined}
          sub={outDaily.n ? "flow-days across B2C, B2B-MP, Retail" : "needs daily actuals (Snowflake)"} />
        <Kpi label="Warehouse utilisation" value={`${pc(su)} · ${pc(nu)}`} tone={(su ?? 0) >= 0.95 || (nu ?? 0) >= 0.95 ? "bad" : (su ?? 0) >= 0.85 || (nu ?? 0) >= 0.85 ? "warn" : "ok"}
          sub={<>South · North{s ? ` · ${MON(s.period)}` : ""}{(() => { const used = (s?.inventory ?? 0) + (n?.inventory ?? 0); const ns = (s?.bad ?? 0) + (s?.other ?? 0) + (n?.bad ?? 0) + (n?.other ?? 0);
            return used && ns ? <> · <span className={ns / used >= 0.08 ? "text-bad" : "text-warn"}>{pc(ns / used)} not sellable</span></> : " · incl. pre-packs"; })()}</>} />
      </div>

      <section className="mb-6">
        <div className="mb-2 flex items-baseline justify-between px-1"><h2 className="label-caps">Problems &amp; gaps</h2><Link href="/sop/monthly" className="flex items-center gap-1 text-[12px] text-ink-3 hover:text-ink">Monthly review <ArrowRight size={12} /></Link></div>
        <ProblemsList items={b.problems} />
      </section>

      <section>
        <h2 className="label-caps mb-2 px-1">Forward look · projections</h2>
        <div className="card overflow-x-auto">
          <table className="table-base min-w-[640px]">
            <thead><tr><th>Flow</th>{fwd.months.map((p, i) => <th key={p} className="text-right">{MON(p)}{i === 0 ? " · now" : ""}</th>)}</tr></thead>
            <tbody>
              {fwd.table.map((r) => (
                <tr key={r.key}><td className="font-medium">{r.label}<span className="ml-1.5 text-[11px] text-ink-4">{r.dir === "in" ? "in" : "out"}</span></td>
                  {r.values.map((v, i) => <td key={i} className={cn("text-right tabular", v == null && "text-ink-4")}>{v == null ? "no projection" : L(v)}</td>)}</tr>
              ))}
            </tbody>
          </table>
          <p className="border-t border-line px-3 py-2 text-[11.5px] text-ink-4">Projections from the stream inputs (owners update them monthly).</p>
        </div>
      </section>

    </div>
  );
}
