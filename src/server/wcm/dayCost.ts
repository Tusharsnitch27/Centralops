import { addDays, addMonths, fmtDate, today } from "@/lib/dates";
import { monthlyPay } from "../functions/costBase";
import "server-only";
import { q } from "../db";
import { currentSnapshot } from "./queries";
import { otState, perDe, priceUnits, recurringMonth, splitDay, type CostLine, type MonthRate } from "./dayMath";

/**
 * Estimated cost of doing business per day, per site or Both. Every line names how it was priced and from which month:
 *  manpower     attendance × booked site rate (OT inside), else the salary master ÷ 23
 *  OT           only for sites without booked payroll; ₹0 only when the attendance feed covered the day and reported none
 *  warehousing  the month's booked heads ÷ calendar days; a head not booked yet uses its recurring level (recurringMonth), one-offs left out
 *  packaging    measured packages × rate — Both only
 *  freight      — Both only. Shipments × the latest bill's rate up to that month, per carrier (B2B: per carrier × site):
 *               B2C is all-in (forward + RTO + returns ÷ forward AWBs) × forward AWBs, so B2C returns are never priced again;
 *               Q-Com apart; B2B forward per LR; fixed vehicles and marketplace trucks spread over the month; store returns
 *               per LR picked up. Shipments with no comparable rate are counted as unpriced, never ₹0.
 * Booked months replace the estimate in the monthly view, and booked courier views keep matching-month rates only.
 */
export type DaySite = "South" | "North" | "Both";
const B2C_FN = ["B2C Forward", "B2C Return"], B2B_FN = ["B2B Forward", "B2B Return"];
const daysIn = (m: string) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).getUTCDate();
const monthOf = (d: string) => `${d.slice(0, 7)}-01`;
const mon = (m: string) => new Date(`${m}T00:00:00Z`).toLocaleDateString("en-IN", { month: "short", year: "2-digit", timeZone: "UTC" });
const mons = (ms: string[]) => [...new Set(ms.map(mon))].join(", ");
/** B2B feed vendor → LR and RVP bill partner */
const partnerOf = (v: string) => (/mudita/i.test(v) ? "Mudita" : /movemate/i.test(v) ? "Movemate" : /bluedart/i.test(v) ? "Bluedart" : /ekart/i.test(v) ? "Ekart" : v);
/** LRs of a store opening, ad-hoc run, full truck or own vehicle say nothing about an ordinary dispatch's rate */
const ONE_OFF_LR = "nso|ad-?hoc|ftl|transfer|own vehicle|(^|[^a-z])ist([^a-z]|$)|hq";
const HYPER = "Blitz Hyperlocal (Q-Com)";
/** working-file courier names ↔ shipment feed vendor names */
export const courierOf = (vendor: string) => (/blitz|bigshort/i.test(vendor) ? "Blitz" : /ekart|instakart/i.test(vendor) ? "Ekart" : /shiprocket|bigfoot/i.test(vendor) ? "Shiprocket"
  : /bluedart/i.test(vendor) ? "Bluedart" : /delhivery/i.test(vendor) ? "Delhivery" : /^shadowfax$/i.test(vendor) ? "Shadowfax" : /prozo/i.test(vendor) ? "Prozo" : null);

export async function dayCost(from: string, to: string, site: DaySite) {
  const sites: ("South" | "North")[] = site === "Both" ? ["South", "North"] : [site];
  const months: string[] = [];
  for (let m = monthOf(from); m <= to; m = addMonths(m, 1)) months.push(m);
  if (!months.length) return [];
  const back10 = addDays(from, -10); // earlier days price a day whose courier feed is not in yet
  const snap = await currentSnapshot();
  const [{ monthCost }, mp, rates, ot, wh, vol, pkg, ships, b2cBill, lrRates, rvpBill, aopBill, qcVol, otRuns] = await Promise.all([
    monthlyPay(sites, months, to),
    q<{ day: string; site: string; fn: string | null; de: number }>(
      `select d.day::text as day, sm.warehouse as site, fm.department as fn, sum(d.heads)::float8 as de from mp_daily d
         join mp_site_map sm on sm.site = d.site and sm.warehouse = any($3::text[]) left join mp_func_map fm on fm.func = d.func
        where d.day between $1 and $2 group by 1, 2, 3`, [from, to, sites]),
    q<{ site: string; effective_from: string; monthly_salary: number; days_basis: number; ot_hourly: number | null; note: string | null }>(
      `select site, effective_from::text, monthly_salary::float8, days_basis, ot_hourly::float8, note from wcm_mp_rate order by effective_from`),
    q<{ day: string; site: string; hours: number; pending: number }>(
      `select o.day::text as day, sm.warehouse as site, sum(o.approved_hours)::float8 as hours, sum(o.pending_hours)::float8 as pending from mp_ot_daily o
         join mp_site_map sm on sm.site = o.site and sm.warehouse = any($3::text[])
        where o.day between $1 and $2 group by 1, 2`, [from, to, sites]),
    snap ? q<{ period: string; site: string; head: string; amount: number | null }>(
      `select period::text as period, site, head, amount::float8 as amount from wcm_source_line where snapshot_id = $1 and basis = 'actual' and family = 'warehousing'
         and site = any($2::text[])`, [snap.id, sites]) : Promise.resolve([]),
    q<{ day: string; stream: string; event: string; qty: number }>(
      `select day::text as day, stream, event, sum(qty)::float8 as qty from wcm_stage_output where day between $1 and $2 and site = any($3::text[])
         and event in ('dispatched', 'shipments') group by 1, 2, 3`, [back10, to, sites]),
    q<{ day: string; b2b: boolean; amount: number }>(
      `select u.day::text as day, u.package_type ilike '%B2B%' as b2b, sum(u.packages * r.rate)::float8 as amount from pkg_usage_daily u
         join lateral (select rate from pkg_rates r where r.package_type = u.package_type and r.effective_from <= u.day order by effective_from desc limit 1) r on true
        where u.day between $1 and $2 group by 1, 2`, [from, to]),
    q<{ day: string; site: string; b2b: boolean; qcom: boolean; kind: string; vendor: string; n: number }>(
      `select day::text as day, warehouse as site, channel like 'B2B%' as b2b, channel = 'Q-Com' as qcom, split_part(metric, ':', 1) as kind, substr(metric, strpos(metric, ':') + 1) as vendor, sum(qty)::float8 as n
         from aop_channel_volume where family = 'logistics' and metric like '%:%' and day between $1 and $2 group by 1, 2, 3, 4, 5, 6`, [back10, to]),
    q<{ courier: string; month: string; cost: number; awbs: number | null }>(
      `select courier, month::text as month, sum(cost)::float8 as cost, sum(awbs) filter (where type = 'FWD')::float8 as awbs from lg_b2c_month group by 1, 2`),
    q<MonthRate>(`select partner || '|' || site as key, month::text as month, (sum(freight) / nullif(count(freight), 0))::float8 as rate
         from lg_b2b_lr where coalesce(category, '') !~* $1 group by 1, 2`, [ONE_OFF_LR]),
    q<{ partner: string; month: string; flow: string; amount: number; lrs: number | null }>(
      `select partner, month::text as month, flow, sum(amount)::float8 as amount, sum(lrs)::float8 as lrs from lg_rvp_month where amount is not null group by 1, 2, 3`),
    q<{ item: string; month: string; amount: number }>(
      `select i.name as item, v.period::text as month, v.actual::float8 as amount from aop_items i join aop_sections s on s.id = i.section_id join aop_sections f on f.id = s.parent_id and f.name ilike 'logistics%'
         join aop_cycles c on c.id = i.cycle_id and c.status = 'active' join aop_period_values v on v.item_id = i.id where v.actual > 0`),
    q<{ vendor: string; month: string; n: number }>(
      `select substr(metric, 11) as vendor, date_trunc('month', day)::date::text as month, sum(qty)::float8 as n from aop_channel_volume
        where family = 'logistics' and channel = 'Q-Com' and metric like 'shipments:%' group by 1, 2`),
    // a finished attendance pull that read OT for the day, started after the day ended (IST)
    q<{ from: string; to: string; ran: string }>(
      `select from_date::text as from, to_date::text as to, (started_at at time zone 'Asia/Kolkata')::date::text as ran from mp_sync_runs where status = 'ok' and message ~ '[0-9]+ OT rows'`),
  ]);

  const days: string[] = [];
  for (let d = from; d <= to; d = new Date(Date.parse(`${d}T00:00:00Z`) + 864e5).toISOString().slice(0, 10)) days.push(d);
  const salaryOn = (s: string, d: string) => rates.filter((r) => r.site === s && r.effective_from <= d).at(-1) ?? null;

  const b2cRates: MonthRate[] = b2cBill.map((r) => ({ key: r.courier, month: r.month, rate: r.awbs ? r.cost / r.awbs : null }));
  // Q-Com couriers bill per month only: AOP booked amount ÷ the feed's shipments of the same month
  const qcRates: MonthRate[] = qcVol.map((v) => { const a = aopBill.filter((x) => x.item === v.vendor && x.month === v.month); return { key: v.vendor, month: v.month, rate: a.length && v.n ? a.reduce((t, x) => t + x.amount, 0) / v.n : null }; });
  const rvpRates: MonthRate[] = rvpBill.filter((r) => /return/i.test(r.flow)).map((r) => ({ key: partnerOf(r.partner), month: r.month, rate: r.lrs ? r.amount / r.lrs : null }));
  // the shipment feed calls both Blitz services "Blitz": its AWBs follow the latest bill's own split of the two
  const hyperShare = (m: string) => {
    const at = b2cBill.filter((r) => (r.courier === "Blitz" || r.courier === HYPER) && r.month <= m && r.awbs), last = at.map((r) => r.month).sort().at(-1), of = at.filter((r) => r.month === last);
    const all = of.reduce((t, r) => t + r.awbs!, 0);
    return all ? of.filter((r) => r.courier === HYPER).reduce((t, r) => t + r.awbs!, 0) / all : 0;
  };
  /** latest month ≤ m of a monthly bill, spread over that month's days */
  const spread = (rows: { month: string; amount: number }[], m: string) => {
    const last = rows.map((r) => r.month).filter((x) => x <= m).sort().at(-1);
    return last ? { month: last, amount: rows.filter((r) => r.month === last).reduce((t, r) => t + r.amount, 0) / daysIn(last) } : null;
  };
  // the store-return feed covers a day when it holds pickups both on or before it and on or after it
  const retDays = ships.filter((r) => r.kind === "return_pickup" && r.vendor !== "No pickup").map((r) => r.day).sort();
  const returnsRead = (d: string) => retDays.length > 0 && retDays[0]! <= d && retDays.at(-1)! >= d;
  const merge = (us: { key: string; n: number }[]) => [...us.reduce((m, u) => m.set(u.key, (m.get(u.key) ?? 0) + u.n), new Map<string, number>())].map(([key, n]) => ({ key, n }));
  const quickRates = [...qcRates, ...b2cRates.filter((r) => r.key === HYPER)];
  /** One day's B2C forward AWBs by courier, website and Q-Com apart. full = the feed holds at least half of the day's dispatched website orders. */
  const courierDay = (d: string) => {
    const rows = ships.filter((r) => r.day === d && !r.b2b && r.kind === "shipments"), blitz = hyperShare(monthOf(d)), regular: { key: string; n: number }[] = [], quick: { key: string; n: number }[] = [];
    for (const r of rows) {
      const c = r.qcom ? null : courierOf(r.vendor);
      if (r.qcom) quick.push({ key: r.vendor, n: r.n });
      else if (c === "Blitz") { regular.push({ key: c, n: r.n * (1 - blitz) }); quick.push({ key: HYPER, n: r.n * blitz }); }
      else regular.push({ key: c ?? r.vendor, n: r.n });
    }
    const orders = vol.filter((r) => r.day === d && r.event === "shipments" && r.stream === "B2C Shopify").reduce((t, r) => t + r.qty, 0), n = rows.reduce((t, r) => t + r.n, 0);
    return { regular: merge(regular), quick: merge(quick), orders, full: n > 0 && n >= orders / 2 };
  };
  const feedDays = [...new Set(ships.filter((r) => !r.b2b && r.kind === "shipments").map((r) => r.day))].sort();
  const basisOf = (vintage: string[], m: string): CostLine["basis"] => (vintage.every((v) => v === m) ? "run-rate" : "estimate");

  return days.map((day) => {
    const lines: CostLine[] = [], month = monthOf(day);
    const present = mp.filter((r) => r.day === day);
    const pay = (s: string) => monthCost.get(`${s}|${monthOf(day)}`);
    const estimatedSites = sites.filter((s) => pay(s)?.basis !== "booked");
    if (!present.length) lines.push({ key: "mp", label: "Manpower", amount: null, basis: "missing", note: "No attendance captured (starts 29 Oct 2026)", side: "shared" });
    for (const side of ["B2C", "B2B", "shared"] as const) {
      const rs = present.filter((r) => (side === "B2C" ? B2C_FN.includes(r.fn ?? "") : side === "B2B" ? B2B_FN.includes(r.fn ?? "") : ![...B2C_FN, ...B2B_FN].includes(r.fn ?? "")));
      if (!rs.length) continue;
      let amt = 0, de = 0; const notes: string[] = [];
      for (const s of sites) {
        const r = salaryOn(s, day), d = rs.filter((x) => x.site === s).reduce((a, x) => a + x.de, 0);
        if (!d) continue;
        const booked = pay(s);
        if (booked?.basis === "booked" && booked.rate != null) {
          amt += d * booked.rate;
          de += d;
          notes.push(`${s} booked payroll ₹${booked.rate.toFixed(2)} per day`);
          continue;
        }
        if (!r) { amt = NaN; continue; }
        amt += d * perDe(r.monthly_salary, r.days_basis); de += d;
        notes.push(`${s} ₹${r.monthly_salary.toLocaleString("en-IN")} / ${r.days_basis} d${/default/i.test(r.note ?? "") ? " (default rate)" : ""}`);
      }
      lines.push({ key: `mp:${side}`, label: `Manpower · ${side === "shared" ? "inward, inventory, ops, admin" : side}`, amount: Number.isNaN(amt) ? null : amt,
        basis: Number.isNaN(amt) ? "missing" : rs.some(r => pay(r.site)?.basis !== "booked") ? "estimate" : "booked",
        note: `${Math.round(de * 10) / 10} days of attendance × ${notes.join(", ")}`, side });
    }
    if (estimatedSites.length) {
      const covered = otRuns.some((r) => r.from <= day && r.to >= day && r.ran > day);
      const st = estimatedSites.map((s) => { const o = ot.find((r) => r.day === day && r.site === s); return { s, ...otState({ covered, approved: o?.hours ?? 0, pending: o?.pending ?? 0, hourly: salaryOn(s, day)?.ot_hourly ?? null }) }; });
      const open = st.some((x) => x.amount == null), none = st.every((x) => x.state === "none");
      lines.push({ key: "ot", label: "Overtime", amount: open ? null : st.reduce((t, x) => t + x.amount!, 0), basis: open ? "missing" : none ? "none" : "measured", optional: true,
        note: new Set(st.map((x) => x.note)).size === 1 ? st[0]!.note : st.map((x) => `${x.s}: ${x.note}`).join(" · "), side: "shared" });
    }
    const whs = sites.map((s) => ({ s, ...recurringMonth(wh.filter((r) => r.site === s), month) }));
    const whGap = whs.filter((x) => x.amount == null).map((x) => x.s), oneOffs = [...new Set(whs.flatMap((x) => x.oneOffs))];
    lines.push({ key: "wh", label: "Warehousing (rent, utilities, security, …)", side: "shared", amount: whGap.length ? null : whs.reduce((t, x) => t + x.amount! / daysIn(month), 0),
      basis: whGap.length ? "missing" : whs.every((x) => x.booked) ? "booked" : "estimate",
      note: whGap.length ? `Nothing booked yet for ${whGap.join(", ")}`
        : `${whs.every((x) => x.booked) ? `${mon(month)} booked` : `Recurring cost at the ${mons(whs.flatMap((x) => x.vintage))} level`} ÷ ${daysIn(month)} days${oneOffs.length ? `. One-offs left out: ${oneOffs.join(", ")}` : ""}` });
    if (site === "Both") {
      const p = pkg.filter((r) => r.day === day);
      if (!p.length) lines.push({ key: "pkg", label: "Packaging", amount: null, basis: "missing", note: "No packaging usage read for the day", side: "shared" });
      for (const b of [false, true]) { const x = p.find((r) => r.b2b === b); if (x) lines.push({ key: `pkg:${b}`, label: `Packaging · ${b ? "B2B" : "B2C"}`, amount: x.amount, basis: "measured", note: "Packages used × rate list", side: b ? "B2B" : "B2C" }); }
      const feed = ships.filter((r) => r.day === day);
      const freight = (key: string, label: string, side: "B2C" | "B2B", units: { key: string; n: number }[], rates: MonthRate[], what: string, none: string, read: boolean) => {
        if (read && !units.some((u) => u.n > 0)) { lines.push({ key, label, side, amount: 0, basis: "none", note: none }); return; } // the feed ran and had none
        const p = priceUnits(units, rates, month);
        lines.push({ key, label, side, amount: p.amount, basis: p.amount == null ? "missing" : basisOf(p.vintage, month), units: p.priced, unpriced: p.unpriced,
          note: [p.priced ? `${Math.round(p.priced).toLocaleString("en-IN")} ${what}, ${mons(p.vintage)} rates` : units.length ? "" : "No shipment feed for the day", p.unpriced ? `no comparable rate for ${p.gaps.join(", ").replaceAll("|", " ")}` : ""].filter(Boolean).join(" · ") });
      };
      const c = courierDay(day);
      if (c.full) {
        freight("lg:b2c", "B2C couriers", "B2C", c.regular, b2cRates, "forward AWBs × each courier's all-in cost per forward AWB", "No courier shipments that day", true);
        freight("lg:qcom", "Quick commerce couriers", "B2C", c.quick, quickRates, "shipments", "No quick-commerce shipments that day", true);
      } else {
        // the courier feed runs a few days behind dispatch: recent cost per dispatched order × the day's dispatched orders
        const past = feedDays.filter((d) => d < day && courierDay(d).full).slice(-7), orders = past.reduce((t, d) => t + courierDay(d).orders, 0);
        for (const [key, label, which, rates] of [["lg:b2c", "B2C couriers", "regular", b2cRates], ["lg:qcom", "Quick commerce couriers", "quick", quickRates]] as const) {
          const cost = past.reduce((t, d) => t + (priceUnits(courierDay(d)[which], rates, monthOf(d)).amount ?? 0), 0), ok = c.orders > 0 && orders > 0 && cost > 0;
          lines.push({ key, label, side: "B2C", amount: ok ? (cost / orders) * c.orders : null, basis: ok ? "estimate" : "missing", units: 0,
            note: ok ? `Courier feed not complete for the day. ${c.orders.toLocaleString("en-IN")} website orders dispatched × ₹${(cost / orders).toFixed(2)}, the average of ${past.length} days to ${fmtDate(past.at(-1)!)}` : "No shipment feed for the day" });
        }
      }
      const b2b = feed.filter((r) => r.b2b), own = /self|own/i;
      // forward LRs: the vendor's AWBs less its reverse AWBs (store returns are priced on their own line)
      const fwd = merge(b2b.filter((r) => (r.kind === "shipments" || r.kind === "rvp") && !own.test(r.vendor)).map((r) => ({ key: `${partnerOf(r.vendor)}|${r.site}`, n: r.kind === "rvp" ? -r.n : r.n })));
      freight("lg:b2b", "B2B freight, dispatched LRs", "B2B", fwd, lrRates, "LRs × each carrier's billed cost per LR at that site", "No carrier LRs that day", b2b.some((r) => r.kind === "shipments"));
      // ponytail: marketplace trucks are booked per trip but the feed cannot tell a truck from an LR, so the bill is spread by day
      const fixed = [["Own vehicles", spread(aopBill.filter((x) => /^own vehicles|milkrun/i.test(x.item)), month)], ["marketplace trucks", spread(rvpBill.filter((r) => /marketplace/i.test(r.flow)), month)]] as const;
      const got = fixed.filter((f) => f[1]);
      lines.push({ key: "lg:fixed", label: "B2B own vehicles and marketplace trucks", side: "B2B", amount: got.length ? got.reduce((t, f) => t + f[1]!.amount, 0) : null, basis: got.length ? basisOf(got.map((f) => f[1]!.month), month) : "missing",
        note: fixed.map(([l, f]) => (f ? `${l}: ${mon(f.month)} bill ÷ ${daysIn(f.month)} days` : `${l}: no bill loaded`)).join(" · ") });
      const back = b2b.filter((r) => r.kind === "return_pickup"), waiting = back.filter((r) => r.vendor === "No pickup").reduce((t, r) => t + r.n, 0), self = back.filter((r) => own.test(r.vendor)).reduce((t, r) => t + r.n, 0);
      if (back.some((r) => r.vendor !== "No pickup" && !own.test(r.vendor)))
        freight("lg:rvp", "Store returns freight", "B2B", merge(back.filter((r) => r.vendor !== "No pickup" && !own.test(r.vendor)).map((r) => ({ key: r.vendor, n: r.n }))), rvpRates, "pickups × each carrier's billed cost per return LR", "", false);
      else lines.push({ key: "lg:rvp", label: "Store returns freight", side: "B2B", amount: returnsRead(day) ? 0 : null, basis: returnsRead(day) ? "none" : "missing", note: returnsRead(day) ? "No carrier pickups that day" : "No store-return feed for the day" });
      const extra = [self ? `${self} by own vehicle, not billed by a carrier` : "", waiting ? `${waiting} raised with no pickup yet` : ""].filter(Boolean).join(" · ");
      if (extra) lines.at(-1)!.note += ` · ${extra}`;
    }
    const v = vol.filter((r) => r.day === day), sumv = (ev: string, pre: string) => v.filter((r) => r.event === ev && r.stream.startsWith(pre)).reduce((a, r) => a + r.qty, 0);
    const items = { b2c: sumv("dispatched", "B2C"), b2b: sumv("dispatched", "B2B") }, shipments = { b2c: sumv("shipments", "B2C"), shopify: sumv("shipments", "B2C Shopify") };
    const split = splitDay(lines, items, shipments);
    return { day, lines, items, shipments, ...split,
      cpsB2c: null, // Bills contain monthly totals only.
      cpuB2b: lines.some((l) => l.side !== "B2C" && l.amount == null && !l.optional) ? null : split.cpuB2b };
  });
}
export type DayCostRow = Awaited<ReturnType<typeof dayCost>>[number];

/**
 * Monthly history, same split and units as the day view: booked Cost Master (warehousing + manpower + OT + packaging, shared) +
 * logistics working files (B2C couriers → B2C, B2B freight → B2B); volume from S&OP outwards (Unicommerce): B2C orders and
 * items, B2B items (marketplace + retail). A month missing booked lines, a logistics file or S&OP daily actuals is flagged
 * incomplete and kept out of the baseline — never priced as 0.
 */
export async function monthHistory() {
  const snap = await currentSnapshot();
  if (!snap) return [];
  const [booked, b2c, b2b, sop] = await Promise.all([
    q<{ period: string; family: string; amount: number; missing: number }>(
      `select period::text as period, family, coalesce(sum(amount), 0)::float8 as amount, count(*) filter (where amount is null)::int as missing
         from wcm_source_line where snapshot_id = $1 and basis = 'actual' and family in ('warehousing','manpower','ot','packaging') group by 1, 2`, [snap.id]),
    q<{ month: string; cost: number; awbs: number }>(`select month::text as month, sum(cost)::float8 as cost, sum(awbs) filter (where type = 'FWD')::float8 as awbs from lg_b2c_month where courier <> 'Blitz Hyperlocal (Q-Com)' group by 1`),
    q<{ month: string; freight: number; lrs: number }>(`select month::text as month, sum(freight)::float8 as freight, count(*)::int as lrs from lg_b2b_lr group by 1`),
    q<{ month: string; days: number; b2c_orders: number; b2c_items: number; b2b_items: number }>(
      `select date_trunc('month', day)::date::text as month, count(distinct day)::int as days, coalesce(sum(orders) filter (where feed = 'b2c'), 0)::float8 as b2c_orders,
         coalesce(sum(units) filter (where feed = 'b2c'), 0)::float8 as b2c_items, coalesce(sum(units) filter (where feed in ('b2b_mp', 'retail')), 0)::float8 as b2b_items
       from sop_actuals_daily where feed in ('b2c', 'b2b_mp', 'retail') group by 1`),
  ]);
  // months up to the running one that hold any booked amount or a logistics file (plan-only future months are not history)
  const cur = today().slice(0, 7) + "-01";
  const months = [...new Set([...booked.filter((r) => r.amount).map((r) => r.period), ...b2c.map((r) => r.month), ...b2b.map((r) => r.month)])].filter((m) => m <= cur).sort();
  return months.map((m) => {
    const fam = (f: string) => booked.find((r) => r.period === m && r.family === f);
    const families = ["warehousing", "manpower", "ot", "packaging"];
    const missing = families.reduce((a, f) => a + (fam(f)?.missing ?? 1), 0);
    const wh = missing ? null : families.reduce((a, f) => a + fam(f)!.amount, 0);
    const c = b2c.find((r) => r.month === m), b = b2b.find((r) => r.month === m), v = sop.find((r) => r.month === m);
    const volOk = !!v && v.days >= daysIn(m) - 1; // S&OP daily actuals cover the month (Apr–Aug are workbook monthly figures)
    const sp = splitDay([
      { key: "wh", label: "Warehouse (booked)", amount: wh, basis: "booked", note: "", side: "shared" },
      { key: "c", label: "B2C logistics", amount: c?.cost ?? null, basis: "booked", note: "", side: "B2C" },
      { key: "b", label: "B2B logistics", amount: b?.freight ?? null, basis: "booked", note: "", side: "B2B" },
    ], { b2c: v?.b2c_items ?? 0, b2b: v?.b2b_items ?? 0 }, { b2c: v?.b2c_orders ?? 0 });
    const complete = !missing && !!c && !!b && volOk;
    return { month: m, warehouse: wh, b2cLogistics: c?.cost ?? null, b2bLogistics: b?.freight ?? null,
      total: !missing && c && b ? sp.total : null, b2c: complete ? sp.b2c : null, b2b: complete ? sp.b2b : null,
      b2cOrders: volOk ? v!.b2c_orders : null, b2bItems: volOk ? v!.b2b_items : null,
      forwardAwbs: c?.awbs ?? null, cpsB2c: c?.awbs ? c.cost / c.awbs : null,
      cpuB2b: !missing && b && volOk ? sp.cpuB2b : null, complete, missing, volOk };
  });
}
