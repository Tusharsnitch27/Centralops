import type { ReactNode } from "react";
import { Section } from "@/components/aop/processing/bits";
import { cn } from "@/lib/cn";
import { inr, inrFull } from "@/lib/format";
import type { Bridge, Rate } from "@/server/aop/lgMath";

export const r2 = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? "—" : `${v < 0 ? "−" : ""}₹${Math.abs(v).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
export const n0 = (v: number | null | undefined) => (v == null ? "—" : Math.round(v).toLocaleString("en-IN"));
export const pc = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? "—" : `${(v * 100).toFixed(1)}%`);

/** Billed cost, unit rate, change on last month, coverage. `prior` null = nothing to compare with. */
export function FreightTiles({ month, prior, billed, was, billedFoot, rate, rateWas, rateLabel, rateFoot, gaps }: {
  month: string; prior: string; billed: number | null; was: number | null; billedFoot: string; rate: number | null; rateWas: number | null; rateLabel: string; rateFoot: string; gaps: string[];
}) {
  const d = billed == null || was == null ? null : billed - was, dr = rate == null || rateWas == null ? null : rate - rateWas;
  const tiles = [
    { label: `Billed, ${month}`, value: inr(billed), title: inrFull(billed), foot: billedFoot, tone: "" },
    { label: rateLabel, value: r2(rate), foot: rateFoot, tone: "" },
    { label: `Change from ${prior}`, value: d == null ? "Not available" : inr(d, { sign: true }), title: d == null ? undefined : inrFull(d), tone: "",
      foot: d == null ? `No ${prior} bills to compare` : dr == null ? "The unit rate can’t be compared" : `Unit rate ${dr >= 0 ? "up" : "down"} ${r2(Math.abs(dr))}${rateWas ? ` (${Math.abs((100 * dr) / rateWas).toFixed(0)}%)` : ""}` },
    { label: "Bill coverage", value: gaps.length ? `${gaps.length} ${gaps.length === 1 ? "gap" : "gaps"}` : was == null ? "Not checked" : "No known gaps", foot: gaps.length ? "Listed below" : was == null ? `No ${prior} bills to check carriers against` : "Every carrier billed last month is billed again", tone: gaps.length ? "text-warn" : "" },
  ];
  return <>
    <div className="mb-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{tiles.map((t) => (
      <div key={t.label} className="card min-w-0 p-4"><div className="text-[12px] font-medium text-ink-3">{t.label}</div>
        <div title={t.title} className={cn("mt-1.5 whitespace-nowrap text-[22px] font-semibold leading-none tabular", t.tone, t.value === "Not available" && "text-ink-3")}>{t.value}</div><div className="mt-2 text-[11.5px] text-ink-3">{t.foot}</div></div>))}</div>
    {gaps.length > 0 && <section aria-label="What the bills leave out" className="card mb-3 px-4 py-3"><h2 className="font-semibold">What these bills leave out</h2>
      <ul className="mt-1 list-disc space-y-1 pl-5 text-[12.5px] text-ink-2">{gaps.map((g) => <li key={g}>{g}</li>)}</ul></section>}
  </>;
}

type Row = { reason: string; why: string; rupees: number; owner: string; action: string };
/** What moved the bill, largest first. The rows add up to the change exactly; small ones are folded together. */
export function Drivers({ b, from, to, unit, among = "carriers", shown, label = (k) => k, owner = {} }: { among?: string; b: Bridge | null; from: string; to: string; unit: string; shown?: ReactNode; label?: (k: string) => string; owner?: { volume?: string } }) {
  if (!b) return <section className="card mb-3 px-4 py-3"><h2 className="font-semibold">What moved the bill</h2><p className="mt-1 text-[12.5px] text-ink-3">{from} bills aren’t loaded for this view, so the change can’t be explained.</p></section>;
  const rate = (r: Rate): Row => ({ reason: `${label(r.k)}: ${r.rupees >= 0 ? "higher" : "lower"} rates`, why: `${r2(r.from)} to ${r2(r.to)} per ${unit}`, rupees: r.rupees, owner: "Logistics", action: r.rupees >= 0 ? "Check the bill against the rate card, weight and zone" : "Keep the rate and confirm the volume moved" });
  const all: Row[] = [
    { reason: b.volume >= 0 ? "More volume" : "Less volume", why: `At ${from}’s average cost per ${unit}. Follows demand, not a saving or a loss`, rupees: b.volume, owner: owner.volume ?? "Planning / S&OP", action: "None for freight. Check the volume against the plan" },
    { reason: "Mix", why: `More of the volume went to ${b.mix >= 0 ? "costlier" : "cheaper"} ${among}, at ${from}’s rates`, rupees: b.mix, owner: "Logistics", action: "Review how volume is allotted" },
    { reason: b.returns >= 0 ? "More returns for each order" : "Fewer returns for each order", why: "RTO and return pickups against forward AWBs", rupees: b.returns, owner: "Returns team", action: "Review RTO and return reasons by carrier" },
    ...b.rates.map(rate),
    ...b.fresh.map((r) => ({ reason: `${label(r.k)}: no ${from} rate`, why: `Against ${from}’s average. Not a like-for-like change`, rupees: r.rupees, owner: "Logistics", action: "Confirm the agreed rate" })),
    { reason: "Unexplained", why: `Charges without enough prices or ${unit} counts to compare`, rupees: b.other, owner: "Logistics", action: "Get the missing counts or invoices" },
  ];
  const real = all.filter((r) => Math.abs(r.rupees) >= 1).sort((x, y) => Math.abs(y.rupees) - Math.abs(x.rupees));
  const keep = real.filter((r, i) => i < 7 || r.reason === "Unexplained"), rest = real.filter((r) => !keep.includes(r));
  if (rest.length) keep.push({ reason: `${rest.length} smaller changes`, why: rest.map((r) => r.reason).slice(0, 3).join(", ") + (rest.length > 3 ? " and others" : ""), rupees: rest.reduce((a, r) => a + r.rupees, 0), owner: "Logistics", action: "—" });
  return <section aria-label="What moved the bill" className="card mb-3">
    <div className="px-4 py-3"><h2 className="font-semibold">What moved the bill, {from} to {to}</h2><p className="mt-0.5 text-[12.5px] text-ink-3">Largest first. The rows add up to the change, each rupee once. {shown} No saving on these has been verified yet.</p></div>
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Drivers"><table className="table-base min-w-[820px]"><thead><tr><th>Driver</th><th className="text-right">Impact</th><th>Owner</th><th>Action</th></tr></thead>
      <tbody>{keep.map((r) => <tr key={r.reason}><td><span className="font-medium">{r.reason}</span><div className="text-[11.5px] text-ink-3">{r.why}</div></td>
        <td title={inrFull(r.rupees)} className="whitespace-nowrap text-right font-medium tabular">{inr(r.rupees, { sign: true })}</td><td className="whitespace-nowrap">{r.owner}</td><td className="text-[12.5px] text-ink-2">{r.action}</td></tr>)}
        <tr className="border-t-2 border-line font-semibold"><td>Change in billed cost</td><td title={inrFull(b.total)} className="whitespace-nowrap text-right tabular">{inr(b.total, { sign: true })}</td><td colSpan={2} /></tr></tbody></table></div>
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
export const More = Section;
