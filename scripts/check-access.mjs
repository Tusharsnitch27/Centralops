// Who sees which cost: node scripts/check-access.mjs
import assert from "node:assert/strict";
import { costScope, logisticsViews, scopeDaily, seesAop, seesFn } from "../src/server/auth/scope.ts";
import { FN_KEYS } from "../src/lib/functions.ts";

assert.deepEqual(costScope([]), { full: false, fns: [] });
assert.deepEqual(costScope(["cost_control", "cost_fn:inwards"]), { full: true, fns: FN_KEYS });     // full access wins over an owner's list
const mp = costScope(["cost_fn:b2b_marketplace", "cost_fn:b2c_marketplace", "sop_view", "cost_fn:made_up"]);
assert.deepEqual(mp, { full: false, fns: ["b2c_marketplace", "b2b_marketplace"] });                 // unknown functions and other grants open nothing
assert.ok(seesFn(mp, "b2b_marketplace") && !seesFn(mp, "inwards"));
assert.deepEqual([seesAop(mp, false), seesAop(mp, true), seesAop(costScope(["cost_control", "cost_fn:inwards"]), false), seesAop(costScope([]), false)], [false, true, true, true]); // AOP is hidden from function owners only
const views = (...t) => logisticsViews(costScope(t));
assert.deepEqual([views("cost_fn:b2b_retail"), views("cost_fn:b2c_shopify"), views("cost_fn:b2c_marketplace", "cost_fn:b2b_marketplace"), views("cost_fn:inwards"), views()], [["b2b"], ["b2c"], ["marketplace"], [], []]);
assert.equal(views("cost_control").length, 4);

const all = [...FN_KEYS, "support", "total"], cells = Object.fromEntries(all.map((k, i) => [k, { cost: 1000 + i }]));
const day = { pay: [], days: ["2026-12-01"], availability: [], deploys: [{ heads: 1 }], inventory: [777], excluded: [{ site: "South", heads: 5, cost: 888, days: 1, named: 1, mixed: 0 }],
  rows: { "2026-12-01": cells }, allocations: Object.fromEntries(FN_KEYS.map((k) => [k, [{ day: k }]])) };
const before = JSON.stringify(day), cut = scopeDaily(day, ["inwards"]);
assert.deepEqual(Object.keys(cut.rows["2026-12-01"]), ["inwards"]);
assert.deepEqual(Object.keys(cut.allocations), ["inwards"]);
assert.ok(!/777|888|1001|1008/.test(JSON.stringify(cut)));                                           // no inventory, excluded roles, other function or total
assert.equal(JSON.stringify(day), before);                                                          // the shared copy is untouched
console.log("access OK");
