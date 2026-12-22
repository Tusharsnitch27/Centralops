import { EmptyState } from "@/components/ui";
import { AopHeader, carry, pickedMonth } from "@/components/aop/AopNav";
import { monLabel, Pickers } from "@/components/aop/processing/bits";
import { LeverPanel } from "@/components/aop/processing/LeverPanel";
import { processingMonths } from "@/components/aop/processing/months";
import { entitledUser } from "@/server/auth/grants";
import { NoAccess } from "@/components/ui";
import { listCycles, resolveCycle } from "@/server/aop/model";
import { processingMonth } from "@/server/aop/processing";
import { slaModel } from "@/server/wcm/sla";
import type { Wh } from "@/server/aop/processingTypes";

export const metadata = { title: "Cost Control · Levers" };

/** Cost Control › Levers: what a change in volume, productivity, salary or heads does to manpower, cost and SLA capacity. Not saved. */
export default async function AnalysisPage({ searchParams }: { searchParams: Promise<{ month?: string; wh?: string; site?: string; from?: string; to?: string; mode?: string; cycle?: string }> }) {
  const sp = await searchParams;
  const u = await entitledUser("cost_control");
  if (!u) return <NoAccess what="Cost Control" />;
  const [cycles, cycle, months] = await Promise.all([listCycles(), resolveCycle(sp.cycle), processingMonths()]);
  const header = <AopHeader analysis keep={sp} active="analysis" cycleId={cycle?.id ?? null} cycles={cycles} title="What if" />;
  const month = months.find((m) => m === pickedMonth(sp)) ?? months[0];
  if (!month) return <div className="animate-fade-in">{header}<div className="card"><EmptyState title="No processing data yet" /></div></div>;
  const wh = (["South", "North"] as const).find((s) => s === (sp.wh ?? sp.site)) ?? "Both";
  const whs: Wh[] = wh === "Both" ? ["South", "North"] : [wh];
  const href = (o: { month?: string; wh?: string }) =>
    `/functions/analysis?${new URLSearchParams(Object.entries({ ...carry(sp), site: undefined, cycle: cycles.length > 1 ? cycle?.id : undefined, month, wh, ...o }).filter(([, v]) => v) as [string, string][])}`;
  const [pm, sla] = await Promise.all([Promise.all(whs.map((w) => processingMonth(month, w))), slaModel()]);
  return (
    <div className="animate-fade-in">
      {header}
      <Pickers months={months} month={month} wh={wh} href={href} />
      <div className="card"><LeverPanel sites={pm.map((x) => x.streams)} sla={sla} label={`${monLabel(month)} · ${wh}`} /></div>
    </div>
  );
}
