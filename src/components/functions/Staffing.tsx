import { heads1, inr, inrFull } from "@/lib/format";
import { fmtMonth } from "@/lib/dates";
import { cn } from "@/lib/cn";
import type { DodData } from "@/server/functions/dayOnDay";

/** The figures the comparison needs: planMath's staffing() for one set of functions, or rowTotals() over rows with a plan. */
export type Compared = { team: number | null; plan: number | null; work: number | null; over: number | null; lower: number | null;
  actualHeads: number | null; planHeads: number | null; neededHeads: number | null; roster: number | null };

export const payBasis = (daily: DodData) => {
  const est = [...new Set(daily.pay.filter((p) => p.basis === "calculated").map((p) => fmtMonth(p.month)))];
  return est.length ? `Salary estimate for ${est.join(", ")}` : "Booked payroll";
};
export const overTone = (v: number | null | undefined) => (v == null || Math.abs(v) < 1 ? "text-ink-3" : v > 0 ? "text-bad" : "text-ok");
const pc = (x: number) => `${Math.round(x * 1000) / 10} %`;

/** "Compared on 17 of 30 days (B2B Marketplace 10)": the usual day count, then only the functions that differ. */
export function coverText(rows: { label: string; days: number; planned: boolean }[], of: number) {
  const on = rows.filter((r) => r.planned), none = rows.filter((r) => !r.planned).map((r) => r.label), usual = Math.max(0, ...on.map((r) => r.days)), odd = on.filter((r) => r.days !== usual).map((r) => `${r.label} ${r.days}`);
  return [`Compared on ${usual} of ${of} days${odd.length ? ` (${odd.join(", ")})` : ""}.`, none.length ? `No projection for ${none.join(", ")}.` : ""].filter(Boolean).join(" ");
}

/** Team cost, the staff cost the projected volume needed, and the signed difference. One set of days, people on shift, one payroll rate. */
export function StaffingTiles({ t, teamLabel = "Team cost", cover, partial }: { t: Compared; teamLabel?: string; cover: string; partial?: boolean }) {
  const people = (n: number | null, what: string) => (n == null ? "" : `${heads1(n)} people ${what} a day. `);
  const tiles = [
    { label: teamLabel, value: inr(t.team), full: t.team, foot: `${people(t.actualHeads, "on shift")}${cover}`, tone: "", warn: partial },
    { label: "Staff cost for projected volume", value: t.plan == null ? "Not available" : inr(t.plan), full: t.plan,
      foot: t.plan == null ? "No projection for these dates" : `${people(t.planHeads, "needed on shift")}${t.roster == null ? "" : `${heads1(t.roster)} to have on the roster`}`, tone: "", warn: t.plan == null },
    { label: "Above / below plan", value: t.over == null ? "Not available" : inr(t.over, { sign: true }), full: t.over,
      foot: t.over == null ? "Needs a projection" : Math.abs(t.over) < 1 ? "Staffed to plan" : `Team cost is ${t.over > 0 ? "above" : "below"} plan${t.plan ? ` by ${Math.abs((100 * t.over) / t.plan).toFixed(0)} %` : ""}`, tone: t.over == null ? "" : overTone(t.over), warn: false },
  ];
  return <div className="mb-3 grid gap-3 sm:grid-cols-3">{tiles.map((x) => (
    <div key={x.label} className="card min-w-0 p-4">
      <div className="text-[12px] font-medium text-ink-3">{x.label}</div>
      <div title={x.full == null ? undefined : inrFull(x.full)} className={cn("mt-1.5 whitespace-nowrap font-semibold leading-none tracking-[-0.02em] tabular", x.full == null ? "text-[18px] text-ink-3" : "text-[24px] text-ink", x.tone)}>{x.value}</div>
      <div className={cn("mt-2 text-[11.5px]", x.warn ? "text-warn" : "text-ink-3")}>{x.foot}</div>
    </div>))}
  </div>;
}

const Row = ({ label, v, people, strong }: { label: string; v: number; people?: number | null; strong?: boolean }) => (
  <tr className={strong ? "font-semibold" : undefined}><td>{label}</td>
    <td className="whitespace-nowrap text-right tabular">{people == null ? "" : `${people > 0 ? "+" : people < 0 ? "−" : ""}${heads1(Math.abs(people))}`}</td><td className="whitespace-nowrap text-right tabular">{inrFull(v)}</td></tr>);

/** Why team cost differs from the work done: staffing against plan, then demand against projection. `split` adds the day-by-day view of the same difference. */
export function WorkReconciliation({ t, split, note }: { t: Compared; split?: { extra: number | null; short: number | null; shared: number | null }; note?: string }) {
  if (t.team == null || t.work == null) return <p className="mb-3 text-[12.5px] text-warn">No day in this period has attendance, a payroll rate and actual workload together, so the work done can’t be compared.</p>;
  const d = (a: number | null, b: number | null) => (a == null || b == null ? null : a - b), hasPlan = t.over != null && t.lower != null;
  return <section aria-label="Against the work done" className="card mb-3">
    <div className="px-4 pt-3"><h2 className="font-semibold">Against the work actually done</h2>
      <p className="mt-0.5 text-[12.5px] text-ink-3">The volume handled needed {heads1(t.neededHeads)} people a day, {inr(t.work)}. {hasPlan && (t.lower! >= 1 ? "Volume came in below the projection, which is lower demand, not overstaffing." : t.lower! <= -1 ? "Volume came in above the projection." : "Volume matched the projection.")}</p></div>
    <div className="grid gap-x-8 md:grid-cols-2">
      <table className="table-base"><thead><tr><th>Difference</th><th className="text-right">People a day</th><th className="text-right">Cost</th></tr></thead><tbody>
        {hasPlan && <><Row label="Staffing against plan" v={t.over!} people={d(t.actualHeads, t.planHeads)} />
          <Row label={t.lower! >= 0 ? "Volume below projection" : "Volume above projection"} v={t.lower!} people={d(t.planHeads, t.neededHeads)} /></>}
        <Row label="Team cost minus cost of the work done" v={t.team - t.work} people={d(t.actualHeads, t.neededHeads)} strong />
      </tbody></table>
      {split?.extra != null && split.short != null && split.shared != null && <details className="px-4 py-2.5 text-[12.5px]">
        <summary className="cursor-pointer font-medium text-ink-2">Split by day and shared staff</summary>
        <dl className="mt-2">{([["Days with more staff than the work needed", split.extra], ["Days with fewer", -split.short],
          ...(Math.abs(split.shared) >= 1 ? [[split.shared > 0 ? "Staff lent to the other channel" : "Staff borrowed from the other channel", split.shared]] : [])] as [string, number][]).map(([k, v]) =>
          <div key={k} className="flex justify-between gap-6 border-b border-line/70 py-1.5"><dt>{k}</dt><dd className="whitespace-nowrap tabular">{inrFull(v)}</dd></div>)}</dl>
        <p className="mt-2 text-ink-3">Each day, site and team: people on shift minus people needed, times the cost of one person for a day. People needed is the volume handled ÷ the agreed output per person, plus the minimum crew. Channels that share a team are netted first. Days above zero add up in the first row, days below in the second.</p>
        <p className="mt-1 text-ink-3">The same difference as the table, split another way. Don’t add the two. Fewer staff on a day isn’t money saved.</p>
      </details>}
    </div>
    {note && <p className="px-4 pb-3 pt-1 text-[12px] text-ink-3">{note}</p>}
  </section>;
}

/** Availability in force and how completely housekeeping, security and drivers are told apart. */
export function StaffingNotes({ daily }: { daily: DodData }) {
  const set = daily.availability.filter((a) => a.set), not = daily.availability.filter((a) => !a.set), latest = set.at(-1);
  const gaps = daily.excluded.filter((e) => e.days > 0 && (e.named < e.days || e.mixed > 0));
  return <div className="mb-3 space-y-1 text-[12px] text-ink-3">
    <p>Roster = people needed on shift ÷ availability. {latest ? `Availability is ${pc(latest.share)}${not.length ? ` from ${fmtMonth(set[0]!.month)}` : ""} for weekly offs, absence and attrition.` : ""}{not.length ? ` ${latest ? "Before that" : "No availability is set for these months, so"} 23 working days ÷ the days in the month ${latest ? "applies" : "is used"}.` : ""} It sizes the roster only and never enters the cost comparison.</p>
    {gaps.length > 0 && <p className="text-warn">{gaps.map((e) => `${e.site}: ${e.site === "North" ? "housekeeping and security" : "housekeeping and drivers"} are fully named in attendance on ${Math.max(0, e.named - e.mixed)} of ${e.days} days`).join(". ")}. On the other days those not named are still inside Support, not in any function. Re-pulling attendance names them.</p>}
  </div>;
}

/** Every rupee of the period's attendance once: compared teams, days that could not be compared, support, and the roles left out of staffing. */
export function PayrollReconciliation({ daily, rows }: { daily: DodData; rows: [string, number | null][] }) {
  const out = daily.excluded.reduce<number | null>((a, e) => (e.cost == null ? a : (a ?? 0) + e.cost), null);
  const all: [string, number | null][] = [...rows, ["Housekeeping, security and drivers, not counted as operational staff", out]];
  return <details className="card mb-3 px-4 py-3 text-[12.5px]"><summary className="cursor-pointer font-medium">How this adds up to payroll for the period</summary>
    <dl className="mt-2 max-w-2xl">{all.filter(([, v]) => v != null).map(([k, v]) => <div key={k} className="flex justify-between gap-6 border-b border-line/70 py-1.5"><dt>{k}</dt><dd className="whitespace-nowrap tabular">{inrFull(v)}</dd></div>)}
      <div className="flex justify-between gap-6 py-1.5 font-semibold"><dt>All attendance at the payroll rate</dt><dd className="whitespace-nowrap tabular">{inrFull(all.reduce((a, [, v]) => a + (v ?? 0), 0))}</dd></div></dl>
    <p className="mt-1 text-ink-3">{payBasis(daily)}. The rate is payroll ÷ everyone’s attendance, so leaving roles out doesn’t raise anyone else’s cost.</p>
  </details>;
}
