import Link from "next/link";
import { tracker } from "@/server/aop/tracker";
import { Target } from "lucide-react";
import { ButtonLink, EmptyState } from "@/components/ui";
import { AopHeader, cycleQs } from "@/components/aop/AopNav";
import { MonthSummary } from "@/components/aop/MonthSummary";
import { requireUser } from "@/server/auth";
import { canCostControl } from "@/server/auth/grants";
import { listCycles, loadModel, resolveCycle } from "@/server/aop/model";
import { summaryTree } from "@/server/aop/summaryData";
import { monLabel } from "@/server/aop/calc";
import { inr } from "@/lib/format";
import { addMonths } from "@/lib/dates";
import { storageView } from "@/server/wcm/storage";
import { UnitCosts } from "@/components/aop/UnitCosts";
import { monthHistory } from "@/server/wcm/dayCost";

export const metadata = { title: "AOP" };

export default async function AopSummary({ searchParams }: { searchParams: Promise<{ cycle?: string; month?: string }> }) {
  const sp = await searchParams;
  await requireUser();
  const [cycles, cycle] = await Promise.all([listCycles(), resolveCycle(sp.cycle)]);
  if (!cycle) return <NoCycle />;
  const m = (await loadModel(cycle.id))!;
  const month = m.months.includes(sp.month ?? "") ? sp.month! : m.lastClosed ?? m.months[0];
  const amount = (value: number | null) => value == null ? "not booked" : inr(value);
  const total = tracker(m.items, [month]);
  const groups = m.functions.map((fn) => ({ name: fn.name, lines: m.items.filter((i) => i.function_id === fn.id) }));
  groups.push({ name: "Total", lines: m.items });
  return (
    <div className="animate-fade-in">
      <AopHeader active="overview" cycleId={cycle.id} cycles={cycles} title={cycle.name}
        subtitle={<> {monLabel(month)} · {total.reported} of {total.expected} lines in · {total.budget == null ? "No budget entered" : `${inr(total.covered)} of ${inr(total.budget)} budget covered by reported lines`}</>} />
      <nav className="seg mb-4 flex-wrap">{m.months.map((p) =>
        <Link key={p} className="seg-item" data-on={p === month} href={`/aop${cycleQs(cycle.id, cycles, "month=" + p)}`}>{monLabel(p)}</Link>)}</nav>
      {[ [month], m.months ].map((periods, index) => (
        <section key={index} className="card mb-4 overflow-x-auto">
          <h2 className="p-4 font-semibold">{index ? "Full year · monthly lines" : monLabel(month)}</h2>
          <table className="table-base">
            <thead><tr>{["Function", "Budget", "Provision", "Reported actual", "Variance on matched lines", "Lines in", "Outstanding"].map((label) => <th key={label}>{label}</th>)}</tr></thead>
            <tbody>{groups.map(({ name, lines }) => {
              const row = tracker(lines, periods);
              return <tr key={name} className="tabular last:font-semibold"><td>{name}</td>
                <td>{amount(row.budget)}</td><td>{amount(row.provision)}</td><td>{amount(row.actual)}</td>
                <td>{row.variance == null ? "—" : inr(row.variance)}</td>
                <td>{row.reported} / {row.expected}</td><td>{row.expected - row.reported}</td></tr>;
            })}</tbody>
          </table>
        </section>
      ))}
      <p className="text-sm text-ink-3">Variance compares actuals with budgets on lines that have both. Outstanding counts budgeted or provisioned lines without actuals, including future months in the full year.</p>
    </div>
  );
}

function NoCycle() {
  return (
    <EmptyState icon={<Target size={18} />} title="No operating plan yet" body="Import your plan workbook or set up a cycle to start tracking budget, provisions and actuals."
      action={<div className="flex gap-2"><ButtonLink href="/aop/import" variant="primary">Import plan</ButtonLink><ButtonLink href="/aop/setup">Set up cycle</ButtonLink></div>} />
  );
}
