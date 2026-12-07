// Turns the S&OP_Projection_FY'27 workbook into the plan seed files read by src/server/seed/sopHistory.ts.
// node scripts/extract-sop-plans.mjs "<S&OP_Projection_FY'27.xlsx>"   (then bump the seed.sop_* versions in src/server/seed/index.ts)
import XLSX from "xlsx";
import { writeFileSync } from "node:fs";
import { basename } from "node:path";

const path = process.argv[2];
if (!path) throw new Error("usage: node scripts/extract-sop-plans.mjs <projection.xlsx>");
const wb = XLSX.readFile(path);
const file = basename(path);
const OUT = "src/db/seed";
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const rows = (name) => {
  if (!wb.Sheets[name]) throw new Error(`sheet "${name}" not found`);
  return XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: null, raw: true });
};
const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const r1 = (v) => Math.round(v * 10) / 10;
const day = (serial) => { const d = XLSX.SSF.parse_date_code(serial); return `${d.y}-${String(d.m).padStart(2, "0")}-${String(d.d).padStart(2, "0")}`; };
const monthOf = (serial) => `${day(serial).slice(0, 7)}-01`;
// "Apr_WK_01" / "Nov WK-01" / "Aug-Week-01" / "Sep-26 PRE-PACK ..." → FY27 month (Apr–Dec 2026, Jan–Mar 2027)
const fyMonth = (label) => {
  const i = MON.indexOf(String(label).trim().slice(0, 3));
  if (i < 0) return null;
  return `${i < 3 ? 2027 : 2026}-${String(i + 1).padStart(2, "0")}-01`;
};
const weekNo = (label) => Number(String(label).match(/(\d+)\s*$/)?.[1]);
const sheetWeekDays = (period, week, weeks) => { // same as src/lib/sopWeeks.ts
  const last = new Date(Date.UTC(Number(period.slice(0, 4)), Number(period.slice(5, 7)), 0)).getUTCDate();
  const starts = weeks <= 4 ? [1, 8, 16, 24] : Array.from({ length: weeks }, (_, i) => 7 * i + 1);
  const a = starts[week - 1], b = week >= weeks ? last : (starts[week] ?? last + 1) - 1;
  if (a == null || a > last) return [];
  return Array.from({ length: Math.min(b, last) - a + 1 }, (_, i) => `${period.slice(0, 8)}${String(a + i).padStart(2, "0")}`);
};
const write = (name, source, rows) => { writeFileSync(`${OUT}/${name}`, JSON.stringify({ source, rows })); console.log(`${name}: ${rows.length} rows`); };

/* ---- B2C daily per channel (GGN-WH = North, BLR-WH = South) ---- */
const CH = ["Shopify", "Myntra", "Flipkart", "Amazon", "AJIO", "Nykaa", "Noon"]; // cols 4,6,…: GGN then BLR
const b2cDaily = (sheet) => {
  const out = []; // [day, channel, south, north]
  for (const r of rows(sheet).slice(3)) {
    if (typeof r[1] !== "number") continue;
    CH.forEach((ch, i) => { const n = num(r[4 + 2 * i]), s = num(r[5 + 2 * i]); if (s || n) out.push([day(r[1]), ch, r1(s), r1(n)]); });
  }
  return out;
};
const b2cItems = b2cDaily("Item Level Data>B2C Channel-Nor");
const b2cOrders = b2cDaily("B2C Channel-Order Level Data-No");

/* ---- Retail forward per day: col 3 NSO go-live, col 4 replenishment & fresh, col 6 GGN, col 7 BLR ---- */
const retail = rows("B2B Retail Store").slice(2).filter((r) => typeof r[1] === "number" && (num(r[6]) || num(r[7])))
  .map((r) => ({ day: day(r[1]), nso: num(r[3]), repl: num(r[4]), north: num(r[6]), south: num(r[7]) }));

write("sop-plan-daily-fy27.json", `${file} · B2C: Item Level Data>B2C Channel-Nor; retail: B2B Retail Store (GGN-WH / BLR-WH)`, [
  ...b2cItems.map(([d, ch, s, n]) => ["b2c", d, ch === "Shopify" ? "Shopify (Items)" : ch, s, n]),
  ...retail.map((x) => ["retail_fwd", x.day, "", r1(x.south), r1(x.north)]),
]);
write("sop-plan-daily-orders-fy27.json", `${file} · B2C Channel-Order Level Data-No`, b2cOrders.map(([d, ch, s, n]) => ["b2c_orders", d, ch, s, n]));

/* ---- B2B marketplace month totals (no WH split) ---- */
const MP_NAME = { "Myntra SOR": "M-Now", "Flipkart SOR": "Flipkart", "Amazon Coco Blue": "Amazon Cocoblu" };
const mpSheet = rows("B2B MP Channel");
const mpMonths = mpSheet[1].slice(3, 15).map((v) => (typeof v === "number" ? monthOf(v) : null));
const b2bMp = []; // [period, sheet name, total]
for (const r of mpSheet.slice(2, 13)) {
  const name = String(r[1] ?? "").trim();
  if (!name || /grand total|channel name/i.test(name)) continue;
  mpMonths.forEach((p, i) => { const v = num(r[3 + i]); if (p && v > 0) b2bMp.push([p, name, v]); });
}
write("sop-plan-b2bmp-fy27.json", `${file} · B2B MP Channel (monthly, no warehouse split)`, b2bMp.map(([p, n, v]) => [p, MP_NAME[n] ?? n, v]));

/* ---- Returns per month: B2B = store returns (weekly) + MP returns, split 50/50. No B2C row: the loader sets B2C returns to 30 % of forward ---- */
const storeWeeks = []; // first block only: the sheet repeats Jul–Sep below Dec
{
  const seen = new Set();
  for (const r of rows("Returns-B2B Retail Stores").slice(3)) {
    const label = String(r[4] ?? "").trim();
    if (!label || seen.has(label)) continue;
    seen.add(label);
    storeWeeks.push({ label, period: fyMonth(label), week: weekNo(label), north: num(r[5]), south: num(r[6]), total: num(r[7]) });
  }
}
const ret = new Map();
const addRet = (p, v) => ret.set(p, (ret.get(p) ?? 0) + v);
for (const w of storeWeeks) addRet(w.period, w.total);
{
  const r = rows("Returns-MP Channel Wise");
  const months = r[1].slice(3, 15).map((v) => (typeof v === "number" ? monthOf(v) : null));
  const total = r.find((x) => /grand total/i.test(String(x[1] ?? "")));
  months.forEach((p, i) => p && addRet(p, num(total?.[3 + i])));
}
const returns = [...ret.entries()].filter(([, v]) => v > 0).sort().map(([p, v]) => [p, "B2B returns", Math.round(v / 2), Math.round(v / 2)]);
write("sop-plan-returns-fy27.json", `${file} · B2B: Returns-B2B Retail Stores + Returns-MP Channel Wise (B2C returns = 30 % of forward, set by the loader)`, returns);

/* ---- Inward: category level (weeks + categories) and pre-pack (weeks), NORTH / SOUTH column pairs ---- */
// Accessories in the app = the sheet's small accessory columns together
const CAT_ALIAS = { accessories: "Accessories", belts: "Accessories", bags: "Accessories", caps: "Accessories", socks: "Accessories" };
const catName = (h) => CAT_ALIAS[h.toLowerCase()] ?? h;
/** month blocks: a "TOTAL" header row (categories), then WEEK rows until "Grand Total". Month = block title (prepack) or week label. */
const blocks = (sheet, monthFromTitle) => {
  const r = rows(sheet), out = [];
  for (let i = 0; i < r.length; i++) {
    if (String(r[i][1] ?? "").trim() !== "TOTAL") continue;
    const title = r[i - 1]?.find((v) => typeof v === "string" && /projection/i.test(v));
    const cats = [];
    for (let c = 1; c < r[i].length; c += 2) if (r[i][c]) cats.push({ name: String(r[i][c]).trim(), c }); // NORTH at c, SOUTH at c + 1
    const weeks = [];
    for (let j = i + 2; j < r.length && /WK/i.test(String(r[j][0] ?? "")); j++) weeks.push(r[j]);
    if (!weeks.length) continue;
    const period = monthFromTitle ? fyMonth(title) : fyMonth(weeks[0][0]);
    out.push({ period, cats, weeks: weeks.map((w) => ({ week: weekNo(w[0]), row: w })) });
  }
  return out;
};
const cat = blocks("Cat Level NorthSouth Projection", false);
const pre = blocks("PRE-PACK-CATEGORY INPUT", true);
const inward = [];
for (const b of cat) for (const w of b.weeks) inward.push(["category_inward", b.period, `Wk_${String(w.week).padStart(2, "0")}`, Math.round(num(w.row[2])), Math.round(num(w.row[1]))]);
const catTotals = (b) => { // category → {s, n} for the month, accessories merged, TOTAL dropped
  const m = new Map();
  for (const { name, c } of b.cats) {
    if (name === "TOTAL") continue;
    const k = catName(name), x = m.get(k) ?? { s: 0, n: 0, weeks: b.weeks.map(() => ({ s: 0, n: 0 })) };
    b.weeks.forEach((w, i) => { x.s += num(w.row[c + 1]); x.n += num(w.row[c]); x.weeks[i].s += num(w.row[c + 1]); x.weeks[i].n += num(w.row[c]); });
    m.set(k, x);
  }
  return m;
};
for (const b of cat) for (const [k, x] of catTotals(b)) if (Math.round(x.s) || Math.round(x.n)) inward.push(["category_view", b.period, k, Math.round(x.s), Math.round(x.n)]);
for (const b of pre) {
  if (!b.weeks.some((w) => num(w.row[1]) || num(w.row[2]))) continue;
  for (const w of b.weeks) inward.push(["prepack", b.period, `Wk_${String(w.week).padStart(2, "0")}`, Math.round(num(w.row[2])), Math.round(num(w.row[1]))]);
}
write("sop-plan-inward-fy27.json", `${file} · Cat Level NorthSouth Projection (weeks, categories) + PRE-PACK-CATEGORY INPUT (weeks)`, inward);

/* ---- Inputs: projections from INPUTS_FROM on, as each stream line's day-wise values (North / South) ---- */
const INPUTS_FROM = "2026-11-01";
const inputs = []; // [stream code, line name, day, North|South, value]
const put = (code, line, d, n, s) => {
  if (d < INPUTS_FROM) return;
  if (r1(n)) inputs.push([code, line, d, "North", r1(n)]);
  if (r1(s)) inputs.push([code, line, d, "South", r1(s)]);
};
for (const [kind, list] of [["items", b2cItems], ["orders", b2cOrders]])
  for (const ch of CH) for (const [d, c, s, n] of list) if (c === ch) put(ch === "Shopify" ? "b2c-sf" : "b2c-mp", `${ch} · ${kind}`, d, n, s);
for (const [p, name, v] of b2bMp) put("b2b-mp", name, p, Math.floor(v / 2), Math.ceil(v / 2));
for (const [field, line] of [["repl", "Replenishment & fresh"], ["nso", "NSO go-live inventory"]])
  for (const x of retail) { const t = x.north + x.south; if (t && x[field]) put("retail-forward", line, x.day, (x[field] * x.north) / t, (x[field] * x.south) / t); }
const spread = (code, line, period, week, weeks, n, s) => {
  const ds = sheetWeekDays(period, week, weeks);
  for (const d of ds) put(code, line, d, n / ds.length, s / ds.length);
};
for (const w of storeWeeks) if (w.period && (w.north || w.south)) spread("retail-return", "Store returns to warehouse", w.period, w.week, 4, w.north, w.south);
{ // liquidation: first block of the sheet, sheet weeks of 4
  for (const r of rows("Liquidation Projection").slice(2)) {
    if (!r[1]) break;
    if (num(r[3]) || num(r[4])) spread("liquidation", "Liquidation units", monthOf(r[2]), weekNo(r[1]), 4, num(r[3]), num(r[4]));
  }
}
for (const b of cat) for (const [k, x] of catTotals(b)) x.weeks.forEach((w, i) => spread("inbound-category-wise", k, b.period, b.weeks[i].week, b.weeks.length, w.n, w.s));
for (const b of pre) for (const w of b.weeks) spread("pre-pack-category-wise", "Pre-pack units", b.period, w.week, b.weeks.length, num(w.row[1]), num(w.row[2]));
write("sop-inputs-fy27.json", `${file} · projections from Nov 2026 as day-wise inputs (sheet weeks 1–7, 8–15, 16–23, 24 → end)`, inputs);
