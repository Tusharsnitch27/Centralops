import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { NoAccess, PageHeader } from "@/components/ui";
import { FunctionRules, GapTable, StaffingRules } from "@/components/functions/methodology";
import { entitledUser } from "@/server/auth/grants";
import { functionView, fnWindow } from "@/server/functions/view";
import { FN, type FnKey } from "@/server/functions/types";
import { fmtDate } from "@/lib/dates";
import { dayRange, fnHref, fnOfSlug, OWNERS, ownerHref, parseMode, parseSite } from "@/lib/functions";

export const metadata = { title: "Cost Control · How figures are counted" };
type SP = { for?: string; site?: string; mode?: string; cycle?: string; from?: string; to?: string; scenario?: string };

/** One help page for every Cost Control view (?for=<function, owner or overview>): the rules, plus the data notes for the same site and dates. */
export default async function HowCountedPage({ searchParams }: { searchParams: Promise<SP> }) {
  if (!(await entitledUser("cost_control"))) return <NoAccess what="Cost Control" />;
  const sp = await searchParams;
  const site = parseSite(sp.site), mode = parseMode(sp.mode), range = mode === "day" ? dayRange(sp.from, sp.to) : undefined, win = fnWindow(mode, range);
  const q = { site, mode, cycle: sp.cycle, from: sp.from, to: sp.to, scenario: sp.scenario };
  const topic = sp.for ?? "overview", fn = fnOfSlug(topic), owner = !fn && Object.hasOwn(OWNERS, topic) ? OWNERS[topic]! : null;
  const label = fn ? FN[fn].label : owner ? owner.label : "Overview";
  const back = fn ? fnHref(fn, q) : owner ? ownerHref(topic, q) : fnHref(null, q);
  const fns: FnKey[] = fn ? [fn] : owner?.functions ?? [];
  // ponytail: the period's data notes only for a single function; an owner links to its workstreams' own help instead of running each view
  const view = fn ? await functionView(fn, site, mode, range) : null;
  return (
    <div className="max-w-4xl animate-fade-in">
      <PageHeader eyebrow="Cost Control" title={`How ${label} is counted`} subtitle={`${site === "Both" ? "Both sites" : site}, ${fmtDate(win.from)} to ${fmtDate(win.to)}`} className="mb-3" />
      <Link href={back} className="mb-4 inline-flex items-center gap-1.5 text-[13px] font-medium text-accent-ink hover:underline"><ArrowLeft size={14} aria-hidden />Return to {label}</Link>
      {fns.map((f) => <div key={f}>{fns.length > 1 && <h2 className="mb-2 mt-4 font-semibold">{FN[f].label}</h2>}<FunctionRules fn={f} pointers={view?.pointers ?? null} /></div>)}
      {topic === "overview" && <section className="card mb-3 px-4 py-3"><h2 className="font-semibold">Overview totals</h2><ul className="mt-2 list-disc space-y-1.5 pl-5 text-[13px] text-ink-2">
        <li>Items handled are pieces put away, items dispatched and pieces moved in inventory audits. The total counts an item at every step it goes through.</li>
        <li>Manpower cost is the warehouse payroll sheet (Quess and Keka, before GST) where the month is booked, otherwise the Cost Master, otherwise the salary estimate.</li>
        <li>Cost per item is manpower cost ÷ items handled, on days that have both.</li>
        <li>Each row uses its own covered days. The coverage is shown in the row when it is less than the whole period.</li>
        <li>Shared departments are split between their channels by each month’s volume ÷ the agreed units per person.</li>
        <li>Attendance arrives as counts by day and department without employee IDs, so the number of different people isn’t available.</li>
      </ul></section>}
      <StaffingRules />
      {view && view.summary.length > 0 && <section className="card mb-3 px-4 py-3"><h2 className="font-semibold">This period in words</h2><div className="mt-2 space-y-1.5 text-[13px] text-ink-2">{view.summary.map((s) => <p key={s}>{s}</p>)}</div></section>}
      {view && <section className="card mb-3"><h2 className="px-4 pt-3 font-semibold">Net difference by planning assumption</h2>
        <p className="px-4 pb-3 pt-1 text-[12.5px] text-ink-3">A second way to split the same staffing cost, over the whole period, where short days offset extra days. It needs a projection for each period, so its total can differ from the function page. Don’t add the two together.</p>
        <GapTable title="Cause" parts={view.manpowerGap} notes /></section>}
      {view && view.grey.length > 0 && <section className="card mb-3 px-4 py-3"><h2 className="font-semibold">Data notes for this period</h2><ul className="mt-2 list-disc space-y-1.5 pl-5 text-[13px] text-ink-2">{view.grey.map((n) => <li key={n}>{n}</li>)}</ul></section>}
    </div>
  );
}
