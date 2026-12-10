// Self-check: packaging stock usage, cover and order suggestion maths + the CSV boundary.
// node --experimental-strip-types scripts/check-packaging-stock.mjs
import assert from "node:assert/strict";
import { periods, dailyUsage, daysOfCover, suggestedOrder, parseStockCsv, parseDate } from "../src/server/packagingStock/math.ts";

const close = (a, b, d = 0.001) => assert.ok(Math.abs(a - b) < d, `${a} ≠ ${b}`);
const s = (date, closing, o = {}) => ({ date, closing, inTransit: 0, receipts: 0, transferOut: 0, ...o });

// 1000 → (+500 received) → 900 over 15 days = 600 used = 40/day; a transfer-out of 150 is not consumption
let p = periods([s("2026-11-01", 1000), s("2026-11-16", 900, { receipts: 500 })]);
assert.equal(p[0].days, 15); close(p[0].perDay, 40); assert.equal(p[0].issue, null);
p = periods([s("2026-11-01", 1000), s("2026-11-16", 750, { receipts: 500, transferOut: 150 })]);
close(p[0].used, 600);
// out of order input is sorted; a stock rise without receipts is a data issue and is left out of usage
p = periods([s("2026-11-16", 900), s("2026-11-01", 1000), s("2026-12-01", 1200)]);
assert.equal(p.length, 2); assert.equal(p[0].issue, null); assert.match(p[1].issue, /receipt missing/);
close(dailyUsage(p), 100 / 15);
assert.equal(dailyUsage([]), null);
assert.match(periods([s("2026-11-01", 5), s("2026-11-01", 4)])[0].issue, /same day/);
// usage over the latest 3 valid periods: (300 + 150 + 150) ÷ 45
p = periods([s("2026-10-01", 2000), s("2026-10-16", 1000), s("2026-10-31", 700), s("2026-11-15", 550), s("2026-11-30", 400)]);
close(dailyUsage(p), 600 / 45);

// cover = (closing + in-transit) ÷ usage
close(daysOfCover(300, 100, 20), 20); assert.equal(daysOfCover(300, 0, 0), null); assert.equal(daysOfCover(300, 0, null), null);

// order = 20 × (15 + 30 + 30) − 300 − 100 = 1100 → MOQ 500 → 1500; no MOQ → 1100; covered → 0
const base = { usage: 20, leadDays: 15, safetyDays: 30, cycleDays: 30, closing: 300, inTransit: 100 };
assert.equal(suggestedOrder({ ...base, moq: 500 }), 1500);
assert.equal(suggestedOrder({ ...base, moq: null }), 1100);
assert.equal(suggestedOrder({ ...base, closing: 5000, moq: 500 }), 0);
assert.equal(suggestedOrder({ ...base, usage: null, moq: 500 }), 0);
assert.equal(suggestedOrder({ ...base, moq: 100 }), 1100); // exact multiple stays

// CSV boundary
assert.equal(parseDate("01/12/2026"), "2026-12-01"); assert.equal(parseDate("2026-02-30"), null); assert.equal(parseDate("31-11-2026"), null);
let r = parseStockCsv("Date,Region,Item Code,Item Name,Closing Stock,In-Transit,Transfer_out\n2026-12-01,North_Wh,nt000427,\"Nykaa, Medium\",\"1,200\",0,\n01/12/2026,South,PM2,Amazon S,40,10,5");
assert.deepEqual(r.errors, []);
assert.deepEqual(r.rows[0], { date: "2026-12-01", region: "NORTH", code: "NT000427", name: "Nykaa, Medium", closing: 1200, inTransit: 0, receipts: 0, transferOut: 0 });
assert.equal(r.rows[1].transferOut, 5);
r = parseStockCsv("date\tregion\titem code\titem name\tclosing stock\tin-transit\n2026-12-01\tEast\tX\tx\t-4\t0");
assert.equal(r.rows.length, 0); assert.match(r.errors[0], /region.*closing/);
assert.match(parseStockCsv("date,region\n2026-12-01,North").errors[0], /Missing column/);
assert.match(parseStockCsv("date,region,code,closing,intransit\n2026-12-01,North,A,1,0\n2026-12-01,north,a,2,0").errors[0], /twice/);

console.log("packaging stock checks passed");
