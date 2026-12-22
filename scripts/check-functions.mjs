// Self-check: shared maths for the AOP Functions view.
// node --experimental-strip-types scripts/check-functions.mjs
import assert from "node:assert/strict";
import { unitsPerHead, idealHeads, manpowerGap, perUnit, zoneClass, dearerWh, longTailPremium, splitSavings } from "../src/server/functions/math.ts";
import { workbookActual, workbookMonthVolumes } from "../src/server/functions/workbookHistory.ts";

const close = (a, b, d = 0.01) => assert.ok(Math.abs(a - b) < d, `${a} ≠ ${b}`);
close(unitsPerHead([{ ipp: 1000, unit: "unit" }, { ipp: 1600, unit: "unit" }, { ipp: 100, unit: "box" }]), 510.64);
close(unitsPerHead([{ ipp: 80, unit: "unit", pass: 0.15 }]), 533.33);
assert.equal(unitsPerHead([{ ipp: null, unit: "unit" }]), null);
assert.deepEqual(idealHeads(10000, 512.82), { floor: 20, roll: 22 });
assert.equal(idealHeads(null, 500), null);

// ₹ per head-day = 23000 ÷ 23 = 1000. Head-days present: ideal S 300 (processed ÷ uph + crew), projected average day Pavg 450, plan P 500,
// actual A 480, held-up 10. Idle on the projection = min(170 left, 450 − 300) = 150, peak cover = min(20, 500 − 450) = 20, output per head 0
const input = { salary: 23000, idealHeadDays: 300, planAvgHeadDays: 450, planHeadDays: 500, actualHeadDays: 480, heldUpHeadDays: 10 };
const by = (g, c) => g.find((p) => p.cause === c);
const total = (g) => g.reduce((a, p) => a + (p.rupees ?? 0), 0);
const g = manpowerGap(input);
close(by(g, "volume").rupees, 150000);
close(by(g, "plan_peak").rupees, 20000);
close(by(g, "held_up").rupees, 10000);
close(by(g, "below_ipp").rupees, 0);
assert.equal(by(g, "absenteeism").rupees, null);
close(total(g), 180000); // = (A − S) × 1000 exactly
// staffed above the plan: the 60 head-days beyond it are output per head
const ga = manpowerGap({ ...input, actualHeadDays: 560 });
close(by(ga, "volume").rupees, 150000); close(by(ga, "plan_peak").rupees, 50000); close(by(ga, "below_ipp").rupees, 50000); close(total(ga), 260000);
// staffed below the need (beat the norm): no idle, a minus on output per head
const gb = manpowerGap({ ...input, actualHeadDays: 280, heldUpHeadDays: null });
close(by(gb, "volume").rupees, 0); close(by(gb, "plan_peak").rupees, 0); close(by(gb, "below_ipp").rupees, -20000); close(total(gb), -20000);
assert.equal(by(gb, "held_up").rupees, null);
// volume above the projection: nothing idle on the plan
const gc = manpowerGap({ ...input, idealHeadDays: 520, actualHeadDays: 560 });
close(by(gc, "volume").rupees, 0); close(by(gc, "plan_peak").rupees, 0); close(by(gc, "below_ipp").rupees, 30000); close(total(gc), 40000);
// idle is only counted up to the heads present: staffed between the need and the plan
const gd = manpowerGap({ ...input, actualHeadDays: 380 });
close(by(gd, "volume").rupees, 70000); close(by(gd, "plan_peak").rupees, 0); close(total(gd), 80000);

// ad-hoc work: 30 head-days come out before idle; the causes still add up to A − S
const g3 = manpowerGap({ ...input, adhocHeadDays: 30 });
close(by(g3, "adhoc").rupees, 30000);
close(by(g3, "volume").rupees, 140000);
close(by(g3, "plan_peak").rupees, 0);
close(total(g3), 180000);
assert.equal(by(g, "adhoc").rupees, null);
assert.equal(perUnit(100000, 15, 18000), null);
assert.equal(perUnit(100000, 20000, 18000), 5);
assert.equal(zoneClass("North", "NORTH"), "home");
assert.equal(zoneClass("North", "SOUTH"), "cross");
assert.equal(zoneClass("South", "WEST"), "eastwest");
assert.equal(zoneClass("North", "EXCLUDED"), "unmapped");
// West in a month: North ₹14/unit for 1,000 units, South ₹10/unit for 500 → South is the ideal; extra = 1,000 × ₹4
assert.deepEqual(dearerWh({ North: 14, South: 10 }, { North: 1000, South: 500 }), { cheaper: "South", units: 1000, rupees: 4000 });
assert.equal(dearerWh({ North: 10, South: 10 }, { North: 20, South: 40 }).units, 0);
assert.equal(dearerWh({ North: 9, South: 11 }, { North: 20, South: 40 }).rupees, 80);
assert.equal(dearerWh({ North: null, South: 10 }, { North: 1000, South: 500 }), null);
// A: apparel ₹80/ship, 10 shoes at ₹200 → +₹1,200; B: no apparel → its 5 shoes unpriced; winterwear is not long tail
assert.deepEqual(longTailPremium([{ courier: "A", grp: "Apparel only", ships: 100, cost: 8000 }, { courier: "A", grp: "Shoes", ships: 10, cost: 2000 },
  { courier: "A", grp: "Winterwear", ships: 10, cost: 1200 }, { courier: "B", grp: "Shoes", ships: 5, cost: 900 }], ["Shoes"]), { rupees: 1200, ships: 10, unpriced: 5 });
assert.equal(zoneClass("South", null), "unmapped");
console.log("functions math OK");

// Task 4: aggregation of day rows to month points, and the rulebook slot's processing weekday
import { toMonthPoints, toDayPoints, processingWeekday, projectedStaff, weekPlan } from "../src/server/functions/aggregate.ts";
const day = (d, projected, processed, presentHeads, site = "South") => ({ day: d, site, projected, received: null, processed, issues: null, presentHeads, overlay: null });
assert.deepEqual(workbookMonthVolumes("b2b_retail", "2026-04", ["South", "North"], []),
  { projected: 537196, processed: 602654, usedProjection: true, usedProcessed: true });
assert.deepEqual(workbookMonthVolumes("b2c_shopify", "2026-09", ["South", "North"], [day("2026-09-22", 1200, 2800, null)]),
  { projected: 1200 + 92795, processed: 175338, usedProjection: true, usedProcessed: true });
// returns have no workbook rows: putaway from April and the S&OP plan rows cover them
assert.deepEqual(workbookMonthVolumes("b2c_returns", "2026-09", ["South", "North"], []),
  { projected: null, processed: null, usedProjection: false, usedProcessed: false });
assert.deepEqual(workbookMonthVolumes("inwards", "2026-10", ["South"], [day("2026-10-15", 1200, 800, null)]),
  { projected: 1200, processed: 800, usedProjection: false, usedProcessed: false });
// Processing's volume where the review rows have no actual (Inward Apr–Aug): the workbook's full-month actual, per site; none → null
assert.equal(workbookActual("inwards", "2026-04-01", "North"), 426518);
assert.equal(workbookActual("inwards", "2026-08", "South"), 530229);
assert.equal(workbookActual("b2c_returns", "2026-04", "South"), null);
assert.equal(workbookActual("inwards", "2026-11", "South"), null);
// Both: a site missing the day makes received / projected missing, never the other site's half
{
  const rows = [{ ...day("2026-11-01", 100, null, 2), received: null }, { ...day("2026-11-01", 50, 0, 2, "North"), received: 0 }];
  const [b] = toDayPoints(rows, { "2026-11": 100 }, 23000);
  assert.equal(b.received, null); assert.equal(b.processed, null); assert.equal(b.projected, 150);
  const [b2] = toDayPoints([{ ...rows[0], received: 7 }, rows[1]], { "2026-11": 100 }, 23000);
  assert.equal(b2.received, 7);
}
const [mp] = toMonthPoints([day("2026-11-01", 100, 200, 2), day("2026-11-02", 300, 200, 2)], { "2026-11": 100 }, 23000);
assert.equal(mp.projected, 400);
// ideal: the 400 units processed ÷ 100 = 4 head-days × ₹1,000 = ₹4,000, ₹10 a unit, 2 people on shift a day; the projection does not move it
assert.equal(mp.idealCost, 4000);
assert.equal(mp.idealCostPerUnit, 10);
assert.equal(mp.idealHeads, 2);
assert.equal(mp.actualHeads, 2);
// the page's plan: each day's own projection, 1 + 3 people = ₹4,000, 2 a day on shift; at 70 % availability a roster of 2 ÷ 0.7. No peak cover, no other buffer
{
  const rows = [day("2026-11-01", 100, 200, 2), day("2026-11-02", 300, 200, 2)], pts = toMonthPoints(rows, { "2026-11": 100 }, 23000);
  projectedStaff(pts, rows, "month", { "2026-11": 100 }, 23000, { "2026-11": 21 }, {}, "2026-11-01", "2026-11-02");
  close(pts[0].planHeads, 2); close(pts[0].planCost, 4000); close(pts[0].planCostPerUnit, 10); close(pts[0].roster, 2 / 0.7);
  projectedStaff(pts, rows, "month", { "2026-11": 100 }, 23000, { "2026-11": 21 }, { South: 10 }, "2026-11-01", "2026-11-02");
  close(pts[0].planHeads, 2 + 10 * 0.7);                                  // a crew of 10 on roll is 7 on shift
  const gap = [rows[0], { ...rows[1], projected: null }]; projectedStaff(pts, gap, "month", { "2026-11": 100 }, 23000, {}, {}, "2026-11-01", "2026-11-02");
  assert.equal(pts[0].planHeads, null); assert.equal(pts[0].planCost, null); assert.equal(pts[0].roster, null); // a day without a projection: missing, never 0
}
// a week's S&OP volume goes on the days the handover calendar needs; weekly and monthly totals hold, months never mix, an unplanned month stays missing
{
  const days = Array.from({ length: 61 }, (_, i) => new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10));
  const plan = [{ day: "2026-10-09", qty: 700 }, { day: "2026-10-30", qty: 300 }], w = weekPlan(plan, days, () => 1), sum = (f) => [...w].filter(([d]) => f(d)).reduce((a, [, q]) => a + (q ?? 0), 0);
  close(w.get("2026-10-05"), 100); close(w.get("2026-10-11"), 100); assert.equal(w.get("2026-10-12"), 0);
  close(w.get("2026-10-26"), 50); close(w.get("2026-10-31"), 50); assert.equal(w.get("2026-11-01"), null);
  close(sum((d) => d < "2026-11"), 1000);
  const own = weekPlan(plan, days, () => null); assert.equal(own.get("2026-10-09"), 700); assert.equal(own.get("2026-10-08"), 0); // no rulebook: S&OP's own days
}
assert.equal(mp.actualCost, 4000);
assert.equal(mp.costPerUnit, 10);
// no projection for the month → projected and plan are missing, never 0; the ideal still stands on what was processed
const [np] = toMonthPoints([day("2026-11-01", null, 200, 2)], { "2026-11": 100 }, 23000);
assert.equal(np.projected, null);
assert.equal(np.planHeads, null);
assert.equal(np.planCost, null);
assert.equal(np.idealCost, 2000);
// day mode: Both = sum of the sites
const dp = toDayPoints([day("2026-11-01", 100, 200, 2), day("2026-11-02", 300, 200, 2), day("2026-11-01", 50, 100, 1, "North")], { "South|2026-11": 100, "North|2026-11": 50 }, 23000, "2026-11-01", "2026-11-01");
assert.equal(dp.length, 1);
assert.equal(dp[0].idealHeads, 4); // South 200 ÷ 100 + North 100 ÷ 50
assert.equal(dp[0].actualHeads, 3);
// Processing's month actuals replace the attendance figure (ties to AOP › Processing)
const [op] = toMonthPoints([day("2026-11-01", 100, 200, 2), day("2026-11-02", 300, 200, 2)], { "2026-11": 100 }, 23000, undefined, undefined, { "South|2026-11": { heads: 7, cost: 9000 } });
assert.equal(op.actualHeads, 7);
assert.equal(op.actualCost, 9000);
assert.equal(processingWeekday("Monday 5 AM"), "Sunday");
assert.equal(processingWeekday("Sunday 5 AM"), "Saturday");
assert.equal(processingWeekday("Thursday 6 PM"), "Thursday");
assert.equal(processingWeekday(null), null);
assert.equal(processingWeekday("garbage"), null);
console.log("functions aggregate OK");
// Both: a part missing on either site is missing for Both (North has no attendance or scans that day)
const [bp] = toDayPoints([day("2026-11-01", 100, 200, 2), day("2026-11-01", 50, null, null, "North")], { "2026-11": 100 }, 23000, "2026-11-01", "2026-11-01");
assert.equal(bp.actualCost, null);
assert.equal(bp.actualHeads, null);
assert.equal(bp.processed, null);
console.log("functions Both OK");

// Task 5 / Task 6 fix 1: an order re-timed to the nearest rulebook weekday forward (early) or back (breached), within 6 days
import { retimeToWeekday } from "../src/server/functions/aggregate.ts";
assert.equal(retimeToWeekday("2026-11-04", "Monday", "forward"), "2026-11-09"); // Wed → next Mon
assert.equal(retimeToWeekday("2026-11-04", "Monday", "back"), "2026-11-02");
assert.equal(retimeToWeekday("2026-11-04", "Wednesday", "forward"), "2026-11-04");
assert.equal(retimeToWeekday("2026-11-04", "Wednesday", "back"), "2026-11-04");
assert.equal(retimeToWeekday("2026-11-06", "Monday", "forward"), "2026-11-09"); // Fri early for Monday → the coming Monday, not the past one
assert.equal(retimeToWeekday("2026-11-08", "Monday", "forward"), "2026-11-09");
assert.equal(retimeToWeekday("2026-11-04", "Saturday", "back"), "2026-10-31");
assert.equal(retimeToWeekday("2026-11-04", "Someday", "forward"), "2026-11-04");
console.log("functions retime OK");

// Fix round 1: a month's ₹ shared to the window by processed units
import { unitShare } from "../src/server/functions/aggregate.ts";
assert.equal(unitShare(1000, 400, 100), 250);
assert.equal(unitShare(1000, 0, 100), null);
assert.equal(unitShare(1000, null, 100), null);
assert.equal(unitShare(null, 400, 100), null);
console.log("functions unit share OK");
// grey lines name site-months as short runs
import { spans } from "../src/server/functions/aggregate.ts";
const both = ["South", "North"];
assert.equal(spans(["South|2026-04", "North|2026-04", "South|2026-05", "North|2026-05", "South|2026-06", "North|2026-06", "North|2026-10"], both), "Apr–Jun 2026 (both sites), North Oct 2026");
assert.equal(spans(["South|2026-12", "South|2027-01"], ["South"]), "Dec 2026–Jan 2027");
assert.equal(spans(["South|2026-09-01"], both), "South Sep 2026");
console.log("functions spans OK");
// B2C Shopify courier gap: each courier against its own Jul–Sep cost per shipment
import { courierSplit } from "../src/server/functions/aggregate.ts";
const lg = [{ courier: "A", month: "2026-07-01", cost: 100, fwd: 10 }, { courier: "A", month: "2026-08-01", cost: 300, fwd: 10 }, { courier: "A", month: "2026-10-01", cost: 300, fwd: 10 },
  { courier: "B", month: "2026-10-01", cost: 50, fwd: 10 }];
const jas = ["2026-07", "2026-08", "2026-09"];
const billed = { month: "2026-10-21", courier: "A", n: 100 };
const missingBill = { ...billed, month: "2026-11-01" };
assert.equal(courierSplit([billed], lg, jas).parts[0].rupees, 1000);
assert.equal(courierSplit([missingBill], lg, jas).parts, null);
const mixedBills = courierSplit([billed, missingBill], lg, jas);
assert.equal(mixedBills.parts, null);
assert.deepEqual(mixedBills.unpriced, [{ label: "A (2026-11, no usable bill)", n: 100 }]);
assert.equal(courierSplit([{ ...billed, courier: "B" }], lg, jas).parts, null);
console.log("functions courier OK");
// gap pairs like the summary: a day with no attendance is left out of both sides, so Σ causes = Σ paired (actual − ideal)
import { windowGap } from "../src/server/functions/aggregate.ts";
const gr = [day("2026-11-01", 100, 200, 2), day("2026-11-02", 300, 200, null), day("2026-11-03", 200, 150, 3)];
const gpts = toDayPoints(gr, { "2026-11": 100 }, 23000, "2026-11-01", "2026-11-03");
const pairedGap = gpts.filter((p) => p.actualCost != null && p.idealCost != null).reduce((a, p) => a + p.actualCost - p.idealCost, 0);
const wg = windowGap("day", gr, { "2026-11": 100 }, 23000, ["South"], "2026-11-01", "2026-11-03");
close(wg.gap.reduce((a, p) => a + (p.rupees ?? 0), 0), pairedGap);
assert.deepEqual(wg.dropped, ["2026-11-02"]);
// month view on Processing's volume: Σ causes = the chart's actual − ideal on the same units
{
  const mr = [day("2026-11-01", 400, 200, 3), day("2026-11-02", 400, 200, 3)], vol = { "South|2026-11": 300 };
  const [pt] = toMonthPoints(mr, { "2026-11": 100 }, 23000, undefined, undefined, undefined, undefined, vol);
  const mg = windowGap("month", mr, { "2026-11": 100 }, 23000, ["South"], "2026-11-01", "2026-11-02", { volume: vol });
  close(mg.gap.reduce((a, p) => a + (p.rupees ?? 0), 0), pt.actualCost - pt.idealCost); // 6 − 3 head-days = ₹3,000
  close(mg.gap.find((p) => p.cause === "volume").rupees, 3000); // projected 400 a day for 150 processed: all of it idle on the projection
}
console.log("functions gap pairing OK");
// month ₹/unit divides by Processing's units (sheet final output, else S&OP actual), never scanned output; none → null
const mrows = [day("2026-11-01", 100, 200, 2), day("2026-11-02", 300, 200, 2)];
assert.equal(toMonthPoints(mrows, { "2026-11": 100 }, 23000, undefined, undefined, undefined, undefined, { "South|2026-11": 500 })[0].costPerUnit, 8); // ₹4000 ÷ 500
assert.equal(toMonthPoints(mrows, { "2026-11": 100 }, 23000, undefined, undefined, undefined, undefined, { "South|2026-11": null })[0].costPerUnit, null);
assert.equal(toMonthPoints(mrows, { "2026-11": 100 }, 23000, undefined, undefined, undefined, undefined, { "South|2026-11": null })[0].idealCostPerUnit, null);
console.log("functions month per-unit OK");

// Task 2 (backfill): order placement against the next rulebook cutoff (Malhar, 25 Nov 2026): ≤ 48 h before = within (the window); 48–72 h = early;
// after the cutoff or > 72 h before (placed after the previous one) = breached
import { placementSla } from "../src/server/functions/aggregate.ts";
const wed = { cutoff: "Wednesday 12 PM" };
assert.equal(placementSla("2026-06-03T10:00", wed), "WITHIN_SLA");                 // the cutoff day, before 12 PM
assert.equal(placementSla("2026-06-03 14:00:00", wed), "BREACHED");                 // after it
assert.equal(placementSla("2026-06-01T12:00", wed), "WITHIN_SLA");                 // Monday 12 PM: exactly 48 h before
assert.equal(placementSla("2026-06-01T11:00", wed), "EARLY_CREATION");             // 49 h before
assert.equal(placementSla("2026-05-31T12:00", wed), "EARLY_CREATION");             // Sunday 12 PM: exactly 72 h
assert.equal(placementSla("2026-05-31T10:00", wed), "BREACHED");                   // 74 h: after the previous cutoff
assert.equal(placementSla("2026-05-30T15:00", { cutoff: "Monday 9 AM" }), "WITHIN_SLA");     // Saturday 3 PM for Monday 9 AM: 42 h
assert.equal(placementSla("2026-05-29T15:00", { cutoff: "Monday 9 AM" }), "EARLY_CREATION"); // Friday 3 PM: 66 h
assert.equal(placementSla("2026-06-03T10:00", null), null);
assert.equal(placementSla("2026-06-03T10:00", { cutoff: "" }), null);
console.log("functions placement OK");

// Task 3 (backfill): returns are two functions over disjoint streams; B2B returns' processed is null on a day the putaway feed
// has no row (only B2C returns-app rows), 0 when putaway ran with no B2B returns
import { FN } from "../src/server/functions/types.ts";
import { stageTotal } from "../src/server/functions/aggregate.ts";
assert.ok("b2c_returns" in FN && "b2b_returns" in FN && !("returns" in FN));
assert.ok(!FN.b2c_returns.streams.some((s) => FN.b2b_returns.streams.includes(s)));
assert.ok(!FN.b2c_returns.processed.streams.some((s) => FN.b2b_returns.processed.streams.includes(s)));
const b2cOnly = [{ day: "2026-08-10", site: "North", stream: "B2C Returns Shopify", event: "received", qty: 900 },
  { day: "2026-08-10", site: "North", stream: "B2C Returns Marketplace", event: "qc", qty: 400 }];
const b2b = FN.b2b_returns.processed;
const rp = stageTotal(b2cOnly, "North", "2026-08-10", b2b.event, b2b.streams);
assert.equal(rp, null);
assert.equal(toMonthPoints([{ ...day("2026-08-10", 100, rp, 2, "North"), received: rp }], { "2026-08": 100 }, 23000)[0].processed, null);
assert.equal(stageTotal([...b2cOnly, { day: "2026-08-10", site: "North", stream: "B2C Returns (channel open)", event: "putaway", qty: 700 }], "North", "2026-08-10", b2b.event, b2b.streams), 0);
assert.equal(stageTotal([{ day: "2026-08-10", site: "North", stream: "B2B Returns Retail", event: "putaway", qty: 50 }], "North", "2026-08-10", b2b.event, b2b.streams), 50);
console.log("functions returns split OK");
// B2B Marketplace dispatched comes from UC items only: SLA rows for other streams that day don't make it 0 — null until UC wrote the site-day
const mpSla = [{ day: "2026-11-22", site: "South", stream: "B2C Shopify", event: "dispatched", qty: 900, source: "warehouse_sla_performance" }];
const mpUc = { day: "2026-11-22", site: "South", stream: "B2C Shopify", event: "ordered", qty: 800, source: "uc_items" };
assert.equal(stageTotal(mpSla, "South", "2026-11-22", "dispatched", FN.b2b_marketplace.processed.streams), null);
assert.equal(stageTotal([...mpSla, mpUc], "South", "2026-11-22", "dispatched", FN.b2b_marketplace.processed.streams), 0);
assert.equal(stageTotal([...mpSla, mpUc, { ...mpUc, stream: "B2B Marketplace", event: "dispatched", qty: 40 }], "South", "2026-11-22", "dispatched", FN.b2b_marketplace.processed.streams), 40);
assert.equal(stageTotal(mpSla, "South", "2026-11-22", "dispatched", FN.b2c_shopify.processed.streams), 900);
console.log("functions B2B MP UC-only OK");

// Task 4 (backfill): month ₹/unit = Σ₹ ÷ Σunits over the same days — Processing's cost at its share of the month over volume × that share;
// with no Processing actuals, the attendance days' cost over volume × attendance days ÷ the month's days in the window. Ideal takes the same units: ₹ per
// head-day ÷ units per head (₹1,000 ÷ 100 = ₹10), whatever share of the month the ₹ covers.
const oct = Array.from({ length: 31 }, (_, i) => day(`2026-10-${String(i + 1).padStart(2, "0")}`, 100, 200, i >= 28 ? 30 : null, "North"));
const octVol = { "North|2026-10": 235504 };
const [s3] = toMonthPoints(oct, { "2026-10": 100 }, 23000, undefined, undefined, { "North|2026-10": { heads: 40, cost: 132000, share: 3 / 31 } }, undefined, octVol);
close(s3.costPerUnit, 5.79, 0.01); // not 132000 ÷ 235504 = 0.56
close(s3.actualUnits, 235504 * 3 / 31);
close(s3.idealCostPerUnit, 10);
const [s1] = toMonthPoints(oct, { "2026-10": 100 }, 23000, undefined, undefined, { "North|2026-10": { heads: 40, cost: 132000, share: 1 } }, undefined, octVol);
close(s1.costPerUnit, 132000 / 235504, 1e-9);
const [fb] = toMonthPoints(oct, { "2026-10": 100 }, 23000, undefined, undefined, undefined, undefined, octVol); // attendance 29–31 only
assert.equal(fb.actualCost, 3 * 30 * 1000);
close(fb.costPerUnit, 90000 / (235504 * 3 / 31), 1e-9);
close(fb.idealCostPerUnit, 10);
close(s1.idealCostPerUnit, 10);
console.log("functions same-days per-unit OK");

// Task 6 (backfill): the rulebook scenario moves only late orders (EARLY_CREATION / BREACHED); WITHIN_SLA and no-rule (null) orders keep their day
import { retimeOrders, scenarioDelta, placementShare } from "../src/server/functions/aggregate.ts";
const wedOrders = [ // Wed 4 Nov; slot "Monday 6 PM" → breached back to Mon 2 Nov, early forward to Mon 9 Nov
  { day: "2026-11-04", site: "South", tat: "Monday 6 PM", sla: "BREACHED", qty: 10 },
  { day: "2026-11-04", site: "South", tat: "Monday 6 PM", sla: "EARLY_CREATION", qty: 5 },
  { day: "2026-11-04", site: "South", tat: "Monday 6 PM", sla: "WITHIN_SLA", qty: 7 },
  { day: "2026-11-04", site: "South", tat: "Monday 6 PM", sla: null, qty: 3 },
  { day: "2026-11-04", site: "South", tat: null, sla: "BREACHED", qty: 2 }, // no slot: stays
];
const rt = retimeOrders(wedOrders, "2026-11-01", "2026-11-30");
assert.equal(rt.find((r) => r.day === "2026-11-02").received, 10);
assert.equal(rt.find((r) => r.day === "2026-11-09").received, 5);
assert.equal(rt.find((r) => r.day === "2026-11-04").received, 12); // 7 within + 3 no rule + 2 no slot
assert.equal(rt.length, 3);
// manpower part shows while freight is missing (Nov has no LR file); the total is missing, never manpower alone
const sd = scenarioDelta([{ asIsCost: 1000, cost: 600 }, { asIsCost: 500, cost: 700 }], [null], 100);
assert.equal(sd.deltaManpower, 200);
assert.equal(sd.manpowerPerUnit, 2);
assert.equal(sd.deltaFreight, null);
assert.equal(sd.deltaRupees, null);
assert.equal(sd.deltaPerUnit, null);
const sd2 = scenarioDelta([{ asIsCost: 1000, cost: 600 }], [50, 30], 100);
assert.equal(sd2.deltaFreight, 80);
assert.equal(sd2.deltaRupees, 480);
assert.equal(sd2.deltaPerUnit, 4.8);
assert.equal(scenarioDelta([], [], 100).deltaManpower, null);
assert.equal(scenarioDelta([{ asIsCost: 1000, cost: 600 }], [5], null).manpowerPerUnit, null);
// "Ordered in rulebook window": within ÷ units judged; no-rule (null) units are out of the denominator
assert.deepEqual(placementShare([{ sla: "WITHIN_SLA", qty: 20 }, { sla: "BREACHED", qty: 60 }, { sla: "EARLY_CREATION", qty: 20 }, { sla: null, qty: 100 }]), { overlay: 20, overlayBase: 100 }); // early (48–72 h) is outside the window
assert.deepEqual(placementShare([{ sla: null, qty: 100 }]), { overlay: null, overlayBase: null });
console.log("functions rulebook scenario OK");

// Functions overview (actuals): pools add back, missing stays null, the total counts each head once
{
  const { poolShare, dayCells, perTxn, salaryPerHead, OVERVIEW_FN } = await import("../src/server/functions/overviewMath.ts");
  for (const s of ["South", "North"]) {
    close(poolShare("b2b_retail", s) + poolShare("b2b_marketplace", s), 1);
    close(poolShare("b2c_shopify", s) + poolShare("b2c_marketplace", s), 1);
    assert.equal(poolShare("inwards", s), 1);
  }
  close(poolShare("b2b_marketplace", "North"), 7 / 30.5);
  const H = [{ day: "2026-10-05", site: "North", dept: "B2B Forward", heads: 61 }, { day: "2026-10-05", site: "North", dept: "Inward", heads: 20 },
    { day: "2026-10-05", site: "North", dept: "Admin", heads: 3 }];
  const S = [{ day: "2026-10-05", site: "North", stream: "B2B Retail", event: "dispatched", qty: 900, source: "warehouse_sla_performance" },
    { day: "2026-10-05", site: "North", stream: "Inward", event: "putaway", qty: 2000, source: "putaway_tracking" }];
  const c = dayCells("North", H, S);
  close(c.b2b_retail.heads + c.b2b_marketplace.heads, 61);              // the shared pool, split and added back
  assert.equal(c.total.heads, 84);                                        // every department once
  close(Object.keys(OVERVIEW_FN).reduce((a, f) => a + c[f].heads, 0) + c.support.heads, 84); // functions + support = total
  assert.equal(c.b2b_retail.txn, 900);
  assert.equal(c.b2c_shopify.txn, 0);                                     // the forward feed ran that day: no Shopify packages = 0
  assert.equal(c.b2b_marketplace.txn, null);                              // B2B MP dispatch is UC-items only: no UC row = not covered
  assert.equal(c.b2c_returns.txn, 0);                                     // the putaway feed ran that day (Inward pieces): no B2C return pieces = 0
  assert.equal(c.support.txn, 0);                                         // putaway feed ran, no inventory audit moves = 0
  assert.equal(dayCells("North", H, [S[0]]).b2c_returns.txn, null);      // no putaway rows that day at all: unknown, never 0
  assert.equal(c.total.txn, 2900);                                        // the total is the rows' sum (900 dispatched + 2,000 put away + 0s)
  assert.equal(c.total.complete, false);                                  // …but B2B MP is uncovered, so the day is left out of the total's ₹ per item
  assert.equal(c.b2c_returns.heads, 0);                                   // attendance came in without B2C Return heads: a real 0
  const none = dayCells("North", [], S);
  assert.equal(none.total.heads, null); assert.equal(none.inwards.heads, null); // no attendance at all: unknown
  assert.equal(perTxn(100000, 0), null); assert.equal(perTxn(null, 10), null); assert.equal(perTxn(100000, 4000), 25);
  close(salaryPerHead(4_000_000, 4600), 20000);                           // 200 head-months (4,600 head-days ÷ 23) at ₹20,000
  console.log("functions overview OK");
}

// minimum crew: in the ideal and the actual alike — the causes still add to A − I, the crew leaves output per head, not the plan
{
  const { manpowerGap: mg } = await import("../src/server/functions/math.ts");
  const { crewOf } = await import("../src/server/functions/teams.ts");
  const { toMonthPoints: tmp } = await import("../src/server/functions/aggregate.ts");
  // the crew sits in ideal, plan and the plan's average day alike: it moves no cause, only the total by what the actual carries
  const base = { salary: 23000, idealHeadDays: 300, planAvgHeadDays: 450, planHeadDays: 500, actualHeadDays: 600, heldUpHeadDays: null };
  const g0 = mg(base), g1 = mg({ ...base, idealHeadDays: 320, planAvgHeadDays: 470, planHeadDays: 520 }); // + 20 crew head-days
  const tot = (g) => g.reduce((a, p) => a + (p.rupees ?? 0), 0), by1 = (g, c) => g.find((p) => p.cause === c).rupees;
  close(tot(g1), 280000);                                      // (600 − 320) head-days × ₹1,000
  close(by1(g1, "volume"), by1(g0, "volume"));                 // projected average vs processed: unchanged by the crew
  close(by1(g1, "plan_peak"), by1(g0, "plan_peak"));
  close(by1(g1, "below_ipp"), by1(g0, "below_ipp") - 20000);   // 20 crew head-days the actual carries come out of output per head
  close(crewOf("b2b_retail", "North") + crewOf("b2b_marketplace", "North"), 7); // B2B Forward's crew of 7, split and added back
  assert.equal(crewOf("inwards", "North"), 6);
  assert.equal(crewOf("inwards", "South"), null);              // South not validated: no crew assumed
  const d = (day, p) => ({ day, site: "North", projected: p, received: null, processed: 200, issues: null, presentHeads: 2, overlay: null });
  const [a0] = tmp([d("2026-11-01", 100), d("2026-11-02", 300)], { "2026-11": 100 }, 23000);
  const [a1] = tmp([d("2026-11-01", 100), d("2026-11-02", 300)], { "2026-11": 100 }, 23000, undefined, undefined, undefined, undefined, undefined, { North: 6 });
  close(a1.idealHeads, a0.idealHeads + (6 * 23) / 30);        // on shift: + the crew's daily presence
  console.log("functions minimum crew OK");
}

// B2B Forward split by the month's workload (items ÷ units per head), in the overview and in Processing's rule split alike
{
  const { workloadShare } = await import("../src/server/functions/overviewMath.ts");
  const { ruleSplit } = await import("../src/server/aop/processingMath.ts");
  const sh = workloadShare([{ items: 9000, uph: 450 }, { items: 2000, uph: 500 }]);   // 20 and 4 head-days of work
  close(sh[0], 20 / 24); close(sh[1], 4 / 24);
  assert.equal(workloadShare([{ items: 9000, uph: 450 }, { items: null, uph: 500 }]), null); // unknown part: keep the fixed weights
  const lines = [{ stream: "B2B Retail", process: "Picker", department: "B2B Forward", target: 1000, volume: 30000 },
    { stream: "B2B Marketplace", process: "Picker", department: "B2B Forward", target: 1000, volume: 10000 }];
  const out = ruleSplit("North", lines, new Map([["B2B Forward", 40]]));
  close(out.get("B2B Retail|Picker"), 30); close(out.get("B2B Marketplace|Picker"), 10); // 3 : 1 workload, not the fixed 23.5 : 7
  const none = ruleSplit("North", lines.map((l) => ({ ...l, volume: l.stream === "B2B Marketplace" ? null : l.volume })), new Map([["B2B Forward", 30.5]]));
  close(none.get("B2B Marketplace|Picker"), 7);                                        // no Marketplace volume: fixed weights
  const b2c = ruleSplit("North", [{ stream: "B2C Shopify", process: "Picker", department: "B2C Forward", target: 650, volume: 20000 },
    { stream: "B2C Marketplace", process: "Picker", department: "B2C Forward", target: 650, volume: 60000 }], new Map([["B2C Forward", 40]]));
  close(b2c.get("B2C Shopify|Picker"), 10); close(b2c.get("B2C Marketplace|Picker"), 30); // B2C Forward by volume too (3 Dec), not 12 : 8
  console.log("functions B2B workload split OK");
}

// SLA maths (25 Nov 2026): projection-sized team, carry-over breaches, heads by TAT, SLA share
{
  const { projectionTeam, simulateBacklog, mixHeads, tierLabel, asRunTiers, slaShare, teamRupees } = await import("../src/server/functions/slaMath.ts");
  assert.equal(projectionTeam(1000, 250), 4);
  assert.equal(projectionTeam(null, 250), null); assert.equal(projectionTeam(1000, 0), null);
  const d = (v, c = 100) => ({ day: "x", volume: v, capacity: c });
  assert.deepEqual(simulateBacklog([d(100), d(100)], 1), { exceedDays: 0, breachUnits: 0, total: 200 });
  assert.deepEqual(simulateBacklog([d(150), d(50)], 1), { exceedDays: 1, breachUnits: 0, total: 200 });        // 50 carried one day: within the TAT
  assert.deepEqual(simulateBacklog([d(200), d(100), d(100)], 1), { exceedDays: 1, breachUnits: 0, total: 400 });   // oldest first: day 1's 100 clears on day 2
  assert.deepEqual(simulateBacklog([d(300), d(100), d(100)], 1), { exceedDays: 1, breachUnits: 100, total: 500 }); // 100 of day 1 still open after day 2
  assert.equal(simulateBacklog([d(150), d(null), d(50)], 1).total, 200);                                         // a gap day is skipped
  assert.deepEqual(simulateBacklog([d(300, 100), d(0, 100), d(0, 100)], 0), { exceedDays: 1, breachUnits: 200, total: 300 }); // same-day TAT
  // smallest steady team (FIFO, oldest first) that meets every tier; days after the window clear at the same pace (no new arrivals)
  const near = (a, b) => Math.abs(a - b) < 1e-3;
  assert.ok(near(mixHeads([100, 300, 100], [{ share: 1, tatDays: 0 }], 100), 3));
  assert.ok(near(mixHeads([100, 300, 100], [{ share: 1, tatDays: 1 }], 100), 1.5));   // day 2's 300 over days 2–3; day 3's 100 on day 4
  assert.ok(near(mixHeads([100, 100], [{ share: 0.4, tatDays: 0 }, { share: 1, tatDays: 1 }], 100), 0.7)); // day 2: 30 of day 1 first, then 40 of its own
  assert.ok(near(mixHeads([100, null, 300], [{ share: 1, tatDays: 0 }], 100), 3));     // unknown days skipped
  assert.equal(mixHeads([100], [{ share: 1, tatDays: 1 }], null), null);
  assert.equal(mixHeads([null], [{ share: 1, tatDays: 1 }], 100), null);
  assert.equal(tierLabel([{ share: 0.2, tatDays: 1 }, { share: 1, tatDays: 2 }]), "20 % within 24 h, 80 % within 48 h");
  // as run (26 Nov 2026): the shares the team actually delivered, from the judged units; the rest later
  assert.deepEqual(asRunTiers([{ within: 80, judged: 100, within0: 20, within1: 70 }, { within: 90, judged: 100, within0: 20, within1: 70 }, { within: 5, judged: 10 }]),
    [{ share: 0.2, tatDays: 0 }, { share: 0.7, tatDays: 1 }, { share: 0.85, tatDays: 2 }]);   // rows without the split are left out
  assert.equal(asRunTiers([{ within: 5, judged: 10 }]), null);
  assert.equal(tierLabel([{ share: 0.2, tatDays: 0 }, { share: 0.7, tatDays: 1 }, { share: 0.85, tatDays: 2 }]), "20 % same day, 50 % within 24 h, 15 % within 48 h, 15 % later");
  // 95 % of the period's units on time (Malhar, 25 Nov 2026): a peak day's overflow may be the 5 % that misses
  assert.ok(near(mixHeads([100, 100, 100, 100, 100, 100, 100, 100, 100, 150], [{ share: 1, tatDays: 0 }], 100, 0.95), 1));    // 50 late of 1,050 = 4.8 %
  assert.ok(mixHeads([100, 100, 100, 100, 100, 100, 100, 100, 100, 200], [{ share: 1, tatDays: 0 }], 100, 0.95) > 1);      // 100 late of 1,100 = 9 %: more heads
  assert.deepEqual(slaShare([{ within: 80, judged: 100 }, { within: null, judged: 50 }, { within: 10, judged: 100 }]), { pct: 45, judged: 200 });
  assert.deepEqual(slaShare([]), { pct: null, judged: null });
  assert.equal(teamRupees(4, 30, 23000), 120000);   // heads × days × salary ÷ 23
  assert.equal(teamRupees(null, 30, 23000), null);
  console.log("functions SLA maths OK");
}

// Pointers (25 Nov 2026): team at the projected average day, its ₹ against actual, breaches when volume runs above, heads by TAT
{
  const { pointers } = await import("../src/server/functions/slaMath.ts");
  const row = (day, received, presentHeads = 5) => ({ day, site: "South", projected: 100, received, processed: received, presentHeads });
  const rows = [row("2026-11-01", 100), row("2026-11-02", 300), row("2026-11-03", 100), row("2026-11-04", 100)];
  const p = pointers({ rows, monthRows: rows, sites: ["South"], uph: () => 50, salary: () => 23000, tatDays: 1, capacityPerDay: null,
    sla: [{ within: 90, judged: 100 }], actual: { rupees: 20000, units: 600, heads: 5 } });
  assert.deepEqual(p.sla, { pct: 90, judged: 100, missed: 10, tatDays: 1 });
  assert.equal(p.team.heads, 2);                       // 100 a day ÷ 50 per head
  assert.equal(p.team.rupees, 8000);                   // 2 heads × 4 days × 23,000 ÷ 23
  assert.equal(p.team.saving, 12000);
  assert.deepEqual(p.above, { exceedDays: 1, breachUnits: 100, total: 600, pct: 100 / 6 }); // day 2's 300: 100 still open after a day
  assert.deepEqual(p.byTat.map((t) => t.label), ["same day", "24 h", "48 h", "72 h", "96 h"]);
  assert.ok(p.byTat[0].heads < 6 && p.byTat[0].heads > 4);  // same day at 95 % of 600 units: 30 of day 2's 300 may run late — 270 ÷ 50 = 5.4
  assert.ok(Math.abs(p.byTat[0].heads - 5.4) < 1e-3);
  assert.ok(p.byTat.every((t, i) => i === 0 || t.heads <= p.byTat[i - 1].heads + 1e-9)); // a longer SLA never needs more heads
  assert.equal(p.byTat[1].current, true); assert.equal(p.byTat.filter((t) => t.current).length, 1);
  // a tiered SLA (B2B returns: 20 % within 24 h, the rest within 48 h) is its own current row between 24 h and 48 h
  const mix = pointers({ rows, monthRows: rows, sites: ["South"], uph: () => 50, salary: () => 23000, tatDays: 2, tiers: [{ share: 0.2, tatDays: 1 }, { share: 1, tatDays: 2 }], capacityPerDay: null,
    sla: [], actual: { rupees: 20000, units: 600, heads: 5 } });
  assert.deepEqual(mix.byTat.map((t) => t.label), ["same day", "24 h", "20 % within 24 h, 80 % within 48 h", "48 h", "72 h", "96 h"]);
  assert.deepEqual(mix.byTat.map((t) => t.current), [false, false, true, false, false, false]);
  // as run (returns, 26 Nov 2026): rows scaled to today's output per head, so the current row is the team actually on the floor
  const cal = pointers({ rows, monthRows: rows, sites: ["South"], uph: () => 50, salary: () => 23000, tatDays: 2, tiers: [{ share: 0.2, tatDays: 1 }, { share: 1, tatDays: 2 }], capacityPerDay: null,
    sla: [], actual: { rupees: 20000, units: 600, heads: 5 }, calibrate: true });
  const curr = cal.byTat.find((t) => t.current), ratio = cal.byTat[0].heads / mix.byTat[0].heads;
  assert.ok(Math.abs(curr.heads - 5) < 1e-9);                                     // = actual heads
  assert.ok(Math.abs(ratio - cal.scale) < 1e-9);                                  // every other row by the same factor
  assert.ok(Math.abs(curr.rupees - 5 * 4 * 1000) < 1e-6);                         // 5 heads × 4 costed days × ₹1,000
  assert.equal(cal.scale != null, true); assert.equal(mix.scale ?? null, null);
  const none = pointers({ rows, monthRows: rows, sites: ["South"], uph: () => null, salary: () => 23000, tatDays: null, capacityPerDay: 5000, sla: [], actual: { rupees: null, units: null, heads: null } });
  assert.equal(none.team, null); assert.deepEqual(none.byTat, []); assert.equal(none.sla.pct, null);
  console.log("functions pointers OK");
}

// Pre-pack ROI (25 Nov 2026)
{
  const { prepackRoi } = await import("../src/server/functions/slaMath.ts");
  const r = prepackRoi([
    { month: "2026-10-01", site: "South", kind: "inward_pp", hours: 2, pieces: 300, packs: null },
    { month: "2026-11-01", site: "South", kind: "inward_pp", hours: 4, pieces: 100, packs: null },
    { month: "2026-10-01", site: "South", kind: "inward_solid", hours: 1, pieces: 500, packs: null },
    { month: "2026-10-01", site: "South", kind: "retail_pp", hours: null, pieces: 400, packs: 100 },
  ], () => 300, () => 23000);
  assert.deepEqual(r.inward, { ppPieces: 400, ppHours: 2.5, solidPieces: 500, solidHours: 1 });
  assert.equal(r.retail.saving, 1000);              // 300 handlings saved ÷ 300 per head-day × ₹1,000 a head-day
  assert.equal(prepackRoi([], () => 300, () => 23000).retail.saving, null);
  console.log("functions pre-pack ROI OK");
}

// Review fixes (25 Nov 2026): no "above" line without a team; TAT ₹ over the same costed days as the team ₹
{
  const { pointers } = await import("../src/server/functions/slaMath.ts");
  const row = (day, presentHeads) => ({ day, site: "South", projected: null, received: 100, processed: 100, presentHeads });
  const noProj = pointers({ rows: [row("2026-11-01", 5)], monthRows: [row("2026-11-01", 5)], sites: ["South"], uph: () => 50, salary: () => 23000, tatDays: 1, capacityPerDay: null,
    sla: [], actual: { rupees: 5000, units: 100, heads: 5 } });
  assert.equal(noProj.team, null); assert.equal(noProj.above, null);   // no projection: no team, no breach line (never "0 days, 0 units")
  const r2 = (day, presentHeads) => ({ day, site: "South", projected: 100, received: 100, processed: 100, presentHeads });
  const rows = [r2("2026-11-01", 5), r2("2026-11-02", null)];         // attendance on one of two days
  const p = pointers({ rows, monthRows: rows, sites: ["South"], uph: () => 50, salary: () => 23000, tatDays: 1, capacityPerDay: null, sla: [], actual: { rupees: 5000, units: 100, heads: 5 } });
  assert.equal(p.team.rupees, 2000);                                   // 2 heads × 1 costed day × 1,000
  assert.ok(Math.abs(p.byTat[0].rupees - p.byTat[0].heads * 1000) < 1e-6); // ₹ = heads × the same 1 costed day × 1,000 (not 2 days)
  console.log("functions review fixes OK");
}

// Day on day + warehouse plan (Task 3, 2 Dec 2026)
{
  const { planDayHeads, shiftSplit, sumSites } = await import("../src/server/functions/planMath.ts");
  assert.equal(planDayHeads(3000, 750), 4);
  assert.equal(planDayHeads(null, 750), null);                        // attendance but no projection: plan heads "—", never 0
  assert.equal(planDayHeads(0, 750), 0);                               // planned month, no work that day: only the crew
  assert.equal(planDayHeads(0, 750, 2), 2);
  assert.equal(planDayHeads(3000, null), null);
  assert.equal(planDayHeads(3000, 750, 2), 6);                        // + the minimum crew's daily presence
  assert.deepEqual(shiftSplit(10, { Day: 30, Night: 10 }), { Day: 7.5, Night: 2.5 });
  assert.deepEqual(shiftSplit(10, null), { Day: 10, Night: 0 });       // no shift history: all to Day
  assert.deepEqual(shiftSplit(10, { Day: 0, Night: 0 }), { Day: 10, Night: 0 });
  assert.equal(sumSites([3, null]), null);                             // Both: a site missing that day makes the cell "—", not half
  assert.equal(sumSites([3, 4]), 7);
  console.log("day on day maths OK");
}

// Staffing against plan, availability and the work done
{
  const { availabilityOn, excessHeads, onShift, overPlanCauses, poolExcess, rosterFor, rowTotals, simpleRow, staffing } = await import("../src/server/functions/planMath.ts");
  assert.equal(excessHeads(12, 9), 3);
  assert.equal(excessHeads(8, 9), 0);                                  // short-staffed: no excess, never a minus
  assert.equal(excessHeads(null, 9), null);
  // availability: 75 % → 75 on shift need 100 on the roster and back; one step, no other buffer on top
  close(rosterFor(75, 0.75), 100); close(onShift(100, 0.75), 75); close(onShift(rosterFor(65, 0.7), 0.7), 65); assert.equal(rosterFor(null, 0.7), null);
  assert.deepEqual(availabilityOn({ "2026-12": 0.7 }, "2027-01-15"), { share: 0.7, set: true });
  assert.deepEqual(availabilityOn({ "2026-12": 0.7 }, "2026-11-15"), { share: 23 / 30, set: false });
  /** A day: people present, planned and needed, all at ₹1,000. */
  const d = (heads, plan, work, more = {}) => { const x = work == null ? null : excessHeads(heads, work), sh = work == null ? null : Math.max(0, work - heads);
    return { heads, cost: heads == null ? null : heads * 1000, txn: work == null ? null : work * 100, projected: plan == null ? null : plan * 100, planHeads: plan, planCost: plan == null ? null : plan * 1000, roster: rosterFor(plan, 0.7),
      neededHeads: work, neededCost: work == null ? null : work * 1000, idleCost: x == null ? null : x * 1000, shortCost: sh == null ? null : sh * 1000, ...more }; };
  // 100 planned and present, work needed 70: on plan; the 30 are lower demand
  const same = simpleRow([d(100, 100, 70)]);
  assert.deepEqual([same.over, same.lower, same.net], [0, 30000, 30000]); close(same.roster, 100 / 0.7);
  // signed: short days offset long ones; the parts always add up, and so does the day-by-day split
  const r = simpleRow([d(12, 10, 9), d(8, 10, 11), d(11, 10, 10)]);
  assert.deepEqual([r.basis, r.days, r.team, r.plan, r.work, r.over, r.lower, r.net], ["plan", 3, 31000, 30000, 30000, 1000, 0, 1000]);
  close(r.over + r.lower, r.net); close(r.extra - r.short + r.shared, r.net);
  assert.ok(simpleRow([d(8, 10, 9)]).over === -2000);                   // below plan is a minus, not 0
  // matched days: a day without a projection is left out of all three and costed apart
  const m = simpleRow([d(12, 10, 9), d(20, null, 9)]);
  assert.deepEqual([m.days, m.of, m.team, m.plan, m.over, m.unmatchedDays, m.unmatchedCost], [1, 2, 12000, 10000, 2000, 1, 20000]);
  const none = simpleRow([d(20, null, 9)]);                             // no projection at all: unavailable, never 0; the work done still compares
  assert.deepEqual([none.basis, none.plan, none.over, none.planHeads, none.roster, none.net], ["work", null, null, null, null, 11000]);
  const support = simpleRow([d(5, null, null, { txn: 100 })]);
  assert.deepEqual([support.basis, support.team, support.work, support.over], ["team", 5000, null, null]);
  assert.equal(simpleRow([]).team, null); assert.equal(simpleRow([]).perUnit, null);
  // a lender and a borrower in one department: shown once each, nothing for the pool
  const lend = d(12, 10, 10, { idleCost: 0, shortCost: 0 }), borrow = d(4, 6, 6, { idleCost: 0, shortCost: 0 });
  assert.deepEqual([staffing([[lend]]).shared, staffing([[borrow]]).shared, staffing([[lend, borrow]]).shared, staffing([[lend, borrow]]).over], [2000, -2000, 0, 0]);
  const t = rowTotals([r, m]); assert.deepEqual([t.team, t.plan, t.over, t.unmatchedCost], [43000, 40000, 3000, 20000]); close(t.team - t.plan, t.over);
  assert.equal(rowTotals([simpleRow([])]).team, null);
  // causes explain only what is above plan
  assert.deepEqual(overPlanCauses(500, 100, 150), { held: 100, adhoc: 150, rest: 250 });
  assert.deepEqual(overPlanCauses(500, 400, 150), { held: 400, adhoc: 100, rest: 0 });
  assert.deepEqual(overPlanCauses(-500, 100, null), { held: 0, adhoc: null, rest: -500 });

  // pooled per department and site-day: B2C Forward = Shopify 12 present / 10 needed, Marketplace 4 / 6 → pool 16 / 16 → no excess
  const pairs = [[{ heads: 12, needed: 10 }, { heads: 4, needed: 6 }], [{ heads: 12, needed: 10 }, { heads: 7, needed: 6 }], [{ heads: 3, needed: 1 }, { heads: 5, needed: 2 }],
    [{ heads: 2, needed: 5 }, { heads: 3, needed: 4 }], [{ heads: 9, needed: 4 }, { heads: null, needed: 6 }]];
  assert.deepEqual(poolExcess(pairs[0]), [0, 0]);
  assert.deepEqual(poolExcess(pairs[1]), [2 * 3 / 3, 1 * 3 / 3]);      // pool 19 − 16 = 3, shared 2 : 1 by own excess
  assert.deepEqual(poolExcess(pairs[4]), [5, null]);                    // unknown member: null, the known one pooled alone
  for (const p of pairs) {
    const pooled = poolExcess(p), own = p.map((m) => excessHeads(m.heads, m.needed));
    const sum = (xs) => xs.reduce((a, x) => a + (x ?? 0), 0);
    assert.ok(sum(pooled) <= sum(own) + 1e-9, "pooled excess ≤ Σ per-channel excess");
    pooled.forEach((x, i) => x != null && assert.ok(x <= own[i] + 1e-9 && x >= 0));
  }
  // idle cost on a pooled fixture = excess heads × rate
  const rate = 1000, xs = poolExcess(pairs[2]);                         // pool 8 − 3 = 5
  assert.equal(xs.reduce((a, x) => a + x, 0), 5);
  assert.equal(xs.reduce((a, x) => a + x * rate, 0), 5 * rate);

  // averages show one decimal: 0.05 → 0.1, not rounded up to 1
  const { heads1, heads } = await import("../src/lib/format.ts");
  assert.equal(heads1(0.05), "0.1");
  assert.equal(heads(0.05), "1");                                       // the whole-person formatter Cost Control no longer uses for averages
  assert.equal(heads1(11.46), "11.5");
  assert.equal(heads1(1234.56), "1,234.6");
  assert.equal(heads1(null), "—");
  console.log("plan / needed / excess OK");
}

// Plan endpoint auth (Task 4)
{
  const { planAuth } = await import("../src/server/functions/planMath.ts");
  assert.equal(planAuth("Bearer abc", "abc"), true);
  assert.equal(planAuth(null, "abc"), false);
  assert.equal(planAuth("Bearer abc", undefined), false);
  assert.equal(planAuth("Bearer abd", "abc"), false);
  assert.equal(planAuth("Bearer abcd", "abc"), false);               // different length
  assert.equal(planAuth("abc", "abc"), false);                       // no Bearer prefix
  console.log("plan auth OK");
}

// B2B Retail by order type (Task 7)
{
  const { splitByShare } = await import("../src/server/functions/math.ts");
  const r = splitByShare({ NSO: 25, Fresh: 75 }, 10, 1000);
  assert.deepEqual(r.map((x) => [x.group, x.share, x.heads, x.rupees, x.perItem]), [["NSO", 0.25, 2.5, 250, 10], ["Fresh", 0.75, 7.5, 750, 10]]);
  assert.equal(splitByShare({ NSO: 0 }, 10, 1000)[0].share, null);   // no items: "—", never NaN
  assert.equal(splitByShare({ NSO: 5 }, null, null)[0].heads, null);
  console.log("order type split OK");
}

// where to save: splitting = extra shipments × CPS (excess heads are poolExcess, checked above)
assert.deepEqual(splitSavings(106194, 106518, 50), { extra: 324, rupees: 16200 });

// day view range: defaults to the last 30 days to yesterday, never past yesterday, at most 186 days
{
  const { dayRange } = await import("../src/lib/functions.ts");
  const { addDays, today } = await import("../src/lib/dates.ts");
  const y = addDays(today(), -1);
  assert.deepEqual(dayRange(), { from: addDays(y, -29), to: y });
  assert.deepEqual(dayRange("2026-10-01", "2026-10-31"), { from: "2026-10-01", to: "2026-10-31" });
  assert.deepEqual(dayRange("2026-10-31", "2026-10-01"), { from: "2026-09-02", to: "2026-10-01" }); // from after to → 30 days to `to`
  assert.equal(dayRange(undefined, "2999-01-01").to, y);
  assert.deepEqual(dayRange("2025-01-01", "2026-10-31"), { from: addDays("2026-10-31", -185), to: "2026-10-31" });
  assert.deepEqual(dayRange("junk", "x"), { from: addDays(y, -29), to: y });
}

// Staffing bridge: team − workload = extra − short ± staff shared inside the department, over the same comparable days only
{
  const { poolExcess, poolShortfall, staffing: bridge } = await import("../src/server/functions/planMath.ts");
  assert.deepEqual(poolShortfall([{ heads: 12, needed: 10 }, { heads: 4, needed: 9 }]), [0, 3]);  // pool 16 / 19: short 3, all Marketplace's
  assert.deepEqual(poolShortfall([{ heads: 12, needed: 10 }, { heads: 4, needed: 6 }]), [0, 0]);  // covered inside the department
  /** One site-day of a department as cells: ₹1,000 South, ₹900 North per head-day. */
  const pool = (ms, rate) => { const x = poolExcess(ms), s = poolShortfall(ms);
    return ms.map((m, i) => ({ heads: m.heads, txn: m.txn === undefined ? 1 : m.txn, cost: m.heads * rate, neededHeads: m.needed, neededCost: m.needed == null ? null : m.needed * rate,
      planCost: null, idleCost: x[i] == null ? null : x[i] * rate, shortCost: s[i] == null ? null : s[i] * rate })); };
  const add = (a, b) => Object.fromEntries(Object.keys(a).map((k) => [k, a[k] == null || b[k] == null ? null : a[k] + b[k]]));
  // a week with extra days, short days and a day one channel covers the other
  const week = [[[12, 10], [4, 9]], [[12, 10], [7, 6]], [[12, 10], [4, 6]], [[8, 10], [5, 9]], [[14, 10], [9, 6]], [[10, 10], [6, 6]], [[11, 10], [3, 6]]]
    .map((d) => d.map(([heads, needed]) => ({ heads, needed })));
  const south = week.map((d) => pool(d, 1000)), north = [...week].reverse().map((d) => pool(d, 900));
  const both = south.map((d, i) => d.map((c, j) => add(c, north[i][j])));
  for (const [name, days] of Object.entries({ south, north, both })) {
    const team = bridge(days), one = [0, 1].map((j) => bridge(days.map((d) => [d[j]])));
    for (const b of [team, ...one]) {
      close(b.team - b.work, b.net); close(b.extra - b.short + b.shared, b.net);
      assert.ok(b.extra > 0 && b.short >= 0, name);
    }
    close(team.shared, 0);                                                                       // whole department: sharing nets out
    close(one[0].shared, -one[1].shared); close(one[0].extra + one[1].extra, team.extra); close(one[0].net + one[1].net, team.net);
  }
  close(bridge(both).net, bridge(south).net + bridge(north).net);                                // each site at its own rate, then summed
  // a day without a workload figure is left out of all of them and shown apart
  const gap = pool([{ heads: 9, needed: null, txn: null }], 1000), full = pool([{ heads: 9, needed: 7 }], 1000);
  const b = bridge([full, gap]);
  assert.deepEqual([b.days, b.of, b.team, b.work, b.extra, b.unmatchedDays, b.unmatchedCost], [1, 2, 9000, 7000, 2000, 1, 9000]);
  assert.equal(bridge([gap]).team, null); assert.equal(bridge([gap]).extra, null);                // nothing comparable: unknown, never ₹0
  assert.deepEqual(b.on, [true, false]);
  console.log("staffing bridge OK");
}
