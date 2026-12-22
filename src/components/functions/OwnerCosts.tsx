import Link from "next/link";
import type { ReactNode } from "react";
import { fnHref, OWNERS, ownerHref, teamOf, type FnQuery } from "@/lib/functions";
import { heads1, inr, inrFull } from "@/lib/format";
import { fmtMonth } from "@/lib/dates";
import { sumAll, sumKnown } from "@/server/functions/overviewMath";
import { bridge, simpleRow } from "@/server/functions/planMath";
import type { Allocation, DodData } from "@/server/functions/dayOnDay";
import { FN, type FnKey, type FunctionView } from "@/server/functions/types";

type Cause = { reason: string; owner: string; amount: number | null; evidence: string; action: string; due?: string; status?: string };

/** A function's extra staffing cost by supported cause, over the days in `on`; the balance is what no recorded cause explains. */
function causesOf(daily: DodData, fn: FnKey, on: Set<string>): Cause[] {
  const mine = daily.allocations[fn].filter((a) => on.has(a.day));
  const days = new Set(mine.map((a) => a.day)).size, sites = days ? mine.length / days : 1;
  const part = (key: Exclude<keyof Allocation, "day">, missing: string) => {
    const s = sumKnown(mine.map((a) => a[key])), n = Math.round(s.n / sites);
    return { amount: s.sum, evidence: !mine.length ? "No comparable days" : s.sum == null ? missing : n < days ? `Estimate, ${n} of ${days} days` : "Estimate, all days" };
  };
  const out: Cause[] = [];
  if (fn === "inwards") out.push({ reason: "Receipts held on issue days", owner: OWNERS.production!.label, ...part("held", "No issue data"), action: "Check PO and invoice issues with vendors" });
  if (fn !== "b2b_retail") out.push({ reason: "Work fell below projection", owner: OWNERS.planning!.label, ...part("volume", "No daily projection"), action: "Review the forecast before scheduling shifts" });
  out.push({ reason: "Extra tasks outside routine work", owner: "Requesting team", ...part("adhoc", "None recorded"), action: "Confirm who requested the work" });
  out.push({ reason: "Extra staffing to investigate", owner: teamOf(fn).label, ...part("review", "No comparable days"), evidence: "Balance", action: "Check delays and targets in the time study", due: "January", status: "Planned" });
  return out;
}

const Num = ({ v, strong }: { v: number | null; strong?: boolean }) => <td className={`whitespace-nowrap text-right tabular ${strong ? "font-semibold" : ""}`}>{v == null ? <span className="text-ink-4">Not known</span> : inrFull(v)}</td>;

function Causes({ rows, title, note, total }: { rows: Cause[]; title: string; note?: ReactNode; total?: number | null }) {
  if (!rows.length) return null;
  return <section className="card mb-3">
    <div className="px-4 py-3"><h2 className="font-semibold">{title}</h2>{note && <p className="mt-1 text-[12.5px] text-ink-3">{note}</p>}</div>
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={title}>
      <table className="table-base min-w-[860px]">
        <thead><tr><th>Reason</th><th>Owner</th><th className="min-w-[8rem] text-right">Cost</th><th>Evidence</th><th>Action</th><th>Due</th><th>Status</th></tr></thead>
        <tbody>
          {rows.map((row) => <tr key={row.reason}>
            <td>{row.reason}</td><td className="whitespace-nowrap">{row.owner}</td><Num v={row.amount} />
            <td className="whitespace-nowrap text-ink-3">{row.evidence}</td><td>{row.action}</td><td className="whitespace-nowrap">{row.due ?? "Unconfirmed"}</td><td className="whitespace-nowrap">{row.status ?? "To review"}</td>
          </tr>)}
          {total !== undefined && <tr className="font-semibold"><td colSpan={2}>Extra staffing cost</td><Num v={total} strong /><td colSpan={4} /></tr>}
        </tbody>
      </table>
    </div>
  </section>;
}

/** Tiles, trend, then who answers for the extra staffing. `trend` is the page's own chart; everything here uses one set of comparable days. */
export function OwnerCosts({ daily, functions, owner, retail, shopify, premium, q, trend }: {
  daily: DodData; functions: FnKey[]; owner?: string; retail?: FunctionView | null;
  shopify?: FunctionView | null; premium?: number | null; q: FnQuery; trend: ReactNode;
}) {
  const inventory = owner === "inventory", external = !!owner && !!OWNERS[owner]!.external;
  const b = bridge(daily.days.map((d) => functions.map((fn) => daily.rows[d]![fn])));
  const on = new Set(daily.days.filter((_, i) => b.on[i]));
  const rows = functions.flatMap((fn) => causesOf(daily, fn, on).map((c) => ({ ...c, reason: functions.length > 1 ? `${FN[fn].label} · ${c.reason}` : c.reason })))
    .filter((c) => !external || c.owner === OWNERS[owner!]!.label);
  const heads = functions.map((fn) => simpleRow(daily.days.filter((d) => on.has(d)).map((d) => daily.rows[d]![fn])));
  const avg = (k: "planHeads" | "neededHeads" | "actualHeads") => heads1(sumAll(heads.map((h) => h[k])));
  const inv = sumKnown(daily.inventory);

  const scenario = retail?.scenario, other: Cause[] = [];
  const known = (v: number | null | undefined, missing: string) => ({ amount: v ?? null, evidence: v == null ? missing : "Estimate" });
  if (retail) other.push(
    { reason: "Store orders outside scheduled days", owner: "Retail ops", ...known(scenario?.deltaManpower, "No comparable plan"), action: "Place orders on rulebook days" },
    { reason: "Cross-zone freight", owner: "Retail ops", ...known(scenario?.deltaFreight, "Freight not booked"), action: "Use the home zone, or the cheaper route for East and West" });
  if (shopify) other.push(
    { reason: "Courier rate changes", owner: "Logistics", ...known(shopify.logisticsGap?.[0]?.rupees, "Bill or baseline missing"), action: "Renegotiate courier rates", status: "Ongoing" },
    { reason: "Non-apparel parcels above apparel", owner: "Logistics / category", ...known(premium, "Needs whole months, both sites"), action: "Verify shoe billing against revised packaging" });

  const est = daily.pay.filter((p) => p.basis === "calculated"), pays = est.length ? `Salary estimate for ${[...new Set(est.map((p) => fmtMonth(p.month)))].join(", ")}` : "Booked payroll";
  const cover = `${b.days} of ${b.of} days`;
  const tiles: { label: string; value: number | null; foot: string }[] = inventory
    ? [{ label: "Team cost", value: inv.sum, foot: `Attendance on ${inv.n} of ${daily.days.length} days. ${pays}.` }]
    : [{ label: external ? "Cost of the teams in scope" : "Team cost", value: b.team, foot: `${avg("actualHeads")} staff present a day. Attendance and workload known for ${cover}` },
      { label: "Cost of the staff the work needed", value: b.work, foot: `${avg("neededHeads")} staff a day at the agreed target` },
      { label: "Extra staffing cost", value: b.extra, foot: "Days above the work needed, added up" }];

  const team = !owner ? teamOf(functions[0]!) : null;
  return <>
    {team && <p className="mb-2 text-[12.5px] text-ink-3">Run by {team.slug ? <Link href={ownerHref(team.slug, q)} className="font-medium text-accent-ink hover:underline">{team.label}</Link> : <span className="font-medium text-ink-2">{team.label}</span>}</p>}
    {owner && functions.length > 0 && <p className="mb-2 flex flex-wrap gap-x-3 gap-y-1 text-[12.5px] text-ink-3">Workstreams
      {functions.map((fn) => <Link key={fn} href={fnHref(fn, q)} className="font-medium text-accent-ink hover:underline">{FN[fn].label}</Link>)}</p>}
    <div className="mb-3 grid gap-3 sm:grid-cols-3">
      {tiles.map((t) => <div key={t.label} className="card min-w-0 p-4">
        <div className="text-[12px] font-medium text-ink-3">{t.label}</div>
        <div title={inrFull(t.value)} className="mt-1.5 text-[24px] font-semibold leading-none tabular">{inr(t.value)}</div>
        <div className="mt-2 text-[11.5px] text-ink-4">{t.foot}</div>
      </div>)}
    </div>
    {inventory ? <p className="mb-3 text-[12.5px] text-ink-3">Inventory has no agreed staffing target yet, so extra staffing can’t be worked out.</p>
      : <Bridge b={b} pays={pays} />}
    {trend}
    {!inventory && <Causes title={external ? "Costs for this owner to review" : "Extra staffing by responsible team"} rows={rows} total={external ? undefined : b.extra}
      note={external ? "This owner’s share of the extra staffing cost. The rest sits with the teams that run the work."
        : <>“Extra staffing to investigate” is the paid extra staffing left after recorded causes are taken out. It isn’t a measured productivity loss.{functions.includes("b2b_retail") && " Retail has no planning cause while its rulebook plan is being checked."}</>} />}
    <Causes title="Other costs to compare" note="Kept apart from extra staffing. These can overlap with staffing and with each other, so don’t add them up. A minus means a lower cost." rows={other} />
  </>;
}

/** How the three figures connect, on the same days. Shown only while it adds up. */
function Bridge({ b, pays }: { b: ReturnType<typeof bridge>; pays: string }) {
  const left = b.unmatchedDays ? <> {b.unmatchedDays} more {b.unmatchedDays === 1 ? "day has" : "days have"} attendance but no workload figure ({inr(b.unmatchedCost)}) and {b.unmatchedDays === 1 ? "is" : "are"} left out.</> : null;
  if (b.team == null || b.extra == null) return <p className="mb-3 text-[12.5px] text-warn">No day in this period has attendance, a payroll rate and actual workload together, so these costs can’t be compared.{left}</p>;
  const ok = Math.abs(b.extra - b.short! + b.shared! - (b.team - b.work!)) < 1, shared = Math.abs(b.shared!) >= 1;
  const Row = ({ label, v, strong }: { label: string; v: number; strong?: boolean }) => <div className={`flex items-baseline justify-between gap-6 border-b border-line/70 py-1.5 last:border-0 ${strong ? "font-semibold" : ""}`}><dt>{label}</dt><dd className="whitespace-nowrap text-right tabular">{inrFull(v)}</dd></div>;
  return <section aria-label="How the three figures connect" className="card mb-3 grid gap-x-8 gap-y-2 px-4 py-3 text-[12.5px] md:grid-cols-[minmax(0,24rem)_1fr]">
    {ok && <dl>
      <Row label="Extra staffing cost" v={b.extra} />
      <Row label="Less: work done with fewer staff than needed" v={-b.short!} />
      {shared && <Row label={b.shared! > 0 ? "Staff lent to the other channel" : "Staff borrowed from the other channel"} v={b.shared!} />}
      <Row label="Team cost minus cost of the staff needed" v={b.net!} strong />
    </dl>}
    <div className="space-y-1 text-ink-3">
      <p>Extra staffing adds up only the days with more staff than the work needed. Short days pull the overall difference down, but that isn’t money saved.</p>
      <p>Compared on {b.days} of {b.of} days.{left} {pays}.</p>
    </div>
  </section>;
}
