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
const logActivity = (a, t) => t.q("insert into activity_log (actor_id, entity_type, entity_id, action, summary) values ($1,$2,$3,$4,$5)", [a.actorId, a.entityType, a.entityId, a.action, a.summary]);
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
    assert.equal(result.differences[0].booked,100);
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
assert.equal((await db.query("select sum(actual)::int as n from aop_period_values")).rows[0].n,225);
// Blitz's quick-commerce bill gets its own AOP line, once
const hyper = (cost) => { const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([{ Month: "Jan", Courier: "Blitz Hyperlocal (Q-Com)", "Shipment Type": "FWD", "AWB No": 3, "Billed Cost": cost }]), "RAW"); return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }); };
assert.equal((await api.checkLogistics(actor, "b2c", "h.xlsx", hyper(60))).filled, 1);
const lines = async () => (await one("select count(*)::int as n from aop_items where name = 'Blitz Hyperlocal (Q-Com)' and cycle_id = $1", [cycle])).n;
assert.equal(await lines(), 0);
for (const c of [60, 60]) await api.loadLogistics(actor, "b2c", "h.xlsx", hyper(c));
assert.equal(await lines(), 1);
assert.equal((await one("select sum(v.actual)::int as n from aop_period_values v join aop_items i on i.id = v.item_id where i.name = 'Blitz Hyperlocal (Q-Com)' and v.period = '2027-01-01'")).n, 60);
// financial-year months: a bare name is FY 2026-27, a year in the cell wins
assert.deepEqual(["Apr", "Dec", "Jan", "Mar", "Apr'27", "Mar 2026", "Nov-26"].map(api.month), ["2026-04-01", "2026-12-01", "2027-01-01", "2027-03-01", "2027-04-01", "2026-03-01", "2026-11-01"]);
assert.throws(() => api.month("Grand Total"));
// the marketplace block is headed just "MP" in some files, and is not a store return; a partner whose name starts with those letters is
const blocks = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(blocks, XLSX.utils.aoa_to_sheet([["MP", "LR count"], ["Nov", 1, 2, 3, 50], ["Grand Total"], ["Mpex", "LR count"], ["Nov", 1, 2, 3, 20]]), "Summary");
assert.deepEqual(api.parseRvp(XLSX.write(blocks, { type: "buffer", bookType: "xlsx" })).map((r) => [r.flow, r.amount]), [["Marketplace shipments", 50], ["Store returns (RVP)", 20]]);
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
