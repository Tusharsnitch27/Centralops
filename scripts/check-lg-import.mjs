// Exercise real importer transactions on a disposable, in-memory PGlite instance.
import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";
import XLSX from "xlsx";
import { PGlite } from "@electric-sql/pglite";
import { sql as logistics } from "../src/server/db/migrations/082_logistics.ts";
import { sql as returns } from "../src/server/db/migrations/087_lg_rvp.ts";
import { sql as categories } from "../src/server/db/migrations/095_lg_b2c_cat.ts";

const db = new PGlite();
await db.exec(logistics + returns + categories + `
  create table aop_items(id text, section_id text, cycle_id text, name text);
  create table aop_sections(id text, parent_id text, name text);
  create table aop_cycles(id text, status text, fy_start date, months int);
  create table aop_period_values(item_id text, period date, actual numeric, primary key(item_id,period));
  insert into aop_sections values ('a','b','B2C'),('b',null,'Logistics');
  insert into aop_cycles values ('c','active','2026-04-01',12);
  insert into aop_items values ('d','a','c','Bluedart');
`);
const tx = fn => db.transaction(client => fn({ q: async (...args) => (await client.query(...args)).rows }));
const modules = { xlsx: XLSX, "../db": { tx }, "../core/activity": { logActivity() {} }, "server-only": {} };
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
  const load = (months, price) => api.loadLogistics("test",kind,"same.xlsx",file(kind,months,price));
  await load(["Oct","Nov"],100);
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
await db.exec("insert into aop_items values ('e','a','c','Bigshort Pvt Ltd (Blitz)')");
const posted = await api.loadLogistics("test","b2c","test.xlsx",XLSX.write(review,{type:"buffer",bookType:"xlsx"}));
assert.equal(posted.filled,1);
assert.deepEqual(posted.unmapped.map(r => r.cost),[400]);
assert.equal((await db.query("select sum(actual)::int as n from aop_period_values")).rows[0].n,225);
// Optional local smoke check: pass LR, RVP, consolidated B2C, category CSV and a control output path.
if (process.argv.length > 2) {
  const controls = [];
  const [lr,rvp,b2c,cat,out] = process.argv.slice(2);
  for (const [kind,path] of Object.entries({b2b:lr,rvp,b2c,b2ccat:cat})) {
    const bytes = fs.readFileSync(path);
    const result = await api.loadLogistics("test",kind,path,bytes);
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
