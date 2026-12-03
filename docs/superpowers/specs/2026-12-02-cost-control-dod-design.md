# Cost Control: day-on-day channel × function cost, deployments, ideal recheck, warehouse daily plan

Malhar M, 2 Dec 2026. Source: the feedback-session notes (pasted 2 Dec), the Cost Master's processing and cost-optimisation tabs,
the Blr "Day level productivity" sheet and the Tauru attendance tracker.

## Why
Leadership wants to see where warehouse cost comes from and where there are more heads than the volume needs, day by day, per
channel × function. The warehouse needs that turned into an instruction: heads needed per department tomorrow from the
projection, against the heads present, so it can redeploy. The attendance app already records deployments (people moved for a
day to cover volume). Those are to be taken as is.

## Goals
1. Day-on-day ₹ per channel × function per site (actual), with heads and items, next to the ideal ₹ for the same day.
2. Deployed people count in the receiving department for the whole day (Malhar's decision).
3. Ideal manpower shown two ways: the planning day (today's rule: average + half the gap to the peak) and the **average day**
   (month projection ÷ calendar days ÷ units per head, Malhar's decision). Excess heads = actual − ideal, per function.
4. A daily plan for the warehouse in the **attendance app**, next to the Deployment panel: heads needed per department × shift
   for tomorrow and today, against heads present or rostered, plus the surplus or shortfall. Cost Control gets a clean read-only
   summary of the same numbers (Malhar: "A for the detailed view, DoD summary cleanly visible in Cost Control").
5. Logistics: check the current numbers and add reduction levers with ₹ where data allows.
6. Clean up the pages: less text, plain labels, then a design review (apple-design skill).

## Non-goals
- No per-hour deployment split (the whole day goes to the receiver).
- No change to how payroll is booked (payroll.ts → Cost Master → salary master stays).
- No new cost lines beyond manpower and freight in this round.
- GTM for the cost charter is Malhar's own work, not built here.

## Anti-goals
- Long explanatory text, or numbers that need a paragraph to defend them. If a number can't be explained in one line, it doesn't ship.
- A second, different head count. Cost Control, the planner and the warehouse plan must read the same heads.

## Pieces, in order

### 1. Deployments in the head counts + daily channel × function cost
- **Attendance app (`wh-attendance-migrate`):** the manpower integration API (`/api/v1/integrations/manpower`) and the captured
  daily snapshot (`daily_employee_manpower`) report a deployed person under the **destination facility and department** for
  that `work_date`, as approved transfers already do. A deployment whose `ended_at` is set still counts for the whole day. Also
  add `deployments` to the API response (or a sibling endpoint `/api/v1/integrations/deployments?from&to`): one row per
  deployment with date, shift, from and to facility and department, and reason. Counts only; no names leave the app.
- **Central Ops:** no schema change for heads (`mp_daily` already stores day × site × func). Store the deployment rows in
  a new `mp_deploy_daily` (day, site, shift, from_func, to_func, heads, reason) for display only.
- **Cost Control overview:** a new **Day on day** section. Rows are days (last 30), columns are functions; each cell shows ₹ (actual) and
  colours by actual vs ideal ₹. Toggle ₹ / heads / ₹ per item. Site Both / South / North. A day with deployments has a marker;
  hover lists "12 from B2C Forward → B2B Forward". Built on `costBase` (cells per site × day already exist).
- Support (Inventory, Admin) stays its own column so the row adds up to the site's manpower ₹ for the day.

### 2. Ideal recheck
- Add the average-day ideal next to the planning-day ideal in `math.ts` / `aggregate.ts`: `avgDayHeads = monthProjection ÷
  calendarDays(month) ÷ unitsPerHead`; on roll as now (× days ÷ 23 × 1.10). Both are shown; gap causes keep using the planning day.
- The Day on day ideal for a day = that day's projection ÷ units per head (on the floor), floored at the minimum crew (teams.ts).
- Cross-check: load the Blr `Latest_Dept_Daily_Summary` (sub-department × day: active MP, target per head, projection, achieved,
  from May 2026) once as a CSV seed. Use it to show picker / packer / manifest heads against our stage-level need for South. It
  is a reference table, not a source of truth for heads.
- Re-verify the IPPs against the Cost Master processing tabs (YLK / Tauru) and the Blr sheet's targets per head. List every
  mismatch for Malhar; change nothing without his OK.
- Superseded 3 Dec 2026 (Malhar): the IPP in force is the "WH Cost_3PL Vs Snitch › IPP - Targets" sheet and is not changed.
  The Blr and Tauru sheets are warehouse-made and do not set any norm or rule; the two cross-checks above are dropped.

### 3. Warehouse daily plan (attendance app)
- Central Ops exposes `GET /api/v1/plan?site=&from=&to=` (token auth, the same scheme as the manpower token, reversed):
  per day × department × shift → heads needed (projection ÷ IPP over the department's stages, average-day basis, at least the
  minimum crew).
- The attendance app shows a **Plan** card above the Deployment panel: department, needed, present, surplus/short. A surplus
  department links to "Deploy" pre-filled with the department that's short. Today and tomorrow only.
- Cost Control's Day on day section shows the same needed-vs-present per function as a read-only line under the grid.

### 4. Logistics
- Recheck B2C CPS by courier and the B2B lane rates against the Oct/Nov bills; flag months where the partner file and the bills
  disagree.
- Levers, each with ₹ where the data allows: cross-zone B2B (rulebook followed; exists), own vehicle Delhi (lane ₹ vs own
  vehicle cost), B2C order splitting (shipments per order), long-tail courier premium (exists), credit notes outstanding.
- B2B Retail split by NSO / replenishment / Qcom from **ORDER_TYPE in UNICOMMERCE_FACT_ITEMS_INTERMEDIATE** (Malhar, 2 Dec).
  Pull the distinct values first and show Malhar the mapping before using it. Split items, heads (by items share) and ₹.

### 5. Clean-up + design review
- Cut help text to one line per section; remove definitions nobody reads; keep a single "How these are counted" drawer.
- Run the apple-design review over `/functions` and `/functions/<fn>`; fix what it raises within these pages.

## Approaches considered (warehouse plan)
- **A. In the attendance app, next to Deployments (picked).** Managers act in the same place they see the plan.
- B. A card on Cost Control: faster, but warehouse managers would need logins and a new habit.
- C. n8n WhatsApp/email: no UI, but no action either, and easy to ignore.
Malhar picked A, with the summary also visible in Cost Control.

## Constraints
- Local DB is the PGlite copy only, never `.env.local`'s DATABASE_URL (prod). Snowflake read-only.
- Checks before any commit: `npx tsc --noEmit -p .`, `check-wcm`, `check-processing`, `check-functions`.
- The Deployment module is **live on the attendance app's prod** (Malhar, 2 Dec) but uncommitted in the local
  `wh-attendance-migrate`. Don't change or commit the module itself; touch only the integration API and the new Plan card, and
  keep those changes in their own files so Malhar can commit them apart from his work.
- Next.js 16 in Central Ops: read `node_modules/next/dist/docs/` before touching routing or APIs.

## Open (Malhar)
- Tauru tracker export ("Wh Capacity", "Monthly MP-North WH"); the connector returned it without cell values.

## Settled after the builder check (2 Dec)
- **Heads and ₹ move together.** A deployed person is reported once, under the destination (as transfers are now); the source
  loses them. A function's ₹ = its head-days × the site-month rate (`costBase`), so ₹ follows the person. Nothing is double counted.
- **Department mapping:** attendance departments map to functions through the existing `mp_func_map` (and `normalizeDepartment`
  in the attendance app). Shared departments (B2C Forward, B2B Forward) split by today's rules. New strings get a map row, not code.
- **Which ideal where (my call):** the warehouse plan and the Day on day ideal use **that day's projection ÷ units per head**
  (the actionable number). The average-day ideal is the month-level column beside the planning day. Both apps read the same
  Central Ops function, so the numbers are the same everywhere.
- **Tomorrow's heads (my call):** "rostered" comes from the attendance app's `shift_rosters`; today uses present. The
  projection is split across Day / Night by the department's shift mix of present heads over the last 14 days.
- **Deployments:** single-day (`work_date`), one open per employee; cross-site only WH1 ↔ WH2 (both South), so one `site`
  column is enough. Forward-only: no backfill before the module went live.
- **Plan endpoint (my call):** heads only, no ₹, to the attendance app. A shared secret in both apps' env
  (`CENTRALOPS_PLAN_TOKEN`); server-to-server only.
- **Blr sheet:** exported once through the Drive connector into a one-off seed; refresh by re-running the script.
- **Reason text** passes through as is (internal ops data, shown only in Central Ops).

## Left to the builder
- Exact component layout of the Day on day grid (keep it to one screen at 1280 px wide).
- Endpoint naming within the existing patterns of each app.
