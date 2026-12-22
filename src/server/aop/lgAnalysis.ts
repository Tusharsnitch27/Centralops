import "server-only";
import { q } from "../db";
import { memo } from "../memo";
import { RETAIL_LANES } from "../functions/retail";

/** Reads for Cost Control › Logistics: the imported bills, pre-tax and before credit notes. Sums of source rows only; ratios are Σ₹ ÷ Σunits. */
export type LgSite = "South" | "North" | "Both";
const RATED = "(b.freight > 0 and b.qty > 0 and b.mode <> 'Own vehicle')";

/** B2C courier × month × direction (FWD, RTO, DTO = return pickup, OTHER = charges without a shipment). National: the bills name no warehouse. */
export const b2cRows = memo(() => q<{ month: string; courier: string; type: string; awbs: number; cost: number; qty: number | null }>(
  `select month::text as month, courier, type, coalesce(sum(awbs), 0)::float8 as awbs, coalesce(sum(cost), 0)::float8 as cost, case when bool_and(qty is not null) then sum(qty)::float8 end as qty
     from lg_b2c_month group by 1, 2, 3 order by 1, 2, 3`));

/** B2C cost by what the package held: the same shipments as the courier bills, never added to them. */
export const categoryRows = memo((month: string) => q<{ grp: string; ships: number; cost: number; kg: number | null }>(
  `select grp, sum(ships)::float8 as ships, sum(cost)::float8 as cost, sum(kg)::float8 as kg from lg_b2c_cat where month = $1::date group by 1 order by 3 desc`, [month]));

/** Item counts on the bill and on the order that are more than 5% (and one item) apart. */
const DIFFER = "abs(o.qty - b.qty) > greatest(1, 0.05 * b.qty)";
const ORDER = "left join lg_order o on o.awb = upper(trim(b.lr))";

/** Every B2B LR once, grouped; linked = LRs whose store order was found, orderQty / billQty = items on those with both counts. rated = LRs whose ₹ per item can be compared: billed, with a quantity, not our own vehicle. */
export interface LrGroup { month: string; site: string; partner: string; purpose: string; mode: string; label: string; lrs: number; boxes: number; qty: number; kg: number; freight: number;
  oneLrs: number; oneFreight: number; ratedLrs: number; ratedQty: number; ratedFreight: number; ownLrs: number; unpriced: number;
  linked: number; orders: number; bothLrs: number; orderQty: number; billQty: number; bothFreight: number; differ: number; packs: number }
export const lrGroups = memo(() => q<LrGroup>(
  `select b.month::text as month, b.site, b.partner, b.purpose, b.mode, coalesce(b.category, '') as label, count(*)::int as lrs,
     coalesce(sum(b.boxes), 0)::float8 as boxes, coalesce(sum(b.qty), 0)::float8 as qty, coalesce(sum(b.kg), 0)::float8 as kg, coalesce(sum(b.freight), 0)::float8 as freight,
     count(*) filter (where b.boxes = 1)::int as "oneLrs", coalesce(sum(b.freight) filter (where b.boxes = 1), 0)::float8 as "oneFreight",
     count(*) filter (where ${RATED})::int as "ratedLrs", coalesce(sum(b.qty) filter (where ${RATED}), 0)::float8 as "ratedQty", coalesce(sum(b.freight) filter (where ${RATED}), 0)::float8 as "ratedFreight",
     count(*) filter (where b.mode = 'Own vehicle')::int as "ownLrs", count(*) filter (where b.freight_status = 'Allocation pending')::int as unpriced,
     count(o.awb)::int as linked, coalesce(sum(o.orders), 0)::int as orders, count(*) filter (where o.qty > 0 and b.qty > 0)::int as "bothLrs",
     coalesce(sum(o.qty) filter (where b.qty > 0 and b.freight > 0), 0)::float8 as "orderQty", coalesce(sum(b.qty) filter (where o.qty > 0 and b.freight > 0), 0)::float8 as "billQty", count(*) filter (where o.qty > 0 and b.qty > 0 and ${DIFFER})::int as differ,
     coalesce(sum(b.freight) filter (where o.qty > 0 and b.qty > 0 and b.freight > 0), 0)::float8 as "bothFreight", count(*) filter (where b.qty > 0 and o.qty / b.qty between 5 and 7)::int as packs
   from lg_b2b b ${ORDER} group by 1, 2, 3, 4, 5, 6`));

/** Store lanes for fresh allocation and replenishment on comparable LRs, both sites. A store without a zone stays "Zone unknown". */
export const zoneLanes = memo((month: string) => q<{ site: string; zone: string; lrs: number; qty: number; orderQty: number; freight: number }>(
  `select x.site, coalesce(zone, 'Zone unknown') as zone, count(*)::int as lrs, sum(x.qty)::float8 as qty, sum(coalesce(nullif(o.qty, 0), x.qty))::float8 as "orderQty", sum(freight)::float8 as freight from ${RETAIL_LANES} left join lg_order o on o.awb = upper(trim(x.lr)) where x.site in ('South', 'North') group by 1, 2 order by 2, 1`, [[month]]));

/** One-box LRs billed at the partner's most common one-box weight: a sign of a minimum charge, not proof of one. */
export const oneBoxSlab = memo((month: string, site: LgSite) => q<{ partner: string; kg: number | null; lrs: number; freight: number; oneBox: number }>(
  `with b as (select * from lg_b2b_lr where month = $1::date and ($2 = 'Both' or site = $2) and boxes = 1), f as (select partner, mode() within group (order by kg) as kg from b where kg > 0 group by 1)
   select b.partner, f.kg::float8 as kg, count(*) filter (where b.kg = f.kg)::int as lrs, coalesce(sum(b.freight) filter (where b.kg = f.kg), 0)::float8 as freight, count(*)::int as "oneBox"
   from b left join f using (partner) group by 1, 2 order by 5 desc`, [month, site]));

export const storeTop = memo((month: string, site: LgSite) => q<{ store: string; site: string; zone: string | null; freight: number; lrs: number; rated: number; ratedQty: number }>(
  `with t as materialized (select b.store, b.site, sum(b.freight)::float8 as freight, count(*)::int as lrs, coalesce(sum(b.freight) filter (where ${RATED}), 0)::float8 as rated,
       coalesce(sum(b.qty) filter (where ${RATED}), 0)::float8 as "ratedQty" from lg_b2b b where b.month = $1::date and ($2 = 'Both' or b.site = $2) and b.store <> '' group by 1, 2 order by 3 desc nulls last limit 25), zones as materialized (select key, zone from lg_zone)
   select t.*, (select z.zone from zones z where z.key = lg_key(t.store) limit 1) as zone from t order by t.freight desc nulls last`, [month, site]));

/** LRs on the bill at ₹0 with no trip or invoice group to share a charge from. */
export const unpricedLrs = memo((month: string, site: LgSite) => q<{ lr: string | null; partner: string; site: string; store: string | null; purpose: string; boxes: number | null; qty: number | null }>(
  `select lr, partner, site, store, purpose, boxes::float8 as boxes, qty::float8 as qty from lg_b2b
   where month = $1::date and ($2 = 'Both' or site = $2) and freight_status = 'Allocation pending' order by purpose, store, lr`, [month, site]));

/** Store returns (RVP) and marketplace shipments: carrier, channel and direction kept apart. */
export const rvpRows = memo(() => q<{ month: string; partner: string; flow: string; direction: string; lrs: number | null; boxes: number | null; qty: number | null; amount: number | null; adhoc: number | null }>(
  `select month::text as month, partner, flow, direction, sum(lrs)::float8 as lrs, sum(boxes)::float8 as boxes, sum(qty)::float8 as qty, sum(amount)::float8 as amount, sum(adhoc)::float8 as adhoc
     from lg_rvp_month group by 1, 2, 3, 4 order by 1, 2, 4`));

/** Shipments and charges kept outside the billed totals. */
export const pendingRows = memo((month: string, dataset: string) => q<{ label: string; ref: string; items: number; amount: number | null; reason: string }>(
  `select label, ref, items, amount::float8 as amount, reason from lg_pending where month = $1::date and dataset = $2 order by amount desc nulls first, label`, [month, dataset]));

/** LRs whose bill and store order disagree most on items. */
export const orderGaps = memo((month: string, site: LgSite) => q<{ lr: string; partner: string; site: string; store: string | null; ref: string | null; orders: number; bill: number; ordered: number; freight: number }>(
  `select b.lr, b.partner, b.site, b.store, o.order_ref as ref, o.orders, b.qty::float8 as bill, o.qty::float8 as ordered, coalesce(b.freight, 0)::float8 as freight
     from lg_b2b b ${ORDER} where b.month = $1::date and ($2 = 'Both' or b.site = $2) and o.qty > 0 and b.qty > 0 and ${DIFFER} order by abs(o.qty - b.qty) desc, b.lr limit 25`, [month, site]));

/** What the store order says an LR was, for LRs whose bill label doesn't settle it. */
export const reviewTypes = memo((month: string, site: LgSite) => q<{ type: string | null; lrs: number }>(
  `select o.order_type as type, count(*)::int as lrs from lg_b2b b ${ORDER} where b.month = $1::date and ($2 = 'Both' or b.site = $2) and b.purpose = 'To review' group by 1 order by 2 desc`, [month, site]));

/** cp_1: AWBs couriers picked up in a month and the items in them, beside what they billed. site "Not stated" = cp_1 names no warehouse. */
export const shippedRows = memo(() => q<{ month: string; courier: string; type: string; site: string; awbs: number; qty: number | null }>(
  `select month::text as month, courier, type, site, awbs, qty::float8 as qty from lg_ship order by 1, 2, 3, 4`));
