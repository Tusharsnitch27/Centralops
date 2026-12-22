// Self-check: Warehouse Cost Master allocation maths + the 20 Nov 2026 Cost Master controls.
// node --experimental-strip-types scripts/check-wcm.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { rate, rollup, sliceLine, splitPaise, checkSlices, toPaise, manpowerSlices, MP_HEADCOUNT, ucOwned } from "../src/server/wcm/math.ts";

const L = (id, family, amount, extra = {}) => ({ id, period: "2026-10-01", basis: "actual", site: "South", family, head: family === "ot" ? "Monthly OT" : "Monthly Manpower Cost", channel: null, amount, cell: id, ...extra });
const R = (id, family, head, slices, extra = {}) => ({ id, family, head, site: "*", from: "2026-04-01", to: null, slices, status: "approved", ...extra });
const run = (lines, rules) => rollup(lines, lines.flatMap((l) => sliceLine(l, rules)));

// No labour duplication: ₹100 salary + ₹20 OT; ₹80 → forward, ₹20 → verified storage labour, OT unmapped ⇒ ₹120 booked, ₹20 open.
const labour = [L("sal", "manpower", 100), L("ot", "ot", 20)];
const rule = R("r1", "manpower", "Monthly Manpower Cost", [{ fn: "Forward processing", channel: "B2C Shopify", shared: false, share: 0.8 }, { fn: "Storage & space", channel: null, shared: true, share: 0.2 }]);
let t = run(labour, [rule]);
assert.deepEqual([t.source, t.assigned, t.shared, t.unallocated], [12000, 8000, 2000, 2000]);
// a ₹90 modelled staffing estimate is not a source line → nothing changes; drafts never post
t = run(labour, [rule, R("d", "ot", "Monthly OT", [{ fn: "Returns", channel: "B2C Shopify", shared: false, share: 1 }], { status: "draft" })]);
assert.equal(t.source, 12000); assert.equal(t.unallocated, 2000);
// reassigning across functions keeps source and total constant
t = run(labour, [R("r2", "manpower", "Monthly Manpower Cost", [{ fn: "Returns", channel: "B2B Retail", shared: false, share: 0.5 }, { fn: "Inward", channel: null, shared: true, share: 0.5 }])]);
assert.equal(t.source, 12000); assert.equal(t.assigned + t.shared + t.unallocated, 12000);

// paise: ₹100.01 three ways, a signed credit, and a partial rule leave an exact residual
assert.deepEqual(splitPaise(10001, [1 / 3, 1 / 3, 1 / 3]), { parts: [3334, 3334, 3333], residual: 0 });
assert.deepEqual(splitPaise(-5000, [0.5, 0.5]), { parts: [-2500, -2500], residual: 0 });
assert.deepEqual(splitPaise(10000, [0.3]), { parts: [3000], residual: 7000 });
// function confirmed, channel open ⇒ stays Unallocated (with its function); explicit zero and missing are different states
const partial = sliceLine(L("p", "manpower", 50), [R("r3", "manpower", "Monthly Manpower Cost", [{ fn: "Returns", channel: null, shared: false, share: 1 }])]);
assert.equal(partial[0].kind, "unallocated"); assert.equal(partial[0].fn, "Returns");
t = run([L("z", "manpower", 0), L("m", "ot", null)], []);
assert.deepEqual([t.source, t.missing, t.lines], [0, 1, 2]);
assert.equal(checkSlices([{ fn: "Inward", channel: null, shared: true, share: 0.7 }, { fn: "Returns", channel: null, shared: true, share: 0.4 }]), "Shares add up to 110.00% — at most 100%");

// unit discipline: two sites ₹1,000/100 and ₹300/100 ⇒ Both ₹6.50 per common unit; mixed or missing units ⇒ unavailable
assert.equal(rate([{ paise: 100000, qty: 100, unit: "item" }, { paise: 30000, qty: 100, unit: "item" }]).value, 6.5);
assert.equal(rate([{ paise: 100000, qty: 100, unit: "item" }, { paise: 30000, qty: 10, unit: "box" }]).value, null);
assert.equal(rate([{ paise: 100000, qty: null, unit: "item" }]).reason, "output missing for part of the cost");

// 20 Nov 2026 workbook controls: every leaf ties to its sheet subtotal (±1 paisa rounding) and Oct / Jul reproduce
const d = JSON.parse(readFileSync(new URL("../src/db/seed/wcm-costmaster-2026-11-20.json", import.meta.url)));
assert.ok(d.mismatches.every((m) => Math.abs(m.diff) <= 0.01), "a leaf set no longer ties to its sheet subtotal");
const lines = d.lines.map((l, i) => ({ ...l, id: String(i) }));
const book = (p, site) => lines.filter((l) => l.period === p && l.basis === "actual" && l.family !== "packaging" && (site === "Both" || l.site === site));
const oct = { South: run(book("2026-10-01", "South"), []), North: run(book("2026-10-01", "North"), []), Both: run(book("2026-10-01", "Both"), []) };
const wb = (site, what) => toPaise(d.workbook.find((w) => w.period === "2026-10-01" && w.site === site && w.what === what).amount);
for (const site of ["South", "North", "Both"]) {
  assert.equal(oct[site].source, wb(site, "total"), `Oct ${site} recorded total`);
  // workbook overlap: storage + handling already cover the total, yet it shows extra "awaiting allocation" on top
  assert.equal(wb(site, "storage") + wb(site, "handling") + wb(site, "unallocated") - wb(site, "total"), wb(site, "unallocated"));
}
assert.equal(oct.Both.source, toPaise(14112611));
// Storage & Handling tab rule (21 Nov 2026): every warehousing head → shared Storage & handling; manpower / OT stay open.
// Shared ₹ must equal the tab's "warehousing" row per site, and the open ₹ the booked manpower + OT.
const shRules = [...new Set(lines.filter((l) => l.family === "warehousing").map((l) => l.head))]
  .map((h, i) => R(`sh${i}`, "warehousing", h, [{ fn: "Storage & handling", channel: null, shared: true, share: 1 }], { from: "2025-01-01" }));
for (const site of ["South", "North", "Both"]) {
  const sh = run(book("2026-10-01", site), shRules);
  assert.equal(sh.shared, wb(site, "warehousing"), `Oct ${site} Storage & handling = tab warehousing row`);
  assert.equal(sh.unallocated, sh.source - sh.shared, `Oct ${site} only manpower / OT left open`);
  assert.equal(sh.unallocated, book("2026-10-01", site).filter((l) => l.family !== "warehousing").reduce((x, l) => x + toPaise(l.amount ?? 0), 0));
}
// Manpower / OT by department headcount (22 Nov 2026): with them nothing is left open; Storage & handling gets the warehousing row
// plus the Inward + Inventory + Housekeeping share of booked manpower + OT, and every slice set adds up to 100 %.
for (const site of ["South", "North"]) assert.ok(Math.abs(manpowerSlices(site).reduce((a, s) => a + s.share, 0) - 1) < 1e-12, `${site} manpower shares sum to 100 %`);
const mpRules = ["South", "North"].flatMap((site) => [["manpower", "Monthly Manpower Cost"], ["ot", "Monthly OT"]].map(([f, h]) => R(`mp${site}${f}`, f, h, manpowerSlices(site), { site })));
for (const site of ["South", "North"]) {
  const ls = book("2026-10-01", site), all = run(ls, [...shRules, ...mpRules]);
  assert.equal(all.unallocated, 0, `Oct ${site}: nothing left open`);
  const hc = MP_HEADCOUNT[site], shShare = (hc.Inward + hc.Inventory + (hc["Ops · Housekeeping"] ?? 0)) / Object.values(hc).reduce((a, n) => a + n, 0);
  const mp = ls.filter((l) => l.family !== "warehousing").reduce((x, l) => x + toPaise(l.amount ?? 0), 0);
  const sh = ls.flatMap((l) => sliceLine(l, [...shRules, ...mpRules])).filter((x) => x.fn === "Storage & handling").reduce((a, x) => a + x.paise, 0);
  assert.ok(Math.abs(sh - wb(site, "warehousing") - mp * shShare) <= 2, `Oct ${site} S&H = warehousing + ${(shShare * 100).toFixed(1)} % of manpower`);
}
const jul = run(book("2026-07-01", "Both"), []);
assert.equal(jul.source, toPaise(4591195)); // known Warehousing actuals
assert.equal(book("2026-07-01", "Both").filter((l) => l.family !== "warehousing" && l.amount == null).length, 4); // MP + OT × 2 sites missing
const pk = lines.filter((l) => l.period === "2026-07-01" && l.basis === "actual" && l.family === "packaging");
const pt = run(pk, []);
assert.equal(pt.source, toPaise(3031245.38)); assert.equal(pt.assigned, pt.source); // channel named on the line ⇒ direct

// Daily deployment: 10 DE → 6 forward, 2 returns, 1 confirmed idle, 1 unassigned; an 11th DE or a duplicate target is rejected
const { checkPool, stageKpi, proposeSplit, stageKey, idleKey } = await import("../src/server/wcm/ops.ts");
const pool = [{ target: stageKey("B2C Shopify", "Picker"), de: 6 }, { target: stageKey("B2C Returns Shopify", "Receiving"), de: 2 }, { target: idleKey("No demand"), de: 1 }];
assert.deepEqual(checkPool(10, pool), { assigned: 8, idle: 1, unassigned: 1, error: null });
assert.match(checkPool(10, [...pool, { target: stageKey("B2C Shopify", "Packer"), de: 2 }]).error, /only 10 DE/);
assert.match(checkPool(10, [pool[0], pool[0]]).error, /twice/);
// target 700 × 6 DE = 4,200 capacity; 3,500 output ⇒ 83.33 %, 700 unused (not all of it idle); unknown output ⇒ unavailable, not 0
const k = stageKpi(6, 700, 3500);
assert.equal(k.capacity, 4200); assert.equal(k.unused, 700); assert.equal(Math.round(k.utilisation * 10000) / 100, 83.33);
const u = stageKpi(6, 700, null);
assert.equal(u.utilisation, null); assert.equal(u.why, "no output feed for this stage");
// proposal never exceeds what is present
const p = proposeSplit(5, [{ target: "stage:a|x", required: 4 }, { target: "stage:a|y", required: 4 }]);
assert.ok(p.reduce((a, l) => a + l.de, 0) <= 5);

// Auto split from attendance roles (pool B2C Forward · Day, 30 DE present)
const { autoSplit } = await import("../src/server/wcm/ops.ts");
const st = [
  { target: stageKey("B2C Shopify", "Picker"), stage: "Picker", required: 9 }, { target: stageKey("B2C Marketplace", "Picker"), stage: "Picker", required: 3 },
  { target: stageKey("B2C Shopify", "Packer"), stage: "Packer", required: 6 }, { target: stageKey("B2C Shopify", "Manifest"), stage: "Manifest", required: 2 },
];
const de = (r, t) => r.lines.find((l) => l.target === t)?.de ?? 0;
// 8 pickers split 3:1 by required DE across channels; 4 manifest → the single Manifest stage; 2 DEO never assigned;
// 10 Unclassified fill the gap: pickers need 12 − 8 = 4, packer 6, manifest 0 ⇒ 4 + 6 = 10 placed
let a = autoSplit(30, [{ role: "Picker", de: 8 }, { role: "Manifest", de: 4 }, { role: "DEO", de: 2 }, { role: "Unclassified", de: 10 }], st);
assert.equal(de(a, st[0].target), 9); assert.equal(de(a, st[1].target), 3); assert.equal(de(a, st[2].target), 6); assert.equal(de(a, st[3].target), 4);
assert.equal(a.byRole, 12); assert.equal(a.byWorkload, 10);
assert.equal(checkPool(30, a.lines).unassigned, 8); // 2 DEO + 6 present with no role row stay visible as unassigned
// several channels with no measured output ⇒ channel unknown ⇒ unassigned (never guessed)
a = autoSplit(10, [{ role: "Return Processing", de: 10 }], [{ target: "stage:B2C Returns Shopify|Processing & QC", stage: "Processing & QC", required: null }, { target: "stage:B2C Returns Marketplace|Processing", stage: "Processing", required: null }]);
assert.equal(a.lines.length, 0);
// attendance moved between reads: never more than present
a = autoSplit(5, [{ role: "Picker", de: 8 }], st);
assert.ok(a.lines.reduce((x, l) => x + l.de, 0) <= 5);

// attendance roles: a designation names the process when the sub-department is blank or "Unclassified"; HR grades stay unclassified
const { roleOf, roleCover } = await import("../src/server/wcm/ops.ts");
for (const [fn, sub, des, want] of [
  ["B2C Forward", "Picker", "Picking", "Picker"], ["B2B Forward", "Unclassified", "Gunny Bag", "Gunny Bags & Label"], ["Inventory", "Unclassified", "Consolidation", "Consolidation"],
  ["Inward", "Unclassified", "Ratio - Rfid Scanning", "Ratio"], ["Inventory", "Unclassified", "Cycle Count", "Auditor"], ["Inventory", "Unclassified", "CC Auditor/NF_Audit", "Auditor"],
  ["B2B Return", "Unclassified", "Qc And Packing", "QC"], ["B2C Return", "Unclassified", "Wpr/Wbc", "WPR"], ["B2C Return", "Unclassified", "Spf, B2B Returns Cctv Footages", "SPF"],
  ["B2C Return", "Unclassified", "Receiving & Obd", "Receiving"], ["Inward", "Unclassified", "Putaway - Return'S", "Putaway"], ["B2C Forward", "Unclassified", "Associate- Warehouse", "Unclassified"],
  ["B2C Forward", "Unclassified", "SUPERVISOR", "Unclassified"], ["Ops", "Unclassified", "Logistics", "Unclassified"], ["Ops", "Unclassified", "Security Guard", "Security"], ["B2B Return", "Unclassified", "Associate - Erp", "DEO"],
  ["Ops", "Unclassified", "SECURITY SUPERVISOR", "Security"], ["Ops", "Unclassified", "HOUSEKEEPING SUPERVISOR", "Housekeeping"], ["Ops", "Housekeeping", "HOUSEKEEPING", "Housekeeping"],
  ["Ops", "Unclassified", "House Keeping", "Housekeeping"], ["Ops", "Unclassified", "Driver", "Driver"], ["Ops", "Unclassified", "Helper", "Unclassified"], ["Ops", "Unclassified", "Manager - Warehouse", "Unclassified"],
  ["B2C Forward", "Unclassified", "Consolidation", "Consolidation"], ["B2C Return", "Unclassified", "Claims", "Claims"], ["Inward", "", "", "Unclassified"],
]) assert.equal(roleOf(sub, des), want, `${fn} ${des}`);
const cov = roleCover("B2B Forward", [{ role: "Picker", de: 10 }, { role: "Gunny Bags & Label", de: 3 }, { role: "Unclassified", de: 5 }, { role: "Support", de: 2 }, { role: "Claims", de: 1 }]);
assert.deepEqual([cov.present, cov.observed, cov.unclassified, cov.support, cov.unmapped], [21, 13, 5, 2, 1]); // every present day-equivalent lands in exactly one bucket
assert.deepEqual(cov.missing, ["Packing", "Manifest & Dispatch"]);

// 3PL pricing: native units, region columns, unit-month storage, unpriced stages flagged (never ₹0)
const { priceMonth } = await import("../src/server/wcm/tpl.ts");
const vol = { inward: 1000, b2c_out: 2000, b2b_out: 500, storage_unit_days: 30000 };
let e = priceMonth("Emiza", "North", vol, 30);
assert.equal(e.lines.find((l) => l.stage === "inward").amount, 4000);           // Gurgaon ₹4.0
assert.equal(e.lines.find((l) => l.stage === "b2c_out").amount, 18000);         // Gurgaon ₹9
assert.equal(e.lines.find((l) => l.stage === "storage_unit_days").amount, 3000); // ₹0.10 per unit-day
assert.equal(e.lines.find((l) => l.stage === "b2b_out").amount, null); assert.equal(e.complete, false); assert.equal(e.priced, 25000);
const s = priceMonth("Shiprocket", "South", vol, 30);
assert.equal(s.lines.find((l) => l.stage === "storage_unit_days").amount, 3300); // 1,000 avg units × ₹3.30 / month
assert.equal(priceMonth("Emiza", "South", { inward: null }, 30).lines[0].flag, "volume missing");
assert.deepEqual([priceMonth("Shiprocket", "South", { b2c_orders: 10 }, 30).lines[0].amount, priceMonth("Shiprocket", "South", { b2c_orders: 10 }, 30).complete], [0, true]); // no stationery line ≠ missing rate

// Cost per day: direct lines to their side, shared by dispatched items, missing listed (never ₹0), totals tie
const { splitDay } = await import("../src/server/wcm/dayMath.ts");
const DL = (key, amount, side) => ({ key, label: key, amount, basis: amount == null ? "missing" : "measured", note: "", side });
const sd = splitDay([DL("mpB2C", 600, "B2C"), DL("mpB2B", 200, "B2B"), DL("wh", 1000, "shared"), DL("ot", null, "shared")], { b2c: 3000, b2b: 1000 }, { b2c: 100, b2b: 10 });
assert.deepEqual([sd.total, sd.shared, sd.b2c, sd.b2b], [1800, 1000, 1350, 450]);
assert.equal(sd.b2c + sd.b2b, sd.total); assert.deepEqual(sd.missing, ["ot"]);
assert.equal(sd.cpsB2c, 13.5); assert.equal(sd.cpuB2b, 0.45);
assert.equal(splitDay([DL("wh", 100, "shared")], { b2c: 0, b2b: 0 }, { b2c: 0 }).b2c, null); // no dispatch ⇒ no split, no CPS

// Daily estimate: latest billed rate up to the day's month; a missing or ambiguous rate leaves the shipments unpriced, never ₹0
const { rateOn, priceUnits, recurringMonth, otState, returnPickups } = await import("../src/server/wcm/dayMath.ts");
const RT = [{ key: "Bluedart", month: "2026-10-01", rate: 100 }, { key: "Bluedart", month: "2026-11-01", rate: 120 }, { key: "Ekart", month: "2026-11-01", rate: null }, { key: "Ekart", month: "2026-10-01", rate: 90 },
  { key: "Two", month: "2026-11-01", rate: 5 }, { key: "Two", month: "2026-11-01", rate: 7 }, { key: "Future", month: "2027-01-01", rate: 9 }];
assert.deepEqual(rateOn(RT, "Bluedart", "2026-12-01"), { rate: 120, month: "2026-11-01" });
assert.deepEqual(rateOn(RT, "Bluedart", "2026-10-01"), { rate: 100, month: "2026-10-01" }); // never a later month's rate
assert.deepEqual(rateOn(RT, "Ekart", "2026-12-01"), { rate: 90, month: "2026-10-01" });      // a returns-only bill has no forward rate
assert.equal(rateOn(RT, "Two", "2026-12-01"), null); assert.equal(rateOn(RT, "Future", "2026-12-01"), null);
assert.equal(rateOn([{ key: "Bluedart", month: "2026-03-01", rate: 80 }], "Bluedart", "2026-04-01").month, "2026-03-01"); // across the financial-year boundary, vintage shown
let pu = priceUnits([{ key: "Bluedart", n: 10 }, { key: "Ekart", n: 2 }, { key: "Unknown", n: 3 }], RT, "2026-12-01");
assert.deepEqual([pu.amount, pu.priced, pu.unpriced, pu.gaps, pu.vintage], [1380, 12, 3, ["Unknown 3"], ["2026-10-01", "2026-11-01"]]);
assert.equal(priceUnits([{ key: "Unknown", n: 3 }], RT, "2026-12-01").amount, null);
// warehousing: booked head as is; rent = latest booked; other heads = middle of the last three; one-offs left out
const WL = (head, vals) => vals.map((amount, i) => ({ head, period: `2026-${String(8 + i).padStart(2, "0")}-01`, amount }));
const W = [...WL("Rentals", [100, 100, 130]), ...WL("Utility Bills", [10, 90, 20]), ...WL("Miscellaneous (Ad-Hoc Cost)", [50, 60, 70]), ...WL("Diesel", [null, null, 12])];
assert.deepEqual(recurringMonth(W, "2026-12-01"), { amount: 150, booked: false, vintage: ["2026-10-01"], oneOffs: ["Diesel", "Miscellaneous (Ad-Hoc Cost)"] });
assert.deepEqual(recurringMonth(W.filter((l) => l.amount != null), "2026-10-01").amount, 232); assert.equal(recurringMonth(W.filter((l) => l.amount != null), "2026-10-01").booked, true);
assert.equal(recurringMonth(W, "2026-07-01").amount, null);
// OT: zero only when the feed covered the day; pending or unread hours stay unknown
assert.equal(otState({ covered: true, approved: 0, pending: 0, hourly: null }).state, "none"); assert.equal(otState({ covered: true, approved: 0, pending: 0, hourly: null }).amount, 0);
assert.equal(otState({ covered: false, approved: 0, pending: 0, hourly: 100 }).state, "awaiting"); assert.equal(otState({ covered: true, approved: 0, pending: 8, hourly: 100 }).state, "pending");
assert.deepEqual([otState({ covered: true, approved: 12, pending: 0, hourly: 100 }).amount, otState({ covered: true, approved: 12, pending: 0, hourly: null }).amount], [1200, null]);
const optional = splitDay([DL("wh", 100, "shared"), { ...DL("ot", null, "shared"), optional: true }], { b2c: 1, b2b: 1 }, { b2c: 1 });
assert.deepEqual([optional.missing, optional.total], [[], 100]); // OT not in yet does not blank the baseline
// store returns: one AWB = one shipment however many requests repeat it; self delivery and requests with no AWB are not billed shipments
const RQ = (awb, courier, day = "2026-12-02", site = "South") => ({ awb, courier, day, site, asked: "2026-12-01" });
const rp = returnPickups([RQ("A1", "bluedart"), RQ(" a1 ", "bluedart"), RQ("A2", "mudita_cargo"), RQ("A3", "self_delivery"), RQ(null, null, null), RQ("A4", "movemate", null)]);
assert.deepEqual(rp.map((r) => [r.day, r.key, r.n]).sort(), [["2026-12-01", "No pickup", 2], ["2026-12-02", "Bluedart", 1], ["2026-12-02", "Mudita", 1], ["2026-12-02", "Self Delivery", 1]]);
const { lineCoverage } = await import("../src/server/wcm/dayMath.ts");
const lc = lineCoverage([{ day: "a", lines: [DL("mp:B2C", 1, "B2C"), DL("mp:B2B", 1, "B2B"), DL("lg", 5, "B2C")] }, { day: "b", lines: [DL("mp:B2C", 1, "B2C"), { ...DL("lg", 3, "B2C"), unpriced: 2 }] }, { day: "c", lines: [DL("mp", null, "shared"), DL("lg", null, "B2C")] }]);
assert.deepEqual(lc.map((l) => [l.key, l.priced, l.of, l.unpriced, l.gap]), [["mp", 2, 3, 0, ["c"]], ["lg", 2, 3, 2, ["c"]]]);
// cost per item by channel: one row per process, South and North apart; a process with no volume measure says so
const { channelProcesses } = await import("../src/components/aop/channelProcesses.ts");
const AR = (warehouse, process, amount, units, key, channel = "B2C Shopify") => ({ warehouse, process, amount, units, key, channel });
const cp = channelProcesses([AR("South", "Picker", 10, 100, "B2C Shopify · Picker · attendance"), AR("North", "Picker", 20, 50, "B2C Shopify · Picker · attendance"), AR("South", "Processing", 5, 7, "B2C Returns Shopify · Processing · attendance")]);
assert.deepEqual(cp, [{ label: "Picker", South: { amount: 10, units: 100 }, North: { amount: 20, units: 50 }, amount: 30 }, { label: "Returns · Processing", South: { amount: 5, units: 7 }, North: null, amount: 5 }]);
const sh = channelProcesses([AR("South", "Storage & handling", 3, null, "Rentals · booked", "Shared"), AR("South", "Storage & handling", 4, null, "Diesel · booked", "Shared"), AR("South", "Storage & handling", 2, null, "Inventory · CC · attendance", "Shared")]);
assert.deepEqual(sh.map((x) => [x.label, x.South.amount, x.South.units]), [["Rent, utilities, security and other site costs", 7, null], ["Inventory · CC", 2, null]]);

console.log("wcm OK", { octBoth: oct.Both.source / 100, julKnown: jul.source / 100, julMissingLabourLines: 4, julPackaging: pt.source / 100 });

// UC items ownership of SLA stage rows: its window days own the day × event for every stream; B2B Marketplace's all-days rows own only its own site × stream
{
  const r = (day, stream, site = "South", event = "dispatched") => ({ day, site, stream, event });
  const win = [{ ...r("2026-09-30", ""), site: "South" }], mp = [r("2026-10-31", "B2B Marketplace")];
  assert.equal(ucOwned(r("2026-09-30", "B2C Shopify"), win), true);
  assert.equal(ucOwned(r("2026-10-31", "B2B Marketplace"), mp), true);
  assert.equal(ucOwned(r("2026-10-31", "B2C Shopify"), mp), false); // other streams' SLA rows that day are kept
  // B2B Marketplace packed / dispatched / shipments: UC owns every day, even one it has no row for; picked / manifested stay with the SLA source
  assert.equal(ucOwned(r("2026-10-31", "B2B Marketplace", "North"), mp), true);
  assert.equal(ucOwned(r("2026-11-02", "B2B Marketplace", "South", "shipments"), []), true);
  assert.equal(ucOwned(r("2026-11-02", "B2B Marketplace", "South", "picked"), []), false);
  assert.equal(ucOwned(r("2026-11-02", "B2B Marketplace", "South", "manifested"), []), false);
  console.log("wcm UC ownership OK");
}
