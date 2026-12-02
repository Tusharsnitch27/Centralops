// Attendance deployments (people moved to another department for a day), raw facility / department strings as in mp_daily;
// mapped to South / North at read time through mp_site_map and mp_func_map. Read by Cost Control's day-on-day grid.
export const sql = /* sql */ `
create table if not exists mp_deploy_daily (
  day date not null,
  from_site text not null,
  to_site text not null,
  shift text not null,
  from_func text not null,
  to_func text not null,
  heads numeric not null,
  reasons text[] not null default '{}',
  fetched_at timestamptz not null default now(),
  primary key (day, from_site, to_site, shift, from_func, to_func)
);
`;
