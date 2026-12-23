# Owner access in Central Ops: scope

Status: steps 1 to 3 built and tested on a local copy, 23 Dec 2026.. Step 4 waits for the central login. Built with the suggested answers below; owners' names are still open.

Checks: `node scripts/check-access.mjs`. Function owners also lose the AOP tracker and the spend card on Summary, since both cover every function (Malhar, 23 Dec 2026). Admins, PMs and full Cost Control keep them.

## Goal

A function owner signs in and sees **their own function's cost** and **all of S&OP**. Nothing else in Cost Control.
The rules live in Central Ops. The central login (built separately) only says who the person is.

## Who decides what

| | Central login (other agent) | Central Ops (this scope) |
|---|---|---|
| Identity | Signs the person in, passes a verified `@snitch.com` email | Matches the email to a `users` row |
| Tile | Shows or hides the Central Ops tile | |
| What they see inside | Never decides, never sends roles | Reads its own `permissions` table on every request |

Until the central login is live, today's email and Google sign-in work unchanged with the same grants.
**Needed from the other agent:** how the verified email reaches us (OIDC, or a signed token with issuer, audience and expiry). An unsigned header or query parameter is not acceptable.

## Today

- Cost Control is all or nothing: one `cost_control` row opens every function, payroll and packaging.
- S&OP pages (`requireSopOverview`) need admin or "Full overview", and Full overview also opens all of Weekly updates. Everyone else lands on Inputs.
- A new person signing in with Google becomes a `viewer` with no grants. That is the right default.

## Grants to add

Rows in the existing `permissions` table. No new table.

| `entity_type` | Opens |
|---|---|
| `cost_control` (exists) | All of Cost Control. Unchanged for the current holders |
| `cost_fn:<function>` | That function's page only. One row per function, so a person can own several |
| `sop_view` | Every S&OP page, read only |

Functions: `inwards`, `b2c_shopify`, `b2c_marketplace`, `b2b_retail`, `b2b_marketplace`, `b2c_returns`, `b2b_returns`.

**Trap:** do not store the function as a `cost_control` row with an `entity_id`. The current check ignores `entity_id`, so that row would open everything. The column is also a uuid.

## Presets in Settings › Users & access

| Preset | Cost | S&OP |
|---|---|---|
| Inwards owner | Inwards | All |
| B2B Retail owner | B2B Retail | All |
| B2C Shopify owner | B2C Shopify | All |
| Marketplace owner | B2C and B2B Marketplace | All |
| Full Cost Control | Everything (today's toggle) | By the S&OP switch |

A preset only ticks the boxes. The boxes are what is saved. Only admins can change them, and each change is logged.

## Changes

1. `server/auth/grants.ts`: `costFns(user)` returns all or a list; `requireCostFn(fn)`; `canSop(user)`.
2. **Loaders, not just pages.** `functionView`, `categoryView` and `orderTypeView` take a function, so they check it. `freightCost` has no check today and needs one.
3. **`dayOnDay` returns every function's cost.** Filter it on the server to the allowed functions and drop `total` and `support` before it reaches the page. Filter after the shared cache, never inside it.
4. `/functions` sends a scoped owner to their function. Overview, By owner, Unit costs, Logistics, Warehouse, Processing, What if, Packaging actions and Detail stay full access only.
5. `FunctionsHeader` and the sidebar show only what the person can open.
6. `requireSopOverview` and the S&OP layout accept `sop_view`. Edit rights do not change: a stream's POC or an existing `sop_stream` grant still decides who can submit, and PM-only actions stay PM-only.
7. Admin export stays admin only, and payroll tables still need full `cost_control`.

No migration for the table. Seed owners in Settings once their names are confirmed.

## Decide first

1. **S&OP has cost in it.** S&OP › Processing cost shows ₹ and manpower for the whole warehouse, across functions. "S&OP entirely" would show that to every owner. Suggested: include everything except Processing cost.
2. **Head pay.** A function page shows ₹ and heads together, so an owner can work out average pay per head. Suggested: accept, as it is an average and not a person's pay.
3. **Names.** Owner for each of the seven functions, and whether returns have separate owners.
4. **B2B dispatch and Marketplace** share teams. Suggested: grant by function, not by team page.

## Done when

Checked with a test user for each preset, by URL and by calling the server action, not only by the menu:

- Inwards owner opens `/functions/inwards`; `/functions/b2b-retail`, `/functions` and `/functions/logistics` show no other function's figures.
- The page source for the Inwards owner contains no other function's ₹.
- The same owner opens every agreed S&OP page and cannot save anything they couldn't save before.
- The current `cost_control` holders see no change.
- A person with no grants sees neither module.
- Removing a grant takes effect on the next page load.

## Order

1. Grants and loader checks, with a check script. 2. Pages, header and menu. 3. Settings presets. 4. Central login hand-off, once the other agent confirms how identity is passed.

Steps 1 to 3 do not wait for the central login.
