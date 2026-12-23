import "server-only";
import { q } from "../db";
import { memo } from "../memo";
import { RETAIL_LANES } from "../functions/retail";

/** Reads for Cost Control › Logistics: the imported bills, pre-tax and before credit notes. Sums of source rows only; ratios are Σ₹ ÷ Σunits. */
export type LgSite = "South" | "North" | "Both";
const RATED = "(b.share > 0 and b.items > 0)";

/** B2C courier × month × direction (FWD, RTO, DTO = return pickup, OTHER = charges without a shipment). National: the bills name no warehouse. */
export const b2cRows = memo(() => q<{ month: string; courier: string; type: string; awbs: number; cost: number; qty: number | null }>(
  `select month::text as month, courier, type, coalesce(sum(awbs), 0)::float8 as awbs, coalesce(sum(cost), 0)::float8 as cost, case when bool_and(qty is not null) then sum(qty)::float8 end as qty
     from lg_b2c_month group by 1, 2, 3 order by 1, 2, 3`));

/** B2C cost by what the package held: the same shipments as the courier bills, never added to them. */
export const categoryRows = memo((months: string[]) => q<{ grp: string; ships: number; cost: number; kg: number | null }>(
  `select grp, sum(ships)::float8 as ships, sum(cost)::float8 as cost, sum(kg)::float8 as kg from lg_b2c_cat where month = any($1::date[]) group by 1 order by 3 desc`, [months]));

/** Every B2B LR once, grouped. qty and freight are lg_b2b's items and share (migrations 109 and 111), so ₹ ÷ items reads the same in every table. rated = LRs whose ₹ per item can be compared: priced and with a quantity; our own vehicle is priced from its running cost. ownLrs = own vehicle LRs in a month whose running cost isn't entered. */
export interface LrGroup { month: string; site: string; partner: string; purpose: string; mode: string; label: string; lrs: number; qty: number; freight: number;
  oneLrs: number; oneFreight: number; ratedLrs: number; ratedQty: number; ratedFreight: number; ownLrs: number;
  /** the destination is a store with a region, so not a warehouse, HQ or a vendor */ toStore: boolean }
export const lrGroups = memo(() => q<LrGroup>(
  `with z as materialized (select key, zone from lg_zone) select b.month::text as month, b.site, b.partner, b.purpose, b.mode, coalesce(b.category, '') as label, count(*)::int as lrs,
     coalesce(sum(b.items), 0)::float8 as qty, coalesce(sum(b.share), 0)::float8 as freight,
     count(*) filter (where b.boxes = 1)::int as "oneLrs", coalesce(sum(b.share) filter (where b.boxes = 1), 0)::float8 as "oneFreight",
     count(*) filter (where ${RATED})::int as "ratedLrs", coalesce(sum(b.items) filter (where ${RATED}), 0)::float8 as "ratedQty", coalesce(sum(b.share) filter (where ${RATED}), 0)::float8 as "ratedFreight",
     count(*) filter (where b.mode = 'Own vehicle' and b.share is null)::int as "ownLrs", coalesce(z.zone in ('NORTH', 'SOUTH', 'EAST', 'WEST'), false) as "toStore"
   from lg_b2b b left join z on z.key = b.store_key group by 1, 2, 3, 4, 5, 6, "toStore"`));

/** Store lanes for fresh allocation and replenishment on comparable LRs, both sites. A store without a zone stays "Zone unknown". */
export const zoneLanes = memo((months: string[]) => q<{ month: string; site: "South" | "North"; zone: string; lrs: number; qty: number; freight: number }>(
  `select month::text as month, site, coalesce(zone, 'Zone unknown') as zone, count(*)::int as lrs, sum(qty)::float8 as qty, sum(freight)::float8 as freight from ${RETAIL_LANES} where site in ('South', 'North') group by 1, 2, 3 order by 1, 3, 2`, [months]));

/** One-box LRs billed at the partner's most common one-box weight: a sign of a minimum charge, not proof of one. */
export const oneBoxSlab = memo((months: string[], site: LgSite) => q<{ partner: string; kg: number | null; lrs: number; freight: number; oneBox: number }>(
  `with b as (select * from lg_b2b_lr where month = any($1::date[]) and ($2 = 'Both' or site = $2) and boxes = 1), f as (select partner, mode() within group (order by kg) as kg from b where kg > 0 group by 1)
   select b.partner, f.kg::float8 as kg, count(*) filter (where b.kg = f.kg)::int as lrs, coalesce(sum(b.freight) filter (where b.kg = f.kg), 0)::float8 as freight, count(*)::int as "oneBox"
   from b left join f using (partner) group by 1, 2 order by 5 desc`, [months, site]));

/** Store returns (RVP) and marketplace shipments: carrier, channel and direction kept apart. */
export const rvpRows = memo(() => q<{ month: string; partner: string; flow: string; direction: string; lrs: number | null; boxes: number | null; qty: number | null; amount: number | null; adhoc: number | null }>(
  `select month::text as month, partner, flow, direction, sum(lrs)::float8 as lrs, sum(boxes)::float8 as boxes, sum(qty)::float8 as qty, sum(amount)::float8 as amount, sum(adhoc)::float8 as adhoc
     from lg_rvp_month group by 1, 2, 3, 4 order by 1, 2, 4`));

/** cp_1: AWBs couriers picked up in a month and the items in them, beside what they billed. site "Not stated" = cp_1 names no warehouse. */
export const shippedRows = memo(() => q<{ month: string; courier: string; type: string; site: string; awbs: number; qty: number | null }>(
  `select month::text as month, courier, type, site, awbs, qty::float8 as qty from lg_ship order by 1, 2, 3, 4`));
