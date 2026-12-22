// node scripts/lg-b2c-consolidate.mjs <one month's bills> <Partnerwise.xlsx> <out.xlsx> [YYYY-MM]
// Use a dedicated folder. Billing month follows the invoice batch, including older pickups.
import path from "node:path";
import assert from "node:assert/strict";
import XLSX from "xlsx";
import { bills, billingMonth } from "./lg-bills.mjs";
import { categories } from "./courier-category.mjs";
import { packages } from "./lg-packages.mjs";

const [dir, previous, out, period] = process.argv.slice(2);
if (!out?.endsWith(".xlsx") || path.resolve(out) === path.resolve(previous) || path.dirname(path.resolve(out)) === path.resolve(dir)) throw Error("Choose a separate .xlsx output outside the bills folder");
const files = bills(dir,true);
if (files.some(f => path.resolve(dir,f.file) === path.resolve(previous))) throw Error("Keep the previous workbook outside the bills folder");
const month = billingMonth(files, period);
const label = new Date(month).toLocaleString("en-US", { month:"short", timeZone:"UTC" });
const history = XLSX.readFile(previous, { sheets:"RAW" }).Sheets.RAW;
const columns = ["Courier","Month","AWB No","Shipment Type","Billed Cost","Quantity"];
const historical = XLSX.utils.sheet_to_json(history, { defval:null });
assert(historical.length && columns.every(c => c in historical[0]),"Expected Partnerwise RAW");
const raw = historical.filter(r => String(r.Month).slice(0,3).toLowerCase() !== label.toLowerCase());
const prof = await packages(month);
const control = [];
const groups = new Map();
const coverage = new Map();
const seen = new Set();
const delhivery = new Set(files.filter(f => f.courier === "Delhivery").flatMap(f => f.rows.map(r => r.awb)));
for (const {file,sheet,header,courier,price,total,rows} of files) {
  const awbs = new Set(rows.map(r => r.awb));
  const matched = [...awbs].filter(a => prof.has(a)).length;
  const check = { file,sheet,header,courier,month,price,rows:rows.length,AWBs:awbs.size,
    duplicates:rows.length-awbs.size, "Pre-tax":total, "UC unmatched":awbs.size-matched,
    "UC match %":100*matched/awbs.size, "Bill qty rows":0,"UC qty rows":0,"Missing qty rows":0 };
  if (total == null) {
    check.Note = "AWB list only. Cost missing. Matches to Delhivery bill: " + [...awbs].filter(a => delhivery.has(a)).length;
    control.push(check);
    continue;
  }
  let allocated = 0;
  for (const r of rows) {
    const unique = courier + "|" + r.awb;
    if (seen.has(unique)) throw Error(file + ": duplicate AWB at row " + r.row);
    seen.add(unique);
    assert(["FWD","RTO","DTO","OTHER"].includes(r.type),file + ": unknown flow at row " + r.row);
    const destination = r.courier;
    const key = destination + "|" + r.type;
    const a = groups.get(key) ?? { Courier:destination,Month:label,"AWB No":0,"Shipment Type":r.type,"Billed Cost":0,Quantity:0 };
    if (r.type === "FWD" || r.type === "RTO") {
      const counts = coverage.get(destination) ?? { Courier:destination, Eligible:0, Matched:0, Unmatched:0 };
      counts.Eligible++;
      if (prof.has(r.awb)) counts.Matched++;
      else counts.Unmatched++;
      coverage.set(destination,counts);
    }
    if (r.type === "OTHER") a.Quantity = null; // a fee: in the spend, not a shipment
    else {
      const qty = r.qty ?? prof.get(r.awb)?.QTY;
      check[r.qty ? "Bill qty rows" : qty ? "UC qty rows" : "Missing qty rows"]++;
      a.Quantity = qty && a.Quantity != null ? a.Quantity + Number(qty) : null;
      a["AWB No"]++;
    }
    a["Billed Cost"] += r.cost;
    groups.set(key,a);
    check[r.type] = (check[r.type] ?? 0) + r.cost;
    check[r.type+" AWBs"] = (check[r.type+" AWBs"] ?? 0) + 1;
    if (r.service) check[r.service] = (check[r.service] ?? 0) + r.cost;
  }
  for (const flow of ["FWD","RTO","DTO","OTHER"]) allocated += check[flow] ?? 0;
  assert.equal(Math.round(total*100),Math.round(allocated*100),file);
  check.Difference = Math.round((total-allocated)*100)/100;
  control.push(check);
}
assert(groups.size);
const wb = XLSX.utils.book_new();
function add(name,rows,header) {
  const ws = XLSX.utils.json_to_sheet(rows,{header});
  ws["!cols"] = Array.from({length:XLSX.utils.decode_range(ws["!ref"]).e.c+1},(_,i)=>({wch:i===0?42:22}));
  XLSX.utils.book_append_sheet(wb,ws,name);
}
add("RAW",[...raw,...groups.values()].map(r => Object.fromEntries(columns.map(c => [c,r[c]]))),columns);
add("CONTROL",control);
add("Category coverage",[...coverage.values()].map(r => ({...r, "Matched %":100*r.Matched/r.Eligible})));
add("Rules",[
  {Rule:"Month",Basis:"Invoice month including earlier pickups."},
  {Rule:"Category coverage",Basis:"Only matched forward and RTO AWBs enter category totals. All priced rows enter RAW."},
  {Rule:"Quantity",Basis:"Bill first, then UC by AWB. Group blank if any quantity is missing."},
  {Rule:"Blue Dart",Basis:"RVP file DTO. Status RTO goes to RTO. Other and blank statuses assumed forward."},
  {Rule:"Delhivery",Basis:"Recon shipment type. Other charges are fees: OTHER, in the spend with no shipment."},
  {Rule:"Delhivery Heavy",Basis:"AWB list without a bill. Listed on its own sheet, never priced or matched by weight."},
  {Rule:"Prozo",Basis:"Mode where available, else Reverse Order, then RTO status."},
  {Rule:"Ekart / Blitz",Basis:"Shipment type / status. Blitz includes Hyperlocal."},
  {Rule:"Shiprocket",Basis:"Reverse first. Combined forward and RTO charge counted once under RTO."},
  {Rule:"Shadowfax",Basis:"Reverse file DTO. Large RTSD and return in process treated as RTO."}
]);
const heavy = files.filter(f => f.total == null).flatMap(f => f.rows.map(r => ({AWB:r.awb,Courier:f.courier,Month:label,"Billed Cost":"",Status:"Awaiting invoice"})));
if (heavy.length) add("Delhivery Heavy",heavy);
wb.Sheets.Rules["!cols"][1].wch = 105;
categories(files,month,prof,out.replace(/\.xlsx$/, "-category.csv"));
XLSX.writeFile(wb,out);
console.log(raw.length,"prior rows,",groups.size,"new rows");
