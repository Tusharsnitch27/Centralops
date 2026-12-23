// What each Cost Control figure means, per function: used by /functions/how-counted (all of it) and the function pages (SLA rule, gap table).
import type { ReactNode } from "react";
import { inr, heads as hc } from "@/lib/format";
import { cn } from "@/lib/cn";
import type { Pointers } from "@/server/functions/slaMath";
import type { Cause, FnKey, GapPart } from "@/server/functions/types";

export const CAUSE: Record<Cause, string> = { plan_peak: "Idle: plan's cover for the busiest days", volume: "Idle: projected volume that did not come", held_up: "Work held up by issues", adhoc: "Ad-hoc work (outside BAU)", below_ipp: "Output per head below the norm",
  absenteeism: "Absenteeism", cross_zone: "Cross-zone freight (North / South stores)", dearer_wh: "East / West shipped from the dearer warehouse", courier_rate: "Courier rates", other: "Other" };

export const SLA_RULE: Record<FnKey, string> = { inwards: "gate entry → putaway within 24 h", b2c_shopify: "dispatched by the cutoff, about 4–5 h after the order", b2c_marketplace: "dispatched by each marketplace's TAT deadline",
  b2b_retail: "handed over by the handover deadline", b2b_marketplace: "no TAT; capacity 5,000 items a day", b2c_returns: "received → processed within 2 days", b2b_returns: "received → processed within 2 days" };

const pct = (x: number) => `${Math.round(100 * x)} %`;
/** "As run: 20 % of returns processed the same day, 72 % by 24 h, 90 % by 48 h (current row below)." */
const asRunLine = (p: Pointers, what: string) => {
  const t = p.asRun;
  if (!t) return `No processing times for these ${what} this period; the current row is the 48 h SLA.`;
  return `As run: ${pct(t[0]!.share)} of ${what} processed the same day, ${pct(t[1]!.share)} by 24 h, ${pct(t[2]!.share)} by 48 h (current row below).`;
};

/** Why each function is staffed as it is (Malhar M, 25 Nov 2026), under the SLA line. */
export const WHY: Partial<Record<FnKey, (p: Pointers) => string>> = {
  b2c_shopify: () => "Shopify has 4 dispatch cutoffs a day, so an order gets about 4–5 hours to ship (the median order ships in 2–3 hours, as of 25 Nov). The load is lopsided: about half the day's orders (47–49 % in the 30 days to 25 Nov) come in between 4 PM and midnight for the 2 AM cutoff, so the evening and night shifts carry the peak. The table sizes a whole day's team; a looser SLA would let it spread the peaks.",
  b2c_marketplace: (p) => `Marketplace SLAs are set by each marketplace and are not ours to trade off. The ${p.actual.heads == null ? "" : `${hc(p.actual.heads)} `}heads a day on the floor are what it takes to make every cutoff.`,
  b2c_returns: (p) => `${asRunLine(p, "returns")} The clock covers receiving, QC, processing, SPF, WPR and putaway, so most returns finish the next day. The team is staffed to the projection and run on processing output, not same-day clearing.`,
  b2b_returns: (p) => `${p.asRun ? asRunLine(p, "store returns") : "Until the Retail Return Tool is connected, the team is taken as sized for 20 % within 24 h and 80 % within 48 h (current row below)."} The time covers receiving, QC, processing, WPR and putaway.`,
  inwards: () => "Space: running the warehouse at 75–80 % space utilisation would lift putaway output per head, since putters lose less time finding space. Today box management takes people only to create space; that work falls away once utilisation is in range.",
};

/** Compact two-column ₹ table: cause, amount. The reasoning behind each row is on the help page. */
export function GapTable({ title, parts, notes }: { title: string; parts: GapPart[]; notes?: boolean }) {
  const rows = [...parts.filter((p) => p.cause !== "other"), ...parts.filter((p) => p.cause === "other")];
  return (
    <div className="overflow-x-auto"><table className="table-base max-w-3xl">
      <thead><tr><th>{title}</th><th className="min-w-[8rem] text-right">₹</th>{notes && <th>How it is worked out</th>}</tr></thead>
      <tbody>{rows.map((p) => {
        const r = p.rupees == null ? null : Math.round(p.rupees) || 0; // whole rupees before sign and colour (no red "+₹0")
        return (
          <tr key={p.cause}>
            <td>{CAUSE[p.cause]}</td>
            <td className={cn("whitespace-nowrap text-right tabular", r == null ? "text-ink-4" : r > 0 ? "text-bad" : r < 0 ? "text-ok" : "text-ink-3")}>{r == null ? "Not known" : inr(r, { sign: true })}</td>
            {notes && <td className="text-ink-3">{p.note}</td>}
          </tr>
        );
      })}</tbody>
    </table></div>
  );
}

const List = ({ title, children }: { title: string; children: ReactNode }) => <section className="card mb-3 px-4 py-3"><h2 className="font-semibold">{title}</h2><ul className="mt-2 list-disc space-y-1.5 pl-5 text-[13px] text-ink-2">{children}</ul></section>;

/** Staffing and cost rules every page shares. */
export function StaffingRules() {
  return <>
    <List title="Planned, present and needed">
      <li>People planned is what the S&OP projection needs on shift that day: projected volume ÷ the agreed units per person, plus the minimum crew.</li>
      <li>People present is attendance, with half days counted as half.</li>
      <li>People needed for the work done uses the planned rule on the volume actually handled.</li>
      <li>All three are people on shift, averaged over the same days and site. If a month has no projection the plan is shown as not available. It is never taken as zero or replaced by the actual volume.</li>
      <li>B2B Retail: S&OP dates about half of each week’s store volume on one day. Each week’s volume is put on the days the stores’ handover calendar needs the work done, so weekly and monthly totals stay S&OP’s.</li>
      <li>The minimum crew is supervisors, data entry and ERP staff. North’s comes from its department sheet. South has no sheet yet, so none is added there and its plan can read low.</li>
    </List>
    <List title="Above or below plan">
      <li>Above / below plan = team cost − staff cost for the projected volume. Short days offset long ones, so a minus means the team cost less than plan.</li>
      <li>Both sides use the same days, the same payroll rate for that site and month, and people on shift. A roster is never costed against attendance.</li>
      <li>The rate is booked payroll ÷ everyone’s attendance in the month. Until payroll is booked it is the monthly salary ÷ 23, without overtime. Pages say which months use the estimate.</li>
      <li>Team cost − cost of the work done = (team cost − plan) + (plan − cost of the work done). The first part is staffing. The second is demand: if 100 people were planned and came, and the work needed 70, the team is on plan and the 30 are lower demand.</li>
      <li>B2C Shopify with Marketplace, and B2B Retail with Marketplace, share a team. The team is split by each month’s work, on both sides of the comparison. Staff lent between them shows once, under “Split by day and shared staff”.</li>
      <li>Days without attendance, a rate, volume or a projection for any function or site in view are left out of all these figures and counted separately.</li>
    </List>
    <List title="Roster and availability">
      <li>Roster = people needed on shift ÷ availability. At 75 % availability, 75 people on shift need 100 on the roster, and 100 on the roster give 75 on shift.</li>
      <li>Availability covers weekly offs, leave, absence and attrition. It is applied once. The earlier 10 % allowance is no longer added.</li>
      <li>December 2026 uses 70 %, from the final sheet of the manpower workbook. It can be changed by month in AOP › Data, under Availability. Earlier months use 23 working days ÷ the days in the month.</li>
      <li>The workbook’s 15,000 items a day for each site, with 65 people at South and 70 at North, is a capacity scenario. It isn’t used as a daily target.</li>
    </List>
    <List title="Who is counted">
      <li>Housekeeping and security at North, and housekeeping and drivers at both South warehouses, are left out of headcounts, productivity, plans and team costs. Their pay is shown on its own line in “How this adds up to payroll for the period”.</li>
      <li>Attendance and booked payroll are kept as received. Only these pages leave the roles out.</li>
      <li>Before attendance named these roles, they sat inside Support. Those days still show them there.</li>
    </List>
    <List title="Who answers for the difference">
      <li>When the team is above plan, held receipts and then recorded extra tasks are taken out first, never beyond the amount above plan. What is left is “Staff above plan”.</li>
      <li>Held receipts are units received but not put away on a day with issues, at the agreed units per person. It assumes they would have been worked that day.</li>
      <li>Extra tasks are the month’s recorded man-days spread evenly over its days, because the exact dates aren’t recorded.</li>
      <li>“Not known” means there is no record to go on. ₹0 means there is a record and it came to nothing.</li>
    </List>
  </>;
}

/** Rules for one function. */
export function FunctionRules({ fn, pointers }: { fn: FnKey; pointers: Pointers | null }) {
  const own: Partial<Record<FnKey, string[]>> = {
    inwards: ["Receipts come from WAM. Where WAM has no inward for a site and day, the PO quantity received is used, dated by the PO’s last update, and issues are unknown for that day.",
      "Issue coverage is incomplete, so held receipts can be understated. The rest stays in “Staff above plan”."],
    b2b_retail: ["North to South and South to North always count as cross-zone freight. For East and West the two warehouses’ freight per unit is compared for the month and only the dearer one counts.",
      "Logistics cost per item is what carriers billed for fresh allocation and replenishment, plus store return pickups, ÷ items sent. New store, quick commerce and accessories freight is in Logistics.",
      "Ordered in rulebook window: placed by the cutoff, and either on or after the rulebook’s order day or within 48 hours of the cutoff.",
      "By order type: staff and cost are split by each type’s share of items, not measured by type."],
    b2c_shopify: ["Logistics cost per AWB is all billed forward, RTO and customer return charges ÷ forward AWBs, so the three parts add up.", "Courier cost is all billed pre-tax charges ÷ forward AWBs. Each shipment is compared at its own month’s rate with that courier’s July to September average."],
    b2b_marketplace: ["Logistics cost per item is billed forward and RTO charges ÷ items dispatched. Charges with no direction on the bill are in Logistics but not here."],
    b2b_returns: ["The current SLA is 2 days from receiving to processed. It is not being changed."],
  };
  return <List title="This function">
    <li>SLA: {SLA_RULE[fn]}.</li>
    {pointers && WHY[fn] && <li>{WHY[fn]!(pointers)}</li>}
    {(own[fn] ?? []).map((x) => <li key={x}>{x}</li>)}
    <li>Team sizes by SLA are modelled: the smallest steady team that clears the oldest work first and gets 95 % of units done in time. A longer SLA spreads the peaks, so it needs fewer staff. Only the on-time share is measured.</li>
    {pointers?.scale != null && <li>Modelled teams use this team’s own output per person, {(1 / pointers.scale).toFixed(2)} times the agreed target.</li>}
    <li>By category: each category’s share of units put away or dispatched. Long tail is everything that isn’t apparel.</li>
  </List>;
}

/** SLA and team size: what is measured now, then each modelled SLA against it. */
export function SlaTable({ fn, p }: { fn: FnKey; p: Pointers }) {
  const cur = p.byTat.find((t) => t.current) ?? null;
  const d = (a: number | null, b: number | null) => (a == null || b == null ? null : a - b);
  const Delta = ({ v, money }: { v: number | null; money?: boolean }) => <td className={cn("whitespace-nowrap text-right tabular", v == null ? "text-ink-4" : v < -0.05 ? "text-ok" : v > 0.05 ? "text-bad" : "text-ink-3")}>
    {v == null ? "—" : Math.abs(v) < 0.05 ? "0" : money ? inr(v, { sign: true }) : `${v > 0 ? "+" : "−"}${hc(Math.abs(v))}`}</td>;
  const rows = [
    ...p.byTat.filter((t) => t.current), ...p.byTat.filter((t) => !t.current),
  ];
  return <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="SLA and team size">
    <table className="table-base min-w-[680px]">
      <thead><tr><th>SLA</th><th>Basis</th><th className="text-right">On time</th><th className="text-right">Staff a day</th><th className="text-right">Team change</th><th className="text-right">Cost over period</th><th className="text-right">Cost change</th></tr></thead>
      <tbody>
        <tr className="font-medium"><td>Now: {SLA_RULE[fn]}</td><td>Measured</td>
          <td className="text-right tabular">{p.sla.pct == null ? <span className="text-ink-4">{fn === "b2b_marketplace" ? "No SLA" : "No data"}</span> : `${p.sla.pct.toFixed(1)} %`}</td>
          <td className="text-right tabular">{hc(p.actual.heads)}</td><td className="text-right text-ink-4">—</td><td className="whitespace-nowrap text-right tabular">{inr(p.actual.rupees)}</td><td className="text-right text-ink-4">—</td></tr>
        {p.team && <tr><td>{fn === "b2b_marketplace" ? "Team sized to 5,000 items a day" : "Team sized to the average projected day"}</td><td>Modelled</td>
          <td className="text-right tabular">{p.above?.pct == null ? "—" : `${(100 - p.above.pct).toFixed(1)} %`}</td><td className="text-right tabular">{hc(p.team.heads)}</td><Delta v={d(p.team.heads, p.actual.heads)} />
          <td className="whitespace-nowrap text-right tabular">{inr(p.team.rupees)}</td><Delta v={d(p.team.rupees, p.actual.rupees)} money /></tr>}
        {rows.map((t) => <tr key={t.label}><td>{t.label}{t.current && <span className="ml-1.5 text-[11px] text-ink-4">current SLA</span>}</td><td>Modelled</td><td className="text-right tabular text-ink-3">95 %</td>
          <td className="text-right tabular">{hc(t.heads)}</td>{t.current ? <td className="text-right text-ink-4">—</td> : <Delta v={d(t.heads, cur?.heads ?? null)} />}
          <td className="whitespace-nowrap text-right tabular">{inr(t.rupees)}</td>{t.current ? <td className="text-right text-ink-4">—</td> : <Delta v={d(t.rupees, cur?.rupees ?? null)} money />}</tr>)}
      </tbody>
    </table>
    <p className="px-4 py-2.5 text-[12px] text-ink-3">{p.byTat.length ? "Modelled SLA rows are compared with the modelled team for the current SLA, not with staff present." : "There is no SLA to model for this function."}</p>
  </div>;
}
