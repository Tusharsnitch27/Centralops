import "server-only";
import { q } from "../db";
import { memo } from "../memo";
import type { StoreOrders } from "./aggregate";
import { dearerWh, zoneClass } from "./math";
import type { FnSite } from "./types";

/**
 * B2B Retail: the "Rulebook followed" scenario (store orders on the shift their rulebook slot falls on) and cross-zone freight from the LR file.
 * Stores match on upper(trim(store)); missing is null, never 0.
 */
const sitesOf = (site: FnSite) => (site === "Both" ? ["South", "North"] : [site]);

/** Store orders per day × site: placed, dispatched by that shift, and due on that shift by the rulebook. An order with no rule stays on the shift that did it. [] until a pull has filled the days. */
async function rulebookScenarioRaw(site: FnSite, from: string, to: string): Promise<{ orders: StoreOrders[]; last: string | null }> {
  const [orders, [end]] = await Promise.all([q<StoreOrders>(
    `select x.day::text as day, o.site, coalesce(sum(o.quantity) filter (where x.kind = 'placed'), 0)::float8 as placed, coalesce(sum(o.quantity) filter (where x.kind = 'processed'), 0)::float8 as processed,
       coalesce(sum(o.quantity) filter (where x.kind = 'rulebook'), 0)::float8 as rulebook
     from fn_retail_order o cross join lateral (values ('placed', o.order_date), ('processed', o.processed_on), ('rulebook', coalesce(o.rulebook_on, o.processed_on))) x(kind, day)
     where x.day between $1::date and $2::date and o.site = any($3::text[]) group by 1, 2`, [from, to, sitesOf(site)]),
    q<{ last: string | null }>(`select max(processed_on)::text as last from fn_retail_order`)]);
  return { orders: end?.last ? orders : [], last: end?.last ?? null };
}

/** Store orders sent by a carrier with a billed charge: the LRs whose ₹ per item can be compared between sites (openings, own vehicle and unpriced LRs can't). */
export const RETAIL_LR = "b.purpose in ('Retail fresh allocation', 'Retail replenishment') and b.mode <> 'Own vehicle' and b.share > 0 and b.items > 0";
/** Those LRs with the store's zone, as `x`. */
export const RETAIL_LANES = `(select b.month, b.site, b.items as qty, b.share as freight, z.zone from lg_b2b b left join lg_zone z on z.key = b.store_key where b.month = any($1::date[]) and ${RETAIL_LR}) x`;

/**
 * Cross-zone freight (North site → SOUTH-zone store, South site → NORTH-zone store), per (month, site, zone) lane from the LR file:
 * rupees = Σ cross qty × (lane ₹/unit − home lane ₹/unit), home lane = the other site to the same zone, ₹/unit = Σ freight ÷ Σ qty.
 * Store zone = lg_zone (migration 094: the spine's zone by normalised store key, with Malhar's overrides). East / West stores have no home
 * site: eastWest = units shipped from the dearer site that month × the lane gap to the cheaper one (dearerWh). Counted once in the combined monthly total.
 * Missing comparison rates invalidate the month.
 */
async function crossZoneRaw(site: FnSite, months: string[]) {
  const lanes = await q<{ month: string; site: "South" | "North"; zone: string | null; qty: number; freight: number }>(
    `select month::text as month, site, zone, sum(qty)::float8 as qty, sum(freight)::float8 as freight from ${RETAIL_LANES} group by 1, 2, 3`,
    [months]);
  const mine = sitesOf(site), unpriced: string[] = [], byMonth: Record<string, number | null> = {};
  const name = (m: string) => new Date(`${m.slice(0, 7)}-01T00:00:00Z`).toLocaleString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
  const rate = (m: string, s: string, z: string) => { const l = lanes.find((x) => x.month === m && x.site === s && x.zone === z); return l?.qty && l.freight != null ? l.freight / l.qty : null; };
  let crossUnits: number | null = null, unmappedUnits: number | null = null, rupees: number | null = null;
  const eastWest = { units: 0, rupees: null as number | null, unpriced: [] as string[] };
  for (const m of months) {
    byMonth[m] = null;
    if (!lanes.some((l) => l.month === m && mine.includes(l.site))) { unpriced.push(name(m)); continue; }
    crossUnits ??= 0; unmappedUnits ??= 0;
    let part = 0, missed = 0;
    for (const l of lanes.filter((x) => x.month === m && mine.includes(x.site))) {
      const c = zoneClass(l.site, l.zone);
      if (c === "unmapped" && l.zone !== "EXCLUDED") unmappedUnits += l.qty;
      if (c !== "cross" || !l.qty) continue;
      crossUnits += l.qty;
      const home = rate(m, l.site === "North" ? "South" : "North", l.zone!), own = rate(m, l.site, l.zone!);
      if (home == null || own == null) { unpriced.push(`${name(m)} ${l.site} to ${l.zone!.toLowerCase()} stores`); missed++; continue; }
      part += l.qty * (own - home);
    }
    // East / West: per zone, the dearer site's units against the cheaper site's lane (both sites' rates, whichever site is selected)
    for (const zone of ["EAST", "WEST"]) {
      const got = (s: "North" | "South") => lanes.find((x) => x.month === m && x.site === s && x.zone === zone);
      const d = dearerWh({ North: rate(m, "North", zone), South: rate(m, "South", zone) }, { North: got("North")?.qty ?? 0, South: got("South")?.qty ?? 0 });
      const units = mine.reduce((a, s) => a + (got(s as "North" | "South")?.qty ?? 0), 0);
      if (!units) continue;
      if (!d) { missed++; eastWest.unpriced.push(`${name(m)} ${zone.toLowerCase()} stores`); continue; }
      if (!d.cheaper || !mine.includes(d.cheaper === "North" ? "South" : "North")) continue; // the selected site is the cheaper one: nothing extra
      crossUnits += d.units;
      part += d.rupees;
      eastWest.units += d.units; eastWest.rupees = (eastWest.rupees ?? 0) + d.rupees;
    }
    if (!missed) { rupees = (rupees ?? 0) + part; byMonth[m] = part; }
  }
  return { crossUnits, unmappedUnits, rupees, unpriced, byMonth, eastWest };
}
export const crossZone = memo(crossZoneRaw);
export const rulebookScenario = memo(rulebookScenarioRaw);
