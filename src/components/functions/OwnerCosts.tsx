import Link from "next/link";
import { FN_KEYS, fnHref, type FnQuery } from "@/lib/functions";
import { inr, inrFull } from "@/lib/format";
import { sumAll, sumKnown } from "@/server/functions/overviewMath";
import { simpleRow } from "@/server/functions/planMath";
import type { Allocation, DodData } from "@/server/functions/dayOnDay";
import { FN, type FnKey, type FunctionView } from "@/server/functions/types";

const tracker = "https://docs.google.com/document/d/1nPSL6mzq0j7DO_PzuUFgo0fuVcewjmQ6WwXaZJFzF_k/edit?tab=t.tipu6c2ld6af";
export const owners: Record<string, { label: string; functions: FnKey[] }> = {
  inward: { label: "Inward", functions: ["inwards"] },
  "b2c-dispatch": { label: "B2C dispatch", functions: ["b2c_shopify", "b2c_marketplace"] },
  "b2b-dispatch": { label: "B2B dispatch", functions: ["b2b_retail", "b2b_marketplace"] },
  returns: { label: "Returns", functions: ["b2c_returns", "b2b_returns"] },
  inventory: { label: "Inventory", functions: [] },
  planning: { label: "Planning / S&OP", functions: FN_KEYS.filter(fn => fn !== "b2b_retail") },
  merchandising: { label: "Merchandising / vendors", functions: ["inwards"] },
  "retail-ops": { label: "Retail ops", functions: ["b2b_retail"] },
  marketplace: { label: "Marketplace", functions: ["b2c_marketplace", "b2b_marketplace"] },
};

export function OwnerLinks({ q, active }: { q: FnQuery; active?: string }) {
  return <nav aria-label="Team owners" className="mb-4 flex flex-wrap gap-x-4 gap-y-2 text-xs">
    {Object.entries(owners).map(([key, owner]) =>
      <Link key={key} href={fnHref(null, q).replace("/functions", "/functions/" + key)}
        aria-current={key === active ? "page" : undefined} className="font-medium text-accent-ink hover:underline aria-current:underline">{owner.label}</Link>)}
  </nav>;
}

const teamFor = (fn: FnKey) => Object.values(owners).find(owner => owner.functions.includes(fn))!.label;
type Cause = { reason: string; owner: string; amount: number | null; action: string; due?: string; status?: string };

function staffing(daily: DodData, fn: FnKey) {
  const row = simpleRow(daily.days.map(day => daily.rows[day]![fn]));
  const amount = (key: keyof Allocation) => row.idleCost == null ? null : sumKnown(daily.allocations[fn].map(a => a[key])).sum;
  const causes: Cause[] = [];
  if (fn === "inwards") causes.push({ reason: "Receipts held on issue days", owner: "Merchandising / vendors", amount: amount("held"), action: "Check PO and invoice issues with vendors." });
  if (fn !== "b2b_retail") causes.push({ reason: "Work fell below projection", owner: "Planning / S&OP", amount: amount("volume"), action: "Review the forecast before scheduling shifts." });
  causes.push({ reason: "Extra tasks outside routine work", owner: "Requesting team", amount: amount("adhoc"), action: "Confirm who requested the work and agree staffing." });
  causes.push({ reason: "Output per person to check", owner: teamFor(fn), amount: amount("review"),
    action: "Check delays and output targets in the time study.", due: "January", status: "Planned" });
  return { fn, row, causes };
}

function Causes({ rows, title }: { rows: Cause[]; title: string }) {
  if (!rows.length) return null;
  return <div className="card mb-3 overflow-auto">
    <table className="table-base min-w-[820px]">
      <caption className="px-4 py-3 text-left font-semibold">{title}</caption>
      <thead><tr><th>Reason</th><th>Owner</th><th className="text-right">Estimated cost</th><th>Action</th><th>Due</th><th>Initial status</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.reason}>
        <td>{row.reason}</td><td>{row.owner}</td><td className="text-right tabular">{inrFull(row.amount)}</td>
        <td>{row.action}</td><td>{row.due ?? "Unconfirmed"}</td><td>{row.status ?? "To review"}</td>
      </tr>)}</tbody>
    </table>
  </div>;
}

export function OwnerCosts({ daily, functions, owner, retail, shopify, premium, q }: {
  daily: DodData; functions: FnKey[]; owner?: string; retail?: FunctionView | null;
  shopify?: FunctionView | null; premium?: number | null; q: FnQuery;
}) {
  const teams = functions.map(fn => staffing(daily, fn));
  const inventory = owner === "inventory";
  const external = owner === "planning" || owner === "merchandising" || owner === "retail-ops";
  const rows = teams.flatMap(({ fn, causes }) => causes.map(c => ({
    ...c, reason: teams.length > 1 ? FN[fn].label + " · " + c.reason : c.reason,
  }))).filter(c => !external || c.owner === owners[owner]!.label);
  const scenario = retail?.scenario;
  const other: Cause[] = [];
  if (retail) {
    other.push({ reason: "Store orders outside scheduled days", owner: "Retail ops", amount: scenario?.deltaManpower ?? null, action: "Place orders on rulebook days." },
      { reason: "Cross-zone freight", owner: "Retail ops", amount: scenario?.deltaFreight ?? null, action: "Use the home zone, or the cheaper route for East and West." });
  }
  if (shopify) {
    other.push({ reason: "Impact of courier rate changes", owner: "Logistics", amount: shopify.logisticsGap?.[0]?.rupees ?? null, action: "Renegotiate courier rates.", status: "Ongoing" },
      { reason: "Non-apparel parcels above apparel", owner: "Logistics / category", amount: premium ?? null, action: "Verify shoe billing against revised packaging." });
  }
  const coverage = inventory ? sumKnown(daily.inventory).n : Math.min(...teams.map(t => t.row.days));
  const cost = inventory ? sumKnown(daily.inventory).sum : sumAll(teams.map(t => t.row.cost));
  const needed = sumAll(teams.map(t => t.row.neededCost));
  const extra = sumAll(teams.map(t => t.row.idleCost));
  const largest = rows.filter(c => (c.amount ?? 0) > 0).sort((a, b) => b.amount! - a.amount!)[0];
  const tiles: [string, number | null][] = [
    [external ? "Warehouse work in scope" : "Team cost", cost], ["Work needed", needed], ["Extra staffing cost", extra],
  ];
  return <>
    {!owner && <div className="mb-2 text-sm font-medium">Owner · {teamFor(functions[0]!)}</div>}
    <div className="mb-3 grid gap-3 sm:grid-cols-3">
      {tiles.map(([label, amount]) => <div key={label} className="card p-4">
        <div className="text-ink-3">{label}</div><strong title={inrFull(amount)} className="text-2xl">{inr(amount)}</strong>
      </div>)}
    </div>
    <p className="mb-2 font-medium">{inventory ? "Inventory is part of support. A validated staffing target is missing."
      : largest ? `Largest amount to review with ${largest.owner} — ${largest.reason} (${inr(largest.amount)}).`
      : external ? "Review the warehouse impact with the teams below."
      : extra == null ? "Staffing data is incomplete for this period." : "No extra staffing cost recorded."}</p>
    <p className="mb-3 text-xs text-ink-3">{coverage} of {daily.days.length} days covered{teams.length > 1 && " at minimum across teams"}. Payroll estimates apply where payroll is pending. A dash means unavailable.</p>
    {retail && <p className="mb-3 text-warn">Retail owner and Malhar to check the rulebook plan and daily target. Only people present above the work needed count as extra.</p>}
    {owner === "planning" && <p className="mb-3 text-ink-3">Retail uses the store rulebook and is under review separately.</p>}
    <Causes title={external ? "Costs for this owner to review" : "Extra staffing by responsible team"} rows={rows} />
    <Causes title="Separate comparisons · may overlap with staffing or each other. A minus means lower cost." rows={other} />
    {shopify && !shopify.logisticsGap && <p className="mb-3 text-warn">Courier comparison unavailable. Check bill and baseline coverage below.</p>}
    <div className="mb-4 flex flex-wrap gap-4 text-accent-ink">
      <a href={tracker}>Weekly actions, current status and due dates ↗</a>
      {owner && functions.map(fn => <Link key={fn} href={fnHref(fn, q)}>{FN[fn].label} details</Link>)}
    </div>
    <details className="mb-3 text-ink-2">
      <summary className="cursor-pointer font-medium">How costs are assigned</summary>
      <div className="space-y-2 py-3">
        <p>Each site shares staff across channels before counting extra people each day. Short days never cancel extra days. Each person costs the site’s payroll rate for that month, or monthly salary divided by 23 when payroll is pending.</p>
        {!inventory && <p>We estimate delays from unprocessed receipts on issue days, then spread recorded extra tasks across their month. We assign the remaining cost up to the daily forecast shortfall to Planning. The warehouse reviews the balance. Each estimate uses available records only. The warehouse balance includes any missing explanations. Owners need to confirm the causes.</p>}
        {retail && <p>North to South and South to North always count as cross-zone. For East and West we compare both warehouses’ monthly freight per unit. Only the higher rate counts. Equal rates add nothing. Missing rates prevent comparison.</p>}
        {shopify && <p>Courier cost uses all billed pre-tax charges divided by forward AWBs. Each shipment uses its own month’s rate against that courier’s July–September average. Package mix requires full months.</p>}
        {[...(retail?.grey ?? []), ...(shopify?.grey ?? [])].filter(note => /freight|unpriced|zone|bill/i.test(note)).map(note => <p key={note}>{note}</p>)}
      </div>
    </details>
  </>;
}
