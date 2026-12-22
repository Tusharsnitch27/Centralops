import Link from "next/link";
import { FunctionsHeader } from "@/components/functions/FunctionsHeader";
import { n0, Section } from "@/components/aop/processing/bits";
import { entitledUser } from "@/server/auth/grants";
import { NoAccess } from "@/components/ui";
import { FN_LABEL, functionsOverview, type Agg, type Basis, type OverviewData } from "@/server/functions/overview";
import { OVERVIEW_FN, sumAll } from "@/server/functions/overviewMath";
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

export const metadata = { title: "Cost Control · Savings and daily detail" };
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
const Cov = ({ a }: { a: Agg }) => <span className={cn("tabular", a.days < a.of ? "text-warn" : "text-ink-3")}>{a.days < a.of ? `${a.days} / ${a.of} days` : "full"}</span>;

/** Cost Control › what sits behind the overview: where to save, then every function each day (or the months). */
export default async function DetailPage({ searchParams }: { searchParams: Promise<SP> }) {
  if (!(await entitledUser("cost_control"))) return <NoAccess what="Cost Control" />;
  const sp = await searchParams;
  const site = parseSite(sp.site), mode = parseMode(sp.mode), range = mode === "day" ? dayRange(sp.from, sp.to) : undefined;
  const q = { site, mode, cycle: sp.cycle, from: sp.from, to: sp.to }, dq = { ...q, dod: sp.dod }, win = fnWindow(mode, range);
  const daily = await dayOnDay(site, win.from, win.to);
  const simple = (Object.keys(OVERVIEW_FN) as FnKey[]).map((fn) => ({ fn, ...simpleRow(daily.days.map((x) => daily.rows[x]![fn])) }));
  const [levers, view] = await Promise.all([savingsLevers(site, mode, range, simple), range ? null : functionsOverview(site, mode, range)]);
  const span = range ? `${fmtDate(win.from)} to ${fmtDate(win.to)}` : `Financial year to ${fmtDate(win.to)}`;
  return (
    <div className="animate-fade-in">
      <FunctionsHeader detail active="overview" q={dq} title="Savings and daily detail" subtitle={span} />
      <div className="space-y-3">
        {levers.length > 0 && (
          <div >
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

        {view ? <MonthTable d={view} daily={daily} /> : (
          <Section open title="Day on day" sub="Each function, each day. Amber: up to 15 % above plan. Red: more. Hover a figure for the plan and the work done.">
            <DayOnDay d={daily} q={dq} mode={parseDod(sp.dod)} plan={planLine(daily)} />
          </Section>
        )}
      </div>
    </div>
  );
}

/** Month on month, warehouse total: the month-to-date month and partial coverage marked; ratios from summed figures over covered days. */
function MonthTable({ d, daily }: { d: OverviewData; daily: DodData }) {
  const planned = (m: string) => { const xs = daily.days.filter((x) => x.startsWith(m)).map((x) => daily.rows[x]!.total).filter((x) => x.heads != null).map((x) => x.planHeads), t = sumAll(xs); return t == null ? null : t / xs.length; };
  return (
    <Section title="Month on month" sub="Costs include only site days with all activities reported">
      <div className="overflow-x-auto">
        <table className="table-base min-w-[760px]">
          <thead><tr><th>Month</th><th className="text-right">People a day</th><th className="text-right">People planned</th><th className="text-right">Items handled</th><th className="text-right">Team cost</th>
            <th className="text-right">Payroll per head</th><th className="text-right">₹ per item</th><th className="text-right">Coverage</th></tr></thead>
          <tbody>{d.periods.map((p) => {
            const t = p.cells.total;
            return (
              <tr key={p.key}>
                <td>{fmtMonth(`${p.key}-01`)}{p.key === d.mtd && <span className="ml-2 rounded bg-warn-soft px-1.5 text-[11px] font-medium text-warn">MTD</span>}</td>
                <td className="text-right tabular">{hc(t.heads)}</td>
                <td className="text-right tabular text-ink-3">{hc(planned(p.key))}</td>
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
