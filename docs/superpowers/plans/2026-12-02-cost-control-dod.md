# Cost Control day-on-day + deployments + warehouse plan: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Day-on-day manpower ₹ per channel × function (actual vs ideal) in Cost Control, with attendance-app deployments counted, an average-day ideal, a warehouse plan card in the attendance app, a B2B Retail order-type split, and savings levers.

**Architecture:** The attendance app's daily snapshot reports a deployed person under the destination, so Central Ops' existing `mp_daily` → `costBase` path needs no head-count change. Central Ops adds pure maths (`planMath.ts`), one data layer (`dayOnDay.ts`) used by both the Cost Control grid and a token-protected `/api/v1/plan`, which the attendance app's Plan card reads.

**Tech Stack:** Next.js 16 (both apps), TypeScript, raw SQL via `pg` (Central Ops), Prisma + SQL migrations (attendance), Snowflake (read-only).

**Spec:** `docs/superpowers/specs/2026-12-02-cost-control-dod-design.md`

## Global Constraints
- Central Ops local DB = the PGlite copy only, never `.env.local`'s `DATABASE_URL` (prod). Snowflake read-only.
- Central Ops checks before every commit: `npx tsc --noEmit -p .`, `node --experimental-strip-types scripts/check-wcm.mjs`, `check-processing.mjs`, `check-functions.mjs`.
- Attendance app: work only in a git worktree off `origin/main` (`../wh-attendance-dod`, branch `feat/deployment-plan`). Never touch the uncommitted files in `wh-attendance-migrate`. Checks: `npm run lint` (tsc), `node --test scripts/*.test.cjs lib/*.test.cjs`.
- Next.js 16: read `node_modules/next/dist/docs/01-app` (route handlers) before adding a route.
- A deployed person counts **once, whole day, in the destination** department and facility. ₹ follows heads (`costBase`: head-days × site-month rate).
- The daily ideal = **that day's projection ÷ units per head** + the minimum crew's daily presence. The average-day ideal = month projection ÷ **calendar days** ÷ units per head.
- Warehouse-facing output carries **heads only, no ₹**.
- Copy: one line of help text per section at most; plain words; no paragraphs defending a number.
- Commit messages end with: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_01623fPPzYQ2AUtq6kXsaQVg`.

## Review Focus
1. A day with attendance but no projection (Sundays, sale spikes missing): ideal shows "—", never 0, and the cell isn't coloured. → Task 3 test.
2. Deployment ended mid-day, or created then cancelled (`ended_at` = `started_at`): a cancelled one (ended within 5 minutes of start) does not move the person. → Task 1 test.
3. Plan endpoint called without, or with a wrong, token → 401 and no body; a site other than South/North → 400. → Task 4 test.
4. Shift mix with no history (new department): the projection goes 100 % to Day. → Task 3 test.
5. The Day on day grid on Both: South + North summed per cell; a site missing that day makes the cell "—", not half. → Task 3 test.

---

### Task 1: Attendance app — snapshot counts deployments; deployments integration endpoint

**Files (worktree `../wh-attendance-dod`):**
- Create: `prisma/migrations/014_deployment_snapshot/migration.sql`
- Create: `lib/deploymentIntegration.ts`, `app/api/v1/integrations/deployments/route.ts`
- Modify: `prisma/schema.prisma` (DailyEmployeeManpower gets `deploymentId Int? @map("deployment_id")`)
- Test: `lib/deploymentIntegration.test.cjs`

**Interfaces:**
- Produces: `GET /api/v1/integrations/deployments?from=YYYY-MM-DD&to=YYYY-MM-DD` (same bearer auth as manpower: `authenticateManpowerBearer`), body `{ data: { date: string; shift: "Day"|"Night"; from_facility: string; from_department: string; to_facility: string; to_department: string; headcount: number; reasons: string[] }[] }`, max 31 days.
- Produces: `aggregateDeployments(rows: { workDate: string; shift: string; sourceFacility: string; sourceDepartment: string; destinationFacility: string; destinationDepartment: string; reason: string; startedAt: Date; endedAt: Date | null }[]) => DeploymentRow[]` in `lib/deploymentIntegration.ts`.

- [ ] **Step 1:** Create the worktree: `git -C "../wh-attendance-migrate" worktree add ../wh-attendance-dod -b feat/deployment-plan origin/main`, then `npm ci` inside it.
- [ ] **Step 2: Failing test** `lib/deploymentIntegration.test.cjs` (copy the TS loader header from `scripts/operations.test.cjs`):
  - two rows same date/shift/route → one row `headcount: 2`, `reasons` de-duplicated;
  - a row with `endedAt - startedAt < 5 min` is dropped (cancelled);
  - rows on different shifts stay apart.
- [ ] **Step 3:** Run `node --test lib/deploymentIntegration.test.cjs` → FAIL (module missing).
- [ ] **Step 4:** Implement `aggregateDeployments`; the route reads `manpower_deployments` for the range within the token's facilities and returns the aggregate. No employee names or codes in the response.
- [ ] **Step 5: Migration 014.** `ALTER TABLE daily_employee_manpower ADD COLUMN deployment_id INTEGER`. `CREATE OR REPLACE FUNCTION refresh_daily_manpower` = the 011 body, with one more lateral `d` = the employee's deployment that `work_date = p_day` (latest `started_at`, not cancelled per the 5-minute rule). Then `facility = COALESCE(d.destination_facility, e.facility)`, `department = manpower_department(COALESCE(d.destination_department, t.target_department, e.department))`, `deployment_id = d.id`. Add `deployment_id` to the INSERT, the UPDATE SET and the IS DISTINCT FROM lists. Add `CREATE TRIGGER manpower_deployment AFTER INSERT OR UPDATE OR DELETE ON manpower_deployments FOR EACH ROW EXECUTE FUNCTION manpower_deployment_changed()`: refresh `(work_date, employee_id)` for OLD/NEW (the existing `manpower_assignment_changed` keys on `employee_code`, so this one is its own function).
- [ ] **Step 6:** Run `npm run lint` and `node --test lib/*.test.cjs scripts/*.test.cjs` → PASS. Read the migration diff against 011 line by line: only the deployment lines differ.
- [ ] **Step 7:** Commit `feat: deployed people count in their receiving department; deployments integration API`.

### Task 2: Central Ops — pull deployments into `mp_deploy_daily`

**Files:**
- Create: `src/server/db/migrations/099_mp_deploy_daily.ts` (register in `migrations/index.ts`)
- Modify: `src/server/manpower/feed.ts` (pull after the manpower day, own try/catch, never fails the manpower pull)

**Interfaces:**
- Produces: table `mp_deploy_daily (day date, site text, shift text, from_func text, to_func text, heads numeric, reasons text[], primary key (day, site, shift, from_func, to_func))`. `site` = the warehouse via `mp_site_map` (WH1/WH2 → South, NORTH → North). Funcs are the attendance department strings, as in `mp_daily.func`.
- Produces: `deploymentsFor(sites: Site[], from: string, to: string): Promise<{ day: string; site: Site; fromDept: string; toDept: string; heads: number }[]>` in `src/server/functions/dayOnDay.ts` (Task 3 file); depts mapped through `mp_func_map` like `costBase`.

- [ ] **Step 1:** Migration 099 creates the table.
- [ ] **Step 2:** In `feed.ts`, after the manpower rows for a range are stored, call the deployments URL (`manpowerUrl()` with the path's last segment `manpower` → `deployments`), replacing that range's rows. A 404 (endpoint not deployed yet) is a note, not an error.
- [ ] **Step 3:** `npx tsc --noEmit -p .` → clean. Commit `feat(cost-control): pull attendance deployments`.

### Task 3: Central Ops — plan maths + day-on-day data layer

**Files:**
- Create: `src/server/functions/planMath.ts` (pure, no server imports), `src/server/functions/dayOnDay.ts`
- Test: append to `scripts/check-functions.mjs`

**Interfaces:**
- Produces (planMath.ts):
  - `idealDayHeads(projected: number | null, uph: number | null, crewDaily = 0): number | null`, which returns null when projected or uph is null/0.
  - `avgDayHeads(monthProjected: number | null, calendarDays: number, uph: number | null): number | null`
  - `shiftSplit(need: number, mix: { Day: number; Night: number } | null): { Day: number; Night: number }`: mix null or zero → all Day.
  - `sumSites(xs: (number | null)[]): number | null`: any null → null (Both rule).
- Produces (dayOnDay.ts): `dayOnDay(site: FnSite, from: string, to: string): Promise<DodData>` where
  `DodData = { days: string[]; rows: Record<string /*day*/, Record<Key, { heads: number | null; idealHeads: number | null; cost: number | null; idealCost: number | null; txn: number | null; perTxn: number | null }>>; deploys: { day: string; site: Site; fromDept: string; toDept: string; heads: number }[] }`.
  `cost` = heads × site-month rate (`costBase.at`/`monthCost`). `idealHeads` = `idealDayHeads(dailyRows(fn).projected, uph(fn, site, month), crewOf(fn, site) × 23 ÷ daysInMonth)`. `idealCost` = idealHeads × the same rate. `support` and `total` have no ideal (null). `uph` per function = `unitsPerHead` over the function's streams' IPP stages with `passShare` (as `costBase` does for B2B).
- Produces: `planFor(site: Site, day: string): Promise<{ dept: string; shift: "Day" | "Night"; needed: number | null }[]>`. Needed per department = Σ its functions' `idealDayHeads`, split by `shiftSplit` with the mix of `mp_daily_shift` present heads for that dept over the 14 days before `day`.

- [ ] **Step 1: Failing tests** in `check-functions.mjs`:
  - `idealDayHeads(3000, 750)` = 4; `idealDayHeads(null, 750)` = null; `idealDayHeads(3000, 750, 2)` = 6.
  - `avgDayHeads(90000, 30, 750)` = 4.
  - `shiftSplit(10, { Day: 30, Night: 10 })` = `{ Day: 7.5, Night: 2.5 }`; `shiftSplit(10, null)` = `{ Day: 10, Night: 0 }`.
  - `sumSites([3, null])` = null; `sumSites([3, 4])` = 7.
- [ ] **Step 2:** Run `node --experimental-strip-types scripts/check-functions.mjs` → FAIL (import missing).
- [ ] **Step 3:** Implement `planMath.ts`.
- [ ] **Step 4:** Run check → PASS.
- [ ] **Step 5:** Implement `dayOnDay.ts` (`dayOnDay`, `planFor`, `deploymentsFor`). Reuse `costBase`, `dailyRows`, `crewOf`, `memo`; no new SQL beyond `mp_deploy_daily` and the shift mix.
- [ ] **Step 6:** On the PGlite copy, for South on one day in Nov, check by hand that the cells' `cost` add up to `total.cost` and match the Overview's day figure. Note it in the commit body.
- [ ] **Step 7:** tsc + all four checks → PASS. Commit `feat(cost-control): day-on-day actual vs ideal per function; plan maths`.

### Task 4: Central Ops — `GET /api/v1/plan`

**Files:**
- Create: `src/app/api/v1/plan/route.ts`
- Test: `scripts/check-functions.mjs` (the pure `planAuth(header: string | null, secret: string | undefined): boolean` lives in `planMath.ts`)

**Interfaces:**
- Consumes: `planFor` (Task 3).
- Produces: `GET /api/v1/plan?site=South|North&day=YYYY-MM-DD` with `Authorization: Bearer <CENTRALOPS_PLAN_TOKEN>` → `{ site, day, rows: { dept, shift, needed }[] }`; `day` limited to today .. today+1 (IST). 401 for a bad or missing token or an unset env var; 400 for a bad site or day.

- [ ] **Step 1: Failing tests:** `planAuth("Bearer abc", "abc")` true; `planAuth(null, "abc")` false; `planAuth("Bearer abc", undefined)` false; `planAuth("Bearer abd", "abc")` false. The comparison is constant-time (`crypto.timingSafeEqual` on equal-length buffers).
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement `planAuth` and the route (Node runtime, `dynamic = "force-dynamic"`, no session). **Step 4:** Run → PASS; tsc clean.
- [ ] **Step 5:** Commit `feat(cost-control): plan endpoint for the attendance app (heads only)`.

### Task 5: Attendance app — Plan card above Deployments

**Files (worktree):**
- Create: `lib/centralOpsPlan.ts`, `app/api/plan/route.ts` (session-guarded proxy; manager access like `deploymentSession`), `components/manager/PlanCard.tsx`
- Modify: `components/shared/Workspace.tsx` (render PlanCard above DeploymentPanel), `components/manager/DeploymentPanel.tsx` (optional `initial?: { sourceDepartment?: string; destinationDepartment?: string }` prop)
- Test: `lib/centralOpsPlan.test.cjs`

**Interfaces:**
- Consumes: Central Ops `/api/v1/plan` (Task 4). Env `CENTRALOPS_PLAN_URL`, `CENTRALOPS_PLAN_TOKEN`.
- Produces: `planGaps(plan: { dept; shift; needed }[], present: { dept; shift; heads }[]) => { dept; shift; needed: number | null; present: number; gap: number | null }[]` (gap = present − needed, rounded to 1 decimal; needed null → gap null). Facilities WH1 + WH2 → South, NORTH → North.

- [ ] **Step 1: Failing test:** needed 10 / present 12 → gap 2; needed null → gap null; a present dept missing from the plan still lists (needed null).
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. Today: present from today's snapshot (post-deployment). Tomorrow: rostered from `shift_rosters` active on that date in the department. The card has a Today / Tomorrow toggle and columns Department · Shift · Needed · Present (or Rostered) · Gap, with surplus green and short red. A surplus row has "Deploy" → opens DeploymentPanel prefilled with this department as source and the most-short department as destination. If Central Ops can't be reached: "Plan unavailable", with the card collapsed.
- [ ] **Step 4:** Run tests + lint → PASS. Commit `feat: daily plan card from Central Ops next to deployments`.

### Task 6: Cost Control UI — Day on day section, average-day ideal, deployments

**Files:**
- Create: `src/components/functions/DayOnDay.tsx`
- Modify: `src/app/(app)/functions/page.tsx` (section after the tiles), `src/app/(app)/functions/[fn]/page.tsx` + `src/server/functions/view.ts` (average-day column next to the planning-day ideal in the manpower table)

**Interfaces:**
- Consumes: `dayOnDay` (Task 3), `avgDayHeads` (Task 3).

- [ ] **Step 1:** `DayOnDay.tsx`: rows = last 30 days (newest first), columns = the 7 functions + Support + Total. Toggle ₹ | Heads | ₹ per item (URL param `dod=`). A cell shows actual; background tint from `(actual − ideal) ÷ ideal`: ≤ 0 neutral, 0–15 % light amber, > 15 % light red; no tint when ideal is null. Title tooltip "Ideal ₹X · N heads". Day label gets a small dot when deployments exist; tooltip lists "12 B2C Forward → B2B Forward". Under the grid, one line: today's needed vs present per department (from `planFor`). The grid fits 1280 px.
- [ ] **Step 2:** Detail page: add "Average day" heads and ₹ next to the existing ideal in the manpower table (month view only).
- [ ] **Step 3:** Run the app on the PGlite copy (`npm run dev`), open `/functions?site=South`, `/functions?site=Both`, `/functions/b2c-shopify`; check the grid renders, Both = South + North for one cell, and no console errors.
- [ ] **Step 4:** tsc + checks. Commit `feat(cost-control): day-on-day grid with ideal tint and deployments`.

### Task 7: B2B Retail split by order type (ORDER_TYPE, UC items)

**Files:**
- Modify: `src/server/functions/feed.ts` (`pullCategories` gets metric `order_type`: dispatched items by `ORDER_TYPE` × site × month from `UNICOMMERCE_FACT_ITEMS_INTERMEDIATE`, B2B Retail channel only), `src/app/(app)/functions/[fn]/page.tsx` (B2B Retail "By order type" table: items share, heads by share, ₹)

- [ ] **Step 1 (checkpoint):** Run one read-only Snowflake query: distinct `ORDER_TYPE` with item counts for B2B Retail, Oct–Nov 2026. **Stop and report the values to the controller**; the mapping to NSO / Replenishment / Qcom / Other is Malhar's to confirm.
- [ ] **Step 2:** After confirmation, add `ORDER_TYPE_GROUP` (a const map in `functions/types.ts`) and the feed metric; re-use `fn_category_month` with `metric = 'order_type'`.
- [ ] **Step 3:** Page table. tsc + checks. Commit `feat(cost-control): B2B Retail by order type`.

### Task 8: Reference checks — IPPs vs warehouse sheets; logistics recheck; levers

**Files:**
- Create: `docs/superpowers/plans/2026-12-02-ipp-logistics-check.md` (findings only)
- Modify: `src/app/(app)/functions/page.tsx` ("Where to save" table, one row per lever with ₹ a month and its source function)

- [ ] **Step 1:** Compare the active IPP set (`wcm_ipp`, both sites) with: the Blr sheet `Latest_Dept_Daily_Summary` Target / Head (Downloads `Blr Warehouse Day level productivity.xlsx`), the Tauru `Wh Capacity` "Prodcutivity /Per Person", and the Cost Master `YLK_` / `TAURU_Processing Costs` targets. Write a table: stage, ours, theirs, gap. Note Tauru's uplift (absenteeism 4 % + WO 15 % + leave 6 %) against ours (days ÷ 23 × 1.10). Change nothing.
- [ ] **Step 2:** Compare each function's actual daily heads (attendance) with Blr "Active Manpower" by sub-department (South, May–Nov). List the days and sub-departments where they differ by > 15 %.
- [ ] **Step 3:** Logistics: compare Oct (and Nov if loaded) B2C CPS per courier and B2B lane ₹ per unit with the bill totals in `Partnerwise qty cost - apr-oct 26-1.xlsx` and `Apr'26 to Oct'26 Logistics Cost master data.xlsx` (repo root). List mismatches > 2 %.
- [ ] **Step 4:** "Where to save" table on the overview, with ₹ from what the tool already computes: excess heads (Σ actual − ideal ₹, last full month, per function), B2B cross-zone + East/West freight, long-tail courier premium, rulebook staffing. Add **B2C order splitting**: shipments per order from UC (`PACKAGE` vs `ORDER` counts, B2C Shopify) × that month's CPS for the extra shipments. Own vehicle and credit notes are rows marked "needs input" with what's missing.
- [ ] **Step 5:** tsc + checks. Commit `feat(cost-control): where to save; IPP and logistics check notes`.

### Task 9: Clean-up + design review

**Files:** `src/app/(app)/functions/page.tsx`, `src/app/(app)/functions/[fn]/page.tsx`, `src/components/functions/*`

- [ ] **Step 1:** Cut every section's help text to at most one line. Merge "How these are counted" definitions into one drawer at the bottom. Remove text that restates a column header.
- [ ] **Step 2:** Controller runs the `apple-design` review on both pages (screenshots via the running app); fix what it raises within these files.
- [ ] **Step 3:** tsc + checks; final run of both pages. Commit `chore(cost-control): leaner copy; design review fixes`.
- [ ] **Step 4:** Update `Centralops_HANDOVER.md` with a section 22 (what was built, decisions, prod steps: env `CENTRALOPS_PLAN_TOKEN` on both apps, `CENTRALOPS_PLAN_URL` on attendance, migration 014 + 099, Refresh).
