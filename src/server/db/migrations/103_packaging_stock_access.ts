// packaging_stock entitlement (auth/grants.canPackagingStock) for the coming packaging stock module: Tushar and Malhar only (owner,
// 9 Dec 2026). Not grantable from Settings — change it with a migration. Same matching and idempotency as 102.
export const sql = /* sql */ `
insert into permissions (user_id, entity_type, entity_id, level)
select u.id, 'packaging_stock', null, 'view' from users u
where (lower(u.email) in ('tushar@snitch.com', 'malhar.m@snitch.com', 'malharm@snitch.com') or u.employee_no in ('SAPL00146', 'SAPL02101'))
  and not exists (select 1 from permissions p where p.user_id = u.id and p.entity_type = 'packaging_stock');
`;
