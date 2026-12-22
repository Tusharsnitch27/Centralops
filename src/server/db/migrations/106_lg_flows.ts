// Logistics: carrier, channel and direction are stored apart, B2B purpose and transport mode are read from the source labels, and unpriced or
// held charges are kept beside the bills. Schema only: no billing row or label changes here (that is lgRepair.ts, with a dry run and an undo).
export const sql = /* sql */ `
alter table lg_rvp_month add column if not exists direction text not null default 'UNKNOWN';
alter table lg_rvp_month drop constraint if exists lg_rvp_month_pkey;
alter table lg_rvp_month add primary key (source, month, partner, flow, direction);

alter table lg_b2b_lr add column if not exists source_type text;
alter table lg_b2b_lr add column if not exists source_category text;
alter table lg_b2b_lr add column if not exists freight_status text;

-- charges and shipments outside billed totals: Delhivery Heavy AWBs awaiting an invoice, held B2B charges, marketplace LRs awaiting evidence
create table if not exists lg_pending (
  source text not null, dataset text not null, month date not null, label text not null, ref text not null default '',
  items int not null default 1, amount numeric, reason text not null, cell text not null,
  primary key (source, dataset, cell)
);
create index if not exists lg_pending_month on lg_pending (dataset, month);

create table if not exists lg_repair (
  id uuid primary key default gen_random_uuid(), applied_at timestamptz not null default now(), applied_by uuid,
  changes jsonb not null, undone_at timestamptz, undone_by uuid
);

-- what an LR was for. Labels that disagree with each other are "To review", never guessed.
create or replace function lg_purpose(type text, category text) returns text language sql immutable as $f$
  select case
    when c ~ 'review' then 'To review'
    when c ~ '^retail - fresh' or c ~ '^fresh allocation' then 'Retail fresh allocation'
    when c ~ '^retail - rpl' then 'Retail replenishment'
    when c ~ '^retail - nso' then 'New store opening'
    when t ~ 'anil' or c ~ 'anil' then 'B2B Anil'
    when t ~ '^wh transfer' or c ~ '^wh transfer' then 'Warehouse transfer'
    when c ~ '^ist$' then 'Inter-store transfer'
    when t ~ '^hq( transfer)?$' or c ~ '^hq' then 'HQ transfer'
    when c ~ '^(acc|non[ -]?trading|nso acc)' then 'Accessories and non-trading'
    when t ~ '^(acc|non[ -]?trading|nso acc)' and c ~ '(dedicated|own vehicle|air - nso)' then 'Accessories and non-trading'
    when t ~ '^q[ -]?com' and c ~ '(^q[ -]?com|dedicated|own vehicle)' then 'Quick commerce'
    when t = 'nso' and c ~ '(^nso|dedicated|own vehicle|air - nso)' then 'New store opening'
    when t ~ '^fresh' and c ~ '(^retail|dedicated|own vehicle|air - retail)' then 'Retail fresh allocation'
    when t = 'rpl' and c ~ '(^retail|dedicated|own vehicle|air - retail)' then 'Retail replenishment'
    when c ~ '^ad ?hoc' and t !~ '^stock' or t ~ '^ad ?hoc' and c ~ 'dedicated' then 'Ad hoc'
    else 'To review' end
  from (select lower(trim(coalesce(type, ''))) as t, lower(trim(coalesce(category, ''))) as c) x
$f$;

-- how it moved, only where the label or the invoice file says so
create or replace function lg_mode(type text, category text, remark text) returns text language sql immutable as $f$
  select case
    when c ~ 'own vehicle' then 'Own vehicle'
    when c ~ '\\mair\\M' then 'Air'
    when c ~ '\\mftl\\M' then 'FTL'
    when c ~ '\\mptl\\M' then 'PTL'
    when c ~ 'dedicated' or lower(coalesce(remark, '')) ~ 'dedicated milkrun' then 'Dedicated'
    when lower(coalesce(type, '')) ~ '\\mftl\\M' then 'FTL'
    else 'Not stated' end
  from (select lower(coalesce(category, '')) as c) x
$f$;

-- every LR with its purpose and mode. The labels are read once per distinct label, not once per LR (55 label pairs for 37,852 LRs)
create or replace view lg_b2b as
  select b.*, l.purpose, l.mode from lg_b2b_lr b join (
    select t, c, milk, lg_purpose(t, c) as purpose, lg_mode(t, c, case when milk then 'dedicated milkrun' end) as mode
    from (select distinct coalesce(type, '') as t, coalesce(category, '') as c, coalesce(remark, '') ilike '%dedicated milkrun%' as milk from lg_b2b_lr) x
  ) l on l.t = coalesce(b.type, '') and l.c = coalesce(b.category, '') and l.milk = (coalesce(b.remark, '') ilike '%dedicated milkrun%');
`;
