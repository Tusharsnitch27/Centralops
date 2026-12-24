// Exercise real importer transactions on a disposable, in-memory PGlite instance.
import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";
import XLSX from "xlsx";
import { registerHooks } from "node:module";
import { PGlite } from "@electric-sql/pglite";
// migrations import each other the way the app's bundler does, without ".ts"
registerHooks({ resolve(spec, ctx, next) { try { return next(spec, ctx); } catch (e) { if (/^\.\.?\//.test(spec)) return next(`${spec}.ts`, ctx); throw e; } } });

// The app's own schema: every migration, in order.
const db = new PGlite();
const dir = "src/server/db/migrations/";
for (const f of fs.readdirSync(dir).filter((f) => /^\d/.test(f)).sort()) await db.exec((await import(`../${dir}${f}`)).sql);
const one = async (sql, args = []) => (await db.query(sql, args)).rows[0];
await db.exec("update aop_cycles set status = 'closed' where status = 'active'");
const actor = (await one("insert into users (username, name, title, role) values ('lg-test', 'Test', 'Test', 'admin') returning id")).id;
const cycle = (await one("insert into aop_cycles (name, fy_start, months, status) values ('Test', '2026-04-01', 12, 'active') returning id")).id;
const section = async (parent, name) => (await one("insert into aop_sections (cycle_id, parent_id, name, kind, sort) values ($1, $2, $3, 'group', 1) returning id", [cycle, parent, name])).id;
const root = await section(null, "Logistics"), b2cSection = await section(root, "B2C");
const line = (name) => db.query("insert into aop_items (cycle_id, section_id, name, metric, unit, direction, sort) values ($1, $2, $3, 'Cost', 'inr', 'lower_better', 1)", [cycle, b2cSection, name]);
await line("Bluedart");
const tx = fn => db.transaction(client => fn({ q: async (...args) => (await client.query(...args)).rows }));
const logActivity = (a, t) => t.q("insert into activity_log (actor_id, entity_type, entity_id, action, summary, from_value, to_value) values ($1,$2,$3,$4,$5,$6,$7)", [a.actorId, a.entityType, a.entityId, a.action, a.summary, a.from && JSON.stringify(a.from), a.to && JSON.stringify(a.to)]);
const modules = { xlsx: XLSX, "../db": { tx }, "../core/activity": { logActivity }, "server-only": {} };
const code = fs.readFileSync("src/server/aop/lgImport.ts", "utf8");
const api = {};
new Function("require", "exports", ts.transpile(code, { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }))(name => modules[name], api);
function file(kind, months, price) {
  const wb = XLSX.utils.book_new();
  const [sheet, header, row] = {
    b2c: ["RAW", ["Month","Courier","Shipment Type","AWB No","Billed Cost"], m => [m,"BD","FWD",2,price]],
    b2b: ["DATA", ["Month","Partner","LR","Freight Chared"], m => [m,"BD","lr",price]],
    rvp: ["Summary", ["BD","LR count","Box","Qty","PRE GST"], m => [m,1,2,3,price]],
    b2ccat: ["CSV", ["month","channel","courier","group","shipments","cost"], m => [m === "Oct" ? "2026-10-01" : "2026-11-01","Shopify","BD","Shoes",2,price]],
  }[kind];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([header,...months.map(row)]),sheet);
  return XLSX.write(wb,{type:"buffer", bookType:kind === "b2ccat" ? "csv" : "xlsx"});
}
for (const [kind, table] of Object.entries({ b2c:"lg_b2c_month", b2b:"lg_b2b_lr", rvp:"lg_rvp_month", b2ccat:"lg_b2c_cat" })) {
  const load = (months, price) => api.loadLogistics(actor,kind,"same.xlsx",file(kind,months,price));
  // a check shows the figures and keeps nothing: no rows, no AOP cells, no activity
  const checked = await api.checkLogistics(actor, kind, "same.xlsx", file(kind, ["Oct", "Nov"], 100));
  assert.deepEqual(checked.controls.map((c) => [c.period, c.rows, c.amount, c.previous]), [["2026-10-01", 1, 100, null], ["2026-11-01", 1, 100, null]]);
  if (kind === "b2c") assert.equal(checked.filled, 2);
  for (const t of [table, "aop_period_values"]) if (t === table || kind === "b2c") assert.equal((await one(`select count(*)::int as n from ${t}`)).n, 0, `${t} after a check`);
  await load(["Oct","Nov"],100);
  // someone else loaded the month after it was checked: nothing is replaced
  await assert.rejects(api.loadLogistics(actor, kind, "same.xlsx", file(kind, ["Nov"], 125), [{ period: "2026-11-01", rows: 1, amount: 90, missing: 0 }]), /changed after you checked/);
  const result = await load(["Nov"],125);
  assert.equal(result.controls.length,1);
  assert.equal(result.controls[0].previous.amount,100);
  assert.equal(result.controls[0].amount,125);
  if (kind === "b2c") {
    // an untouched posting follows its corrected bill; once a person has saved the cell it is theirs
    assert.deepEqual(result.corrected.map(c => [c.period, c.from, c.to]), [["2026-11-01", 100, 125]]);
    assert.equal(result.differences.length, 0);
    await db.query("update aop_period_values set updated_by = $1 where period = '2026-11-01'", [actor]);
    const kept = await api.checkLogistics(actor, kind, "same.xlsx", file(kind, ["Nov"], 130));
    assert.deepEqual([kept.corrected.length, kept.differences[0].booked, kept.differences[0].billed], [0, 125, 130]);
    assert.equal(result.unmapped.length,0);
  }
  await load(["Nov"],125);
  await assert.rejects(load(["Nov"],null));
  assert.equal((await db.query(`select count(distinct month)::int as n from ${table}`)).rows[0].n,2);
}
const review = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(review,XLSX.utils.json_to_sheet([
  {Month:"Dec",Courier:"Shadowfax Large","Shipment Type":"FWD","AWB No":2,"Billed Cost":400},
  {Month:"Dec",Courier:"Blitz","Shipment Type":"FWD","AWB No":1,"Billed Cost":25}
]),"RAW");
await line("Bigshort Pvt Ltd (Blitz)");
const posted = await api.loadLogistics(actor,"b2c","test.xlsx",XLSX.write(review,{type:"buffer",bookType:"xlsx"}));
assert.equal(posted.filled,1);
assert.deepEqual(posted.unmapped.map(r => r.cost),[400]);
assert.equal((await db.query("select sum(actual)::int as n from aop_period_values")).rows[0].n,250);
const raw = (rows, more = {}) => { const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), "RAW"); for (const [name, r] of Object.entries(more)) XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(r), name); return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }); };
const bill = (Courier, type, awbs, cost, Month = "Jan") => ({ Month, Courier, "Shipment Type": type, "AWB No": awbs, "Billed Cost": cost });
// Hyperlocal is Blitz: a file that still splits it is refused, and what earlier files posted on its own line comes back out once
await assert.rejects(api.checkLogistics(actor, "b2c", "h.xlsx", raw([bill("Blitz Hyperlocal (Q-Com)", "FWD", 3, 60)])), /part of Blitz/);
const cell = async (name, period = "2027-01-01") => (await one("select v.actual::float8 as a from aop_period_values v join aop_items i on i.id = v.item_id where i.name = $1 and v.period = $2", [name, period]))?.a ?? null;
await line("Blitz Hyperlocal (Q-Com)"); await line("Porter - QCom");
const old = (await one("select id from aop_items where name = 'Blitz Hyperlocal (Q-Com)'")).id;
for (const [p, by] of [["2027-01-01", null], ["2027-02-01", actor]]) {
  await db.query("insert into aop_period_values (item_id, period, actual, updated_by) values ($1, $2, 60, $3)", [old, p, by]);
  await db.query("insert into activity_log (entity_type, entity_id, action, summary, to_value) values ('aop_item', $1, 'actual_from_logistics_file', 'old file', $2)", [old, JSON.stringify({ period: p, actual: 60 })]);
}
const both = ["Jan", "Feb"].flatMap((m) => [bill("Blitz", "FWD", 5, 160, m), bill("Porter - QCom", "FWD", 1, 9, m)]);
const back = await api.loadLogistics(actor, "b2c", "h.xlsx", raw(both));
assert.deepEqual(back.reversed.map((r) => [r.period, r.from]), [["2027-01-01", 60]]);
assert.deepEqual([await cell("Blitz Hyperlocal (Q-Com)"), await cell("Blitz Hyperlocal (Q-Com)", "2027-02-01"), await cell("Bigshort Pvt Ltd (Blitz)"), await cell("Porter - QCom")], [null, 60, 160, 9]);
const again = await api.loadLogistics(actor, "b2c", "h.xlsx", raw(both));
assert.deepEqual([again.reversed.length, again.filled, again.corrected.length, again.controls[0].amount], [0, 0, 0, 169]);
// a fee has no shipment, and only a fee may have none; Heavy AWBs wait beside the bill, unpriced
await assert.rejects(api.checkLogistics(actor, "b2c", "o.xlsx", raw([bill("Delhivery", "DTO", 0, 5)])), /0 AWBs/);
const heavy = await api.loadLogistics(actor, "b2c", "o.xlsx", raw([bill("Delhivery", "FWD", 2, 50), bill("Delhivery", "OTHER", 0, 5)], { "Delhivery Heavy": ["1", "2", "2"].map((AWB) => ({ AWB, Month: "Jan", "Billed Cost": "", Status: "Awaiting invoice" })) }));
assert.deepEqual(heavy.pending.map((p) => [p.label, p.items, p.amount]), [["Delhivery Heavy", 2, null]]);
assert.equal(heavy.controls[0].amount, 55);
await assert.rejects(api.checkLogistics(actor, "b2c", "o.xlsx", raw([bill("Delhivery", "FWD", 2, 50)], { "Delhivery Heavy": [{ AWB: "1", Month: "Jan", "Billed Cost": 9 }] })), /has a billed cost/);
// purpose and mode are read apart; labels that disagree stay for review
for (const [type, category, remark, purpose, mode] of [
  ["Fresh", "Retail B2B", null, "Retail fresh allocation", "Not stated"], ["RPL", "Retail B2B Dedicated Lane", null, "Retail replenishment", "Dedicated"], ["RPL", "Retail B2B - PTL", null, "Retail replenishment", "PTL"],
  ["NSO", "NSO FTL", null, "New store opening", "FTL"], ["NSO ACC", "Dedicated Lane", null, "Accessories and non-trading", "Dedicated"], ["Q-Comm", "Q com PTL", null, "Quick commerce", "PTL"],
  ["RPL", "Own vehicle (BLR)", null, "Retail replenishment", "Own vehicle"], ["B2B Anil", "B2B Anil", null, "B2B Anil", "Not stated"], ["WH Transfer", "WH Transfer", null, "Warehouse transfer", "Not stated"],
  ["Fresh", "IST", null, "Inter-store transfer", "Not stated"], ["Adhoc", "Adhoc", null, "Ad hoc", "Not stated"], ["RPL", "Q com PTL", null, "To review", "PTL"], ["(blank)", "(blank)", null, "To review", "Not stated"],
]) assert.deepEqual(Object.values(await one("select lg_purpose($1, $2), lg_mode($1, $2, $3)", [type, category, remark])), [purpose, mode], `${type} | ${category}`);
// what an LR is stored with is what the functions say today; every loaded LR has it
assert.equal((await one("select count(*)::int as n from lg_b2b_lr where purpose is distinct from lg_purpose(type, category) or mode is distinct from lg_mode(type, category, remark) or store_key is distinct from lg_key(store)")).n, 0);
assert.ok((await one("select count(*)::int as n from lg_b2b where purpose is not null and mode is not null")).n > 0);
// kept results: repeat reads are served once, a source write or a failed load drops them, other writes don't
const kept = {};
new Function("require", "exports", ts.transpile(fs.readFileSync("src/server/memo.ts", "utf8"), { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }))((name) => modules[name], kept);
let runs = 0;
const read = kept.memo(async (x) => { runs++; if (x === "bad") throw new Error("down"); return x; });
await read("a"); await read("a"); await read("b"); assert.equal(runs, 2);
kept.clearKept(); await read("a"); assert.equal(runs, 3);
await assert.rejects(read("bad")); await assert.rejects(read("bad")); assert.equal(runs, 5);
assert.deepEqual(["insert into lg_order (awb) values ($1)", "UPDATE wcm_day set x = 1", "delete from fn_plan", "with a as (select 1) insert into aop_items select 1", "select * from lg_order", "insert into activity_log values (1)", "update users set name = 'x'"].map(kept.writesSource),
  [true, true, true, true, false, false, false]);
// a truck's charge is split by boxes over the ₹0 LRs that rode with it, the total stays as billed, and items come from the store order
await db.exec(`insert into lg_b2b_lr (source, cell, month, partner, lr, boxes, qty, site, store, freight, type, category, freight_status) values
  ('t', '1', '2028-01-01', 'Movemate', 'T1', 1, 10, 'North', 'Shop A', 900, 'NSO', 'NSO', 'Billed'), ('t', '2', '2028-01-01', 'Movemate', 't2 ', 2, 20, 'North', 'Shop A', null, 'NSO', 'NSO', 'Allocation pending'),
  ('t', '3', '2028-01-01', 'Movemate', 'T3', 5, 50, 'South', 'Shop A', 70, 'Fresh', 'Retail B2B', 'Billed'), ('t', '4', '2028-01-01', 'Mudita', 'T4', 1, 5, 'North', 'Shop A', null, 'Fresh', 'Retail B2B', 'Allocation pending')`);
await db.exec("insert into lg_order (awb, source, orders, order_ref, qty) values ('T2', 'spine', 1, 'O2', 120), ('T3', 'spine', 1, 'O3', 50), ('T4', 'eshipz', 1, 'O4', null)");
assert.deepEqual((await db.query("select trim(lr) as lr, share::float8 as share, items::float8 as items from lg_b2b where month = '2028-01-01' order by cell")).rows.map(Object.values), [["T1", 300, 10], ["t2", 600, 120], ["T3", 70, 50], ["T4", null, 5]]);
// own vehicle: the month's running cost is split by boxes, whichever LR carries it; a billed month without own vehicle LRs takes South's self-delivery orders, unpriced until a cost is entered
await db.exec(`insert into lg_b2b_lr (source, cell, month, partner, lr, boxes, qty, site, store, freight, type, category) values
  ('v', '1', '2028-02-01', 'Self Vehicle', 'V1', 1, 10, 'South', 'Shop A', 400, 'Fresh', 'Own vehicle (BLR)'), ('v', '2', '2028-02-01', 'Self Vehicle', 'V2', 3, 50, 'South', 'Shop B', null, 'RPL', 'Own vehicle (BLR)'),
  ('v', '3', '2028-03-01', 'Mudita', 'V3', 1, 5, 'South', 'Shop A', 60, 'Fresh', 'Retail B2B')`);
await db.exec(`insert into lg_order (awb, source, orders, order_ref, order_type, site, qty, boxes, courier, shipped_on, store) values ('V4', 'spine', 1, 'O4', 'FRESH', 'South', 70, 2, 'SELF_DELIVERY', '2028-03-09', 'Shop A'),
  ('V5', 'spine', 1, 'O5', 'FRESH', 'North', 70, 2, 'SELF_DELIVERY', '2028-03-09', 'Shop A'), ('V6', 'spine', 1, 'O6', 'FRESH', 'South', 70, 2, 'SELF_DELIVERY', '2028-02-09', 'Shop A')`);
assert.deepEqual((await db.query("select lr, share::float8 as share, items::float8 as items, purpose from lg_b2b where month in ('2028-02-01', '2028-03-01') order by lr")).rows.map(Object.values),
  [["V1", 100, 10, "Retail fresh allocation"], ["V2", 300, 50, "Retail replenishment"], ["V3", 60, 5, "Retail fresh allocation"], ["V4", null, 70, "Retail fresh allocation"]]);
await db.exec("delete from lg_b2b_lr where source = 'v'; delete from lg_order where awb in ('V4', 'V5', 'V6')");
// bill checks go out as a workbook and come back with explanations; a blank or unknown row changes nothing, and no bill is touched
const checks = {}, sq = async (...x) => (await db.query(...x)).rows, none = async () => [];
new Function("require", "exports", ts.transpile(fs.readFileSync("src/server/aop/lgChecks.ts", "utf8"), { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }))((name) => ({ ...modules, "../db": { q: sq, tx }, "../memo": { memo: (f) => f }, "../snowflake": { sfQuery: none },
  "@/lib/dates": { fmtMonth: (m) => m.slice(0, 7) }, "./lgAnalysis": { b2cRows: async () => [{ month: "2028-01-01", courier: "Shadowfax", type: "DTO", awbs: 30 }], shippedRows: async () => [{ month: "2028-01-01", courier: "Shadowfax", type: "FWD", awbs: 500 }], rvpRows: none }, "./logistics": {}, "./lgMath": { thinForward: () => false } })[name], checks);
const billsBefore = JSON.stringify(await sq("select * from lg_b2b_lr order by cell, lr")), sent = XLSX.read(await checks.checkWorkbook("2028-01-01"), { type: "buffer" });
const asked = XLSX.utils.sheet_to_json(sent.Sheets.Checks, { defval: "" }), returned = (rows) => { const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), "Checks"); return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }); };
assert.deepEqual(asked.map((r) => r["Check ID"]).sort(), ["2028-01|b2b|items|t2", "2028-01|b2b|order|T1", "2028-01|b2b|zero|T4", "2028-01|b2b|zero|t2", "2028-01|b2c|short|Shadowfax"].sort());
assert.equal(sent.Sheets["B2B LRs"]["!ref"].split(":")[1].replace(/[A-Z]/g, ""), "5");
await assert.rejects(checks.saveExplanations(actor, "c.xlsx", returned(asked)), /No explanations found/);
await assert.rejects(checks.saveExplanations(actor, "c.xlsx", returned([{ ...asked[0], "Resolved (Yes or No)": "Yes" }])), /without an explanation/);
assert.deepEqual(await checks.saveExplanations(actor, "c.xlsx", returned([{ ...asked[0], Explanation: "Same truck", "Resolved (Yes or No)": "Yes" }, { ...asked[1], Explanation: "Asked" }, asked[2], { ...asked[2], "Check ID": "x", Explanation: "?" }])), { saved: 2, resolved: 1, gone: 1 });
await checks.saveExplanations(actor, "c.xlsx", returned([asked[0], { ...asked[1], Explanation: "Paid", "Resolved (Yes or No)": "no" }]));
assert.deepEqual((await sq("select note, resolved from lg_check_note order by note")).map(Object.values), [["Paid", false], ["Same truck", true]]);
assert.deepEqual((await checks.checkSummary()).find((x) => x.month === "2028-01-01"), { month: "2028-01-01", total: 5, explained: 2, resolved: 1 });
assert.equal(JSON.stringify(await sq("select * from lg_b2b_lr order by cell, lr")), billsBefore);
await db.exec("delete from lg_b2b_lr where month = '2028-01-01'; delete from lg_order");
// financial-year months: a bare name is FY 2026-27, a year in the cell wins
assert.deepEqual(["Apr", "Dec", "Jan", "Mar", "Apr'27", "Mar 2026", "Nov-26"].map(api.month), ["2026-04-01", "2026-12-01", "2027-01-01", "2027-03-01", "2027-04-01", "2026-03-01", "2026-11-01"]);
assert.throws(() => api.month("Grand Total"));
// the marketplace block is headed just "MP" in some files, and is not a store return; a partner whose name starts with those letters is
const blocks = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(blocks, XLSX.utils.aoa_to_sheet([["MP", "LR count"], ["Nov", 1, 2, 3, 50], ["Grand Total"], ["Mpex", "LR count"], ["Nov", 1, 2, 3, 20]]), "Summary");
assert.deepEqual(api.parseRvp(XLSX.write(blocks, { type: "buffer", bookType: "xlsx" })).map((r) => [r.flow, r.amount]), [["Marketplace", 50], ["Store returns", 20]]);
assert.deepEqual(api.parseRvp(XLSX.write(blocks, { type: "buffer", bookType: "xlsx" })).map((r) => [r.partner, r.direction]), [["Carrier not split (Movemate / Ekart)", "UNRESOLVED"], ["Mpex", "RVP"]]);
// a file that states flow and direction keeps one carrier's directions apart
const flows = XLSX.utils.book_new(), head = ["MOVEMATE", "LR count", "Box", "Qty", "PRE GST", "Logistic", "Adhoc", "Weight", "Flow", "Direction"];
XLSX.utils.book_append_sheet(flows, XLSX.utils.aoa_to_sheet([head, ["Nov", 65, 2, "", 50, "", "", "", "Marketplace", "FWD"], ["Grand Total"], head, ["Nov", 8, 2, "", 20, "", "", "", "Marketplace", "RTO"], ["Grand Total"], head, ["Nov", 9, 2, 3, 7, "", "", "", "Store returns", "RVP"]]), "Summary");
assert.deepEqual(api.parseRvp(XLSX.write(flows, { type: "buffer", bookType: "xlsx" })).map((r) => [r.partner, r.flow, r.direction, r.amount, r.qty]), [["Movemate", "Marketplace", "FWD", 50, null], ["Movemate", "Marketplace", "RTO", 20, null], ["Movemate", "Store returns", "RVP", 7, 3]]);
// The label repair: the dry run keeps nothing, a second run finds nothing, a person's figure stays, and an undo is exact or refused
const repair = {};
new Function("require", "exports", ts.transpile(fs.readFileSync("src/server/aop/lgRepair.ts", "utf8"), { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }))((name) => ({ ...modules, "./lgImport": api })[name], repair);
const state = async () => JSON.stringify(await Promise.all(["lg_rvp_month", "lg_b2c_month", "aop_period_values", "aop_items"].map(async (t) => (await db.query(`select to_jsonb(x)::text as r from ${t} x order by 1`)).rows)));
await db.exec(`delete from lg_rvp_month; delete from lg_b2c_month;
  insert into lg_rvp_month (source, month, partner, flow, lrs, amount, cell) values ('old', '2026-10-01', 'Movemate / Ekart (MP)', 'Marketplace shipments', 5, 50, 'A'), ('old', '2026-11-01', 'Mp', 'Store returns (RVP)', 76, 70, 'B'), ('old', '2026-11-01', 'Mpex', 'Store returns (RVP)', 1, 9, 'C');
  insert into lg_b2c_month (source, month, courier, type, awbs, cost, qty, cell) values ('old', '2027-01-01', 'Blitz', 'FWD', 5, 100, 6, 'A'), ('old', '2027-01-01', 'Blitz Hyperlocal (Q-Com)', 'FWD', 3, 60, null, 'B')`);
const blitz = (await one("select id from aop_items where name = 'Bigshort Pvt Ltd (Blitz)'")).id;
await db.query("update aop_period_values set actual = 60 where item_id = $1 and period = '2027-01-01'", [old]);
await db.query("update aop_period_values set actual = 100 where item_id = $1 and period = '2027-01-01'", [blitz]);
await db.query("insert into activity_log (entity_type, entity_id, action, summary, to_value) select 'aop_item', x.id, 'actual_from_logistics_file', 'old file', x.v from (values ($1::uuid, $2), ($3::uuid, $4)) x(id, v)", [old, JSON.stringify({ period: "2027-01-01", actual: 60 }), blitz, JSON.stringify({ period: "2027-01-01", actual: 100 })]);
const was = await state(), dry = await repair.checkRepair();
assert.equal(await state(), was);
await repair.applyRepair(actor, dry.changes.length);
assert.deepEqual((await db.query("select partner, flow, direction, lrs::int as lrs from lg_rvp_month order by month, lrs desc")).rows.map(Object.values),
  [["Carrier not split (Movemate / Ekart)", "Marketplace", "UNRESOLVED", 5], ["Carrier not split (Movemate / Ekart)", "Marketplace", "UNRESOLVED", 76], ["Mpex", "Store returns", "RVP", 1]]);
assert.deepEqual((await db.query("select courier, awbs::int as a, cost::int as c, qty from lg_b2c_month")).rows.map(Object.values), [["Blitz", 8, 160, null]]);
assert.deepEqual([await cell("Blitz Hyperlocal (Q-Com)"), await cell("Bigshort Pvt Ltd (Blitz)"), await cell("Blitz Hyperlocal (Q-Com)", "2027-02-01")], [null, 160, 60]);
const done = await repair.checkRepair();
assert.equal(done.changes.length, 0);
await repair.undoRepair(actor, done.last.id);
assert.equal(await state(), was);
await repair.applyRepair(actor, dry.changes.length);
await db.query("update aop_period_values set actual = 1 where item_id = $1 and period = '2027-01-01'", [blitz]);
const edited = await state();
await assert.rejects(repair.undoRepair(actor, (await repair.checkRepair()).last.id), /Changed since/);
assert.equal(await state(), edited);
// Why the freight bill moved: the parts add up to the change exactly, on the real October and November courier bills
{
  const { b2cBridge, billedIn, priceBridge, thinForward } = await import("../src/server/aop/lgMath.ts");
  // the months a date range covers: billed ones inside it, else the last bill before it ends
  const shift = (m, n) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1 + n, 1)).toISOString().slice(0, 10), bills = ["2026-08-01", "2026-09-01", "2026-10-01", "2026-11-01"];
  const pick = (...w) => { const x = billedIn(w, bills, shift); return [x.months.join(), x.before.join(), x.inRange, x.unbilled.join()].join("|"); };
  for (const [got, want] of [[pick("2026-11-01", "2026-12-01"), "2026-11-01|2026-10-01|true|2026-12-01"], [pick("2026-10-01", "2026-11-01"), "2026-10-01,2026-11-01|2026-08-01,2026-09-01|true|"], [pick("2026-12-01"), "2026-11-01|2026-10-01|false|2026-12-01"], [pick("2026-08-01"), "2026-08-01||true|"]])
    if (got !== want) throw new Error(`billedIn: ${got} != ${want}`);
  const near = (a, b) => assert.ok(Math.abs(a - b) < 0.01, `${a} is not ${b}`), all = (b) => b.volume + b.mix + b.returns + b.other + [...b.rates, ...b.fresh].reduce((a, r) => a + r.rupees, 0);
  // 100 units at 10 and 100 at 20 → 150 at 11 and 50 at 20, 10 at a new 30, and 7 without units
  const b = priceBridge([{ k: "A", units: 100, cost: 1000 }, { k: "B", units: 100, cost: 2000 }], [{ k: "A", units: 150, cost: 1650 }, { k: "B", units: 50, cost: 1000 }, { k: "C", units: 10, cost: 300 }, { k: "D", units: null, cost: 7 }]);
  near(b.volume, 150); near(b.mix, -500); near(b.rates[0].rupees, 150); near(b.rates[1].rupees, 0); near(b.fresh[0].rupees, 150); near(b.other, 7); near(all(b), b.total); near(b.total, -43);
  const none = priceBridge([], [{ k: "A", units: 1, cost: 5 }]); near(none.other, 5); near(none.volume, 0); // nothing to compare with: unexplained, never volume
  // Delhivery: forward 17,497 → 9,724 at about the same rate, return pickups 6,829 → 16,051. The jump to ₹268.71 is returns, not the forward tariff
  const row = (type, awbs, cost) => ({ courier: "Delhivery", type, awbs, cost, qty: null });
  const d = b2cBridge([row("FWD", 17497, 1193313), row("RTO", 2265, 224893), row("DTO", 6829, 769612)], [row("FWD", 9724, 703080), row("RTO", 51, 7989), row("DTO", 16051, 1901507), row("OTHER", 0, 363)]);
  near(all(d), d.total); near(d.total, 2612939 - 2187818); near(d.other, 363); assert.ok(d.volume < 0 && d.returns > 1e6 && Math.abs(d.rates[0].rupees) < 0.15 * d.returns);
  const doubled = b2cBridge([row("FWD", 10, 100), row("DTO", 5, 50)], [row("FWD", 20, 200), row("DTO", 10, 100)]); near(doubled.volume, 150); near(doubled.returns, 0); // returns that keep pace with orders are volume
  assert.equal(thinForward(46, 19802), true); assert.equal(thinForward(9724, 16102), false); assert.equal(thinForward(0, 3004), false);
}
// Optional local smoke check: pass LR, RVP, consolidated B2C, category CSV and a control output path.
if (process.argv.length > 2) {
  const controls = [];
  const [lr,rvp,b2c,cat,out] = process.argv.slice(2);
  for (const [kind,path] of Object.entries({b2b:lr,rvp,b2c,b2ccat:cat})) {
    const bytes = fs.readFileSync(path);
    const result = await api.loadLogistics(actor,kind,path,bytes);
    console.log(kind,result.rows,result.amount);
    for (const {period,rows,amount,missing} of result.controls)
      controls.push({kind,period,rows,amount,missing});
    if (kind === "b2b" || kind === "rvp") {
      const parsed = kind === "b2b" ? api.parseB2b(bytes) : api.parseRvp(bytes);
      for (const [source,group] of Object.entries(Object.groupBy(parsed,r => r.cell.split("!")[0]+" "+r.month))) {
        const prices = group.map(r => kind === "b2b" ? r.freight : r.amount).filter(v => v != null);
        const amount = prices.length ? prices.reduce((s,n) => s+n,0) : null;
        const ids = group.filter(r => r.lr).map(r => r.partner+"|"+r.lr);
        controls.push({kind,source,rows:group.length,amount,
          missingLR:kind === "b2b" ? group.length-ids.length : null,
          LRs:kind === "rvp" ? group.reduce((s,r)=>s+r.lrs,0) : new Set(ids).size,
          missing:group.filter(r => (kind === "b2b" ? r.freight : r.amount) == null).length});
      }
    }
  }
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook,XLSX.utils.json_to_sheet(controls),"CONTROL");
  XLSX.writeFile(workbook,out);
}
await db.close();
console.log("Logistics imports passed");
