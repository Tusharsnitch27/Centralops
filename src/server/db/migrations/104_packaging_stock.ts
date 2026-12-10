// Packaging stock module (auth/grants.canPackagingStock): stock counts per region × code, the item master (codes → items per region),
// the vendor rate card and approved orders. pstock_* tables are withheld from the admin export without the entitlement.
// Seeded mappings and rates: owner, 10 Dec 2026 (corrected Planner mappings; rates from the Packaging Master Sheet). Amazon North to confirm.
// Shopify paper bags = Snitch paper bags (Sheet5); Maruthi rates are the agreed ones ("Maruthi Details"), not invoiced. No Small is mapped.
export const sql = /* sql */ `
create table pstock_items (
  id serial primary key,
  region text not null check (region in ('NORTH','SOUTH')),
  item text not null,
  codes text[] not null,
  safety_days int not null default 30 check (safety_days >= 0),
  lead_days int not null default 15 check (lead_days >= 0),
  cycle_days int not null default 30 check (cycle_days >= 0),
  note text,
  unique (region, item)
);

create table pstock_rates (
  item text primary key,
  vendor text,
  unit_price numeric check (unit_price >= 0),
  moq int check (moq >= 0),
  lead_days int check (lead_days >= 0),
  note text,
  updated_by uuid references users(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table pstock_snapshots (
  snap_date date not null,
  region text not null check (region in ('NORTH','SOUTH')),
  code text not null,
  name text,
  closing numeric not null check (closing >= 0),
  in_transit numeric not null default 0 check (in_transit >= 0),
  receipts numeric not null default 0 check (receipts >= 0),
  transfer_out numeric not null default 0 check (transfer_out >= 0),
  uploaded_by uuid references users(id) on delete set null,
  uploaded_at timestamptz not null default now(),
  primary key (snap_date, region, code)
);

create table pstock_orders (
  id serial primary key,
  vendor text not null,
  lines jsonb not null,
  total numeric,
  approved_by uuid references users(id) on delete set null,
  approved_on date not null,
  created_at timestamptz not null default now()
);

insert into pstock_items (region, item, codes)
select r.region, i.item, i.codes from (values ('NORTH'), ('SOUTH')) r(region), (values
  ('Nykaa M', array['NT000427']), ('Nykaa L', array['NT000510']), ('Nykaa XL', array['NT000428']),
  ('Myntra paper bag S', array['MPB4','NT000219']), ('Myntra paper bag L', array['MPB7','NT000221']),
  ('Myntra polybag MPP4', array['MPP4','NT000504']), ('Myntra polybag MPP7', array['MPP7','NT000505']),
  ('Ajio S', array['PJ05','NT000239']), ('Ajio L', array['PJ07','NT000240']),
  ('Flipkart S', array['NSB2','NT000223']), ('Flipkart L', array['SB4','NSB4','NT000224','NT000225']),
  ('Shopify paper bag M', array['NT000432']), ('Shopify paper bag L', array['NT000433']), ('Shopify paper bag XL', array['NT000434'])
) i(item, codes);

insert into pstock_items (region, item, codes, note) values
  ('SOUTH', 'Amazon S', array['PM2','NT000244'], null),
  ('SOUTH', 'Amazon M', array['PM3','NT000246'], null),
  ('SOUTH', 'Amazon L', array['PM4','NT000247'], null),
  ('NORTH', 'Amazon S', array['PM3'], 'to confirm'),
  ('NORTH', 'Amazon M', array['PM4'], 'to confirm'),
  ('NORTH', 'Amazon L', array['PM5','NT000423'], 'to confirm');

insert into pstock_rates (item, vendor, unit_price, note) values
  ('Shopify paper bag M', 'Maruthi', 4.20, 'agreed rate; Maruthi invoiced 5.70/8.25/10.85 until Sep-26'),
  ('Shopify paper bag L', 'Maruthi', 6.05, 'agreed rate; Maruthi invoiced 5.70/8.25/10.85 until Sep-26'),
  ('Shopify paper bag XL', 'Maruthi', 8.95, 'agreed rate; Maruthi invoiced 5.70/8.25/10.85 until Sep-26'),
  ('Ajio L', 'Synpack', 4.98, 'Ajio Big'), ('Ajio S', 'Synpack', 1.98, null),
  ('Myntra polybag MPP4', 'Deangro', 2.4, 'best price'), ('Myntra polybag MPP7', 'Deangro', 4.85, 'best price');
`;
