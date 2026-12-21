import { addMonths, today } from "@/lib/dates";
import { monthlyPay } from "../functions/costBase";
import "server-only";
import { q } from "../db";
import { currentSnapshot } from "./queries";
import { perDe, splitDay, type CostLine } from "./dayMath";

/**
 * Cost of doing business per day (D-1), per site or Both. Each line says how it was priced:
 *  manpower    attendance × booked site rate including OT, else effective salary estimate
 *  OT          billed separately only for sites without monthly payroll
 *  warehousing same-month booked warehouse costs divided by calendar days
 *  packaging   measured packages × rate — Both only
 *  logistics   same-month courier and freight bills only
 * Volume: dispatched shipments / items per stream (wcm_stage_output). Booked months replace the estimate in the monthly view.
 */
export type DaySite = "South" | "North" | "Both";
const B2C_FN = ["B2C Forward", "B2C Return"], B2B_FN = ["B2B Forward", "B2B Return"];
const daysIn = (m: string) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).getUTCDate();
const monthOf = (d: string) => `${d.slice(0, 7)}-01`;
/** working-file courier names ↔ shipment feed vendor names */
export const courierOf = (vendor: string) => (/blitz|bigshort/i.test(vendor) ? "Blitz" : /ekart|instakart/i.test(vendor) ? "Ekart" : /shiprocket|bigfoot/i.test(vendor) ? "Shiprocket"
  : /bluedart/i.test(vendor) ? "Bluedart" : /delhivery/i.test(vendor) ? "Delhivery" : /^shadowfax$/i.test(vendor) ? "Shadowfax" : /prozo/i.test(vendor) ? "Prozo" : null);

export async function dayCost(from: string, to: string, site: DaySite) {
  const sites: ("South" | "North")[] = site === "Both" ? ["South", "North"] : [site];
  const months: string[] = [];
  for (let m = monthOf(from); m <= to; m = addMonths(m, 1)) months.push(m);
  if (!months.length) return [];
  const snap = await currentSnapshot();
  const [{ monthCost }, mp, rates, ot, wh, vol, pkg, ships, b2cCps, b2bMonth] = await Promise.all([
    monthlyPay(sites, months, to),
    q<{ day: string; site: string; fn: string | null; de: number }>(
      `select d.day::text as day, sm.warehouse as site, fm.department as fn, sum(d.heads)::float8 as de from mp_daily d
         join mp_site_map sm on sm.site = d.site and sm.warehouse = any($3::text[]) left join mp_func_map fm on fm.func = d.func
        where d.day between $1 and $2 group by 1, 2, 3`, [from, to, sites]),
    q<{ site: string; effective_from: string; monthly_salary: number; days_basis: number; ot_hourly: number | null; note: string | null }>(
      `select site, effective_from::text, monthly_salary::float8, days_basis, ot_hourly::float8, note from wcm_mp_rate order by effective_from`),
    q<{ day: string; site: string; fn: string | null; hours: number }>(
      `select o.day::text as day, sm.warehouse as site, fm.department as fn, sum(o.approved_hours)::float8 as hours from mp_ot_daily o
         join mp_site_map sm on sm.site = o.site and sm.warehouse = any($3::text[]) left join mp_func_map fm on fm.func = o.func
        where o.day between $1 and $2 group by 1, 2, 3`, [from, to, sites]),
    snap ? q<{ period: string; site: string; amount: number }>(
      `select period::text as period, site, sum(amount)::float8 as amount from wcm_source_line where snapshot_id = $1 and basis = 'actual' and family = 'warehousing'
         and amount is not null and site = any($2::text[]) group by 1, 2`, [snap.id, sites]) : Promise.resolve([]),
    q<{ day: string; stream: string; event: string; qty: number }>(
      `select day::text as day, stream, event, sum(qty)::float8 as qty from wcm_stage_output where day between $1 and $2 and site = any($3::text[])
         and event in ('dispatched', 'shipments') group by 1, 2, 3`, [from, to, sites]),
    q<{ day: string; b2b: boolean; amount: number }>(
      `select u.day::text as day, u.package_type ilike '%B2B%' as b2b, sum(u.packages * r.rate)::float8 as amount from pkg_usage_daily u
         join lateral (select rate from pkg_rates r where r.package_type = u.package_type and r.effective_from <= u.day order by effective_from desc limit 1) r on true
        where u.day between $1 and $2 group by 1, 2`, [from, to]),
    q<{ day: string; vendor: string; n: number }>(
      `select day::text as day, substr(metric, 11) as vendor, sum(qty)::float8 as n from aop_channel_volume where family = 'logistics' and metric like 'shipments:%'
         and channel in ('B2C Shopify', 'B2C Marketplace', 'Q-Com') and day between $1 and $2 group by 1, 2`, [from, to]),
    q<{ courier: string; month: string; cps: number | null }>(
      // Attendance and dispatch feeds identify the courier, but do not distinguish Blitz service tiers.
      `select case when courier = 'Blitz Hyperlocal (Q-Com)' then 'Blitz' else courier end as courier, month::text as month,
         (sum(cost) / nullif(sum(awbs) filter (where type = 'FWD'), 0))::float8 as cps from lg_b2c_month group by 1, 2`),
    q<{ month: string; freight: number }>(`select month::text as month, sum(freight)::float8 as freight from lg_b2b_lr group by 1`),
  ]);

  const days: string[] = [];
  for (let d = from; d <= to; d = new Date(Date.parse(`${d}T00:00:00Z`) + 864e5).toISOString().slice(0, 10)) days.push(d);
  const rateOn = (s: string, d: string) => rates.filter((r) => r.site === s && r.effective_from <= d).at(-1) ?? null;

  return days.map((day) => {
    const lines: CostLine[] = [];
    const present = mp.filter((r) => r.day === day);
    const pay = (s: string) => monthCost.get(`${s}|${monthOf(day)}`);
    const estimatedSites = sites.filter((s) => pay(s)?.basis !== "booked");
    if (!present.length) lines.push({ key: "mp", label: "Manpower", amount: null, basis: "missing", note: "no attendance captured (attendance starts 29 Oct 2026)", side: "shared" });
    for (const side of ["B2C", "B2B", "shared"] as const) {
      const rs = present.filter((r) => (side === "B2C" ? B2C_FN.includes(r.fn ?? "") : side === "B2B" ? B2B_FN.includes(r.fn ?? "") : ![...B2C_FN, ...B2B_FN].includes(r.fn ?? "")));
      if (!rs.length) continue;
      let amt = 0, de = 0; const notes: string[] = [];
      for (const s of sites) {
        const r = rateOn(s, day), d = rs.filter((x) => x.site === s).reduce((a, x) => a + x.de, 0);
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
        basis: Number.isNaN(amt) ? "missing" : rs.some(r => pay(r.site)?.basis !== "booked") ? "run-rate" : "booked",
        note: `${Math.round(de * 10) / 10} days of attendance × ${notes.join(", ")}`, side });
    }
    if (estimatedSites.length) {
      const unpriced = estimatedSites.some(s =>
        !ot.some(r => r.day === day && r.site === s) || rateOn(s, day)?.ot_hourly == null);
      const amount = unpriced ? null : estimatedSites.reduce((sum, s) => {
        const approved = ot.filter(r => r.day === day && r.site === s).reduce((n, r) => n + r.hours, 0);
        return sum + approved * rateOn(s, day)!.ot_hourly!;
      }, 0);
      lines.push({ key: "ot", label: "Overtime", amount, basis: unpriced ? "missing" : "measured",
        note: unpriced ? "Awaiting approved hours or hourly rate" : "Approved hours × site rate", side: "shared" });
    }
    let whAmt = 0; const whNotes: string[] = []; let whMissing = false;
    for (const s of sites) {
      const b = wh.find(r => r.site === s && r.period === monthOf(day));
      if (!b) { whMissing = true; continue; }
      whAmt += b.amount / daysIn(b.period); whNotes.push(`${s} ${b.period.slice(0, 7)} booked ÷ ${daysIn(b.period)} d`);
    }
    lines.push({ key: "wh", label: "Warehousing (rent, utilities, security, …)", amount: whMissing ? null : whAmt, basis: whMissing ? "missing" : "run-rate", note: whNotes.join(" · ") || "no booked month", side: "shared" });
    if (site === "Both") {
      const p = pkg.filter((r) => r.day === day);
      if (!p.length) lines.push({ key: "pkg", label: "Packaging", amount: null, basis: "missing", note: "no packaging usage that day", side: "shared" });
      for (const b of [false, true]) { const x = p.find((r) => r.b2b === b); if (x) lines.push({ key: `pkg:${b}`, label: `Packaging · ${b ? "B2B" : "B2C"}`, amount: x.amount, basis: "measured", note: "packages × rate list", side: b ? "B2B" : "B2C" }); }
      const sh = ships.filter((r) => r.day === day);
      let lg = 0, priced = 0, unpriced = 0;
      for (const shipment of sh) {
        const courier = courierOf(shipment.vendor);
        const rate = b2cCps.find(row => row.courier === courier && row.month === monthOf(day))?.cps;
        if (rate == null) unpriced += shipment.n;
        else {
          lg += shipment.n * rate;
          priced += shipment.n;
        }
      }
      const covered = priced > 0 && unpriced === 0;
      lines.push({ key: "lg:b2c", label: "Logistics · B2C couriers", amount: covered ? lg : null,
        basis: covered ? "run-rate" : "missing", side: "B2C", units: priced,
        note: !sh.length ? "No shipment feed" : unpriced ? `${unpriced} shipments without a matching bill for ${day.slice(0, 7)}`
          : `${priced} shipments × each courier’s cost per forward AWB for ${day.slice(0, 7)}` });
      const bm = b2bMonth.find(row => row.month === monthOf(day));
      lines.push({ key: "lg:b2b", label: "Logistics · B2B freight", amount: bm ? bm.freight / daysIn(bm.month) : null, basis: bm ? "run-rate" : "missing", note: bm ? `${bm.month.slice(0, 7)} LR freight ÷ ${daysIn(bm.month)} d` : "no B2B working file", side: "B2B" });
    }
    const v = vol.filter((r) => r.day === day), sumv = (ev: string, pre: string) => v.filter((r) => r.event === ev && r.stream.startsWith(pre)).reduce((a, r) => a + r.qty, 0);
    const items = { b2c: sumv("dispatched", "B2C"), b2b: sumv("dispatched", "B2B") }, shipments = { b2c: sumv("shipments", "B2C"), shopify: sumv("shipments", "B2C Shopify") };
    const split = splitDay(lines, items, shipments);
    return { day, lines, items, shipments, ...split,
      cpsB2c: null, // Bills contain monthly totals only.
      cpuB2b: lines.some(l => l.side !== "B2C" && l.amount == null) ? null : split.cpuB2b };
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
