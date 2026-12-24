import "server-only";
import * as XLSX from "xlsx";
import { q, tx } from "../db";
import { memo } from "../memo";
import { sfQuery } from "../snowflake";
import { logActivity } from "../core/activity";
import { fmtMonth } from "@/lib/dates";
import { b2cRows, rvpRows, shippedRows } from "./lgAnalysis";
import { BILL_COURIER, CP1_TABLE } from "./logistics";
import { thinForward } from "./lgMath";

/**
 * Bill checks: what Logistics has to explain about a month's carrier bills. They go out as one workbook, come back with explanations, and stay out of
 * Cost Control, which other teams read. An explanation never changes a bill: a corrected figure comes in with the bill upload, and its check then drops off.
 */
export type Check = { id: string; month: string; file: string; what: string; carrier: string; ref: string | null; site: string | null; store: string | null; ord: string | null; purpose: string | null;
  boxes: number | null; kg: number | null; bill: number | null; ordered: number | null; amount: number | null; detail: string };
type Note = { id: string; note: string; resolved: boolean };
const n = (v: number) => v.toLocaleString("en-IN");
const id = (month: string, ...xs: string[]) => [month.slice(0, 7), ...xs].map((x) => x.trim()).join("|"); // trimmed: some LRs are stored with a space, and the upload trims
/** Pickups the bills miss before a courier is asked about them: under 80% billed and at least 100 AWBs short. Carriers cut off on their own dates, so small gaps are normal. */
const short = (picked: number, billed: number) => picked - billed >= 100 && billed < 0.8 * picked;

const COLS = `b.month::text as month, 'B2B dispatch' as file, b.partner as carrier, b.lr as ref, b.site, b.store, o.order_ref as ord, b.purpose, b.boxes::float8 as boxes, b.kg::float8 as kg, b.qty::float8 as bill, o.qty::float8 as ordered, b.freight::float8 as amount`;
const b2bChecks = () => q<Omit<Check, "id"> & { kind: string }>(`
  with b as (select b.*, string_agg(b.lr, ', ') filter (where b.freight > 0) over (partition by b.month, b.partner, b.site, b.store_key) as paid from lg_b2b b where b.mode <> 'Own vehicle')
  select k.kind, k.what, k.detail, ${COLS} from b left join lg_order o on o.awb = upper(trim(b.lr))
  cross join lateral (values
    ('zero', 'Billed at ₹0', case when b.truck > 0 then 'Same carrier, warehouse and store as LR ' || left(b.paid, 200) || '. Confirm it was the same truck' else 'No billed LR to the same store. Say which bill covers it' end, coalesce(b.freight, 0) = 0),
    ('items', 'Item count differs from the order', 'Over 5% apart' || case when o.qty / nullif(b.qty, 0) between 5 and 7 then '. About six times the bill, so the bill may count packs' else '' end, o.qty > 0 and b.qty > 0 and abs(o.qty - b.qty) > greatest(1, 0.05 * b.qty)),
    ('noitems', 'No item count', 'Neither the bill nor the store order has one', b.items is null or b.items = 0),
    ('order', 'No order found', 'The LR isn’t in the retail journey spine or eShipz', o.awb is null),
    ('purpose', 'Purpose not clear', 'Bill labels: ' || coalesce(b.type, '') || ' / ' || coalesce(b.category, '') || coalesce('. Store order type: ' || lower(o.order_type), ''), b.purpose = 'To review')
  ) k(kind, what, detail, hit) where k.hit order by b.month, k.kind, b.partner, b.lr`);

/** Every open question on every loaded month. An answered one stays listed with its answer until the bill or the data behind it changes. */
export const billChecks = memo(async (): Promise<Check[]> => {
  const [lrs, held, b2c, ships, rvp] = await Promise.all([b2bChecks(),
    q<{ month: string; dataset: string; label: string; ref: string; items: number; amount: number | null; reason: string }>(`select month::text as month, dataset, label, ref, items, amount::float8 as amount, reason from lg_pending order by month, dataset, amount desc nulls last`),
    b2cRows(), shippedRows(), rvpRows()]);
  const blank = { ref: null, site: null, store: null, ord: null, purpose: null, boxes: null, kg: null, bill: null, ordered: null, amount: null };
  const out: Check[] = lrs.map(({ kind, ...r }) => ({ ...r, id: id(r.month, "b2b", kind, r.ref ?? "") }));
  const FILE: Record<string, string> = { b2b: "B2B dispatch", b2c: "B2C couriers", rvp: "Store returns and marketplace" };
  for (const h of held) out.push({ ...blank, id: id(h.month, h.dataset, "held", h.label, h.ref), month: h.month, file: FILE[h.dataset] ?? h.dataset, what: "Held outside the total", carrier: h.label, ref: h.ref || null, amount: h.amount, detail: `${h.reason}${h.items > 1 ? `. ${n(h.items)} AWBs` : ""}` });
  const months = [...new Set(b2c.map((r) => r.month))].sort();
  for (const m of months) {
    const sum = (mm: string, c: string, ts: string[]) => b2c.filter((r) => r.month === mm && r.courier === c && ts.includes(r.type)).reduce((a, r) => a + r.awbs, 0);
    const picked = (c: string) => ships.filter((r) => r.month === m && r.courier === c && r.type === "FWD").reduce((a, r) => a + r.awbs, 0);
    const push = (kind: string, carrier: string, what: string, detail: string) => out.push({ ...blank, id: id(m, "b2c", kind, carrier), month: m, file: FILE.b2c!, what, carrier, detail });
    const now = [...new Set(b2c.filter((r) => r.month === m).map((r) => r.courier))], prev = months[months.indexOf(m) - 1];
    for (const c of new Set([...now, ...ships.filter((r) => r.month === m && r.type === "FWD").map((r) => r.courier)])) {
      const f = sum(m, c, ["FWD"]), back = sum(m, c, ["RTO", "DTO"]), p = picked(c);
      if (short(p, f)) push("short", c, f ? "Forward bill looks incomplete" : "No forward bill", `cp_1 has ${n(p)} forward pickups, the bill has ${n(f)}. Send the rest of the bill or say why they aren’t charged`);
      if (thinForward(f, back)) push("thin", c, "Forward count looks wrong", `${n(back)} returns on ${n(f)} forward AWBs`);
    }
    if (prev) for (const c of new Set(b2c.filter((r) => r.month === prev).map((r) => r.courier))) if (!now.includes(c) && !short(picked(c), 0)) push("gone", c, "No bill this month", `Billed in ${fmtMonth(prev)}. Confirm it carried nothing in ${fmtMonth(m)}`);
  }
  for (const r of rvp) if (r.direction === "UNRESOLVED") out.push({ ...blank, id: id(r.month, "rvp", "way", r.partner, r.flow), month: r.month, file: FILE.rvp!, what: "Direction not stated", carrier: r.partner, amount: r.amount, detail: `${r.flow}, ${n(r.lrs ?? 0)} LRs. Say whether they are forward or RTO` });
  return [...new Map(out.map((c) => [c.id, c])).values()].sort((a, b) => a.month.localeCompare(b.month) || a.file.localeCompare(b.file) || a.what.localeCompare(b.what));
});
const notes = () => q<Note>(`select id, note, resolved from lg_check_note`);

/** Each bill month: how many checks, explained, resolved. Newest first. */
export async function checkSummary() {
  const [all, said] = await Promise.all([billChecks(), notes()]), by = new Map(said.map((x) => [x.id, x]));
  return [...Map.groupBy(all, (c) => c.month)].map(([month, cs]) => ({ month, total: cs.length, explained: cs.filter((c) => by.has(c.id)).length, resolved: cs.filter((c) => by.get(c.id)?.resolved).length })).sort((a, b) => b.month.localeCompare(a.month));
}

const SHEET = "Checks", SAY = "Explanation", DONE = "Resolved (Yes or No)";
/** The month's checks to fill in, with the rows behind them: every B2B LR, and every cp_1 pickup of couriers whose forward bill is missing or short. */
export async function checkWorkbook(month: string) {
  const [all, said, lrs] = await Promise.all([billChecks(), notes(), q<Record<string, unknown>>(`select ${COLS}, b.mode, b.category, b.share::float8 as share, b.remark, b.source || ' ' || b.cell as line from lg_b2b b left join lg_order o on o.awb = upper(trim(b.lr)) where b.month = $1::date order by b.partner, b.lr`, [month])]);
  const mine = all.filter((c) => c.month === month), by = new Map(said.map((x) => [x.id, x]));
  if (!mine.length && !lrs.length) return null;
  const wb = XLSX.utils.book_new();
  const add = (name: string, head: string[], rows: unknown[][], wide: Record<string, number> = {}) => {
    const ws = XLSX.utils.aoa_to_sheet([head, ...rows]);
    ws["!cols"] = head.map((h) => ({ wch: wide[h] ?? Math.max(10, h.length + 2) })); ws["!autofilter"] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows.length, c: head.length - 1 } }) };
    XLSX.utils.book_append_sheet(wb, ws, name);
  };
  add("How to use", ["Bill checks", fmtMonth(month)], [["1", `Fill in “${SAY}” on the ${SHEET} sheet. Put Yes under “${DONE}” when nothing is left to do.`], ["2", "Don’t change the Check ID column. Rows can be sorted, filtered or removed."], ["3", "Upload the file again in AOP, Data, Bill checks. Blank explanations are skipped, so parts can come back separately."],
    ["4", "Explanations don’t change any billed figure. Send a corrected bill through Upload logistics bills."]], { "Bill checks": 12, [fmtMonth(month)]: 110 });
  add(SHEET, ["Check ID", "Bill", "Check", "Carrier", "LR or reference", "Site", "Store", "Store order", "Purpose", "Boxes", "Kg", "Items on the bill", "Items on the order", "Billed ₹", "What to confirm", SAY, DONE],
    mine.map((c) => [c.id, c.file, c.what, c.carrier, c.ref, c.site, c.store, c.ord, c.purpose, c.boxes, c.kg, c.bill, c.ordered, c.amount, c.detail, by.get(c.id)?.note ?? "", by.has(c.id) ? (by.get(c.id)!.resolved ? "Yes" : "No") : ""]),
    { "Check ID": 30, Check: 30, Carrier: 20, "LR or reference": 20, Store: 34, "Store order": 16, Purpose: 24, "What to confirm": 60, [SAY]: 50 });
  add("B2B LRs", ["Carrier", "LR", "Site", "Store", "Store order", "Purpose", "Transport", "Bill label", "Boxes", "Kg", "Items on the bill", "Items on the order", "Billed ₹", "₹ after truck split", "Bill remark", "Bill row"],
    lrs.map((r) => [r.carrier, r.ref, r.site, r.store, r.ord, r.purpose, r.mode, r.category, r.boxes, r.kg, r.bill, r.ordered, r.amount, r.share, r.remark, r.line]), { LR: 18, Store: 34, "Store order": 16, Purpose: 24, "Bill remark": 40 });
  const couriers = mine.filter((c) => c.id.includes("|b2c|short|")).map((c) => c.carrier);
  if (couriers.length) {
    const rows = await sfQuery<Record<string, unknown>>(`SELECT ${BILL_COURIER} AS courier, AWB_NUMBER AS awb, MIN(ORDER_ID::string) AS ord, TO_VARCHAR(MIN(PICKUP_DATE), 'YYYY-MM-DD') AS picked, MIN(WAREHOUSE) AS wh, SUM(TRY_TO_NUMBER(QUANTITY_IN_BOX::string)) AS items, MIN(STATUS) AS status
      FROM ${CP1_TABLE} WHERE PICKUP_DATE >= TO_DATE(?) AND PICKUP_DATE < DATEADD(month, 1, TO_DATE(?)) AND COURIER_PARTNER NOT ILIKE '%HLD%' AND JOURNEY <> 'Reverse' AND JOURNEY NOT ILIKE '%RTO%' GROUP BY 1, 2
      HAVING courier IN (${couriers.map(() => "?").join(", ")}) ORDER BY 1, 4, 2`, [month, month, ...couriers]).catch(() => null);
    add("B2C pickups", ["Courier", "AWB", "Order", "Picked up", "Warehouse", "Items", "Status"], rows ? rows.map((r) => [r.courier, r.awb, r.ord, r.picked, r.wh, r.items, r.status]) : [["The pickups couldn’t be read from Snowflake. Download the file again."]], { Courier: 18, AWB: 20, Order: 14, "Picked up": 12 });
  }
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx", compression: true }) as Buffer;
}

/** Keep the explanations in a returned workbook. A blank one is skipped and never clears an earlier answer. */
export async function saveExplanations(actorId: string, fileName: string, buf: ArrayBuffer) {
  const ws = XLSX.read(new Uint8Array(buf), { type: "array" }).Sheets[SHEET];
  if (!ws) throw new Error(`The file has no “${SHEET}” sheet. Upload the workbook downloaded from Bill checks`);
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: "" }), str = (v: unknown) => String(v ?? "").trim();
  if (!rows.length || !("Check ID" in rows[0]!) || !(SAY in rows[0]!)) throw new Error(`The ${SHEET} sheet needs its “Check ID” and “${SAY}” columns`);
  const open = new Map((await billChecks()).map((c) => [c.id, c])), keep = new Map<string, Note>();
  let gone = 0;
  for (const r of rows) {
    const key = str(r["Check ID"]), note = str(r[SAY]), done = str(r[DONE]), line = Number(r.__rowNum__) + 1;
    if (done && !/^(y|yes|n|no)$/i.test(done)) throw new Error(`Row ${line}: “${DONE}” should be Yes or No, not “${done.slice(0, 30)}”`);
    if (!note) { if (/^y/i.test(done)) throw new Error(`Row ${line} is marked resolved without an explanation`); continue; }
    if (note.length > 1000) throw new Error(`Row ${line}: the explanation is longer than 1,000 characters`);
    if (!open.has(key)) { gone++; continue; }
    keep.set(key, { id: key, note, resolved: /^y/i.test(done) });
  }
  const list = [...keep.values()];
  if (!list.length) throw new Error(gone ? "None of the explained rows match an open check. The bill may have been replaced since the download" : `No explanations found. Fill in the “${SAY}” column first`);
  await tx(async (t) => {
    await t.q(`insert into lg_check_note (id, month, note, resolved, file, updated_by) select x.id, x.m::date, x.note, x.done, $1, $2 from unnest($3::text[], $4::text[], $5::text[], $6::boolean[]) as x(id, m, note, done)
      on conflict (id) do update set note = excluded.note, resolved = excluded.resolved, file = excluded.file, updated_by = excluded.updated_by, updated_at = now()`,
      [fileName, actorId, list.map((x) => x.id), list.map((x) => open.get(x.id)!.month), list.map((x) => x.note), list.map((x) => x.resolved)]);
    await logActivity({ actorId, entityType: "aop_section", entityId: null, action: "logistics_checks_explained", from: null, to: { file: fileName, saved: list.length }, summary: `Explained ${list.length} bill checks (${fileName})` }, t);
  });
  return { saved: list.length, resolved: list.filter((x) => x.resolved).length, gone };
}
