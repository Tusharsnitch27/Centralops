import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { ExpandRow } from "@/components/functions/ExpandRow";
import { FunctionsHeader } from "@/components/functions/FunctionsHeader";
import { OverviewTrend, type TrendPoint } from "@/components/functions/OverviewTrend";
import { n0, n1 } from "@/components/aop/processing/bits";
import { entitledUser } from "@/server/auth/grants";
import { NoAccess } from "@/components/ui";
import { FN_LABEL, functionsOverview, type OverviewData } from "@/server/functions/overview";
import { OVERVIEW_FN, SUPPORT_TXN } from "@/server/functions/overviewMath";
import { dayOnDay } from "@/server/functions/dayOnDay";
import { simpleRow, rowTotals } from "@/server/functions/planMath";
import { fnWindow } from "@/server/functions/view";
import type { FnKey } from "@/server/functions/types";
import { fmtDate, fmtMonth } from "@/lib/dates";
import { dayRange, fnHref, parseMode, parseSite, teamOf } from "@/lib/functions";
import { heads1 as hc, inr, inrFull } from "@/lib/format";
import { cn } from "@/lib/cn";

export const metadata = { title: "Cost Control · Overview" };
type SP = { site?: string; mode?: string; cycle?: string; dod?: string; from?: string; to?: string };
const rs = (x: number | null) => (x == null ? "—" : `₹${x.toFixed(2)}`);

/** Cost Control › Overview: three figures, the trend, and one table by function. Everything uses the same site and dates. */
export default async function FunctionsOverviewPage({ searchParams }: { searchParams: Promise<SP> }) {
  if (!(await entitledUser("cost_control"))) return <NoAccess what="Cost Control" />;
  const sp = await searchParams;
  const site = parseSite(sp.site), mode = parseMode(sp.mode), range = mode === "day" ? dayRange(sp.from, sp.to) : undefined;
  const q = { site, mode, cycle: sp.cycle, from: sp.from, to: sp.to };
  const detail = (dod?: string) => fnHref(null, { ...q, dod }).replace("/functions", "/functions/detail");
  if (sp.dod) redirect(detail(sp.dod)); // the day-on-day table moved: old links to it still open it
  const win = fnWindow(mode, range);
  const [view, daily] = await Promise.all([functionsOverview(site, mode, range), dayOnDay(site, win.from, win.to)]);
  const rows = [...(Object.keys(OVERVIEW_FN) as FnKey[]).map((fn) => ({ fn, ...simpleRow(daily.days.map((x) => daily.rows[x]![fn])) })),
    { fn: "support" as const, ...simpleRow(daily.days.map((x) => daily.rows[x]!.support)) }];
  const total = rowTotals(rows), of = daily.days.length;
  const label = (k: string) => (mode === "day" ? fmtDate(k) : fmtMonth(`${k}-01`));
  const trend: TrendPoint[] = view.periods.map((p) => { const t = p.cells.total, mtd = mode === "month" && p.key === view.mtd;
    return { label: label(p.key) + (mtd ? " to date" : ""), txn: t.txn, heads: t.heads, partial: t.days < t.of || mtd, perTxn: t.perTxn }; });
  const short = rows.filter((r) => r.days < of).map((r) => `${FN_LABEL(r.fn)} ${r.days}`);
  const cover = short.length ? `Of ${of} days, attendance and workload cover: ${short.join(", ")}` : `All ${of} days`;
  const est = [...new Set(view.months.filter((m) => m.basis === "calculated").map((m) => fmtMonth(m.month)))];
  return (
    <div className="animate-fade-in">
      <FunctionsHeader active="overview" q={q} title="Overview"
        subtitle={mode === "day" ? `${fmtDate(view.from)} to ${fmtDate(view.to)}` : `Financial year to ${fmtDate(view.to)}`} />

      <div className="mb-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Tile label="Manpower cost" value={inr(total.cost)} full={inrFull(total.cost)} foot={`${cover}. ${est.length ? `Salary estimate for ${est.join(", ")}` : "Booked payroll"}.`} warn={short.length > 0} />
        <Tile label="Extra staffing cost" value={inr(total.idleCost)} full={inrFull(total.idleCost)} foot={`${hc(total.excessHeads)} staff a day above the work needed`} />
        <Tile label="Manpower cost per item handled" value={rs(total.perUnit)} foot={`${n0(total.actual)} items handled, same days`} />
      </div>

      <section aria-label="Trend" className="card mb-3 px-4 py-3"><OverviewTrend data={trend} /></section>

      <FunctionTable rows={rows} view={view} of={of} q={q} />
      <p className="mt-3"><Link href={detail()} className="inline-flex items-center gap-1.5 text-[13px] font-medium text-accent-ink hover:underline">Where to save, and every function by {mode === "day" ? "day" : "month"}<ArrowRight size={14} aria-hidden /></Link></p>
    </div>
  );
}

function Tile({ label, value, full, foot, warn }: { label: string; value: string; full?: string; foot: string; warn?: boolean }) {
  return (
    <div className="card min-w-0 p-4">
      <div className="text-[12px] font-medium text-ink-3">{label}</div>
      <div title={full} className="mt-1.5 text-[24px] font-semibold leading-none tracking-[-0.02em] tabular text-ink">{value}</div>
      <div className={cn("mt-2 text-[11.5px]", warn ? "text-warn" : "text-ink-4")}>{foot}</div>
    </div>
  );
}

type Row = ReturnType<typeof simpleRow> & { fn: FnKey | "support" };
/** The one table: staff planned, needed and present a day, and what they cost. Each row opens its volume, coverage and SLA. */
function FunctionTable({ rows, view, of, q }: { rows: Row[]; view: OverviewData; of: number; q: Parameters<typeof fnHref>[1] }) {
  const sorted = [...rows].sort((a, b) => (b.idleCost ?? -1) - (a.idleCost ?? -1)), total = rowTotals(rows);
  const cells = (r: Pick<Row, "planHeads" | "neededHeads" | "actualHeads" | "cost" | "idleCost" | "perUnit">) => <>
    <td className="text-right tabular text-ink-3">{hc(r.planHeads)}</td><td className="text-right tabular">{hc(r.neededHeads)}</td><td className="text-right tabular">{hc(r.actualHeads)}</td>
    <td className="whitespace-nowrap text-right tabular">{inr(r.cost)}</td><td className={cn("whitespace-nowrap text-right tabular", (r.idleCost ?? 0) > 0 && "font-medium text-bad")}>{inr(r.idleCost)}</td>
    <td className="whitespace-nowrap text-right tabular">{rs(r.perUnit)}</td></>;
  return (
    <section className="card">
      <div className="px-4 py-3"><h2 className="font-semibold">By function</h2><p className="mt-0.5 text-[12.5px] text-ink-3">Staff are daily averages. Extra staffing counts only the days and sites with more staff than the work needed.</p></div>
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="By function">
        <table className="table-base min-w-[880px]">
          <thead><tr><th>Function</th><th className="text-right">Staff planned</th><th className="text-right">Staff needed for actual work</th><th className="text-right">Staff present</th>
            <th className="text-right">Manpower cost</th><th className="text-right">Extra staffing cost</th><th className="text-right">Cost per item</th></tr></thead>
          <tbody>
            {sorted.map((r) => <ExpandRow key={r.fn} name={FN_LABEL(r.fn)} cols={7} cells={cells(r)} label={<>
              {r.fn === "support" ? <span>Support</span> : <Link href={fnHref(r.fn, q)} className="font-medium text-ink hover:text-accent-ink hover:underline">{FN_LABEL(r.fn)}</Link>}
              {r.days < of && <span className="text-[11px] text-warn">{r.days} of {of} days</span>}</>}>
              <Detail r={r} view={view} />
            </ExpandRow>)}
            <tr className="font-semibold"><td className="pl-11">Total</td>{cells(total)}</tr>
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
    ["extra staff a day", hc(r.excessHeads)],
    ...(fn ? [["on time against SLA", a.sla == null ? (fn === "b2b_marketplace" ? "No SLA" : "No data") : `${a.sla.toFixed(1)} %`] as [string, string]] : []),
    ["days covered", `${r.days} of ${a.of}`],
  ];
  return <div className="space-y-2 text-[12.5px]">
    <dl className="flex flex-wrap gap-x-8 gap-y-2">{items.map(([k, v]) => <div key={k}><dt className="text-[11.5px] text-ink-3">{k[0]!.toUpperCase() + k.slice(1)}</dt><dd className="font-medium tabular">{v}</dd></div>)}</dl>
    <p className="text-ink-3">{fn ? `Run by ${teamOf(fn).label}.` : "Inventory, operations, logistics and admin. There is no staffing target, so no extra staffing is worked out."}
      {pool && ` Shares ${pool.dept} (${hc(pool.heads)} staff a day) with ${pool.parts.filter((x) => x.fn !== fn).map((x) => FN_LABEL(x.fn)).join(", ")}, split by each month’s work.`}</p>
  </div>;
}
