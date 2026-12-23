import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { ExpandRow } from "@/components/functions/ExpandRow";
import { FunctionsHeader } from "@/components/functions/FunctionsHeader";
import { OverviewTrend, type TrendPoint } from "@/components/functions/OverviewTrend";
import { coverText, overTone, payBasis, PayrollReconciliation, StaffingNotes, StaffingTiles, WorkReconciliation } from "@/components/functions/Staffing";
import { n0, n1 } from "@/components/aop/processing/bits";
import { costScopeOf } from "@/server/auth/grants";
import { requireUser } from "@/server/auth";
import { NoAccess } from "@/components/ui";
import { FN_LABEL, functionsOverview, type OverviewData } from "@/server/functions/overview";
import { OVERVIEW_FN, sumAll, sumKnown, SUPPORT_TXN } from "@/server/functions/overviewMath";
import { dayOnDay } from "@/server/functions/dayOnDay";
import { simpleRow, rowTotals } from "@/server/functions/planMath";
import { fnWindow } from "@/server/functions/view";
import type { FnKey, Freight } from "@/server/functions/types";
import { freightCost } from "@/server/functions/freight";
import { fmtDate, fmtMonth, fmtMonths } from "@/lib/dates";
import { dayRange, fnHref, parseMode, parseSite, teamOf } from "@/lib/functions";
import { heads1 as hc, inr } from "@/lib/format";
import { cn } from "@/lib/cn";

export const metadata = { title: "Cost Control · Overview" };
type SP = { site?: string; mode?: string; cycle?: string; dod?: string; from?: string; to?: string };
const rs = (x: number | null) => (x == null ? "—" : `₹${x.toFixed(2)}`);

/** Cost Control › Overview: team cost against the staff cost of the projected volume, the trend, and one table by function. Everything uses the same site and dates. */
export default async function FunctionsOverviewPage({ searchParams }: { searchParams: Promise<SP> }) {
  const scope = await costScopeOf((await requireUser()).id);
  if (!scope.fns.length) return <NoAccess what="Cost Control" />;
  const sp = await searchParams;
  const site = parseSite(sp.site), mode = parseMode(sp.mode), range = mode === "day" ? dayRange(sp.from, sp.to) : undefined;
  const q = { site, mode, cycle: sp.cycle, from: sp.from, to: sp.to };
  if (!scope.full) redirect(fnHref(scope.fns[0]!, q)); // a function owner has no overview: their own page
  const detail = (dod?: string) => fnHref(null, { ...q, dod }).replace("/functions", "/functions/detail");
  if (sp.dod) redirect(detail(sp.dod)); // the day-on-day table moved: old links to it still open it
  const win = fnWindow(mode, range);
  const [view, daily, freights] = await Promise.all([functionsOverview(site, mode, range), dayOnDay(site, win.from, win.to),
    Promise.all((Object.keys(OVERVIEW_FN) as FnKey[]).map(async (fn) => [fn, await freightCost(fn, site, win.months)] as const))]);
  const rows = [...(Object.keys(OVERVIEW_FN) as FnKey[]).map((fn) => ({ fn, ...simpleRow(daily.days.map((x) => daily.rows[x]![fn])) })),
    { fn: "support" as const, ...simpleRow(daily.days.map((x) => daily.rows[x]!.support)) }];
  const of = daily.days.length, planned = rows.filter((r) => r.basis === "plan"), total = rowTotals(planned);
  const label = (k: string) => (mode === "day" ? fmtDate(k) : fmtMonth(`${k}-01`));
  const trend: TrendPoint[] = view.periods.map((p) => { const t = p.cells.total, mtd = mode === "month" && p.key === view.mtd;
    // people planned and present over the same days of the period
    const on = daily.days.filter((d) => d.startsWith(p.key)).map((d) => daily.rows[d]!.total).filter((c) => c.heads != null && c.planHeads != null), avg = (k: "heads" | "planHeads") => { const x = sumAll(on.map((c) => c[k])); return x == null ? null : x / on.length; };
    return { label: label(p.key) + (mtd ? " to date" : ""), txn: t.txn, heads: avg("heads") ?? t.heads, plan: avg("planHeads"), partial: t.days < t.of || mtd, perTxn: t.perTxn }; });
  const cover = coverText(rows.filter((r) => r.fn !== "support").map((r) => ({ label: FN_LABEL(r.fn), days: r.days, planned: r.basis === "plan" })), of), partial = rows.some((r) => r.fn !== "support" && (r.basis !== "plan" || r.days < of));
  const support = sumKnown(daily.days.map((d) => daily.rows[d]!.support.cost)).sum, fnRows = rows.filter((r) => r.fn !== "support");
  return (
    <div className="animate-fade-in">
      <FunctionsHeader active="overview" q={q} title="Overview"
        subtitle={mode === "day" ? `${fmtDate(view.from)} to ${fmtDate(view.to)}` : `Financial year to ${fmtDate(view.to)}`} />

      <StaffingTiles t={total} cover={cover} partial={partial} />
      <section aria-label="Trend" className="card mb-3 px-4 py-3"><OverviewTrend data={trend} /></section>

      <FunctionTable rows={rows} view={view} of={of} q={q} freight={Object.fromEntries(freights)} />
      <div className="mt-3" />
      <WorkReconciliation t={total} note={`${payBasis(daily)}. The seven functions on the days each can be compared.`} />
      <PayrollReconciliation daily={daily} rows={[["Function teams, days compared", rowTotals(fnRows).team], ["Function teams, days without volume or a projection", rowTotals(fnRows).unmatchedCost], ["Support: inventory, operations, logistics and admin", support]]} />
      <StaffingNotes daily={daily} />
      <p className="mt-3"><Link href={detail()} className="inline-flex items-center gap-1.5 text-[13px] font-medium text-accent-ink hover:underline">Where to save, and every function by {mode === "day" ? "day" : "month"}<ArrowRight size={14} aria-hidden /></Link></p>
    </div>
  );
}

type Row = ReturnType<typeof simpleRow> & { fn: FnKey | "support" };
/** The one table: people present and planned a day, and what they cost. Each row opens the work done, roster, coverage and SLA. */
function FunctionTable({ rows, view, of, q, freight }: { freight: Partial<Record<string, Freight | null>>; rows: Row[]; view: OverviewData; of: number; q: Parameters<typeof fnHref>[1] }) {
  const sorted = [...rows].sort((a, b) => (b.over ?? -Infinity) - (a.over ?? -Infinity)), total = rowTotals(rows.filter((r) => r.basis === "plan"));
  const cells = (r: Pick<Row, "planHeads" | "actualHeads" | "team" | "plan" | "over" | "perUnit">, fn?: string) => { const f = fn ? freight[fn] : null, m = f?.period; return <>
    <td className="text-right tabular">{hc(r.actualHeads)}</td><td className="text-right tabular text-ink-3">{hc(r.planHeads)}</td>
    <td className="whitespace-nowrap text-right tabular">{inr(r.team)}</td><td className="whitespace-nowrap text-right tabular text-ink-3">{inr(r.plan)}</td>
    <td className={cn("whitespace-nowrap text-right font-medium tabular", overTone(r.over))}>{r.over == null ? "—" : inr(r.over, { sign: true })}</td>
    <td className="whitespace-nowrap text-right tabular">{rs(r.perUnit)}</td>
    <td className="whitespace-nowrap text-right tabular">{m?.total == null ? <span className="text-ink-4">—</span> : <>{rs(m.total)}<span className="block text-[11px] text-ink-3">per {f!.unit}, {fmtMonths(m.months)}</span></>}</td></>; };
  return (
    <section className="card">
      <div className="px-4 py-3"><h2 className="font-semibold">By function</h2><p className="mt-0.5 text-[12.5px] text-ink-3">Present and planned are people on shift a day. Planned is what the projected volume needed. Logistics is forward and returns for the billed months in your dates, or the last bill if none is billed yet.</p></div>
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="By function">
        <table className="table-base min-w-[860px]">
          <thead><tr><th>Function</th><th className="text-right">Present</th><th className="text-right">Planned</th>
            <th className="text-right">Team cost</th><th className="text-right">Planned cost</th><th className="text-right">Above / below</th><th className="text-right">Team / item</th><th className="text-right">Logistics</th></tr></thead>
          <tbody>
            {sorted.map((r) => <ExpandRow key={r.fn} name={FN_LABEL(r.fn)} cols={8} cells={cells(r, r.fn)} label={<>
              {r.fn === "support" ? <span>Support</span> : <Link href={fnHref(r.fn, q)} className="font-medium text-ink hover:text-accent-ink hover:underline">{FN_LABEL(r.fn)}</Link>}
              {r.days < of && <span className="text-[11px] text-warn">{r.days} of {of} days</span>}</>}>
              <Detail r={r} view={view} />
            </ExpandRow>)}
            <tr className="font-semibold"><td className="pl-11">Total with a plan</td>{cells(total)}</tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** What stands behind a row, on the days it covers. */
function Detail({ r, view }: { r: Row; view: OverviewData }) {
  const a = view.window[r.fn], fn = r.fn === "support" ? null : r.fn, pool = view.pools.find((p) => fn && p.parts.some((x) => x.fn === fn));
  const items: [string, string][] = [
    [fn ? OVERVIEW_FN[fn].txn.unit : SUPPORT_TXN.unit, n0(r.actual)],
    ...(fn ? [[OVERVIEW_FN[fn].units.unit, n0(a.units)] as [string, string]] : []),
    ["items per person a day", n1(r.actual != null && r.actualHeads ? r.actual / (r.actualHeads * r.days) : null)],
    ...(fn ? [["people the work done needed a day", hc(r.neededHeads)], ["cost of the work done", inr(r.work)], ["volume below (+) or above (−) projection", r.lower == null ? "—" : inr(r.lower, { sign: true })],
      ["roster for the plan", hc(r.roster)]] as [string, string][] : []),
    ...(fn ? [["on time against SLA", a.sla == null ? (fn === "b2b_marketplace" ? "No SLA" : "No data") : `${a.sla.toFixed(1)} %`] as [string, string]] : []),
    ["days compared", `${r.days} of ${a.of}`],
  ];
  return <div className="space-y-2 text-[12.5px]">
    <dl className="flex flex-wrap gap-x-8 gap-y-2">{items.map(([k, v]) => <div key={k}><dt className="text-[11.5px] text-ink-3">{k[0]!.toUpperCase() + k.slice(1)}</dt><dd className="font-medium tabular">{v}</dd></div>)}</dl>
    <p className="text-ink-3">{fn ? `Run by ${teamOf(fn).label}.` : "Inventory, operations, logistics and admin. Housekeeping, security and drivers are left out. There is no projection to plan support from."}
      {pool && ` Shares ${pool.dept} (${hc(pool.heads)} staff a day) with ${pool.parts.filter((x) => x.fn !== fn).map((x) => FN_LABEL(x.fn)).join(", ")}, split by each month’s work.`}</p>
  </div>;
}
