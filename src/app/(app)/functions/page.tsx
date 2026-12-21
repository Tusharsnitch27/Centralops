import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { FunctionsHeader } from "@/components/functions/FunctionsHeader";
import { UnitCostStrip } from "@/components/functions/UnitCostStrip";
import { OverviewTrend, type TrendPoint } from "@/components/functions/OverviewTrend";
import { n0, n1, Section } from "@/components/aop/processing/bits";
import { entitledUser } from "@/server/auth/grants";
import { NoAccess } from "@/components/ui";
import { FN_LABEL, functionsOverview, ROWS, type Agg, type Basis, type Key, type OverviewData } from "@/server/functions/overview";
import { OVERVIEW_FN, SUPPORT_TXN, sumAll } from "@/server/functions/overviewMath";
import { savingsLevers } from "@/server/functions/levers";
import { dayOnDay, type DodData } from "@/server/functions/dayOnDay";
import { simpleRow, rowTotals } from "@/server/functions/planMath";
import { fnWindow } from "@/server/functions/view";
import { DayOnDay, parseDod } from "@/components/functions/DayOnDay";
import type { FnKey } from "@/server/functions/types";
import { fmtDate, fmtMonth } from "@/lib/dates";
import { dayRange, fnHref, parseMode, parseSite } from "@/lib/functions";
import { heads1 as hc, inr } from "@/lib/format";
import { cn } from "@/lib/cn";

export const metadata = { title: "Cost Control · Overview" };
type SP = { site?: string; mode?: string; cycle?: string; dod?: string; from?: string; to?: string };

/** Plan heads vs present per department for the latest day with attendance (today has none yet in the morning), from the day-on-day cells:
 *  functions sharing a department sum (as planFor), Both = both sites (dayOnDay's). */
function planLine(d: DodData) {
  const day = [...d.days].reverse().find((x) => d.rows[x]!.total.heads != null);
  if (!day) return null;
  const fns = Object.keys(OVERVIEW_FN) as FnKey[], depts = [...new Set(fns.map((f) => OVERVIEW_FN[f].dept))];
  const sum = (dept: string, k: "heads" | "planHeads") => sumAll(fns.filter((f) => OVERVIEW_FN[f].dept === dept).map((f) => d.rows[day]![f][k]));
  return { day, depts: depts.map((dept) => ({ dept, present: sum(dept, "heads"), plan: sum(dept, "planHeads") })) };
}


const rs = (x: number | null) => (x == null ? "—" : `₹${x.toFixed(2)}`);
/** Booked payroll is shown plain; the salary calculation (head-days × salary master ÷ 23) carries a mark, explained under the table. */
const Mark = ({ b }: { b: Basis | null }) => (b === "calculated" || b === "mixed" ? <span className="ml-0.5 text-warn" title={b === "calculated" ? "salary calculation (no booked payroll)" : "part booked payroll, part salary calculation"}>*</span> : null);

/** Functions › Overview: heads present, items handled and manpower cost — per function, with drill-downs. */
export default async function FunctionsOverviewPage({ searchParams }: { searchParams: Promise<SP> }) {
  if (!(await entitledUser("cost_control"))) return <NoAccess what="Cost Control" />;
  const sp = await searchParams;
  const site = parseSite(sp.site), mode = parseMode(sp.mode), range = mode === "day" ? dayRange(sp.from, sp.to) : undefined;
  const q = { site, mode, cycle: sp.cycle, from: sp.from, to: sp.to };
  const dod = parseDod(sp.dod), dq = { ...q, dod: sp.dod };
  const win = fnWindow(mode, range);
  const [view, daily] = await Promise.all([functionsOverview(site, mode, range), dayOnDay(site, win.from, win.to)]);
  const dodData = range ? daily : null;
  const simple = (Object.keys(OVERVIEW_FN) as FnKey[]).map((fn) => ({ fn, ...simpleRow(daily.days.map((x) => daily.rows[x]![fn])) }));
  const levers = await savingsLevers(site, mode, range, simple);
  const rows = [...simple, { fn: "support" as const, ...simpleRow(daily.days.map(x => daily.rows[x]!.support)) }];
  const total = rowTotals(rows);
  const plan = dodData ? planLine(dodData) : null;
  const label = (k: string) => (mode === "day" ? fmtDate(k) : fmtMonth(`${k}-01`));
  const partial = (a: Agg) => a.days < a.of;
  const trend: TrendPoint[] = view.periods.map((p) => ({ label: label(p.key) + (mode === "month" && p.key === view.mtd ? " MTD" : ""), txn: p.cells.total.txn, heads: p.cells.total.heads,
    partial: partial(p.cells.total) || (mode === "month" && p.key === view.mtd), perTxn: p.cells.total.perTxn }));
  const span = mode === "day" ? `${fmtDate(view.from)} – ${fmtDate(view.to)}` : "financial year to date";
  const minDays = Math.min(...rows.map(row => row.days));
  const maxDays = Math.max(...rows.map(row => row.days));
  const estimates = view.months.some(m => m.basis === "calculated");
  return (
    <div className="animate-fade-in">
      <FunctionsHeader active="overview" q={dq} title="Cost Control"
        subtitle={mode === "day" ? `${fmtDate(view.from)} to ${fmtDate(view.to)}` : `Financial year to ${fmtDate(view.to)}`} />

      {/* 1 · three numbers: what it cost, what was idle, what a unit costs */}
      <div className="mb-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Tile label="Manpower cost" value={inr(total.cost)} foot={`${span} · ${estimates ? "includes estimates" : "covered days"}`} tone={minDays < daily.days.length ? "warn" : undefined}
          hint="WH payroll sheet where booked, else salary calculation. Days with attendance and the items feed." />
        <Tile label="Extra staffing cost" value={inr(total.idleCost)} foot={`${hc(total.excessHeads)} extra heads per day after sharing staff`} tone={(total.idleCost ?? 0) > 0 ? "bad" : undefined}
          hint="Heads present beyond what the day's actual volume needed, × ₹ per head-day. The seven functions." />
        <Tile label="Cost per item handled" value={rs(total.perUnit)} foot={`${n0(total.actual)} items handled`}
          hint="Manpower cost ÷ items handled (put away, dispatched, moved in audits), same covered days." />
      </div>

      {minDays < daily.days.length && <p className="mb-3 text-warn">
        Partial data · {minDays === maxDays ? minDays : `${minDays}–${maxDays}`} of {daily.days.length} days per team. Totals add the available days for each team.
      </p>}

      {/* 2 · the one table: cost per function and where it was idle */}
      <div className="mb-3"><SimpleTable rows={rows} q={q} /></div>
      <UnitCostStrip month={range ? `${range.to.slice(0, 7)}-01` : undefined} />

      {/* 3 · where to act */}
      {levers.length > 0 && (
        <div className="mb-3">
          <Section open title="Where to save" sub={`${span} · estimates can overlap. Monthly billing comparisons require whole months.`}>
            <table className="w-full text-[12.5px]">
              <thead><tr className="border-b border-line text-left text-ink-3"><th className="px-4 py-2 font-medium">Lever</th><th className="px-4 py-2 text-right font-medium">₹ in period</th><th className="px-4 py-2 font-medium">Function</th></tr></thead>
              <tbody>{levers.map((l) => (
                <tr key={l.fn + l.label} className="border-b border-line last:border-0">
                  <td className="px-4 py-2">{l.label}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{l.rupees == null ? "—" : inr(l.rupees)}</td>
                  <td className="px-4 py-2"><Link href={fnHref(l.fn, q)} className="hover:text-accent-ink">{FN_LABEL(l.fn)}</Link>{l.note && <span className="text-ink-3"> · {l.note}</span>}</td>
                </tr>))}</tbody>
            </table>
          </Section>
        </div>
      )}

      {/* 4 · detail, collapsed */}
      <div className="space-y-3">
        {dodData ? (
          <Section title="Day on day" sub="Per function, each day. Amber: up to 15 % over needed. Red: more.">
            <DayOnDay d={dodData} q={dq} mode={dod} plan={plan} />
          </Section>
        ) : <MonthTable d={view} />}
        <Section title="Trend" sub="Unit costs use site days with all activities reported">
          <div className="px-4 py-3"><OverviewTrend data={trend} /></div>
        </Section>
        <div id="by-function"><FunctionTable d={view} q={q} /></div>
        <Section title="How these are counted">
          {view.gaps.map(note => <p className="px-4 pt-2 text-xs" key={note}>{note}</p>)}
          <Definitions />
        </Section>
      </div>
    </div>
  );
}

function Tile({ label, value, foot, hint, tone }: { label: string; value: string; foot: string; hint: string; tone?: "warn" | "bad" }) {
  return (
    <div className="card flex min-w-0 flex-col gap-2.5 p-4" title={hint}>
      <div className="truncate text-[12px] font-medium text-ink-3">{label}</div>
      <div className={cn("text-[24px] font-semibold leading-none tracking-[-0.02em] tabular", tone === "bad" ? "text-bad" : "text-ink")}>{value}</div>
      <div className={cn("truncate text-[11.5px]", tone === "warn" ? "font-medium text-warn" : "text-ink-4")}>{foot}</div>
    </div>
  );
}

const Cov = ({ a }: { a: Agg }) => <span className={cn("tabular", a.days < a.of ? "text-warn" : "text-ink-3")}>{a.days < a.of ? `${a.days} / ${a.of} days` : "full"}</span>;

type Simple = ReturnType<typeof simpleRow> & { fn: FnKey | "support" };
/** The one table: per function, what it cost, heads it needed for the volume that came against heads present, and the idle cost — biggest idle first. */
function SimpleTable({ rows, q }: { rows: Simple[]; q: Parameters<typeof fnHref>[1] }) {
  const sorted = [...rows].sort((a, b) => (b.idleCost ?? -1) - (a.idleCost ?? -1));
  const total = rowTotals(rows);
  const { cost, idleCost: idle } = total;
  const share = (r: Simple) => (r.idleCost != null && r.cost ? r.idleCost / r.cost : null);
  return (
    <Section open title="By function" sub="Daily averages and costs over covered days · totals include available figures">
      <div className="overflow-x-auto">
        <table className="table-base min-w-[860px]">
          <thead><tr><th>Function</th>
            <th className="text-right" title="Heads the projection asked for: projected volume ÷ units per head + minimum crew">Plan heads</th>
            <th className="text-right" title="Heads the volume that came needed: actual volume ÷ units per head + minimum crew">Needed heads</th>
            <th className="text-right">Actual heads</th>
            <th className="text-right">Extra heads</th>
            <th className="text-right">Manpower cost</th>
            <th className="text-right" title="Actual heads beyond needed × ₹ per head-day">Extra staffing cost</th>
            <th className="text-right">Extra share</th>
            <th className="text-right">₹ per unit</th></tr></thead>
          <tbody>
            {sorted.map((r) => {
              const sh = share(r);
              return (
                <tr key={r.fn}>
                  <td>{r.fn === "support" ? FN_LABEL(r.fn) : <Link href={fnHref(r.fn, q)} className="group inline-flex items-center gap-1 font-medium text-ink hover:text-accent-ink">{FN_LABEL(r.fn)}<ChevronRight size={13} className="text-ink-4 group-hover:text-accent-ink" /></Link>}<span className="ml-2 text-xs text-ink-3">{r.days} days</span></td>
                  <td className="text-right tabular text-ink-3">{hc(r.planHeads)}</td>
                  <td className="text-right tabular">{hc(r.neededHeads)}</td>
                  <td className={cn("text-right tabular", r.actualHeads != null && r.neededHeads != null && r.actualHeads > r.neededHeads && "font-medium text-bad")}>{hc(r.actualHeads)}</td>
                  <td className="text-right tabular">{hc(r.excessHeads)}</td>
                  <td className="text-right tabular">{inr(r.cost)}</td>
                  <td className={cn("text-right tabular", (r.idleCost ?? 0) > 0 && "font-medium text-bad")}>{inr(r.idleCost)}</td>
                  <td className="text-right tabular text-ink-3">{sh == null ? "—" : `${Math.round(100 * sh)} %`}</td>
                  <td className="text-right tabular">{rs(r.perUnit)}</td>
                </tr>
              );
            })}
            <tr className="font-medium">
              <td>Total</td>
              <td className="text-right tabular text-ink-3">{hc(total.planHeads)}</td><td className="text-right tabular">{hc(total.neededHeads)}</td>
              <td className="text-right tabular">{hc(total.actualHeads)}</td><td className="text-right tabular">{hc(total.excessHeads)}</td><td className="text-right tabular">{inr(cost)}</td>
              <td className="text-right tabular text-bad">{inr(idle)}</td><td className="text-right tabular text-ink-3">{cost && idle != null ? `${Math.round((100 * idle) / cost)} %` : "—"}</td>
              <td className="text-right tabular">{rs(total.perUnit)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="border-t border-line px-4 py-2.5 text-[12px] text-ink-3">
        Plan uses projected volume. Needed uses work completed. Extra heads count daily surplus after sharing staff across channels at each site. Support has no staffing target. A dash means unavailable.
      </p>
    </Section>
  );
}

/** One row per function, then support and the warehouse total; each function opens its page with the filters carried across. */
function FunctionTable({ d, q }: { d: OverviewData; q: Parameters<typeof fnHref>[1] }) {
  const row = (k: Key) => {
    const a = d.window[k], fn = k === "support" || k === "total" ? null : (k as FnKey);
    const perHeadDay = a.txn != null && a.headDays ? a.txn / a.headDays : null;
    return (
      <tr key={k} className={cn(k === "total" && "font-medium", k === "support" && "text-ink-3")}>
        <td>
          {fn ? <Link href={fnHref(fn, q)} className="group inline-flex items-center gap-1 font-medium text-ink hover:text-accent-ink">{FN_LABEL(k)}<ChevronRight size={13} className="text-ink-4 group-hover:text-accent-ink" /></Link> : k === "total" ? "All activities · complete days only" : FN_LABEL(k)}
          {fn && <span className="block text-[11px] text-ink-4">{OVERVIEW_FN[fn].txn.unit}</span>}
          {k === "support" && <span className="block text-[11px] text-ink-4">{SUPPORT_TXN.unit}</span>}
          {k === "total" && <span className="block text-[11px] font-normal text-ink-4">items handled, every activity</span>}
        </td>
        <td className="text-right tabular">{hc(a.heads)}</td>
        <td className="text-right tabular">{n0(a.headDays)}</td>
        <td className="text-right tabular">{n0(a.txn)}</td>
        <td className="text-right tabular" title={fn ? OVERVIEW_FN[fn].units.unit : undefined}>{k === "support" || k === "total" ? "—" : n0(a.units)}</td>
        <td className="text-right tabular">{n1(perHeadDay)}</td>
        <td className="text-right tabular">{inr(a.cost)}<Mark b={a.basis} /></td>
        <td className="text-right tabular">{rs(a.perTxn)}</td>
        <td className="text-right"><Cov a={a} /></td>
        <td className="text-right tabular" title={fn ? undefined : "SLA is per function"}>{a.sla == null ? "—" : `${a.sla.toFixed(1)} %`}</td>
      </tr>
    );
  };
  return (
    <Section title="By function · detail" sub="Head-days, packages, coverage and SLA">
      <div className="overflow-x-auto">
        <table className="table-base min-w-[1080px]">
          <thead><tr><th>Function · counts</th><th className="text-right">Heads a day</th><th className="text-right">Head-days</th><th className="text-right">Items handled</th>
            <th className="text-right" title="Packages dispatched / putaway lines">Packages / lines</th><th className="text-right">Items / head-day</th><th className="text-right">Cost</th><th className="text-right">₹ per item</th><th className="text-right">Coverage</th>
            <th className="text-right" title="Share on time against each function's SLA. B2B Marketplace has none.">SLA</th></tr></thead>
          <tbody>{ROWS.map(row)}</tbody>
        </table>
      </div>
      <div className="space-y-0.5 border-t border-line px-4 py-2.5 text-[12px] text-ink-3">
        {d.pools.map((p) => (
          <p key={p.dept}><span className="font-medium text-ink-2">{p.dept}</span> {hc(p.heads)} heads a day, shared: {p.parts.map((x) => `${FN_LABEL(x.fn)} ${hc(x.heads)}`).join(" + ")}, split by monthly volume.</p>
        ))}
        <p>Payroll per head: {d.window.total.salary == null ? "—" : inr(d.window.total.salary)} a month (manpower cost excl. OT ÷ heads on roll, head-days ÷ 23).</p>
        <p><span className="text-warn">*</span> salary calculation, payroll not booked</p>
      </div>
    </Section>
  );
}

/** Month on month, warehouse total: the month-to-date month and partial coverage marked; ratios from summed figures over covered days. */
function MonthTable({ d }: { d: OverviewData }) {
  return (
    <Section title="Month on month" sub="Costs include only site days with all activities reported">
      <div className="overflow-x-auto">
        <table className="table-base min-w-[760px]">
          <thead><tr><th>Month</th><th className="text-right">Heads a day</th><th className="text-right">Head-days</th><th className="text-right">Items handled</th><th className="text-right">Manpower cost</th>
            <th className="text-right">Payroll per head</th><th className="text-right">₹ per item</th><th className="text-right">Coverage</th></tr></thead>
          <tbody>{d.periods.map((p) => {
            const t = p.cells.total;
            return (
              <tr key={p.key}>
                <td>{fmtMonth(`${p.key}-01`)}{p.key === d.mtd && <span className="ml-2 rounded bg-warn-soft px-1.5 text-[11px] font-medium text-warn">MTD</span>}</td>
                <td className="text-right tabular">{hc(t.heads)}</td>
                <td className="text-right tabular">{n0(t.headDays)}</td>
                <td className="text-right tabular">{n0(t.txn)}</td>
                <td className="text-right tabular">{inr(t.cost)}<Mark b={t.basis} /></td>
                <td className="text-right tabular">{t.salary == null ? "—" : inr(t.salary)}</td>
                <td className="text-right tabular">{rs(t.perTxn)}</td>
                <td className="text-right"><Cov a={t} /></td>
              </tr>
            );
          })}</tbody>
        </table>
      </div>
    </Section>
  );
}

function Definitions() {
  return (
    <ul className="list-disc space-y-1 px-4 py-3 pl-9 text-[12.5px] text-ink-2">
      <li>Plan heads: heads from the projection — that day's S&amp;OP projected volume ÷ units per head (IPP), plus the minimum crew. What the attendance app staffs to.</li>
      <li>Needed heads: heads from actual volume — the items actually handled that day ÷ units per head, plus the minimum crew. Day on day's tint compares actual heads with it.</li>
      <li>Excess heads: heads present beyond needed, per department pool and site-day (B2C and B2B Forward channels pooled first, so one channel&apos;s spare heads cover the other&apos;s shortfall), never below 0, then shared back to the channels. Idle cost: excess heads × that site-month&apos;s ₹ per head-day — the same basis, so idle cost = excess heads × rate. &quot;Where to save&quot; uses the same figure.</li>
      <li>Heads: people present per day from attendance, each department once. A month is the average over days with attendance.</li>
      <li>B2C and B2B Forward heads are split between channels by each month's volume (items dispatched ÷ units per head).</li>
      <li>Heads are averages a day, shown to one decimal.</li>
      <li>Items handled: pieces put away, items dispatched, pieces moved in inventory audits. The total counts an item at every step.</li>
      <li>Packages / lines: UC packages dispatched; putaway lines (one SKU into one bin).</li>
      <li>Manpower cost: WH payroll sheet (Quess + Keka, before GST) where it has the month, else Cost Master, else salary calculation (head-days × salary master ÷ 23, no OT), marked *.</li>
      <li>A row's cost is its head-days at the month's rate per head-day, so rows add up to the total.</li>
      <li>₹ per item: manpower cost ÷ items handled over covered days. Days missing either are left out of both.</li>
      <li>Payroll per head: cost excluding OT ÷ heads on roll (head-days ÷ 23).</li>
    </ul>
  );
}
