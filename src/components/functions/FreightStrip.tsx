import Link from "next/link";
import { fmtMonths } from "@/lib/dates";
import { inr, inrFull } from "@/lib/format";
import type { FnKey, Freight } from "@/server/functions/types";
import { r2 } from "./Freight";

const VIEW: Partial<Record<FnKey, string>> = { b2b_retail: "b2b", b2c_shopify: "b2c", b2b_marketplace: "marketplace" };

/** Logistics cost for the billed months in the dates picked, on the function's own page: the total, then its parts, which add up to it. */
export function FreightStrip({ f, fn, label, linked = true }: { f: Freight; fn: FnKey; label?: string; linked?: boolean }) {
  const m = f.period, title = `${label ? `${label}: l` : "L"}ogistics cost`;
  if (!m) return <section aria-label={title} className="card mb-3 px-5 py-4 text-[13px] text-ink-3">{title}: no carrier bills loaded for this site yet.</section>;
  const d = f.prior?.total != null && m.total != null ? m.total - f.prior.total : null;
  // a month with no return bill isn't comparable with one that has them
  const like = f.prior && (f.prior.ret == null) === (m.ret == null) && (f.prior.rto == null) === (m.rto == null);
  const parts = [{ k: "Forward", v: m.fwd, foot: "To deliver" }, ...(f.rto ? [{ k: "RTO", v: m.rto, foot: m.perRto == null ? "Undelivered, sent back" : `${r2(m.perRto)} per RTO AWB` }] : []),
    ...(f.ret ? [{ k: f.ret, v: m.ret, foot: m.perReturn == null ? "No return bills" : `${r2(m.perReturn)} per returned ${f.unit}${m.retIn.length < m.months.length ? `, ${fmtMonths(m.retIn)} bills only` : ""}` }] : [])];
  return (
    <section id="logistics" aria-label={title} className="card mb-3 scroll-mt-28 overflow-hidden">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 px-5 pt-3.5"><div><h2 className="font-semibold">{title}, {fmtMonths(m.months)}</h2><p className="mt-0.5 text-[12.5px] text-ink-3">{f.inRange ? "Billed by month, so every month in your dates counts in full." : "Your dates aren’t billed yet, so this is the last bill."}{f.inRange && f.unbilled.length ? ` No bill for ${fmtMonths(f.unbilled)} yet.` : ""}{f.own ? ` ${f.own}` : ""}</p></div>
        {linked && <Link href={`/functions/logistics?view=${VIEW[fn]}&month=${m.months.at(-1)}`} className="text-[12.5px] font-medium text-accent-ink hover:underline">Carrier details</Link>}</div>
      <dl className="flex flex-wrap items-start gap-x-8 gap-y-3 px-5 pb-4 pt-2.5">
        <div><dt className="text-[12px] text-ink-3">Total per {f.unit} sent</dt><dd className="mt-1 text-[24px] font-semibold leading-none tabular">{r2(m.total)}</dd>
          <dd className="mt-1.5 text-[12px] text-ink-3"><span title={inrFull(m.billed)}>{inr(m.billed)} billed</span>{d != null && like ? `, ${d >= 0 ? "up" : "down"} ${r2(Math.abs(d))} on ${fmtMonths(f.prior!.months)}` : ""}</dd></div>
        {parts.map((p, i) => <div key={p.k} className="flex gap-8"><span aria-hidden className="pt-4 text-[16px] text-ink-4">{i ? "+" : "="}</span>
          <div><dt className="text-[12px] text-ink-3">{p.k}</dt><dd className="mt-1 text-[18px] font-semibold leading-6 tabular">{r2(p.v)}</dd><dd className="mt-1 text-[12px] text-ink-3">{p.foot}</dd></div></div>)}
      </dl>
    </section>
  );
}
