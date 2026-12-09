// Cost Control entitlement (auth/grants): the six people with access at launch (owner, 9 Dec 2026). Matched case-insensitively by any of
// their sign-in emails, or by employee number from the seed directory (directory.json has no emails). Only people who exist get a row;
// anyone unmatched gets access when an admin turns it on in Settings › Users & access. Idempotent: no duplicate rows on a re-run.
export const sql = /* sql */ `
insert into permissions (user_id, entity_type, entity_id, level)
select u.id, 'cost_control', null, 'view' from users u
where (lower(u.email) in ('tushar@snitch.com', 'malhar.m@snitch.com', 'malharm@snitch.com', 'mahadevan@snitch.com', 'iqbalc@snitch.com', 'iqbal.c@snitch.com',
                          'manish.c@snitch.com', 'manishc@snitch.com', 'pradhyums@snitch.com', 'pradhyum.s@snitch.com')
       or u.employee_no in ('SAPL00146', 'SAPL02101', 'SAPL00033', 'SAPL00371', 'SAPL01976', 'SAPL02722'))
  and not exists (select 1 from permissions p where p.user_id = u.id and p.entity_type = 'cost_control');
`;
