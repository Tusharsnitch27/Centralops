import { notFound } from "next/navigation";
import { FunctionsHeader } from "@/components/functions/FunctionsHeader";
import { FunctionPanel, type FnChartPoint } from "@/components/aop/functions/FunctionChart";
import { n0, Section } from "@/components/aop/processing/bits";
import { costScopeOf } from "@/server/auth/grants";
import { seesFn } from "@/server/auth/scope";
import { requireUser } from "@/server/auth";
import { NoAccess } from "@/components/ui";
import { dayOnDay } from "@/server/functions/dayOnDay";
import { OwnerCosts } from "@/components/functions/OwnerCosts";
import { StoreFreight } from "@/components/functions/StoreFreight";
import { FreightStrip } from "@/components/functions/FreightStrip";
import { freightCost } from "@/server/functions/freight";
import { OwnerTrend } from "@/components/functions/OwnerTrend";
import { GapTable, SlaTable } from "@/components/functions/methodology";
import { sumAll } from "@/server/functions/overviewMath";
import { FN } from "@/server/functions/sources";
import { fnWindow, functionView } from "@/server/functions/view";
import { splitByShare } from "@/server/functions/math";
import { categoryView, orderTypeView, type CategoryView } from "@/server/functions/category";
import type { FnKey, FnMode, FnSite, FunctionView } from "@/server/functions/types";
import { addDays, addMonths, monthStart, fmtDate, fmtMonth } from "@/lib/dates";
import { dayRange, fnHref, fnOfSlug, OWNERS, parseMode, parseSite } from "@/lib/functions";
import { heads1 as hc, inr } from "@/lib/format";
import { cn } from "@/lib/cn";

type SP = { site?: string; mode?: string; cycle?: string; from?: string; to?: string };
export async function generateMetadata({ params }: { params: Promise<{ fn: string }> }) {
  const slug = (await params).fn;
  if (Object.hasOwn(OWNERS, slug)) return { title: "Cost Control · " + OWNERS[slug]!.label };
  const fn = fnOfSlug(slug);
  return { title: fn ? `Cost Control · ${FN[fn].label}` : "Cost Control" };
}
const RECEIVED: Record<FnKey, string> = { inwards: "Received", b2c_shopify: "Orders", b2c_marketplace: "Orders", b2b_retail: "Store orders placed", b2b_marketplace: "Orders", b2c_returns: "Returns received (packets)", b2b_returns: "Received" };
const OVERLAY: Partial<Record<FnKey, string>> = { b2c_shopify: "Within SLA", b2c_marketplace: "Within SLA", b2b_retail: "Ordered in rulebook window" };

/** Functions › one function: team cost against the staff cost of the projected volume (tiles, trend, who answers for the difference), then what explains it,
 *  and the category split. Filters (site, view, cycle) live in the query string. */
export default async function FunctionPage({ params, searchParams }: { params: Promise<{ fn: string }>; searchParams: Promise<SP> }) {
  const [{ fn: slug }, sp, scope] = await Promise.all([params, searchParams, requireUser().then((u) => costScopeOf(u.id))]);
  const fn = fnOfSlug(slug), only = scope.full ? undefined : scope.fns; // a function owner: their pages, no links to the rest
  if (fn ? !seesFn(scope, fn) : !scope.full) return <NoAccess what={fn ? `${FN[fn].label} costs` : "Cost Control"} />;

  const site: FnSite = parseSite(sp.site), mode: FnMode = parseMode(sp.mode);
  const q = { site, mode, cycle: sp.cycle, from: sp.from, to: sp.to };
  const range = mode === "day" ? dayRange(sp.from, sp.to) : undefined, win = fnWindow(mode, range);
  const subtitle = `${fmtDate(win.from)} to ${fmtDate(win.to)}`;
  const premium = (cats: CategoryView | null) => {
    const courier = cats?.courier;
    if (!courier || courier.unpriced || site !== "Both" || win.from !== monthStart(win.from) ||
        win.to !== addDays(addMonths(monthStart(win.to), 1), -1)) return null;
    return sumAll(win.months.map(m => courier.premium[courier.months.indexOf(m)] ?? null));
  };
  if (!fn) {
    if (!Object.hasOwn(OWNERS, slug)) notFound();
    const owner = OWNERS[slug]!;
    const showRetail = owner.functions.includes("b2b_retail");
    const showShopify = slug === "b2c-dispatch";
    const [daily, retail, shopify, categories, freights] = await Promise.all([
      dayOnDay(site, win.from, win.to),
      showRetail ? functionView("b2b_retail", site, mode, range) : null,
      showShopify ? functionView("b2c_shopify", site, mode, range) : null,
      showShopify ? categoryView("b2c_shopify", site, win.months) : null,
      Promise.all(owner.functions.map(async (k) => ({ k, f: await freightCost(k, site, win.months) }))),
    ]);
    return <>
      <FunctionsHeader active="overview" owner={slug} q={q} title={owner.label} subtitle={subtitle} />
      <OwnerCosts daily={daily} functions={owner.functions} owner={slug} retail={retail} shopify={shopify} premium={premium(categories)} q={q}
        trend={owner.functions.length ? <><OwnerTrend daily={daily} functions={owner.functions} mode={mode} />{!owner.external && freights.map(({ k, f }) => f && <FreightStrip key={k} f={f} fn={k} label={FN[k].label} />)}</> : null} />
    </>;
  }
  // By category needs only the window's months, so it starts with functionView instead of after it
  const wm = fnWindow("month").months; // month-view table: heads and ₹ are the month points
  const [view, cats, otypes, daily, freight] = await Promise.all([functionView(fn, site, mode, range), categoryView(fn, site, win.months),
    mode === "month" ? orderTypeView(fn, site, wm) : Promise.resolve(null), dayOnDay(site, win.from, win.to), freightCost(fn, site, win.months)]);

  const label = (key: string) => (mode === "day" ? fmtDate(key) : fmtMonth(key));
  const lg = new Map(freight?.months.map((m) => [m.month, m])); // carriers bill by month: a day shows its month's rate
  const data: FnChartPoint[] = view.points.map((p) => { const b = lg.get(`${p.key.slice(0, 7)}-01`), f = fn === "b2b_retail" && b?.from ? undefined : b; return { label: label(p.key), projected: p.projected, received: p.received,
    processed: p.processed, issues: p.issues, idealHeads: p.idealHeads, actualHeads: p.actualHeads, costPerUnit: p.costPerUnit, idealCostPerUnit: p.idealCostPerUnit, overlay: p.overlay, roster: p.roster, planCost: p.planCost, actualCost: p.actualCost, planHeads: p.planHeads, planCostPerUnit: p.planCostPerUnit,
    lgFwd: f?.fwd, lgRto: f?.rto, lgRet: f?.ret, lgTotal: f?.total, lgFrom: f?.from ? fmtMonth(f.from) : null }; });

  const sla = <Section open title="SLA and team size" sub="What is measured now, and the team a different SLA would need"><SlaTable fn={fn} p={view.pointers} />
          {view.prepack.map((x) => <p key={x} className="px-4 pb-2.5 text-[12.5px] text-ink-2">Pre-packs: {x}</p>)}</Section>;

  return (
    <div className="animate-fade-in">
      <FunctionsHeader active={fn} q={q} only={only} title={FN[fn].label}
        subtitle={mode === "day" ? `${fmtDate(win.from)} to ${fmtDate(win.to)}` : "Financial year to date"} />

      <nav aria-label="On this page" className="sticky top-14 z-20 -mx-1 mb-3 flex flex-wrap gap-1.5 bg-canvas px-1 py-2 text-[12.5px]">
        {(fn === "b2b_retail" ? [["trend", "Trend"], ["freight", "Store freight"], ["sla", "SLA and team size"], ["causes", "Who answers"]]
          : [...(freight ? [["logistics", "Logistics cost"]] : []), ["trend", "Trend"], ["causes", "Who answers"], ["sla", "SLA and details"]]).map(([id, name]) => <a key={id} href={`#${id}`} className="rounded-full border border-line bg-surface px-3 py-1 text-ink-2 transition-colors hover:border-ink-3 hover:text-ink">{name}</a>)}
      </nav>
      <OwnerCosts daily={daily} functions={[fn]} q={q} linked={!only} retail={fn === "b2b_retail" ? view : null}
        shopify={fn === "b2c_shopify" ? view : null} premium={premium(cats)} trend={(work) =>
          <>{freight && fn !== "b2b_retail" && <FreightStrip f={freight} fn={fn} linked={!only} />}
          <section id="trend" aria-label="Trend" className="card mb-3 scroll-mt-28 px-4 py-3">
            <FunctionPanel periodLabel={mode === "day" ? "Day" : "Month"} data={data} heads="People a day" received={RECEIVED[fn]} overlay={OVERLAY[fn] ?? null} overlayOff={fn === "b2b_retail"} freight={freight} costChart={fn !== "b2b_retail"} />
          </section>
          {fn === "b2b_retail" ? <StoreFreight site={site} window={win.months}>{work}<div id="sla" className="mb-3 scroll-mt-28">{sla}</div></StoreFreight> : work}</>} />

      <div id={fn === "b2b_retail" ? undefined : "sla"} className="scroll-mt-28 space-y-3">
        {fn !== "b2b_retail" && sla}
        {view.logisticsGap && fn !== "b2b_retail" && <Section title="Freight difference" sub={`Freight only. Not part of staffing${view.crossZone?.missing ? `. No carrier bill for ${view.crossZone.missing}` : ""}`}><GapTable title="Cause" parts={view.logisticsGap} /></Section>}
        {(view.explain.notes.length > 0 || view.explain.adhoc.length > 0 || view.explain.sharedTeam) && <Explain e={view.explain} />}
        {cats && <Categories c={cats} fn={fn} />}
        {otypes && <OrderTypes items={otypes} points={view.points} />}
      </div>
    </div>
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
          <th className="text-right">People a day</th><th className="text-right">₹</th><th className="text-right">₹ per item</th></tr></thead>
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

