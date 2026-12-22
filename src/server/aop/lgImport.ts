import "server-only";
import * as XLSX from "xlsx";
import { tx, type Tx } from "../db";
import { logActivity } from "../core/activity";

/**
 * Logistics working files, uploaded in-app (no billing data in git). Each upload replaces the months in that file.
 *  B2C ("Partnerwise qty cost"): RAW sheet — Courier, Month, AWB No, Shipment Type, Billed Cost, Quantity.
 *  B2B ("Logistics Cost master data"): DATA sheet, one row per LR, plus the "BLR Own vehicle" sheet.
 * Freight is as billed, before credit notes. Every row keeps sheet!row lineage.
 */
const num = (v: unknown) => { const s = String(v ?? "").replace(/[₹,\s]/g, ""); if (!s) return null; const n = Number(s); return Number.isFinite(n) ? n : null; };
const MONTHS: Record<string, string> = { apr: "04", april: "04", may: "05", jun: "06", june: "06", jul: "07", july: "07", aug: "08", sep: "09", sept: "09", oct: "10", nov: "11", dec: "12", jan: "01", feb: "02", mar: "03" };
/** A month name on its own is FY 2026-27: Apr–Dec 2026, Jan–Mar 2027. A year in the cell wins ("Apr'27" is April 2027, not 2026).
 *  ponytail: fixed FY for a bare month name; the files give no year. */
export const month = (m: unknown) => {
  const [, name = "", year] = /^([a-z]+)[\s'’.-]*(\d{4}|\d{2})?$/i.exec(String(m).trim()) ?? [];
  const mm = MONTHS[name.toLowerCase()];
  if (!mm) throw new Error(`Unknown month "${String(m)}"`);
  return `${year ? 2000 + (Number(year) % 100) : Number(mm) <= 3 ? 2027 : 2026}-${mm}-01`;
};
const COURIER: Record<string, string> = { SR: "Shiprocket", BD: "Bluedart", Delh: "Delhivery", SFX: "Shadowfax", "Porter - QCom": "Porter Q-Com", "Pidge": "Pidge Quick", "Shadowfax RVP": "Shadowfax" };
export const siteOf = (f: string) => /mewat|ggn|gurgaon|gurugram|north|tauru|haryana|luhari|noida/i.test(f) ? "North" : /bangalore|bengaluru|blr|south|sapl-wh|karnataka|kolar|yelahanka/i.test(f) ? "South" : "Other";
export const typeOf = (t: unknown) => {
  const s = String(t ?? "").trim();
  if (/^acc$/i.test(s)) return "ACC";
  if (/^ad\s?hoc/i.test(s)) return "Adhoc";
  if (/^stock transfer$/i.test(s)) return "Stock Transfer";
  if (/^q-?comm?$|^qcom$/i.test(s)) return "Q-Comm";
  if (/^fresh/i.test(s)) return "Fresh";
  return s || "(blank)";
};
const sheet = (wb: XLSX.WorkBook, name: string) => {
  const ws = wb.Sheets[name];
  if (!ws) throw new Error(`Sheet "${name}" not found (sheets: ${wb.SheetNames.join(", ")})`);
  return XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: "" });
};

export interface B2cRow { month: string; courier: string; type: string; awbs: number | null; cost: number | null; qty: number | null; cell: string }
export function parseB2c(buf: ArrayBuffer): B2cRow[] {
  const wb = XLSX.read(new Uint8Array(buf), { type: "array" });
  const rows = sheet(wb, "RAW").map((r) => ({ month: month(r.Month), courier: COURIER[String(r.Courier).trim()] ?? String(r.Courier ?? "").trim(), type: String(r["Shipment Type"] ?? "").trim(),
    awbs: num(r["AWB No"]), cost: num(r["Billed Cost"]), qty: num(r.Quantity), cell: `RAW!${Number(r.__rowNum__) + 1}` }));
  const seen = new Set<string>();
  for (const r of rows) {
    if (/hyperlocal/i.test(r.courier)) throw new Error(`${r.cell}: Hyperlocal is part of Blitz. Build the file again with scripts/lg-b2c-consolidate.mjs`);
    // OTHER = fees with no shipment: in the spend, never in a shipment count
    if (r.type === "OTHER" ? r.awbs !== 0 : r.awbs === 0) throw new Error(`${r.type} row with ${r.awbs} AWBs at ${r.cell}`);
    if (!r.courier || !/^(FWD|RTO|DTO|OTHER)$/.test(r.type) || r.awbs == null || !Number.isInteger(r.awbs) || r.awbs < 0 || r.cost == null) throw new Error(`Incomplete courier row at ${r.cell}`);
    const k = `${r.month}|${r.courier}|${r.type}`;
    if (seen.has(k)) throw new Error(`Duplicate ${r.courier} ${r.type} for ${r.month} (${r.cell})`);
    seen.add(k);
  }
  return rows;
}

/** Shipments or charges a file lists outside its billed totals. They are shown, never priced or added. */
export interface PendingRow { month: string; label: string; ref: string; items: number; amount: number | null; reason: string; cell: string }
export function parsePending(kind: string, buf: ArrayBuffer, months: string[]): PendingRow[] {
  if (kind === "b2ccat") return [];
  const wb = XLSX.read(new Uint8Array(buf), { type: "array" });
  const rows = (name: string) => (wb.Sheets[name] ? sheet(wb, name) : []), at = (s: string, r: Record<string, unknown>) => `${s}!${Number(r.__rowNum__) + 1}`, str = (v: unknown) => String(v ?? "").trim();
  if (kind === "b2c") {
    const s = "Delhivery Heavy", by = new Map<string, { awbs: Set<string>; reason: string }>();
    for (const r of rows(s)) {
      if (num(r["Billed Cost"]) != null) throw new Error(`${at(s, r)} has a billed cost. Priced Heavy shipments belong in RAW as courier "${s}"`);
      if (!str(r.AWB)) throw new Error(`Missing AWB at ${at(s, r)}`);
      const m = month(r.Month), x = by.get(m) ?? { awbs: new Set<string>(), reason: str(r.Status) || "Awaiting invoice" };
      x.awbs.add(str(r.AWB)); by.set(m, x);
    }
    return [...by].map(([m, x]) => ({ month: m, label: s, ref: "", items: x.awbs.size, amount: null, reason: x.reason, cell: `${s}!${m}` }));
  }
  if (kind === "rvp") return rows("Pending review").map((r) => ({ month: month(r.Month), label: str(r.Partner), ref: str(r.LR), items: 1, amount: num(r["Freight Chared"] ?? r["Freight Charged"]), reason: str(r["Billing remark"]) || "To review", cell: at("Pending review", r) }));
  const held = rows("Held and coverage").filter((r) => num(r.Amount) != null);
  if (held.length && months.length !== 1) throw new Error("Held charges carry no month, so the file must hold one month only");
  return held.map((r) => ({ month: months[0]!, label: str(r.Source), ref: str(r.LR), items: 1, amount: num(r.Amount), reason: str(r.Reason), cell: at("Held and coverage", r) }));
}

export interface LrRow { month: string; partner: string; lr: string; boxes: number | null; qty: number | null; facility: string; site: string; store: string; kg: number | null; freight: number | null; type: string; category: string; remark: string | null; sourceType: string | null; sourceCategory: string | null; status: string | null; cell: string }
export function parseB2b(buf: ArrayBuffer): LrRow[] {
  const wb = XLSX.read(new Uint8Array(buf), { type: "array" });
  const lr = (s: string, r: Record<string, unknown>): LrRow => ({
    month: month(r.Month), partner: String(r.Partner ?? "").trim(), lr: String(r.LR ?? "").trim(), boxes: num(r.Box), qty: num(r.QTY), facility: String(r.Facility).trim(),
    site: siteOf(String(r.Facility)), store: String(r.Store).trim(), kg: num(r["Charged Weight"]), freight: num(r["Freight Chared"] ?? r["Freight Charged"]),
    type: typeOf(r.Type), category: String(r["Dispatch Category"] ?? "").trim() || "(blank)", remark: String(r.Reamrks ?? r.Remarks ?? "").trim() || null,
    // the labels as billed: type is normalised above and an ad hoc subtype would be lost
    sourceType: String(r["Source type"] || r.Type || "").trim() || null, sourceCategory: String(r["Source category"] || r["Dispatch Category"] || "").trim() || null,
    status: String(r["Freight status"] ?? "").trim() || null, cell: `${s}!${Number(r.__rowNum__) + 1}` });
  const own = wb.Sheets["BLR Own vehicle"] ? sheet(wb, "BLR Own vehicle").map((r) => {
    // from mid-year this sheet's Box and QTY columns are swapped (e.g. "84 boxes, 4 units"); a box holds ≥ 1 unit
    const x = { ...lr("BLR Own vehicle", r), category: "Own vehicle (BLR)" };
    return x.boxes != null && x.qty && x.boxes > x.qty ? { ...x, boxes: x.qty, qty: x.boxes, remark: "Box / QTY swapped in source — corrected" } : x;
  }) : [];
  const rows = [...sheet(wb, "DATA").map((r) => lr("DATA", r)), ...own];
  for (const r of rows) {
    if (!r.partner || (!r.lr && r.category !== "Own vehicle (BLR)")) throw new Error(`Missing partner or LR at ${r.cell}`);
  }
  return rows;
}

export interface RvpRow { month: string; partner: string; flow: string; direction: string; lrs: number | null; boxes: number | null; qty: number | null; amount: number | null; logistic: number | null; adhoc: number | null; kg: number | null; cell: string }
/** The older marketplace block covers Movemate and Ekart, forward and return, in one figure. Nothing in the file splits it. */
export const MP_UNSPLIT = { partner: "Carrier not split (Movemate / Ekart)", flow: "Marketplace", direction: "UNRESOLVED" } as const;
/**
 * The Summary tab's blocks: a header row (carrier, then LR count, box, qty, pre-GST ₹, logistic bill, ad-hoc bill, weight, and since Nov 2026
 * flow and direction) followed by one row per month until "Grand Total". Flow and direction are read from the month row. In an older file
 * without them, the MP block stays unresolved and the other blocks are store returns.
 */
export function parseRvp(buf: ArrayBuffer): RvpRow[] {
  const wb = XLSX.read(new Uint8Array(buf), { type: "array" });
  const ws = wb.Sheets.Summary;
  if (!ws) throw new Error(`Sheet "Summary" not found (sheets: ${wb.SheetNames.join(", ")})`);
  const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: "", blankrows: true }), first = XLSX.utils.decode_range(ws["!ref"] ?? "A1").s.r + 1;
  const out: RvpRow[] = [];
  let partner: string | null = null, labelled = false;
  rows.forEach((r, i) => {
    const a = String(r[0] ?? "").trim(), b = String(r[1] ?? "").trim(), cell = `Summary!A${i + first}`;
    if (a && /lr/i.test(b)) { partner = a; labelled = /^flow$/i.test(String(r[8] ?? "").trim()) && /^direction$/i.test(String(r[9] ?? "").trim()); return; }
    if (!partner) return;
    if (!a || /grand total/i.test(a)) { if (/grand total/i.test(a)) partner = null; return; }
    let m: string;
    try { m = month(a); } catch { return; }
    const flow = String(r[8] ?? "").trim(), direction = String(r[9] ?? "").trim().toUpperCase(), name = partner[0] + partner.slice(1).toLowerCase();
    if (labelled && (!/^(Store returns|Marketplace)$/.test(flow) || !/^(FWD|RTO|RVP|UNRESOLVED)$/.test(direction))) throw new Error(`Unknown flow or direction at ${cell}: "${flow}", "${direction}"`);
    out.push({ month: m, ...(labelled ? { partner: name, flow, direction } : /^mp([^a-z]|$)/i.test(partner) ? MP_UNSPLIT : { partner: name, flow: "Store returns", direction: "RVP" }),
      lrs: num(r[1]), boxes: num(r[2]), qty: num(r[3]), amount: num(r[4]), logistic: num(r[5]), adhoc: num(r[6]), kg: num(r[7]), cell });
  });
  const seen = new Set<string>();
  for (const r of out) { const k = `${r.month}|${r.partner}|${r.flow}|${r.direction}`; if (seen.has(k)) throw new Error(`Duplicate ${r.partner} ${r.flow} ${r.direction} for ${r.month} (${r.cell})`); seen.add(k); }
  return out;
}

/** B2C courier cost by package group: the CSV scripts/courier-category.mjs writes (month, channel, courier, group, shipments, cost, kg). */
export interface CatRow { month: string; channel: string; courier: string; grp: string; ships: number; cost: number; kg: number | null }
export function parseB2cCat(buf: ArrayBuffer): CatRow[] {
  const wb = XLSX.read(new Uint8Array(buf), { type: "array", raw: true });
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[wb.SheetNames[0]!]!, { defval: "", raw: false });
  const out = rows.map((r, i) => {
    const m = String(r.month).trim(), ships = num(r.shipments), cost = num(r.cost);
    if (!/^\d{4}-\d{2}-01$/.test(m) || ships == null || cost == null || !r.courier || !r.group) throw new Error(`Row ${i + 2}: expected month (YYYY-MM-01), channel, courier, group, shipments, cost`);
    return { month: m, channel: String(r.channel).trim(), courier: String(r.courier).trim(), grp: String(r.group).trim(), ships, cost, kg: num(r.kg) };
  });
  if (!out.length) throw new Error("No rows: is this the CSV scripts/courier-category.mjs wrote?");
  return out;
}

const datasets = {
  b2c: ["lg_b2c_month", "cost"],
  b2ccat: ["lg_b2c_cat", "cost"],
  b2b: ["lg_b2b_lr", "freight"],
  rvp: ["lg_rvp_month", "amount"],
} as const;

/** What the preview breaks each month into: forward AWBs and ₹ per courier and type, LRs per purpose, LRs per flow, shipments per group. */
const BREAKDOWN: Record<keyof typeof datasets, [label: string, count: string]> = {
  b2c: ["courier || ' · ' || type", "sum(awbs)"], b2ccat: ["channel", "sum(ships)"], b2b: ["lg_purpose(type, category)", "count(*)"], rvp: ["partner || ' · ' || flow || ' · ' || direction", "sum(lrs)"],
};
export type Part = { label: string; count: number | null; amount: number | null };
export type Control = { period: string; rows: number; amount: number | null; missing: number };

/** Ends a check: carries the result out while the transaction rolls back. */
class Checked<T> extends Error { readonly result: T; constructor(result: T) { super("check only"); this.result = result; } }
const same = (a: Control | null | undefined, b: Control | null | undefined) => (a?.rows ?? 0) === (b?.rows ?? 0) && Math.abs((a?.amount ?? 0) - (b?.amount ?? 0)) < 0.005;

/** What a file would do, without keeping any of it: the real load, rolled back. */
export async function checkLogistics(...a: [actorId: string, kind: keyof typeof datasets, fileName: string, buf: ArrayBuffer]) {
  try { return await load(...a, true); } catch (e) {
    if (e instanceof Checked) return e.result as Awaited<ReturnType<typeof load>>;
    throw e;
  }
}
/** Replace the file's months. `seen` = the stored figures the person was shown; if another load changed them since, nothing is replaced. */
export const loadLogistics = (actorId: string, kind: keyof typeof datasets, fileName: string, buf: ArrayBuffer, seen?: Control[]) => load(actorId, kind, fileName, buf, false, seen);

/** Serialize replacements per dataset, including when a month has never been loaded. */
async function load(actorId: string, kind: keyof typeof datasets, fileName: string, buf: ArrayBuffer, checkOnly: boolean, seen?: Control[]) {
  const source = `${fileName} · ${new Date().toISOString()}`;
  const [table, field] = datasets[kind];
  const data = kind === "b2ccat" ? parseB2cCat(buf) : kind === "b2c" ? parseB2c(buf) : kind === "rvp" ? parseRvp(buf) : parseB2b(buf);
  if (!data.length) throw new Error("No billing rows found");
  const months = [...new Set(data.map(r => r.month))].sort(), pending = parsePending(kind, buf, months);
  if (pending.some((p) => !months.includes(p.month))) throw new Error("A pending row is for a month the file has no bills for");
  return tx(async t => {
    await t.q(`lock table ${table} in share row exclusive mode`);
    const controls = () => t.q<Control>(
      `select month::text as period, count(*)::int as rows, sum(${field})::float8 as amount,
              (count(*) - count(${field}))::int as missing
       from ${table} where month = any($1::date[]) group by month order by month`, [months]);
    const parts = () => t.q<Part>(`select ${BREAKDOWN[kind][0]} as label, ${BREAKDOWN[kind][1]}::float8 as count, sum(${field})::float8 as amount from ${table} where month = any($1::date[]) group by 1 order by 3 desc nulls last`, [months]);
    const before = await controls(), partsBefore = await parts();
    if (seen && months.some((m) => !same(before.find((b) => b.period === m), seen.find((b) => b.period === m)))) throw new Error("These months changed after you checked the file. Check it again.");
    await t.q(`delete from ${table} where month = any($1::date[])`, [months]);
    await t.q(`delete from lg_pending where dataset = $1 and month = any($2::date[])`, [kind, months]);
    if (pending.length) await t.q(`insert into lg_pending (source, dataset, month, label, ref, items, amount, reason, cell)
      select $1, $2, m::date, l, r, i, a, re, c from unnest($3::text[], $4::text[], $5::text[], $6::int[], $7::numeric[], $8::text[], $9::text[]) as x(m, l, r, i, a, re, c)`,
      [source, kind, pending.map((p) => p.month), pending.map((p) => p.label), pending.map((p) => p.ref), pending.map((p) => p.items), pending.map((p) => p.amount), pending.map((p) => p.reason), pending.map((p) => p.cell)]);
    let posting: Posting = { corrected: [], reversed: [], filled: 0, unmapped: [], differences: [] };
    if (kind === "b2ccat") {
      const c = data as CatRow[];
      await t.q(`insert into lg_b2c_cat (month, channel, courier, grp, ships, cost, kg, source)
                 select m::date, ch, co, g, s, c, k, $1 from unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::int[], $7::numeric[], $8::numeric[]) as x(m, ch, co, g, s, c, k)`,
        [source, c.map((r) => r.month), c.map((r) => r.channel), c.map((r) => r.courier), c.map((r) => r.grp), c.map((r) => r.ships), c.map((r) => r.cost), c.map((r) => r.kg)]);
    } else if (kind === "b2c") {
      const b = data as B2cRow[];
      await t.q(`insert into lg_b2c_month (source, month, courier, type, awbs, cost, qty, cell)
                 select $1, m::date, c, ty, a, co, q, ce from unnest($2::text[], $3::text[], $4::text[], $5::numeric[], $6::numeric[], $7::numeric[], $8::text[]) as x(m, c, ty, a, co, q, ce)`,
        [source, b.map((r) => r.month), b.map((r) => r.courier), b.map((r) => r.type), b.map((r) => r.awbs), b.map((r) => r.cost), b.map((r) => r.qty), b.map((r) => r.cell)]);
      posting = await fillB2cActuals(t, actorId, source, months, b);
    } else if (kind === "rvp") {
      const v = data as RvpRow[];
      await t.q(`insert into lg_rvp_month (source, month, partner, flow, direction, lrs, boxes, qty, amount, logistic, adhoc, kg, cell)
                 select $1, m::date, p, f, d, l, b, q, a, lo, ad, k, c from unnest($2::text[], $3::text[], $4::text[], $5::numeric[], $6::numeric[], $7::numeric[], $8::numeric[], $9::numeric[], $10::numeric[], $11::numeric[], $12::text[], $13::text[])
                   as x(m, p, f, l, b, q, a, lo, ad, k, c, d)`,
        [source, v.map((r) => r.month), v.map((r) => r.partner), v.map((r) => r.flow), v.map((r) => r.lrs), v.map((r) => r.boxes), v.map((r) => r.qty), v.map((r) => r.amount), v.map((r) => r.logistic), v.map((r) => r.adhoc), v.map((r) => r.kg), v.map((r) => r.cell), v.map((r) => r.direction)]);
    } else {
      const L = data as LrRow[];
      for (let i = 0; i < L.length; i += 2000) {
        const c = L.slice(i, i + 2000), g = <K extends keyof LrRow>(k: K) => c.map((r) => r[k]);
        await t.q(`insert into lg_b2b_lr (source, cell, month, partner, lr, boxes, qty, facility, site, store, kg, freight, type, category, remark, source_type, source_category, freight_status)
                   select $1, ce, m::date, p, l, b, q, f, s, st, k, fr, ty, ca, re, sty, sca, fs from unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::numeric[], $7::numeric[], $8::text[], $9::text[], $10::text[], $11::numeric[], $12::numeric[], $13::text[], $14::text[], $15::text[], $16::text[], $17::text[], $18::text[])
                     as x(ce, m, p, l, b, q, f, s, st, k, fr, ty, ca, re, sty, sca, fs)`,
          [source, g("cell"), g("month"), g("partner"), g("lr"), g("boxes"), g("qty"), g("facility"), g("site"), g("store"), g("kg"), g("freight"), g("type"), g("category"), g("remark"), g("sourceType"), g("sourceCategory"), g("status")]);
      }
    }
    const after = await controls();
    if (after.some(r => r.missing === r.rows)) throw new Error("A month has no billed amounts. Check the cost column.");
    const noSite = kind === "b2b" ? (data as LrRow[]).filter((r) => r.site === "Other") : [];
    const result = {
      noSite: { rows: noSite.length, amount: noSite.reduce((sum, r) => sum + (r.freight ?? 0), 0) },
      rows: data.length, amount: after.some(r => r.missing) ? null : after.reduce((sum, r) => sum + Number(r.amount), 0),
      parts: await parts(), partsBefore, pending,
      ...posting, controls: after.map(r => ({ ...r, previous: before.find(b => b.period === r.period) ?? null })),
    };
    if (checkOnly) throw new Checked(result);
    await logActivity({ actorId, entityType: "aop_section", entityId: null,
      action: kind === "b2ccat" ? "logistics_b2c_cat_loaded" : `logistics_${kind}_loaded`,
      from: { controls: before }, to: { source, ...result },
      summary: `Loaded ${data.length} rows for ${months.join(", ")} (${fileName})` }, t);
    return result;
  });
}

/**
 * AOP › Logistics › B2C actuals the file can fill: an EMPTY actual cell, or one an earlier file filled and nobody has changed since (it follows
 * its bill). A booked or owner figure is never overwritten.
 * Original courier rules checked against months where both the AOP actual and the file exist (Aug–Oct 2026,
 * to the rupee): e.g. Shadowfax = FWD + RTO (its DTO is booked separately), Bluedart RVP = Bluedart DTO.
 */
/** Blitz Hyperlocal is ordinary Blitz delivery, not quick commerce (Malhar M, 22 Dec 2026). Its own line was filled by earlier files. */
export const RETIRED_LINE = "Blitz Hyperlocal (Q-Com)";
const B2C_LINES: { line: string; courier: string; types: string[] | null }[] = [
  // Only exact ledger destinations. Large, RVP and Heavy stay visible for review
  // until their separate lines are confirmed. Never add them to the base courier.
  { line: "Bigshort Pvt Ltd (Blitz)", courier: "Blitz", types: null },
  { line: "SR Quick", courier: "SR Quick", types: null },
  { line: "Pidge Quick", courier: "Pidge Quick", types: null },
  { line: "SFX HLD", courier: "SFX HLD", types: null },
  { line: "Porter - QCom", courier: "Porter Q-Com", types: null },
  { line: "Urbonebolt", courier: "Urbonebolt", types: null },
  { line: "Shadowfax", courier: "Shadowfax", types: ["FWD", "RTO"] },
  { line: "Bluedart", courier: "Bluedart", types: ["FWD", "RTO"] },
  { line: "Bluedart RVP", courier: "Bluedart", types: ["DTO"] },
  { line: "Delhivery", courier: "Delhivery", types: null },
  { line: "Instakart Pvt Ltd (eKart)", courier: "Ekart", types: null },
  { line: "Prozo", courier: "Prozo", types: null },
  { line: "Bigfoot (Shiprocket)", courier: "Shiprocket", types: null },
];

export const FILLED = "actual_from_logistics_file";
type Moved = { line: string; period: string; from: number; to: number | null };
type Posting = { filled: number; corrected: Moved[]; reversed: Moved[]; unmapped: B2cRow[]; differences: { line: string; period: string; billed: number; booked: number }[] };

/** Is this AOP figure still exactly what a logistics file put there? Yes only when the last file entry for the cell matches it and no person saved over it. */
export async function autoPosted(t: Tx) {
  const last = new Map<string, number>();
  for (const a of await t.q<{ item: string; v: string }>(`select entity_id::text as item, to_value as v from activity_log where entity_type = 'aop_item' and action = '${FILLED}' and to_value is not null order by created_at`)) {
    const x = JSON.parse(a.v) as { period: string; actual: number }; last.set(`${a.item}|${x.period}`, x.actual);
  }
  return (item: string, period: string, actual: number | null, by: string | null) => actual != null && by == null && Math.abs((last.get(`${item}|${period}`) ?? Infinity) - actual) < 0.005;
}

/** Takes the retired line's own postings back out, once, and hides the line when nothing is left on it. */
async function reverseRetired(t: Tx, actorId: string, source: string, months: string[], auto: Awaited<ReturnType<typeof autoPosted>>) {
  const reversed: Moved[] = [];
  for (const c of await t.q<{ item_id: string; period: string; actual: number; by: string | null }>(
    `select v.item_id, v.period::text as period, v.actual::float8 as actual, v.updated_by::text as by from aop_period_values v join aop_items i on i.id = v.item_id join aop_cycles c on c.id = i.cycle_id and c.status = 'active'
      where i.name = $1 and v.period = any($2::date[]) and v.actual is not null`, [RETIRED_LINE, months])) {
    if (!auto(c.item_id, c.period, c.actual, c.by)) continue;
    await t.q(`update aop_period_values set actual = null where item_id = $1 and period = $2`, [c.item_id, c.period]);
    await logActivity({ actorId, entityType: "aop_item", entityId: c.item_id, action: `${FILLED}_reversed`, from: { period: c.period, actual: c.actual }, to: { period: c.period, actual: null },
      summary: `${RETIRED_LINE} ${c.period.slice(0, 7)} moved back into Blitz (${source})` }, t);
    reversed.push({ line: RETIRED_LINE, period: c.period, from: c.actual, to: null });
  }
  if (reversed.length) await t.q(`update aop_items i set active = false where i.name = $1 and i.cycle_id in (select id from aop_cycles where status = 'active')
     and not exists (select 1 from aop_period_values v where v.item_id = i.id and coalesce(v.plan, v.forecast, v.actual) is not null)`, [RETIRED_LINE]);
  return reversed;
}

export async function fillB2cActuals(t: Tx, actorId: string, source: string, months: string[], rows: B2cRow[]): Promise<Posting> {
  const remaining = new Set(rows), auto = await autoPosted(t), out: Posting = { filled: 0, corrected: [], reversed: await reverseRetired(t, actorId, source, months, auto), unmapped: [], differences: [] };
  for (const m of B2C_LINES) {
    const cells = await t.q<{ item_id: string; period: string; cost: number; actual: number | null; by: string | null }>(
      `select i.id as item_id, x.month::text as period, x.cost::float8 as cost, v.actual::float8 as actual, v.updated_by::text as by
         from aop_items i join aop_sections s on s.id = i.section_id and s.name = 'B2C' join aop_sections f on f.id = s.parent_id and f.name = 'Logistics'
         join aop_cycles c on c.id = i.cycle_id and c.status = 'active'
         join (select month, sum(cost) as cost from lg_b2c_month where month = any($4::date[]) and courier = $2 and ($3::text[] is null or type = any($3::text[])) and cost is not null group by 1) x
           on x.month >= c.fy_start and x.month < c.fy_start + make_interval(months => c.months)
         left join aop_period_values v on v.item_id = i.id and v.period = x.month
        where i.name = $1`, [m.line, m.courier, m.types, months]);
    for (const c of cells) {
      for (const r of remaining) {
        if (r.month === c.period && r.courier === m.courier && (!m.types || m.types.includes(r.type))) remaining.delete(r);
      }
      if (c.actual != null) {
        if (Math.abs(c.actual - c.cost) < 0.005) continue;
        if (!auto(c.item_id, c.period, c.actual, c.by)) { out.differences.push({ line: m.line, period: c.period, billed: c.cost, booked: c.actual }); continue; }
      }
      await t.q(`insert into aop_period_values (item_id, period, actual) values ($1, $2, $3) on conflict (item_id, period) do update set actual = excluded.actual`, [c.item_id, c.period, c.cost]);
      await logActivity({ actorId, entityType: "aop_item", entityId: c.item_id, action: FILLED, from: c.actual == null ? null : { period: c.period, actual: c.actual }, to: { period: c.period, actual: c.cost },
        summary: `${m.line} ${c.period.slice(0, 7)} actual from the B2C partner file (${m.courier}${m.types ? ` ${m.types.join(" + ")}` : ""}, ${source})` }, t);
      if (c.actual == null) out.filled++; else out.corrected.push({ line: m.line, period: c.period, from: c.actual, to: c.cost });
    }
  }
  out.unmapped = [...remaining];
  return out;
}
