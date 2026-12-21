import Link from "next/link";
import { notFound } from "next/navigation";
import { FunctionsHeader } from "@/components/functions/FunctionsHeader";
import { FunctionPanel, type FnChartPoint } from "@/components/aop/functions/FunctionChart";
import { n0, Section } from "@/components/aop/processing/bits";
import { entitledUser } from "@/server/auth/grants";
import { NoAccess } from "@/components/ui";
import { dayOnDay } from "@/server/functions/dayOnDay";
import { OwnerCosts, owners } from "@/components/functions/OwnerCosts";
import { sumAll } from "@/server/functions/overviewMath";
import { FN } from "@/server/functions/sources";
import { fnWindow, functionView } from "@/server/functions/view";
import { splitByShare } from "@/server/functions/math";
import { categoryView, orderTypeView, type CategoryView } from "@/server/functions/category";
import type { Cause, FnKey, FnMode, FnSite, FunctionView, GapPart } from "@/server/functions/types";
import type { Pointers } from "@/server/functions/slaMath";
import { addDays, addMonths, monthStart, fmtDate, fmtMonth } from "@/lib/dates";
import { dayRange, fnHref, fnOfSlug, parseMode, parseSite } from "@/lib/functions";
import { heads as hc, inr } from "@/lib/format";
import { cn } from "@/lib/cn";

type SP = { site?: string; mode?: string; scenario?: string; cycle?: string; from?: string; to?: string };
export async function generateMetadata({ params }: { params: Promise<{ fn: string }> }) {
  const slug = (await params).fn;
  if (Object.hasOwn(owners, slug)) return { title: "Cost Control · " + owners[slug]!.label };
  const fn = fnOfSlug(slug);
  return { title: fn ? `Cost Control · ${FN[fn].label}` : "Cost Control" };
}
const RECEIVED: Record<FnKey, string> = { inwards: "Received", b2c_shopify: "Orders", b2c_marketplace: "Orders", b2b_retail: "Store orders", b2b_marketplace: "Orders", b2c_returns: "Returns received (packets)", b2b_returns: "Received" };
const OVERLAY: Partial<Record<FnKey, string>> = { b2c_shopify: "Within SLA", b2c_marketplace: "Within SLA", b2b_retail: "Ordered in rulebook window" };
const CAUSE: Record<Cause, string> = { plan_peak: "Idle: plan's cover for the busiest days", volume: "Idle: projected volume that did not come", held_up: "Work held up by issues", adhoc: "Ad-hoc work (outside BAU)", below_ipp: "Output per head below the norm",
  absenteeism: "Absenteeism", cross_zone: "Cross-zone freight (North / South stores)", dearer_wh: "East / West shipped from the dearer warehouse", courier_rate: "Courier rates", other: "Other" };

/** Functions › one function: volume against needed and actual manpower cost (chart first), the cost gap by cause on demand, what explains it,
 *  and the category split. Filters (site, view, cycle, Rulebook scenario) live in the query string. */
export default async function FunctionPage({ params, searchParams }: { params: Promise<{ fn: string }>; searchParams: Promise<SP> }) {
  if (!(await entitledUser("cost_control"))) return <NoAccess what="Cost Control" />;
  const [{ fn: slug }, sp] = await Promise.all([params, searchParams]);
  const fn = fnOfSlug(slug);

  const site: FnSite = parseSite(sp.site), mode: FnMode = parseMode(sp.mode);
  const rulebook = fn === "b2b_retail" && sp.scenario === "1";
  const q = { site, mode, cycle: sp.cycle, scenario: rulebook ? "1" : undefined, from: sp.from, to: sp.to };
  const range = mode === "day" ? dayRange(sp.from, sp.to) : undefined, win = fnWindow(mode, range);
  const subtitle = `${fmtDate(win.from)} to ${fmtDate(win.to)}`;
  const premium = (cats: CategoryView | null) => {
    const courier = cats?.courier;
    if (!courier || courier.unpriced || site !== "Both" || win.from !== monthStart(win.from) ||
        win.to !== addDays(addMonths(monthStart(win.to), 1), -1)) return null;
    return sumAll(win.months.map(m => courier.premium[courier.months.indexOf(m)] ?? null));
  };
  if (!fn) {
    if (!Object.hasOwn(owners, slug)) notFound();
    const owner = owners[slug]!;
    const showRetail = owner.functions.includes("b2b_retail");
    const showShopify = slug === "b2c-dispatch";
    const [daily, retail, shopify, categories] = await Promise.all([
      dayOnDay(site, win.from, win.to),
      showRetail ? functionView("b2b_retail", site, mode, range) : null,
      showShopify ? functionView("b2c_shopify", site, mode, range) : null,
      showShopify ? categoryView("b2c_shopify", site, win.months) : null,
    ]);
    return <>
      <FunctionsHeader active="overview" owner={slug} q={q} title={owner.label} subtitle={subtitle} />
      <OwnerCosts daily={daily} functions={owner.functions} owner={slug} retail={retail} shopify={shopify} premium={premium(categories)} q={q} />
    </>;
  }
  // By category needs only the window's months, so it starts with functionView instead of after it
  const wm = fnWindow("month").months; // month-view table: heads and ₹ are the month points
  const [view, cats, otypes, daily] = await Promise.all([functionView(fn, site, mode, range), categoryView(fn, site, win.months),
    mode === "month" ? orderTypeView(fn, site, wm) : Promise.resolve(null), dayOnDay(site, win.from, win.to)]);
  const href = (o: { scenario?: string }) => fnHref(fn, { ...q, ...o });

  const label = (key: string) => (mode === "day" ? fmtDate(key) : fmtMonth(key));
  const moved = rulebook && view.scenario ? new Map(view.scenario.points.map((p) => [p.key, p.received])) : null;
  const need = rulebook && view.scenario ? new Map(view.scenario.needed.map((x) => [x.key, x])) : null;
  const data: FnChartPoint[] = view.points.map((p) => ({ label: label(p.key), projected: p.projected, received: moved ? moved.get(p.key) ?? null : p.received,
    processed: p.processed, issues: p.issues, idealHeads: p.idealHeads, actualHeads: p.actualHeads, costPerUnit: p.costPerUnit, idealCostPerUnit: p.idealCostPerUnit, overlay: p.overlay, avgHeads: p.avgHeads, avgCost: p.avgCost, planHeads: p.planHeads, planCostPerUnit: p.planCostPerUnit,
    ...(need ? { neededAsIs: need.get(p.key)?.asIsHeads ?? null, neededRulebook: need.get(p.key)?.heads ?? null, asPlaced: p.received } : {}) }));

  return (
    <div className="animate-fade-in">
      <FunctionsHeader active={fn} q={q} title={FN[fn].label}
        subtitle={mode === "day" ? `${fmtDate(win.from)} to ${fmtDate(win.to)}` : "Financial year to date"} />

      <OwnerCosts daily={daily} functions={[fn]} q={q} retail={fn === "b2b_retail" ? view : null}
        shopify={fn === "b2c_shopify" ? view : null} premium={premium(cats)} />
      <details open={rulebook}>
      <summary className="cursor-pointer py-3 font-medium">How these are counted</summary>
      <div className="card mb-3 px-4 py-3">
        <FunctionPanel periodLabel={mode === "day" ? "Day" : "Month"} data={data} heads={mode === "day" ? "Heads on the floor" : "Heads on roll"}
          received={moved ? "Store orders on rulebook days" : RECEIVED[fn]} overlay={OVERLAY[fn] ?? null} />
        {fn === "b2b_retail" && view.scenario && (
          <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-line pt-3 text-[12.5px]">
            <div className="seg" role="group" aria-label="Rulebook scenario">
              <Link href={href({ scenario: undefined })} scroll={false} data-on={!rulebook} className="seg-item">As is</Link>
              <Link href={href({ scenario: "1" })} scroll={false} data-on={rulebook} className="seg-item">Rulebook followed</Link>
            </div>
            {rulebook && <Scenario s={view.scenario} />}
          </div>
        )}
        {view.summary.length > 0 && (
          <div className="mt-3 space-y-1 border-t border-line pt-3 text-[13px] text-ink-2">{view.summary.map((s) => <p key={s}>{s}</p>)}</div>
        )}
      </div>

      <div className="space-y-3">
        <Section open title="Net staffing difference · short days offset extra days" sub="Actual cost against cost at needed heads, by cause"
          summary={<GapNet parts={view.manpowerGap} />}>
          <GapTable title="Manpower" parts={view.manpowerGap} />
          {view.logisticsGap && <GapTable title="Freight" parts={view.logisticsGap} />}
        </Section>
        <Section title="SLA and team size" sub="What the SLA costs and what a smaller team would miss"><div className="px-4 pb-3"><CostPointers fn={fn} p={view.pointers} prepack={view.prepack} /></div></Section>
        {(view.explain.notes.length > 0 || view.explain.adhoc.length > 0 || view.explain.sharedTeam) && <Explain e={view.explain} />}
        {cats && <Categories c={cats} fn={fn} />}
        {otypes && <OrderTypes items={otypes} points={view.points} />}
        <Section title="How these are counted"><Definitions />{view.grey.map(note => <p className="px-4 pb-2 text-xs" key={note}>{note}</p>)}</Section>
      </div>
      </details>
    </div>
  );
}

/** As is vs rulebook followed: the most heads the store orders needed in any period, and ₹ summed over periods with both figures. */
function Scenario({ s }: { s: NonNullable<Awaited<ReturnType<typeof functionView>>["scenario"]> }) {
  // heads: the as-placed peak period and the rulebook-days heads of that same period; ₹ summed over periods with both
  const peak = s.needed.filter((x) => x.asIsHeads != null).reduce<(typeof s.needed)[number] | null>((a, x) => (a && a.asIsHeads! >= x.asIsHeads! ? a : x), null);
  const both = s.needed.filter((x) => x.asIsCost != null && x.cost != null);
  const asIs = both.length ? both.reduce((a, x) => a + x.asIsCost!, 0) : null, rb = both.length ? both.reduce((a, x) => a + x.cost!, 0) : null;
  const lm = (x: number) => `${inr(Math.abs(x))} ${x >= 0 ? "less" : "more"}`;
  return (
    <span className="tabular text-ink-2">
      Store-order heads, as placed: {hc(peak?.asIsHeads)}{peak ? ` in ${fmtMonth(peak.key)}` : ""}, {inr(asIs)}. On rulebook days: {hc(peak?.heads)}, {inr(rb)}
      <span className="block">
        Sized to the peak: {s.deltaManpower == null ? "—" : `${lm(s.deltaManpower)}${s.manpowerPerUnit == null ? "" : ` (₹${Math.abs(s.manpowerPerUnit).toFixed(2)} per unit)`}`}
        {" · "}Cross-zone freight: {s.deltaFreight != null ? lm(s.deltaFreight) : s.freightMissing ? `not available for ${s.freightMissing}` : "—"}
      </span>
    </span>
  );
}

/** Events, ad-hoc work outside BAU and the shared-team pattern: what the gap's "output per head" part is made of, where it is known. */
function Explain({ e }: { e: Awaited<ReturnType<typeof functionView>>["explain"] }) {
  return (
    <Section title="What explains the gap" sub="From the justification workbook">
      {(e.notes.length > 0 || e.sharedTeam) && (
        <ul className="list-disc space-y-1 py-3 pl-9 pr-4 text-[12.5px] text-ink-2">
          {e.notes.map((x) => <li key={x.site + x.month + x.note}><span className="text-ink-4">{x.site} · {fmtMonth(x.month)}: </span>{x.note}</li>)}
          {e.sharedTeam && <li>{e.sharedTeam}</li>}
        </ul>
      )}
      {e.adhoc.length > 0 && (
        <table className="table-base">
          <thead><tr><th>Ad-hoc work</th><th>Site · month</th><th className="text-right">Man-days</th><th className="text-right">₹</th><th className="text-right">Of the unexplained gap</th></tr></thead>
          <tbody>{e.adhoc.map((a, i) => (
            <tr key={i}>
              <td>{a.task}{a.dates && <span className="ml-2 text-[11px] text-ink-4">{a.dates}</span>}{a.note && <span className="block text-[11px] text-ink-4">{a.note}</span>}</td>
              <td className="tabular">{a.site} · {fmtMonth(a.month)}</td>
              <td className="text-right tabular">{n0(a.manDays)}</td>
              <td className="text-right tabular">{inr(a.rupees)}</td>
              <td className="text-right tabular">{a.covers == null ? "—" : `${a.covers.toFixed(0)} %`}</td>
            </tr>
          ))}</tbody>
        </table>
      )}
    </Section>
  );
}

/** The manpower gap's net (actual − needed), shown on the collapsed section bar. */
function GapNet({ parts }: { parts: GapPart[] }) {
  const known = parts.filter((p) => p.rupees != null);
  if (!known.length) return null;
  const net = Math.round(known.reduce((a, p) => a + p.rupees!, 0));
  return <span className="tabular text-white/85">Manpower {net >= 0 ? "over" : "under"} needed by {inr(Math.abs(net))}</span>;
}

function GapTable({ title, parts }: { title: string; parts: GapPart[] }) {
  const rows = [...parts.filter((p) => p.cause !== "other"), ...parts.filter((p) => p.cause === "other")];
  return (
    <table className="table-base">
      <thead><tr><th>{title}</th><th className="text-right">₹</th><th>Note</th></tr></thead>
      <tbody>{rows.map((p) => {
        const r = p.rupees == null ? null : Math.round(p.rupees) || 0; // whole rupees before sign and colour (no red "+₹0")
        return (
          <tr key={p.cause}>
            <td>{CAUSE[p.cause]}</td>
            <td className={cn("text-right tabular", r == null ? "text-ink-4" : r > 0 ? "text-bad" : r < 0 ? "text-ok" : "text-ink-3")}>{inr(r, { sign: true })}</td>
            <td className="text-ink-3">{p.note}</td>
          </tr>
        );
      })}</tbody>
    </table>
  );
}

/** By category, month on month: share of units (top apparel categories, then the non-apparel long tail), long-tail share of shipments, inward hours. */
function Categories({ c, fn }: { c: CategoryView; fn: FnKey }) {
  const pc = (x: number | null) => (x == null ? "—" : `${x.toFixed(1)} %`);
  const head = (first: string) => <thead><tr><th>{first}</th>{c.months.map((m) => <th key={m} className="text-right">{fmtMonth(m)}</th>)}</tr></thead>;
  const ltStart = c.units.findIndex((u) => u.longTail);
  return (
    <Section title="By category">
      <table className="table-base">
        {head("Category · % of units")}
        <tbody>
          {c.units.map((u, i) => (
            <tr key={u.category} className={cn(i === ltStart && "border-t-2 border-line")}>
              <td>{i === ltStart && <span className="mr-2 text-[11px] uppercase text-ink-4">Long tail</span>}{u.category}</td>
              {u.values.map((v, j) => <td key={j} className="text-right tabular" title={n0(v)}>{pc(c.total[j] ? (100 * (v ?? 0)) / c.total[j]! : null)}</td>)}
            </tr>
          ))}
          <tr className="font-medium"><td>Units</td>{c.total.map((t, j) => <td key={j} className="text-right tabular">{n0(t)}</td>)}</tr>
        </tbody>
      </table>
      {c.shipments && (
        <table className="table-base">
          {head("Shipments holding · % of shipments")}
          <tbody>{c.shipments.map((r, i) => (
            <tr key={r.category} className={cn(i === 0 && "font-medium")}><td>{r.category}</td>{r.values.map((v, j) => <td key={j} className="text-right tabular">{pc(v)}</td>)}</tr>
          ))}</tbody>
        </table>
      )}
      {c.courier && (
        <table className="table-base">
          <thead><tr><th>Package mix · pre-tax ₹ per billed forward AWB</th>{c.courier.months.map((m) => <th key={m} className="text-right">{fmtMonth(m)}</th>)}</tr></thead>
          <tbody>
            {c.courier.rows.map((r) => (
              <tr key={r.grp}><td>{r.grp}{r.grp === "Winterwear" && <span className="ml-2 text-[11px] text-ink-4">apparel, for comparison</span>}</td>
                {r.perShip.map((v, j) => <td key={j} className="text-right tabular" title={`${n0(r.ships[j])} shipments · ${r.kg[j] == null ? "—" : r.kg[j]!.toFixed(2)} kg charged`}>
                  {v == null ? "—" : `₹${v.toFixed(0)}`}<span className="ml-1.5 text-[11px] text-ink-4">{r.kg[j] == null ? "" : `${r.kg[j]!.toFixed(1)} kg`}</span></td>)}</tr>
            ))}
            <tr className="font-medium"><td>Long tail over apparel, same courier</td>{c.courier.premium.map((v, j) => <td key={j} className="text-right tabular" title={`${n0(c.courier!.premiumShips[j])} long-tail shipments`}>{inr(v)}</td>)}</tr>
          </tbody>
        </table>
      )}
      {c.courier && <p className="px-4 pb-3 pt-1 text-[11.5px] text-ink-4">Per-AWB courier bills, pre-tax, RTO included, both sites. Shadowfax's main forward bill has no AWBs and is left out.{c.courier.unpriced ? ` ${n0(c.courier.unpriced)} long-tail shipments are unpriced (no apparel-only parcels with that courier).` : ""}</p>}
      {c.issues && (
        <table className="table-base">
          {head("Factory issues (issue tracker, to Oct) · qty per 100 units put away")}
          <tbody>{c.issues.map((r, i) => (
            <tr key={r.category} className={cn(i === 0 && "font-medium")}><td>{r.category}</td>{r.values.map((v, j) => <td key={j} className="text-right tabular">{v == null ? "—" : v.toFixed(1)}</td>)}</tr>
          ))}</tbody>
        </table>
      )}
    </Section>
  );
}

/** B2B Retail by order type: the window's heads and ₹ (from the month points) split by each order type's share of items dispatched. */
function OrderTypes({ items, points }: { items: Record<string, Record<string, number>>; points: FunctionView["points"] }) {
  const months = Object.keys(items), last = months.length > 1 ? months[months.length - 2] : months[0];
  const inWin = points.filter((p) => items[p.key] || items[p.key.slice(0, 7) + "-01"]);
  const heads = inWin.filter((p) => p.actualHeads != null), costs = inWin.filter((p) => p.actualCost != null);
  const win: Record<string, number> = {};
  for (const m of months) for (const [g, v] of Object.entries(items[m])) win[g] = (win[g] ?? 0) + v;
  const rows = splitByShare(win, heads.length ? heads.reduce((a, p) => a + p.actualHeads!, 0) / heads.length : null, costs.length ? costs.reduce((a, p) => a + p.actualCost!, 0) : null);
  return (
    <Section title="By order type">
      <table className="table-base">
        <thead><tr><th>Order type</th><th className="text-right">Items · {fmtMonth(last)}</th><th className="text-right">Items · window</th><th className="text-right">Share</th>
          <th className="text-right">Heads</th><th className="text-right">₹</th><th className="text-right">₹ per item</th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.group}><td>{r.group}</td><td className="text-right tabular">{n0(items[last][r.group] ?? 0)}</td><td className="text-right tabular">{n0(r.items)}</td>
            <td className="text-right tabular">{r.share == null ? "—" : `${(100 * r.share).toFixed(1)} %`}</td>
            <td className="text-right tabular">{hc(r.heads)}</td><td className="text-right tabular">{inr(r.rupees)}</td>
            <td className="text-right tabular">{r.perItem == null ? "—" : `₹${r.perItem.toFixed(2)}`}</td></tr>
        ))}</tbody>
      </table>
    </Section>
  );
}

const SLA_RULE: Record<FnKey, string> = { inwards: "gate entry → putaway within 24 h", b2c_shopify: "dispatched by the cutoff, about 4–5 h after the order", b2c_marketplace: "dispatched by each marketplace's TAT deadline",
  b2b_retail: "handed over by the handover deadline", b2b_marketplace: "no TAT; capacity 5,000 items a day", b2c_returns: "received → processed within 2 days", b2b_returns: "received → processed within 2 days" };

const pct = (x: number) => `${Math.round(100 * x)} %`;
/** "As run: 20 % of returns processed the same day, 72 % by 24 h, 90 % by 48 h (current row below)." */
const asRunLine = (p: Pointers, what: string) => {
  const t = p.asRun;
  if (!t) return `No processing times for these ${what} this period; the current row is the 48 h SLA.`;
  return `As run: ${pct(t[0]!.share)} of ${what} processed the same day, ${pct(t[1]!.share)} by 24 h, ${pct(t[2]!.share)} by 48 h (current row below).`;
};

/** Why each function is staffed as it is (Malhar M, 25 Nov 2026), under the SLA line. */
const WHY: Partial<Record<FnKey, (p: Pointers) => string>> = {
  b2c_shopify: () => "Shopify has 4 dispatch cutoffs a day, so an order gets about 4–5 hours to ship (the median order ships in 2–3 hours, as of 25 Nov). The load is lopsided: about half the day's orders (47–49 % in the 30 days to 25 Nov) come in between 4 PM and midnight for the 2 AM cutoff, so the evening and night shifts carry the peak. The table sizes a whole day's team; a looser SLA would let it spread the peaks.",
  b2c_marketplace: (p) => `Marketplace SLAs are set by each marketplace and are not ours to trade off. The ${p.actual.heads == null ? "" : `${hc(p.actual.heads)} `}heads a day on the floor are what it takes to make every cutoff.`,
  b2c_returns: (p) => `${asRunLine(p, "returns")} The clock covers receiving, QC, processing, SPF, WPR and putaway, so most returns finish the next day. The team is staffed to the projection and run on processing output, not same-day clearing.`,
  b2b_returns: (p) => `${p.asRun ? asRunLine(p, "store returns") : "Until the Retail Return Tool is connected, the team is taken as sized for 20 % within 24 h and 80 % within 48 h (current row below)."} The time covers receiving, QC, processing, WPR and putaway.`,
  inwards: () => "Space: running the warehouse at 75–80 % space utilisation would lift putaway output per head, since putters lose less time finding space. Today box management takes people only to create space; that work falls away once utilisation is in range.",
};

/** Where cost can come down (Malhar M, 25 Nov 2026): SLA → why it is staffed so → actual → a team at the projected average day → what it misses when volume runs above → heads by SLA. */
function CostPointers({ fn, p, prepack }: { fn: FnKey; p: Pointers; prepack: string[] }) {
  const rs = (x: number | null) => (x == null ? "—" : `₹${x.toFixed(2)}`);
  const cur = p.byTat.find((t) => t.current)?.rupees ?? null;
  return (
    <div className="pt-3 text-[13px] text-ink-2">
      <ul className="list-disc space-y-1 pl-5">
        <li><span className="font-medium">SLA</span> ({SLA_RULE[fn]}): {p.sla.pct == null ? (fn === "b2b_marketplace" ? "not measured" : "no data for this period") : `${p.sla.pct.toFixed(1)} % on time, ${n0(p.sla.missed)} of ${n0(p.sla.judged)} units missed it`}.</li>
        {WHY[fn] && <li>{WHY[fn]!(p)}</li>}
        <li><span className="font-medium">Actual cost</span> (days with attendance): {hc(p.actual.heads)} heads a day, {inr(p.actual.rupees)}, {rs(p.actual.perUnit)} per unit.</li>
        {p.team && (
          <li><span className="font-medium">{fn === "b2b_marketplace" ? "A team sized to 5,000 items a day" : "A team at the projected average day"}</span>: {hc(p.team.heads)} heads a day would cost {inr(p.team.rupees)} ({rs(p.team.perUnit)} per unit)
            {p.team.saving != null && <>, <span className={p.team.saving > 0 ? "font-medium text-ok" : "text-warn"}>{inr(Math.abs(p.team.saving))} {p.team.saving > 0 ? "less" : "more"}</span> than actual</>}.</li>
        )}
        {p.above && (
          <li><span className="font-medium">When volume runs above it</span>: on {n0(p.above.exceedDays)} days volume was above that team's capacity; holding the team, about {n0(p.above.breachUnits)} units ({p.above.pct == null ? "—" : `${p.above.pct.toFixed(1)} %`}) {fn === "b2b_marketplace" ? "would not be cleared the same day" : fn === "b2b_returns" ? "would miss the 48 h limit" : "would miss the SLA"}. Cost stays the same; the excess becomes breaches.</li>
        )}
        {prepack.map((x) => <li key={x}><span className="font-medium">Pre-packs</span>: {x}</li>)}
      </ul>
      {p.byTat.length > 0 && (
        <div className="mt-2.5 overflow-x-auto">
          <table className="table-base max-w-[680px]">
            <thead><tr><th>If the SLA were</th><th className="text-right">Heads a day to hold it</th><th className="text-right">₹ over this period</th><th className="text-right">Against the current SLA</th></tr></thead>
            <tbody>{p.byTat.map((t) => {
              const d = t.rupees == null || cur == null || t.current ? null : Math.round(t.rupees - cur);
              return (
                <tr key={t.label} className={t.current ? "font-medium" : undefined}>
                  <td>{t.label}{t.current && <span className="ml-1.5 text-[11px] text-ink-4">{fn === "b2c_shopify" ? "current · whole-day view of the 4–5 h cutoffs" : p.asRun ? "current · as run" : "current"}</span>}</td>
                  <td className="text-right tabular">{hc(t.heads)}</td>
                  <td className="text-right tabular">{inr(t.rupees)}</td>
                  <td className={cn("text-right tabular", d == null ? "text-ink-4" : d < 0 ? "text-ok" : d > 0 ? "text-bad" : "text-ink-3")}>{!d ? "—" : `${inr(Math.abs(d))} ${d < 0 ? "less" : "more"}`}</td>
                </tr>
              );
            })}</tbody>
          </table>
          <p className="mt-1 text-[11.5px] text-ink-4">{p.scale != null && `Heads at this team's own output per head (${(1 / p.scale).toFixed(2)} × the IPP norm).`}</p>
        </div>
      )}
    </div>
  );
}

function Definitions() {
  return (
    <ul className="list-disc space-y-1 py-3 pl-9 pr-4 text-[12.5px] text-ink-2">
      <li>Net difference uses actual minus needed across the period. A minus is a saving.</li>
      <li>Ad-hoc ₹ is taken out of "Output per head against the norm".</li>
      <li>Heads to hold an SLA: the smallest steady team that clears the oldest work first and gets 95 % of units within the SLA. A longer SLA spreads the peaks, so fewer heads.</li>
      <li>By category: share of units put away (inwards, returns) or dispatched. Long tail is non-apparel.</li>
      <li>By order type: heads and ₹ split by each type's share of items.</li>
    </ul>
  );
}
