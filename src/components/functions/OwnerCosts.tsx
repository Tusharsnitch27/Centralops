import Link from "next/link";
import type { ReactNode } from "react";
import { fnHref, OWNERS, ownerHref, teamOf, type FnQuery } from "@/lib/functions";
import { inr, inrFull } from "@/lib/format";
import { sumKnown } from "@/server/functions/overviewMath";
import { overPlanCauses, staffing } from "@/server/functions/planMath";
import type { DodData } from "@/server/functions/dayOnDay";
import { payBasis, StaffingNotes, StaffingTiles, WorkReconciliation } from "./Staffing";
import { FN, type FnKey, type FunctionView } from "@/server/functions/types";

type Cause = { reason: string; owner: string; amount: number | null; evidence: string; action: string; due?: string; status?: string };

/** A function's team cost minus the cost of the work done, by who answers for it. Above plan: recorded causes first, then the team's balance; then demand against
 *  projection, which is planning's. The rows add up to the difference exactly. */
function causesOf(daily: DodData, fn: FnKey, on: Set<string>, planned: boolean): Cause[] {
  const cell = (d: string) => (planned ? daily.rows[d]![fn] : { ...daily.rows[d]![fn], planCost: null }); // one basis for every function in view, so the rows add up
  const t = staffing(daily.days.map((d) => (on.has(d) ? [cell(d)] : []))), mine = daily.allocations[fn].filter((a) => on.has(a.day));
  if (t.team == null || t.work == null) return [];
  const team = teamOf(fn).label, cover = `${t.days} days compared`;
  if (t.over == null) return [{ reason: "Team cost above or below the work done", owner: team, amount: t.net, evidence: "No projection", action: "Load the projection to separate staffing from demand" }];
  const c = overPlanCauses(t.over, sumKnown(mine.map((a) => a.held)).sum, sumKnown(mine.map((a) => a.adhoc)).sum);
  const out: Cause[] = [];
  if (fn === "inwards") out.push({ reason: "Receipts held on issue days", owner: OWNERS.production!.label, amount: c.held, evidence: c.held == null ? "No issue data" : t.over <= 0 ? "Staffed within plan" : "Estimate", action: "Check PO and invoice issues with vendors" });
  out.push({ reason: "Extra tasks outside routine work", owner: "Requesting team", amount: c.adhoc, evidence: c.adhoc == null ? "None recorded" : t.over <= 0 ? "Staffed within plan" : "Estimate", action: "Confirm who requested the work" });
  out.push(c.rest >= 0
    ? { reason: "Staff above plan", owner: team, amount: c.rest, evidence: cover, action: "Roster to the people planned for each day" }
    : { reason: "Staff below plan", owner: team, amount: c.rest, evidence: cover, action: "Check delays and overtime before treating it as a saving" });
  out.push(t.lower! >= 0
    ? { reason: "Volume below projection", owner: OWNERS.planning!.label, amount: t.lower, evidence: cover, action: "Review the forecast before scheduling shifts" }
    : { reason: "Volume above projection", owner: OWNERS.planning!.label, amount: t.lower, evidence: cover, action: "Raise the projection so shifts are planned for it" });
  return out;
}

const Num = ({ v, strong }: { v: number | null; strong?: boolean }) => <td className={`whitespace-nowrap text-right tabular ${strong ? "font-semibold" : ""}`}>{v == null ? <span className="text-ink-4">Not known</span> : inrFull(v)}</td>;

function Causes({ rows, title, note, total, id }: { id?: string; rows: Cause[]; title: string; note?: ReactNode; total?: number | null }) {
  if (!rows.length) return null;
  return <section id={id} className="card mb-3 scroll-mt-28">
    <div className="px-4 py-3"><h2 className="font-semibold">{title}</h2>{note && <p className="mt-1 text-[12.5px] text-ink-3">{note}</p>}</div>
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={title}>
      <table className="table-base min-w-[860px]">
        <thead><tr><th>Reason</th><th>Owner</th><th className="min-w-[8rem] text-right">Cost</th><th>Evidence</th><th>Action</th><th>Due</th><th>Status</th></tr></thead>
        <tbody>
          {rows.map((row) => <tr key={row.reason}>
            <td>{row.reason}</td><td className="whitespace-nowrap">{row.owner}</td><Num v={row.amount} />
            <td className="whitespace-nowrap text-ink-3">{row.evidence}</td><td>{row.action}</td><td className="whitespace-nowrap">{row.due ?? "Unconfirmed"}</td><td className="whitespace-nowrap">{row.status ?? "To review"}</td>
          </tr>)}
          {total !== undefined && <tr className="font-semibold"><td colSpan={2}>Team cost minus cost of the work done</td><Num v={total} strong /><td colSpan={4} /></tr>}
        </tbody>
      </table>
    </div>
  </section>;
}

/** Tiles, trend, then who answers for the difference. `trend` is the page's own chart, or a function that places the work-done table inside it; everything here uses one set of comparable days. */
export function OwnerCosts({ daily, functions, owner, retail, shopify, premium, q, trend, linked = true }: {
  /** false for a function owner, who can't open the team pages */ linked?: boolean;
  daily: DodData; functions: FnKey[]; owner?: string; retail?: FunctionView | null;
  shopify?: FunctionView | null; premium?: number | null; q: FnQuery; trend: ReactNode | ((work: ReactNode) => ReactNode);
}) {
  const inventory = owner === "inventory", external = !!owner && !!OWNERS[owner]!.external;
  const b = staffing(daily.days.map((d) => functions.map((fn) => daily.rows[d]![fn])));
  const on = new Set(daily.days.filter((_, i) => b.on[i]));
  const rows = functions.flatMap((fn) => causesOf(daily, fn, on, b.basis === "plan").map((c) => ({ ...c, reason: functions.length > 1 ? `${FN[fn].label} · ${c.reason}` : c.reason })))
    .filter((c) => !external || c.owner === OWNERS[owner!]!.label);
  const inv = sumKnown(daily.inventory);

  const zone = retail?.crossZone, other: Cause[] = [];
  const known = (v: number | null | undefined, missing: string) => ({ amount: v ?? null, evidence: v == null ? missing : "Estimate" });
  if (retail) other.push(
    { reason: "Cross-zone freight", owner: "Retail ops", ...known(zone?.rupees, "Freight not booked"), ...(zone?.missing && { evidence: `${zone.rupees == null ? "No" : "Estimate. No"} carrier bill for ${zone.missing}` }), action: "Use the home zone, or the cheaper route for East and West" });
  if (shopify) other.push(
    { reason: "Courier rate changes", owner: "Logistics", ...known(shopify.logisticsGap?.[0]?.rupees, "Bill or baseline missing"), action: "Renegotiate courier rates", status: "Ongoing" },
    { reason: "Non-apparel parcels above apparel", owner: "Logistics / category", ...known(premium, "Needs whole months, both sites"), action: "Verify shoe billing against revised packaging" });

  const pays = payBasis(daily), cover = `Compared on ${b.days} of ${b.of} days.`;
  const team = !owner ? teamOf(functions[0]!) : null;
  const work = !inventory && <WorkReconciliation t={b} split={b} note={`${pays}.${b.unmatchedDays ? ` ${b.unmatchedDays} more ${b.unmatchedDays === 1 ? "day has" : "days have"} attendance but no volume or projection (${inr(b.unmatchedCost)}) and ${b.unmatchedDays === 1 ? "is" : "are"} left out.` : ""}`} />;
  return <>
    {team && <p className="mb-2 text-[12.5px] text-ink-3">Run by {linked && team.slug ? <Link href={ownerHref(team.slug, q)} className="font-medium text-accent-ink hover:underline">{team.label}</Link> : <span className="font-medium text-ink-2">{team.label}</span>}</p>}
    {owner && functions.length > 0 && <p className="mb-2 flex flex-wrap gap-x-3 gap-y-1 text-[12.5px] text-ink-3">Workstreams
      {functions.map((fn) => <Link key={fn} href={fnHref(fn, q)} className="font-medium text-accent-ink hover:underline">{FN[fn].label}</Link>)}</p>}
    {inventory ? <>
      <div className="card mb-3 max-w-sm p-4"><div className="text-[12px] font-medium text-ink-3">Team cost</div><div title={inrFull(inv.sum)} className="mt-1.5 text-[24px] font-semibold leading-none tabular">{inr(inv.sum)}</div>
        <div className="mt-2 text-[11.5px] text-ink-3">Attendance on {inv.n} of {daily.days.length} days. {pays}.</div></div>
      <p className="mb-3 text-[12.5px] text-ink-3">Inventory has no projection or agreed target yet, so it can’t be compared with a plan.</p></>
      : <StaffingTiles t={b} teamLabel={external ? "Cost of the teams in scope" : "Team cost"} cover={cover} partial={b.days < b.of} />}
    {typeof trend === "function" ? trend(work) : <>{trend}{work}</>}
    {!inventory && <Causes id="causes" title={external ? "Costs for this owner to review" : "Who answers for the difference"} rows={rows} total={external ? undefined : b.net}
      note={external ? "This owner’s share of the difference between team cost and the work done. The rest sits with the teams that run the work."
        : "Staffing against plan sits with the team. Volume against projection sits with planning. A minus lowers the difference and isn’t a saving on its own."} />}
    {!inventory && <StaffingNotes daily={daily} />}
    <Causes title="Other costs to compare" note="Kept apart from staffing. These can overlap with staffing and with each other, so don’t add them up. A minus means a lower cost." rows={other} />
  </>;
}
