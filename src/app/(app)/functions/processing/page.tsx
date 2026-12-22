import Link from "next/link";
import { EmptyState } from "@/components/ui";
import { AopHeader, carry, pickedMonth } from "@/components/aop/AopNav";
import { cpi, n0, Pickers } from "@/components/aop/processing/bits";
import { coverText, overTone, payBasis, StaffingNotes, StaffingTiles, WorkReconciliation } from "@/components/functions/Staffing";
import { entitledUser } from "@/server/auth/grants";
import { NoAccess } from "@/components/ui";
import { processingMonths } from "@/components/aop/processing/months";
import { listCycles, resolveCycle } from "@/server/aop/model";
import { processingMonth } from "@/server/aop/processing";
import type { ProcessingMonth, Wh } from "@/server/aop/processingTypes";
import { dayOnDay, type DodData } from "@/server/functions/dayOnDay";
import { rowTotals, simpleRow } from "@/server/functions/planMath";
import { FN, type FnKey } from "@/server/functions/types";
import { addDays, addMonths, fmtDate, today } from "@/lib/dates";
import { heads1, inr } from "@/lib/format";
import { cn } from "@/lib/cn";

export const metadata = { title: "Cost Control · Processing" };

const FNS = Object.keys(FN) as FnKey[];
type SP = { month?: string; wh?: string; site?: string; from?: string; to?: string; mode?: string; cycle?: string };

/** Cost Control › Processing: each function's team against its plan for the month, split by process. */
export default async function ProcessingPage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const u = await entitledUser("cost_control");
  if (!u) return <NoAccess what="Cost Control" />;
  const [cycles, cycle, months] = await Promise.all([listCycles(), resolveCycle(sp.cycle), processingMonths()]);
  const month = months.find((m) => m === pickedMonth(sp)) ?? months[0];
  const wh = (["South", "North"] as const).find((s) => s === (sp.wh ?? sp.site)) ?? "Both";
  const whs: Wh[] = wh === "Both" ? ["South", "North"] : [wh];
  const href = (o: { month?: string; wh?: string }) =>
    `/functions/processing?${new URLSearchParams(Object.entries({ ...carry(sp), site: undefined, cycle: cycles.length > 1 ? cycle?.id : undefined, month, wh, ...o }).filter(([, v]) => v) as [string, string][])}`;

  const header = <AopHeader analysis keep={sp} active="processing" cycleId={cycle?.id ?? null} cycles={cycles} title="Processing"
    actions={<Link href="/functions/processing/daily" className="rounded-md px-2 py-1 text-[12.5px] font-medium ring-1 ring-inset ring-line hover:bg-subtle">Daily planner →</Link>} />;
  if (!month) return <div className="animate-fade-in">{header}<div className="card"><EmptyState title="No processing data yet" /></div></div>;

  // the same people, days and split as the Overview and function pages: the month to yesterday, from day on day; Processing gives only the split by process
  const end = addDays(addMonths(month, 1), -1), yest = addDays(today(), -1), to = end < yest ? end : yest;
  const [pm, daily] = await Promise.all([Promise.all(whs.map((w) => processingMonth(month, w))), Promise.all(whs.map((w) => dayOnDay(w, month, to)))]);
  const both = wh === "Both" ? await dayOnDay("Both", month, to) : daily[0]!;
  const rowsOf = (d: DodData) => FNS.map((fn) => ({ fn, ...simpleRow(d.days.map((x) => d.rows[x]![fn])) }));
  const all = rowsOf(both), planned = all.filter((r) => r.basis === "plan"), total = rowTotals(planned), of = both.days.length;
  const overview = `/functions?${new URLSearchParams({ ...(wh !== "Both" && { site: wh }), mode: "day", from: month, to })}`;

  return (
    <div className="animate-fade-in">
      {header}
      <Pickers months={months} month={month} wh={wh} href={href} />

      <p className="mb-3 text-[12.5px] text-ink-3">{fmtDate(month)} to {fmtDate(to)}, {of} days. Same people, days and channel split as <Link href={overview} className="font-medium text-accent-ink hover:underline">Overview</Link>.</p>
      <StaffingTiles t={total} partial={all.some((r) => r.basis !== "plan" || r.days < of)} cover={coverText(all.map((r) => ({ label: FN[r.fn].label, days: r.days, planned: r.basis === "plan" })), of)} />

      <div className="space-y-3">
        {pm.map((m, i) => (
          <section key={m.warehouse} className="card">
            <div className="border-b border-line px-4 py-2.5"><h2 className="font-semibold">{m.warehouse === "South" ? "South, YLK 1 and 2" : "North, Tauru"}</h2>
              <p className="mt-0.5 text-[12.5px] text-ink-3">People are on shift, daily average. Processes share the function’s people by the agreed split, because attendance doesn’t name a process for everyone.</p></div>
            <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={`${m.warehouse} by process`}><table className="table-base min-w-[960px]">
              <thead><tr><th>Function and process</th><th className="text-right">Target per person a day</th><th className="text-right">Items</th><th className="text-right">People present</th><th className="text-right">People planned</th>
                <th className="text-right">People for the work done</th><th className="text-right">Team cost</th><th className="text-right">Above / below plan</th><th className="text-right">Cost per item</th></tr></thead>
              <tbody>{rowsOf(daily[i]!).map((r) => <FunctionRows key={r.fn} r={r} blocks={m.streams.filter((s) => FN[r.fn].streams.includes(s.stream))} />)}</tbody>
            </table></div>
          </section>
        ))}
      </div>
      <div className="mt-3" />
      <WorkReconciliation t={total} note={`${payBasis(both)}. Inventory has no projection, so it isn’t compared here.`} />
      <StaffingNotes daily={both} />
    </div>
  );
}

type Row = ReturnType<typeof simpleRow> & { fn: FnKey };
/** A function's figures, then its processes: present people by Processing's split, planned and needed people by each process's share of the work at its target. */
function FunctionRows({ r, blocks }: { r: Row; blocks: ProcessingMonth["streams"] }) {
  const ps = blocks.flatMap((b) => b.rows.map((p) => ({ ...p, stream: b.stream }))), sum = (k: "actualMp" | "needMp") => ps.reduce((a, p) => a + (p[k] ?? 0), 0), mp = sum("actualMp"), need = sum("needMp");
  const part = (x: number | null, share: number | null, tot: number) => (x == null || share == null || !tot ? null : (x * share) / tot);
  const cells = (present: number | null, plan: number | null, work: number | null, cost: number | null, over: number | null) => <>
    <td className="text-right tabular">{heads1(present)}</td><td className="text-right tabular text-ink-3">{heads1(plan)}</td><td className="text-right tabular text-ink-3">{heads1(work)}</td>
    <td className="whitespace-nowrap text-right tabular">{inr(cost)}</td><td className={cn("whitespace-nowrap text-right tabular", overTone(over))}>{over == null ? "—" : inr(over, { sign: true })}</td></>;
  return <>
    <tr className="bg-subtle/70 font-semibold"><td>{FN[r.fn].label}{r.days < r.of && <span className="ml-2 text-[11px] font-normal text-warn">{r.days} of {r.of} days</span>}</td><td /><td className="text-right tabular">{n0(r.actual)}</td>
      {cells(r.actualHeads, r.planHeads, r.neededHeads, r.team, r.over)}<td className="text-right tabular">{r.perUnit == null ? "—" : cpi(r.perUnit)}</td></tr>
    {ps.map((p) => {
      const cost = part(r.team, p.actualMp, mp), plan = part(r.plan, p.needMp, need);
      return <tr key={p.stream + p.process}><td className="pl-6 text-ink-2">{blocks.length > 1 ? `${p.stream.replace(/^.* Returns /, "")} · ` : ""}{p.process}</td><td className="text-right tabular text-ink-3">{n0(p.targetPerDay)}</td><td />
        {cells(part(r.actualHeads, p.actualMp, mp), part(r.planHeads, p.needMp, need), part(r.neededHeads, p.needMp, need), cost, cost == null || plan == null ? null : cost - plan)}<td /></tr>;
    })}
  </>;
}
