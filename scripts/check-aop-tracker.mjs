import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { tracker } from "../src/server/aop/tracker.ts";

const lines = [null, 0, 12].map(actual => ({ vals: { nov: { actual, plan: 10, forecast: null } } }));
assert.deepEqual(tracker(lines, ["nov"]), {
  budget: 30, actual: 12, provision: null, variance: -8, expected: 3, reported: 2, covered: 20,
});
assert.equal(tracker(lines, ["dec"]).actual, null);

// Execute the actual attribution with a missing invoice and a booked zero.
const source = readFileSync("src/server/aop/logistics.ts", "utf8");
const { stripTypeScriptTypes } = await import("node:module");
const body = source.slice(source.indexOf("const norm =")).replace("export async", "async");
const attribute = new Function("q", "memo", stripTypeScriptTypes(body.replace(/^export /gm, "")) + "\nreturn logisticsAttribution;");
const invoice = { item: "Courier", period: "nov", bucket: "B2C", plan: 200, forecast: 100, actual: null };
const run = attribute(async sql => sql.includes("aop_items") ? [invoice] : [], (fn) => fn); // results aren't kept here: the invoice changes between runs
assert.deepEqual(await run(["nov"]), []);
invoice.actual = 0;
assert.equal((await run(["nov"]))[0].amount, 0);
console.log("AOP coverage and booked logistics passed");
