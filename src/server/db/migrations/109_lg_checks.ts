// One item count and one freight figure for each LR, and answers to bill checks.
//  lg_b2b.items  the store order's quantity when the LR has one (some bills count a pack of six as one item), else the bill's
//  lg_b2b.share  the LR's freight. A truck's charge sits on one LR and the rest of its load is billed at ₹0, so it is split over that carrier's
//                LRs from the same warehouse to the same store that month, by boxes. Every month's total stays as billed.
//  lg_check_note what Logistics answered on a check, by the check's ID in the downloaded workbook. It never changes a bill.
export const sql = /* sql */ `
drop view if exists lg_b2b;
create view lg_b2b as
select x.*, case when x.truck > 0 then case when x.load_boxes > 0 then x.truck * coalesce(x.boxes, 0) / x.load_boxes else x.freight end else x.freight end as share
from (select b.*, coalesce(nullif(o.qty, 0), b.qty) as items,
        case when b.store_key <> '' and bool_or(b.freight_status = 'Allocation pending') over w then sum(b.freight) over w end as truck, sum(b.boxes) over w as load_boxes
      from lg_b2b_lr b left join lg_order o on o.awb = upper(trim(b.lr))
      window w as (partition by b.month, b.partner, b.site, b.store_key)) x;

create table if not exists lg_check_note (
  id text primary key, month date not null, note text not null, resolved boolean not null default false, file text not null,
  updated_by uuid references users(id), updated_at timestamptz not null default now()
);
`;
