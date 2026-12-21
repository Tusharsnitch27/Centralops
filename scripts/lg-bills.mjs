import fs from "node:fs";
import path from "node:path";
import XLSX from "xlsx";

const key = v => String(v ?? "").trim().toLowerCase();
const num = v => key(v) === "" ? null : Number(String(v).replace(/[₹,\s']/g, ""));
const status = v => /rto|rtsd|in_return_process/i.test(v) ? "RTO" : "FWD";

// The status sets the flow of the full pre-tax charge. Never add RTO fees
// again on rows that already include both legs (e.g. Shiprocket).
function format(h, file) {
  if (h.includes("cawbno")) {
    // Oct risk export omits a header before NTOTAMOUNT. Verify the shift
    // against tax-inclusive totals below, never infer it from GST capitalization.
    const legacy = h.includes("grand total") && !h.includes("cstbcode") && h.includes("nidcchgs");
    return ["Bluedart","cawbno",legacy ? "gst" : "ntotamount", "qty","nchrgwt",
      r => /rvp|reverse/i.test(file) ? "DTO" : status(r.status), legacy];
  }
  if (h.includes("awb number")) return ["Prozo","awb number","total pricing for shipment exc gst",null,"weight",
    r => r.mode ? String(r.mode).toUpperCase() : key(r["reverse order"]) ? "DTO" : status(r.status)];
  if (h.includes("gross_amount")) return ["Delhivery",h.includes("awb") ? "awb" : "waybill_num","gross_amount","quantity","charged_weight",
    // Recon's shipment type takes precedence. Three "other charge" rows are DTO pickups.
    r => /pickup/i.test(r.package_type) || /dto|reverse/i.test(r.status + r["shipment type"]) ? "DTO" :
      status(/forward|rto/i.test(r["shipment type"]) ? r["shipment type"] : r.status)];
  if (h.includes("tracking_id")) return ["Ekart","tracking_id","net_revenue",null,"billeable_weight",
    r => /rvp|reverse/i.test(r.shipment_type + r.movement_type) ? "DTO" : status(r.shipment_type)];
  if (h.includes("shipment cost type")) return ["Blitz","awb","total shipment charges",null,"final weight",
    r => /rev|rvp/i.test(r["shipment cost type"]) ? "DTO" : status(r["shipment status"])];
  if (h.includes("sr order id")) return ["Shiprocket","tracking id","pre-tax charges","quantity","charged weight",
    r => /true|^1$/i.test(r["is reverse"]) ? "DTO" : status(r.description || r["final billing status"])];
  if (h.includes("awb_number") && h.includes("total_charges")) {
    const reverse = h.includes("request_status") || /rvp|reverse/i.test(file);
    return [reverse ? "Shadowfax" : /large/i.test(file) ? "Shadowfax Large" : "Shadowfax",
      "awb_number","total_charges","sku_count","weight",r => reverse ? "DTO" : status(r.order_status)];
  }
  if (h.length === 1 && h[0] === "awb") return ["Delhivery Heavy","awb"];
}

export function readBill(dir, file) {
  const wb = XLSX.readFile(path.join(dir,file), { dense:true, raw:true, cellText:false, cellFormula:false });
  for (const sheet of wb.SheetNames) {
    const grid = XLSX.utils.sheet_to_json(wb.Sheets[sheet], { header:1 });
    for (let i = 0; i < Math.min(5,grid.length); i++) {
      const h = grid[i].map(key);
      const spec = format(h,file);
      if (!spec) continue;
      const [courier,id,price,qty,weight,flow,legacy] = spec;
      if (!h.includes(id) || (price && !h.includes(price))) throw Error(file + ": missing AWB or pre-tax column");
      const rows = [];
      let total = price ? 0 : null;
      for (let j = i+1; j < grid.length; j++) {
        const cells = grid[j];
        const awb = String(cells[h.indexOf(id)] ?? "").replace(/['"\s]/g,"").toUpperCase();
        if (!awb || /^(GRAND)?TOTAL$/.test(awb)) continue;
        const r = Object.create(null);
        h.forEach((name,k) => { r[name] = cells[k] ?? ""; });
        // Some October Shiprocket product fields contain an unquoted comma.
        if (courier === "Shiprocket" && cells.length > h.length && /charges/i.test(cells.at(-1))) {
          for (let k = h.indexOf("first forward slab"); k >= 0 && k < h.length; k++)
            r[h[k]] = cells[k + cells.length - h.length];
        }
        const cost = num(r[price]);
        if (legacy && Math.abs(cost + num(r["grand total"]) - num(cells[h.indexOf("grand total")+1])) > 0.02)
          throw Error(file + ": ambiguous Blue Dart totals at row " + (j+1));
        if (price && !Number.isFinite(cost)) throw Error(file + ": missing cost at row " + (j+1));
        if (price) total += cost;
        const kg = num(r[weight]);
        const quantity = num(r[qty]);
        rows.push({ awb, cost, courier, type:flow?.(r), row:j+1, service:r["shipment cost type"],
          kg:Number.isFinite(kg) ? (kg > 30 ? kg / 1000 : kg) : null,
          qty:Number.isFinite(quantity) && quantity > 0 ? quantity : null });
      }
      if (!rows.length) throw Error(file + ": no AWBs");
      console.log(file, courier, rows.length, total);
      return { file,sheet,header:i+1,courier,price,legacy,total,rows };
    }
  }
  console.warn("Unrecognised bill:",file);
}

export function bills(dir, strict = false) {
  const files = fs.readdirSync(dir).filter(f => /\.(csv|xlsx?)$/i.test(f) && !f.startsWith("~$"));
  const result = files.map(f => readBill(dir,f)).filter(Boolean);
  if (strict && result.length !== files.length) throw Error("Review unrecognised files before consolidating");
  if (!result.length) throw Error("No bills recognised");
  return result;
}
// One invoice month per folder. Pickup dates can belong to earlier months.
export function billingMonth(files, period) {
  const months = new Set(period ? [period] : []);
  for (const {file} of files) {
    const match = file.match(/(?:^|[^a-z])(apr|may|jun|jul|aug|sep|oct|nov|dec|jan|feb|mar)[a-z]*/i);
    if (!match) continue;
    const n = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ").indexOf(key(match[1])) + 1;
    const year = file.slice(match.index + match[0].length).match(/^[^0-9]*(?:20)?(\d{2})(?!\d)/)?.[1];
    months.add((year ? "20"+year : n <= 3 ? "2027" : "2026") + "-" + String(n).padStart(2,"0"));
  }
  if (months.size !== 1 || !/^(2026-(0[4-9]|1[0-2])|2027-0[1-3])$/.test([...months][0])) throw Error("Use a single bill month. Supply YYYY-MM if filenames lack a month.");
  return [...months][0] + "-01";
}

export function invoiceCourier(row, month) {
  if (row.courier === "Blitz" && month >= "2026-11-01" && key(row.service) === "hyperlocal")
    return "Blitz Hyperlocal (Q-Com)";
  return row.courier;
}
