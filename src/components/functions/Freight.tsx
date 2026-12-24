import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/cn";
import { inr, inrFull } from "@/lib/format";
import type { Bridge, Rate } from "@/server/aop/lgMath";

export const r2 = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? "—" : `${v < 0 ? "−" : ""}₹${Math.abs(v).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
export const n0 = (v: number | null | undefined) => (v == null ? "—" : Math.round(v).toLocaleString("en-IN"));
export const pc = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? "—" : `${(v * 100).toFixed(1)}%`);

/** Billed cost, unit rate and change on the period before. `was` null = nothing to compare with. */
export function FreightTiles({ month, prior, billed, was, billedFoot, rate, rateWas, rateLabel, rateFoot }: {
  month: string; prior: string; billed: number | null; was: number | null; billedFoot: string; rate: number | null; rateWas: number | null; rateLabel: string; rateFoot: string;
}) {
  const d = billed == null || was == null ? null : billed - was, dr = rate == null || rateWas == null ? null : rate - rateWas;
  const tiles = [
    { label: `Billed, ${month}`, value: inr(billed), title: inrFull(billed), foot: billedFoot, tone: "" },
    { label: rateLabel, value: r2(rate), foot: rateFoot, tone: "" },
    { label: `Change from ${prior}`, value: d == null ? "Not available" : inr(d, { sign: true }), title: d == null ? undefined : inrFull(d), tone: "",
      foot: d == null ? `No ${prior} bills to compare` : dr == null ? "The unit rate can’t be compared" : `Unit rate ${dr >= 0 ? "up" : "down"} ${r2(Math.abs(dr))}${rateWas ? ` (${Math.abs((100 * dr) / rateWas).toFixed(0)}%)` : ""}` },
  ];
  return <dl className="card mb-3 grid overflow-hidden sm:grid-cols-3">{tiles.map((t) => (
      <div key={t.label} className="min-w-0 border-line px-5 py-4 max-sm:[&+&]:border-t sm:[&+&]:border-l"><dt className="text-[12px] font-medium text-ink-3">{t.label}</dt>
        <dd title={t.title} className={cn("mt-2 whitespace-nowrap text-[26px] font-semibold leading-none tracking-[-0.02em] tabular", t.tone, t.value === "Not available" && "text-ink-3")}>{t.value}</dd><dd className="mt-2 text-[12px] text-ink-3">{t.foot}</dd></div>))}</dl>;
}

type Row = { reason: string; why: string; rupees: number; owner: string };
/** What moved the bill, largest first. The rows add up to the change exactly; small ones are folded together. */
export function Drivers({ b, from, to, unit, among = "carriers", shown, label = (k) => k, owner = {} }: { among?: string; b: Bridge | null; from: string; to: string; unit: string; shown?: ReactNode; label?: (k: string) => string; owner?: { volume?: string } }) {
  if (!b) return <section className="card mb-3 px-4 py-3"><h2 className="font-semibold">What moved the bill</h2><p className="mt-1 text-[12.5px] text-ink-3">{from} bills aren’t loaded for this view, so there is nothing to compare with.</p></section>;
  const rate = (r: Rate): Row => ({ reason: `${label(r.k)}: ${r.rupees >= 0 ? "higher" : "lower"} rates`, why: `${r2(r.from)} to ${r2(r.to)} per ${unit}`, rupees: r.rupees, owner: "Logistics" });
  const all: Row[] = [
    { reason: b.volume >= 0 ? "More volume" : "Less volume", why: `At ${from}’s average cost per ${unit}. Follows demand, not a saving or a loss`, rupees: b.volume, owner: owner.volume ?? "Planning / S&OP" },
    { reason: "Mix", why: `More of the volume went to ${b.mix >= 0 ? "costlier" : "cheaper"} ${among}, at ${from}’s rates`, rupees: b.mix, owner: "Logistics" },
    { reason: b.returns >= 0 ? "More returns for each order" : "Fewer returns for each order", why: "RTO and return pickups against forward AWBs", rupees: b.returns, owner: "Returns team" },
    ...b.rates.map(rate),
    ...b.fresh.map((r) => ({ reason: `${label(r.k)}: no ${from} rate`, why: `Against ${from}’s average. Not a like-for-like change`, rupees: r.rupees, owner: "Logistics" })),
    { reason: "Unexplained", why: `Charges without enough prices or ${unit} counts to compare`, rupees: b.other, owner: "Logistics" },
  ];
  const real = all.filter((r) => Math.abs(r.rupees) >= 1).sort((x, y) => Math.abs(y.rupees) - Math.abs(x.rupees));
  const keep = real.filter((r, i) => i < 7 || r.reason === "Unexplained"), rest = real.filter((r) => !keep.includes(r));
  if (rest.length) keep.push({ reason: `${rest.length} smaller changes`, why: rest.map((r) => r.reason).slice(0, 3).join(", ") + (rest.length > 3 ? " and others" : ""), rupees: rest.reduce((a, r) => a + r.rupees, 0), owner: "Logistics" });
  const top = Math.max(...keep.map((r) => Math.abs(r.rupees)), 0);
  return <section aria-label="What moved the bill" className="card mb-3">
    <div className="px-4 py-3"><h2 className="font-semibold">What moved the bill, {from} to {to}</h2><p className="mt-0.5 text-[12.5px] text-ink-3">Largest first. The rows add up to the change, each rupee once. {shown}</p></div>
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Drivers"><table className="table-base min-w-[640px]"><thead><tr><th>Driver</th><th className="text-right">Impact</th><th>Owner</th></tr></thead>
      <tbody>{keep.map((r) => <tr key={r.reason}><td><span className="font-medium">{r.reason}</span><div className="text-[11.5px] text-ink-3">{r.why}</div></td>
        <td title={inrFull(r.rupees)} className="w-36 whitespace-nowrap text-right font-medium tabular">{inr(r.rupees, { sign: true })}<Bar v={r.rupees} max={top} tone={r.rupees >= 0 ? "bg-warn/70" : "bg-info/60"} /></td><td className="whitespace-nowrap">{r.owner}</td></tr>)}
        <tr className="border-t-2 border-line font-semibold"><td>Change in billed cost</td><td title={inrFull(b.total)} className="whitespace-nowrap text-right tabular">{inr(b.total, { sign: true })}</td><td /></tr></tbody></table></div>
  </section>;
}

/** Figures table: first column text, the rest right-aligned on one line. `left` = other text columns. */
export function Table({ head, rows, total, left = [], min = 760, label }: { head: string[]; rows: ReactNode[][]; total?: ReactNode[]; left?: number[]; min?: number; label: string }) {
  const cls = (i: number) => (i === 0 ? "font-medium" : left.includes(i) ? "" : "whitespace-nowrap text-right tabular");
  return <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={label}><table className="table-base" style={{ minWidth: min }}>
    <thead><tr>{head.map((h, i) => <th key={h} className={i && !left.includes(i) ? "text-right" : undefined}>{h}</th>)}</tr></thead>
    <tbody>{rows.map((r, j) => <tr key={j}>{r.map((c, i) => <td key={i} className={cls(i)}>{c}</td>)}</tr>)}
      {total && <tr className="border-t-2 border-line font-semibold">{total.map((c, i) => <td key={i} className={cls(i)}>{c}</td>)}</tr>}</tbody></table></div>;
}
export const Note = ({ children }: { children: ReactNode }) => <p className="px-4 py-2.5 text-[12.5px] text-ink-3">{children}</p>;
/** A share of the largest row, drawn under its figure. */
export const Bar = ({ v, max, tone = "bg-info/60" }: { v: number; max: number; tone?: string }) => <span aria-hidden className="mt-1 flex h-[3px] w-full justify-end"><span className={cn("h-full rounded-full", tone)} style={{ width: `${max ? Math.max(2, Math.min(100, (100 * Math.abs(v)) / max)) : 0}%` }} /></span>;
/** Supporting tables, closed until needed. Put them inside <Mores>. */
export const Mores = ({ children }: { children: ReactNode }) => <div className="card divide-y divide-line overflow-hidden">{children}</div>;
export const More = ({ title, sub, open, children }: { title: ReactNode; sub?: ReactNode; open?: boolean; children: ReactNode }) => (
  <details open={open} className="group">
    <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 transition-colors hover:bg-subtle">
      <ChevronRight size={15} aria-hidden className="shrink-0 text-ink-4 transition-transform group-open:rotate-90" />
      <span className="min-w-0 flex-1 sm:flex sm:items-baseline sm:justify-between sm:gap-6"><span className="block text-[13.5px] font-semibold">{title}</span>{sub && <span className="block text-[12px] text-ink-3 sm:text-right">{sub}</span>}</span></summary>
    <div className="border-t border-line">{children}</div>
  </details>);
