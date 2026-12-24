"use client";
import { useState } from "react";
import { inr, inrFull } from "@/lib/format";
import { LineTrend } from "./LineTrend";

/** What one direction was billed, and the AWBs and items it carried. */
export interface Leg { cost: number; awbs: number; items: number | null }
export type Legs = Record<"fwd" | "rto" | "dto", Leg>;
const LEGS = [["fwd", "Forward", "Warehouse to customer"], ["rto", "RTO", "Undelivered, sent back to us"], ["dto", "Customer returns (DTO)", "Picked up from the customer after delivery"]] as const;
const rs = (v: number | null) => (v == null ? "—" : `₹${v.toFixed(2)}`), n0 = (v: number) => Math.round(v).toLocaleString("en-IN");
type Unit = "AWB" | "item";
const rate = (l: Leg | undefined, u: Unit) => { const by = u === "AWB" ? l?.awbs : l?.items; return l && by ? l.cost / by : null; };

/** Forward, RTO and customer returns apart, each over its own AWBs or items; one switch changes the unit everywhere. */
export function DirectionCost({ now, was, period, prior, months, picked }: { now: Legs; was: Legs | null; period: string; prior: string; months: { label: string; legs: Legs }[]; picked: string }) {
  const [u, setU] = useState<Unit>("AWB");
  return (
    <section aria-label="Cost by direction" className="card mb-3">
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-4"><div><h2 className="font-semibold">Forward, RTO and returns, {period}</h2><p className="mt-0.5 text-[12.5px] text-ink-3">What one {u} costs in each direction.</p></div>
        <div className="seg" role="group" aria-label="Cost per">{(["AWB", "item"] as const).map((k) => <button key={k} type="button" onClick={() => setU(k)} data-on={u === k} aria-pressed={u === k} className="seg-item">Per {k}</button>)}</div></div>
      <dl className="grid gap-y-4 px-5 py-4 sm:grid-cols-3">{LEGS.map(([k, name, what], i) => { const l = now[k], v = rate(l, u), b = was && rate(was[k], u), d = v != null && b != null ? v - b : null; return (
        <div key={k} className={i ? "border-line sm:border-l sm:pl-5" : undefined}><dt className="text-[12.5px] font-medium text-ink-2">{name}<span className="block text-[12px] font-normal text-ink-3">{what}</span></dt>
          <dd className="mt-2 text-[24px] font-semibold leading-none tabular">{rs(v)}</dd>
          <dd className="mt-2 text-[12px] text-ink-3">{d == null ? `No ${prior} figure` : `${d >= 0 ? "Up" : "Down"} ${rs(Math.abs(d))} on ${prior}`}</dd>
          <dd className="text-[12px] text-ink-3"><span title={inrFull(l.cost)}>{inr(l.cost)}</span>, {n0(l.awbs)} AWBs{k !== "fwd" && now.fwd.awbs ? `, ${((100 * l.awbs) / now.fwd.awbs).toFixed(1)}% of forward` : ""}</dd></div>); })}</dl>
      <div className="border-t border-line px-4 py-3"><h3 className="mb-1.5 text-[13px] font-semibold">Cost per {u}, by month</h3>
        <LineTrend unit="rs" picked={picked} lines={LEGS.map(([, n]) => n)} data={months.map((m) => ({ label: m.label, v: Object.fromEntries(LEGS.map(([k, n]) => [n, rate(m.legs[k], u)])) }))} />
        {u === "item" && <p className="mt-2 text-[12px] text-ink-3">Items per AWB come from cp_1 shipments, so cost per item is an estimate.</p>}</div>
    </section>
  );
}
