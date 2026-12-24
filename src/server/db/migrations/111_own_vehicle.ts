// Own vehicle in B2B freight per item.
//  lg_order.courier / shipped_on / store  who carried the order and when it left, from the spine; filled by the next order pull
//  lg_b2b  a bill month whose file has no own vehicle LRs takes South's self-delivery orders from the spine (source 'Dispatch feed')
//  lg_b2b.share for an own vehicle LR = the month's running cost (AOP › Logistics, "Own vehicles", actual) split over its LRs by boxes.
//          The LR file books that cost on one LR, so it is only the fallback. No cost for the month = null, never 0.
export const sql = /* sql */ `
alter table lg_order add column if not exists courier text;
alter table lg_order add column if not exists shipped_on date;
alter table lg_order add column if not exists store text;
drop view if exists lg_b2b;
create view lg_b2b as
with own_cost as (
  select v.period as month, sum(v.actual) as amount from aop_items i join aop_sections s on s.id = i.section_id join aop_sections f on f.id = s.parent_id and f.name ilike 'logistics%'
    join aop_cycles c on c.id = i.cycle_id and c.status = 'active' join aop_period_values v on v.item_id = i.id
  where i.name ilike 'own vehicle%' and v.actual > 0 group by 1),
billed as (select month from lg_b2b_lr group by month having not bool_or(mode = 'Own vehicle')),
lr as (
  select source, cell, month, partner, lr, boxes, qty, facility, site, store, kg, freight, type, category, remark, source_type, source_category, freight_status, purpose, mode, store_key from lg_b2b_lr
  union all
  select 'Dispatch feed', o.awb, m.month, 'Self Vehicle', o.awb, o.boxes, o.qty, null, 'South', o.store, null::numeric, null::numeric, o.order_type, 'Own vehicle (BLR)', null, null, null, null,
    lg_purpose(o.order_type, 'Own vehicle (BLR)'), 'Own vehicle', lg_key(o.store)
  from lg_order o join billed m on m.month = date_trunc('month', o.shipped_on)::date where o.courier = 'SELF_DELIVERY' and o.site = 'South')
select x.*, case when x.mode = 'Own vehicle' then x.own_cost * coalesce(x.boxes, 0) / nullif(x.own_boxes, 0)
    when x.truck > 0 then case when x.load_boxes > 0 then x.truck * coalesce(x.boxes, 0) / x.load_boxes else x.freight end else x.freight end as share
from (select b.*, coalesce(nullif(o.qty, 0), b.qty) as items,
        case when b.store_key <> '' and bool_or(b.freight_status = 'Allocation pending') over w then sum(b.freight) over w end as truck, sum(b.boxes) over w as load_boxes,
        case when b.mode = 'Own vehicle' then coalesce(oc.amount, sum(b.freight) over v) end as own_cost, sum(b.boxes) over v as own_boxes
      from lr b left join lg_order o on o.awb = upper(trim(b.lr)) left join own_cost oc on oc.month = b.month
      window w as (partition by b.month, b.partner, b.site, b.store_key), v as (partition by b.month, b.mode)) x;
`;
