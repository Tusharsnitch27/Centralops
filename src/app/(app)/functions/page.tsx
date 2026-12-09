import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { FunctionsHeader } from "@/components/functions/FunctionsHeader";
import { OverviewTrend, type TrendPoint } from "@/components/functions/OverviewTrend";
import { n0, n1, Section } from "@/components/aop/processing/bits";
import { entitledUser } from "@/server/auth/grants";
import { NoAccess } from "@/components/ui";
import { FN_LABEL, functionsOverview, ROWS, type Agg, type Basis, type Key, type OverviewData } from "@/server/functions/overview";
import { OVERVIEW_FN, SUPPORT_TXN, sumAll } from "@/server/functions/overviewMath";
import { savingsLevers } from "@/server/functions/levers";
import { dayOnDay, type DodData } from "@/server/functions/dayOnDay";
import { simpleRow } from "@/server/functions/planMath";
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
  const [view, daily, levers] = await Promise.all([functionsOverview(site, mode, range), dayOnDay(site, win.from, win.to), savingsLevers(site)]); // Where to save: last full month, in either view
  const dodData = range ? daily : null;
  const simple = (Object.keys(OVERVIEW_FN) as FnKey[]).map((fn) => ({ fn, ...simpleRow(daily.days.map((x) => daily.rows[x]![fn])) }));
  const plan = dodData ? planLine(dodData) : null;
  const label = (k: string) => (mode === "day" ? fmtDate(k) : fmtMonth(`${k}-01`));
  const partial = (a: Agg) => a.days < a.of;
  const trend: TrendPoint[] = view.periods.map((p) => ({ label: label(p.key) + (mode === "month" && p.key === view.mtd ? " MTD" : ""), txn: p.cells.total.txn, heads: p.cells.total.heads,
    partial: partial(p.cells.total) || (mode === "month" && p.key === view.mtd), perTxn: p.cells.total.perTxn }));
  const w = view.window, span = mode === "day" ? `${fmtDate(view.from)} – ${fmtDate(view.to)}` : "financial year to date";
  const sumF = (f: (r: Simple) => number | null) => (simple.some((r) => f(r) != null) ? simple.reduce((a, r) => a + (f(r) ?? 0), 0) : null);
  const heads3 = { plan: sumF((r) => r.planHeads), needed: sumF((r) => r.neededHeads), actual: sumF((r) => r.actualHeads), excess: sumF((r) => r.excessHeads), idle: sumF((r) => r.idleCost) };
  const basisFoot = (b: Basis | null) => (b === "booked" ? "booked payroll" : b === "calculated" ? "salary calculation*" : b === "mixed" ? "booked + salary calculation*" : "no cost");

  return (
    <div className="animate-fade-in">
      <FunctionsHeader active="overview" q={dq} title="Cost Control"
        subtitle={mode === "day" ? `${fmtDate(view.from)} to ${fmtDate(view.to)}` : `Financial year to ${fmtDate(view.to)}`} />

      {/* 1 · headline figures, each on the same basis as the table it names in "Reconciles to" */}
      <div className="mb-1.5 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Tile label="Manpower cost" value={inr(w.total.cost)} foot={`${w.total.days} of ${w.total.of} days covered · ${basisFoot(w.total.basis)}`} tone={partial(w.total) ? "warn" : undefined}
          hint="WH payroll sheet where booked, else salary calculation. Covered days only (attendance and the items feed both in)." />
        <Tile label="Cost per item handled" value={rs(w.total.perTxn)} foot={`${span} · ${n0(w.total.txn)} items`}
          hint="Manpower cost ÷ items handled (put away, dispatched, moved in audits), same covered days." />
        <Tile label="Plan / needed / actual heads" value={`${hc(heads3.plan)} / ${hc(heads3.needed)} / ${hc(heads3.actual)}`}
          foot={`a day · ${hc(heads3.excess)} excess heads · ${inr(heads3.idle)} idle cost`}
          hint="Plan heads: from the projection. Needed heads: from actual volume. Actual: present. The seven functions, support not included." />
      </div>
      <p className="mb-3 text-[11.5px] text-ink-4">
        Reconciles to: cost and cost per item → the Warehouse total row in <a href="#by-function" className="underline hover:text-ink-2">By function · detail</a>;
        heads, excess and idle cost → the Functions total row in <a href="#plan-needed" className="underline hover:text-ink-2">Plan vs needed vs actual</a> (days with every column known).
      </p>

      {/* 2 · exceptions and actions */}
      {levers.length > 0 && (
        <div className="mb-3">
          <Section open title="Where to save" sub="Last full month · idle cost uses the same pooled excess heads as the tables">
            <table className="w-full text-[12.5px]">
              <thead><tr className="border-b border-line text-left text-ink-3"><th className="px-4 py-2 font-medium">Lever</th><th className="px-4 py-2 text-right font-medium">₹ a month</th><th className="px-4 py-2 font-medium">Source</th></tr></thead>
              <tbody>{levers.map((l) => (
                <tr key={l.label} className="border-b border-line last:border-0">
                  <td className="px-4 py-2">{l.label}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{l.rupees == null ? "—" : inr(l.rupees)}</td>
                  <td className="px-4 py-2"><Link href={fnHref(l.fn, q)} className="hover:text-accent-ink">{FN_LABEL(l.fn)}</Link>{l.note && <span className="text-ink-3"> · {l.note}</span>}</td>
                </tr>))}</tbody>
            </table>
          </Section>
        </div>
      )}

      {/* 3 · the period table */}
      <div className="mb-3">
        {dodData ? (
          <Section open title="Day on day" sub="Amber: up to 15 % over needed heads (actual volume at the norm). Red: more.">
            <DayOnDay d={dodData} q={dq} mode={dod} plan={plan} />
          </Section>
        ) : <MonthTable d={view} />}
      </div>

      {/* 4 · detail, collapsed but findable */}
      <div className="space-y-3">
        <div id="plan-needed"><SimpleTable rows={simple} q={q} /></div>
        <div id="by-function"><FunctionTable d={view} q={q} /></div>
        <Section title="Trend" sub="Items handled, heads and ₹ per item">
          <div className="px-4 py-3"><OverviewTrend data={trend} /></div>
        </Section>
        <Section title="How these are counted">
          <Definitions />
        </Section>
      </div>
    </div>
  );
}

function Tile({ label, value, foot, hint, tone }: { label: string; value: string; foot: string; hint: string; tone?: "warn" }) {
  return (
    <div className="card flex min-w-0 flex-col gap-2.5 p-4" title={hint}>
      <div className="truncate text-[12px] font-medium text-ink-3">{label}</div>
      <div className="text-[24px] font-semibold leading-none tracking-[-0.02em] tabular text-ink">{value}</div>
      <div className={cn("truncate text-[11.5px]", tone === "warn" ? "font-medium text-warn" : "text-ink-4")}>{foot}</div>
    </div>
  );
}

const Cov = ({ a }: { a: Agg }) => <span className={cn("tabular", a.days < a.of ? "text-warn" : "text-ink-3")}>{a.days < a.of ? `${a.days} / ${a.of} days` : "full"}</span>;

type Simple = ReturnType<typeof simpleRow> & { fn: FnKey };
/** The simple view: one row per function — projected vs actual volume, plan / needed / actual heads, excess heads and their idle cost, ₹ per unit. */
function SimpleTable({ rows, q }: { rows: Simple[]; q: Parameters<typeof fnHref>[1] }) {
  const t = rows.reduce((a, r) => ({ idle: a.idle + (r.idleCost ?? 0), cost: a.cost + (r.cost ?? 0), vol: a.vol + (r.actual ?? 0) }), { idle: 0, cost: 0, vol: 0 });
  const tot = (f: (r: Simple) => number | null) => rows.reduce((a, r) => a + (f(r) ?? 0), 0);
  return (
    <Section title="Plan vs needed vs actual · detail" sub="Per function, same days for every column">
      <div className="overflow-x-auto">
        <table className="table-base min-w-[960px]">
          <thead><tr><th>Function</th><th className="text-right">Projected volume</th><th className="text-right">Actual volume</th>
            <th className="text-right" title="Heads from the projection: projected volume ÷ units per head + minimum crew">Plan heads</th><th className="text-right" title="Heads from actual volume: actual volume ÷ units per head + minimum crew">Needed heads</th>
            <th className="text-right">Actual heads</th><th className="text-right" title="Actual − needed, pooled per department and site-day, never below 0">Excess heads</th><th className="text-right" title="Excess heads × ₹ per head-day">Idle cost</th>
            <th className="text-right">₹ per unit</th><th className="text-right">Days</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.fn}>
                <td><Link href={fnHref(r.fn, q)} className="font-medium text-ink hover:text-accent-ink">{FN_LABEL(r.fn)}</Link><span className="block text-[11px] text-ink-4">{OVERVIEW_FN[r.fn].txn.unit}</span></td>
                <td className="text-right tabular">{n0(r.projected)}</td>
                <td className={cn("text-right tabular", r.actual != null && r.projected != null && r.actual < r.projected && "text-warn")}>{n0(r.actual)}</td>
                <td className="text-right tabular">{hc(r.planHeads)}</td>
                <td className="text-right tabular">{hc(r.neededHeads)}</td>
                <td className="text-right tabular">{hc(r.actualHeads)}</td>
                <td className={cn("text-right tabular", (r.excessHeads ?? 0) >= 1 && "text-bad")}>{hc(r.excessHeads)}</td>
                <td className="text-right tabular">{inr(r.idleCost)}</td>
                <td className="text-right tabular">{rs(r.perUnit)}</td>
                <td className="text-right tabular text-ink-3">{r.days}</td>
              </tr>
            ))}
            <tr className="font-medium">
              <td>Functions total<span className="block text-[11px] font-normal text-ink-4">heads a day add up; support not included</span></td>
              <td className="text-right tabular">{n0(tot((r) => r.projected))}</td><td className="text-right tabular">{n0(t.vol)}</td>
              <td className="text-right tabular">{hc(tot((r) => r.planHeads))}</td><td className="text-right tabular">{hc(tot((r) => r.neededHeads))}</td>
              <td className="text-right tabular">{hc(tot((r) => r.actualHeads))}</td><td className="text-right tabular">{hc(tot((r) => r.excessHeads))}</td>
              <td className="text-right tabular">{inr(t.idle)}</td><td className="text-right tabular">{rs(t.vol ? t.cost / t.vol : null)}</td><td />
            </tr>
          </tbody>
        </table>
      </div>
      <p className="border-t border-line px-4 py-2.5 text-[12px] text-ink-3">
        Plan heads = projected volume ÷ units per head + minimum crew · Needed heads = actual volume ÷ units per head + minimum crew · Excess heads = actual − needed, pooled per department and site-day, never below 0 ·
        Idle cost = excess heads × ₹ per head-day (month&apos;s payroll ÷ head-days present) · ₹ per unit = manpower cost ÷ actual volume. Heads are averages a day (one decimal); volume and ₹ are totals over the days counted.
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
          {fn ? <Link href={fnHref(fn, q)} className="group inline-flex items-center gap-1 font-medium text-ink hover:text-accent-ink">{FN_LABEL(k)}<ChevronRight size={13} className="text-ink-4 group-hover:text-accent-ink" /></Link> : FN_LABEL(k)}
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
    <Section open title="Month on month" sub="Warehouse total, covered days">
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
