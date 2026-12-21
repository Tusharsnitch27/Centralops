// node scripts/courier-category.mjs <monthly folder> <out.csv> [YYYY-MM]
// Forward package breakdown includes RTO charges. DTO has no forward package.
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import { bills, billingMonth, invoiceCourier } from "./lg-bills.mjs";
import { packages } from "./lg-packages.mjs";

const group = (p) => (p.SH ? "Shoes" : p.PF ? "Perfume" : p.BG ? "Bags / trolley" : p.AC ? "Accessories / belts / sunglasses" : p.WN ? "Winterwear" : "Apparel only");

export function categories(files, month, prof, out) {
  const bills = files.flatMap(f => f.rows.filter(r => r.type === "FWD" || r.type === "RTO"));
  const agg = new Map(); let matched = 0;
  for (const b of bills) {
    const p = prof.get(b.awb); if (!p) continue; matched++;
    const courier = invoiceCourier(b, month);
    const channel = courier === "Blitz Hyperlocal (Q-Com)" ? "Q-Com" : p.CH;
    const k = [month, channel, courier, group(p)].join("|"), a = agg.get(k) ?? { ships: 0, cost: 0, kg: 0, kgN: 0 };
    a.ships++; a.cost += b.cost; if (b.kg != null) { a.kg += b.kg; a.kgN++; }
    agg.set(k, a);
  }
  const q = (s) => `"${String(s).replace(/"/g, '""')}"`;
  if (!matched) throw Error("No forward package matches");
  fs.writeFileSync(out, ["month,channel,courier,group,shipments,cost,kg", ...[...agg].map(([k, a]) => { const [m, ch, c, g] = k.split("|");
    return [m, q(ch), q(c), q(g), a.ships, a.cost.toFixed(2), a.kgN ? (a.kg * a.ships / a.kgN).toFixed(2) : ""].join(","); })].join("\n"));
  console.log(`${month}: ${bills.length} forward bills, ${matched} matched to a package (${Math.round(100 * matched / bills.length)} %) → ${out}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [dir,out,period] = process.argv.slice(2);
  const files = bills(dir);
  const month = billingMonth(files,period);
  categories(files,month,await packages(month),out);
}
