// Logistics speed and order links.
//  lg_b2b_lr.purpose / mode / store_key  worked out once when an LR is stored, not on every page view. After a change to lg_purpose, lg_mode or lg_key,
//                                        drop and add these columns again so stored rows follow.
//  lg_order   the store order behind each LR: retail_journey_spine first (items), eShipz tracking for the rest (reference and boxes, no items)
//  lg_ship    cp_1 shipments by pickup month: what couriers carried, to set beside what they billed
export const sql = /* sql */ `
drop view if exists lg_b2b;
alter table lg_b2b_lr add column if not exists purpose text generated always as (lg_purpose(type, category)) stored;
alter table lg_b2b_lr add column if not exists mode text generated always as (lg_mode(type, category, remark)) stored;
alter table lg_b2b_lr add column if not exists store_key text generated always as (lg_key(store)) stored;
create view lg_b2b as select * from lg_b2b_lr;
create index if not exists lg_b2b_lr_month on lg_b2b_lr (month);

create table if not exists lg_order (
  awb text primary key, source text not null, orders int not null, order_ref text, order_type text, site text,
  qty numeric, boxes numeric, ordered_on date, fetched_at timestamptz not null default now()
);
create table if not exists lg_ship (
  month date not null, courier text not null, type text not null, site text not null, awbs int not null, qty numeric,
  fetched_at timestamptz not null default now(), primary key (month, courier, type, site)
);
analyze lg_b2b_lr;
`;
