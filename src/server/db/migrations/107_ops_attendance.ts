// Operational attendance (staffing brief, 22 Dec 2026). mp_daily / mp_daily_shift / mp_role_daily keep every head as captured; the views take out the
// roles that no function's volume sizes: housekeeping and security at North, housekeeping and drivers at both South facilities. Every
// operational reader uses the views, so the exclusion is applied once. `excluded` is what was taken out, for the reconciliation.
// A role stored as "Support" (captured before the roles were told apart) is left in: it is a mixture, and re-pulling the day names it.
// staffing.availability: share of the people on roll who are on shift, by the month it starts from (December 2026: 70 %).
export const sql = /* sql */ `
create or replace function mp_role_excluded(site text, role text) returns boolean language sql immutable as $$
  select case when site = 'NORTH' then role in ('Housekeeping', 'Security') when site in ('WH1', 'WH2') then role in ('Housekeeping', 'Driver') else false end
$$;
create or replace view mp_ops_daily as
  select d.day, d.site, d.func, d.heads - least(d.heads, coalesce(x.de, 0)) as heads, least(d.heads, coalesce(x.de, 0)) as excluded
  from mp_daily d left join lateral (select sum(r.de) as de from mp_role_daily r where r.day = d.day and r.site = d.site and r.func = d.func and mp_role_excluded(r.site, r.role)) x on true;
create or replace view mp_ops_daily_shift as
  select d.day, d.site, d.func, d.shift, d.heads - least(d.heads, coalesce(x.de, 0)) as heads
  from mp_daily_shift d left join lateral (select sum(r.de) as de from mp_role_daily r where r.day = d.day and r.site = d.site and r.func = d.func and r.shift = d.shift and mp_role_excluded(r.site, r.role)) x on true;
insert into app_settings (key, value) values ('staffing.availability', '{"2026-12": 0.7}'::jsonb) on conflict (key) do nothing;
`;
