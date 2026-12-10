"use server";
import { revalidatePath } from "next/cache";
import { today } from "@/lib/dates";
import { requirePackagingStock } from "../auth/grants";
import { one, q } from "../db";
import { fail, ok, type ActionResult } from "../core/result";
import { loadStock } from "./data";
import { parseStockCsv, REGIONS, type Region } from "./math";

// Every action checks the packaging_stock entitlement first; there is no role bypass. Nothing here sends email or calls out.
const refresh = () => revalidatePath("/packaging-stock");
const days = (v: unknown, what: string) => { const n = Number(v); if (!Number.isInteger(n) || n < 0 || n > 365) throw new Error(`${what}: whole days, 0–365`); return n; };

/** Upload / paste a stock count CSV. All-or-nothing; a re-upload of the same date × region × code replaces it. */
export async function uploadStock(text: string): Promise<ActionResult<{ errors: string[] }>> {
  try {
    const u = await requirePackagingStock();
    if (typeof text !== "string" || text.length > 2_000_000) throw new Error("Upload a CSV under 2 MB");
    const { rows, errors } = parseStockCsv(text);
    if (errors.length) return { ok: false, error: `${errors.length} problem(s) — nothing saved. ${errors.slice(0, 5).join(" · ")}` };
    const col = <K extends keyof (typeof rows)[number]>(k: K) => rows.map((r) => r[k]);
    await q(`insert into pstock_snapshots (snap_date, region, code, name, closing, in_transit, receipts, transfer_out, uploaded_by)
             select d, r, c, n, cl, it, rc, t, $9 from unnest($1::date[], $2::text[], $3::text[], $4::text[], $5::numeric[], $6::numeric[], $7::numeric[], $8::numeric[]) as x(d, r, c, n, cl, it, rc, t)
             on conflict (snap_date, region, code) do update set name = excluded.name, closing = excluded.closing, in_transit = excluded.in_transit,
               receipts = excluded.receipts, transfer_out = excluded.transfer_out, uploaded_by = excluded.uploaded_by, uploaded_at = now()`,
      [col("date"), col("region"), col("code"), col("name"), col("closing"), col("inTransit"), col("receipts"), col("transferOut"), u.id]);
    refresh();
    return ok({ errors: [] }, `${rows.length} row(s) saved`);
  } catch (e) { return fail(e); }
}

/** Create or edit an item: its codes (mapping) and its safety / lead / order-cycle days. */
export async function saveItem(i: { id?: number | null; region: string; item: string; codes: string; safetyDays: number; leadDays: number; cycleDays: number; note?: string }): Promise<ActionResult> {
  try {
    await requirePackagingStock();
    const region = String(i.region).toUpperCase() as Region;
    if (!REGIONS.includes(region)) throw new Error("Region is North or South");
    const item = String(i.item ?? "").trim();
    if (!item || item.length > 80) throw new Error("Item name is required (80 characters max)");
    const codes = [...new Set(String(i.codes ?? "").toUpperCase().split(/[\s,/]+/).filter(Boolean))];
    if (!codes.length || codes.some((c) => c.length > 40)) throw new Error("Give at least one item code");
    const v = [region, item, codes, days(i.safetyDays, "Safety"), days(i.leadDays, "Lead"), days(i.cycleDays, "Order cycle"), i.note?.trim() || null];
    const clash = await one<{ item: string }>(`select item from pstock_items where region = $1 and codes && $2::text[] and id is distinct from $3 limit 1`, [region, codes, i.id ?? null]);
    if (clash) throw new Error(`A code is already mapped to ${clash.item} (${region})`);
    if (i.id) await q(`update pstock_items set region = $1, item = $2, codes = $3, safety_days = $4, lead_days = $5, cycle_days = $6, note = $7 where id = $8`, [...v, i.id]);
    else await q(`insert into pstock_items (region, item, codes, safety_days, lead_days, cycle_days, note) values ($1,$2,$3,$4,$5,$6,$7)`, v);
    refresh();
    return ok(undefined, `${item} (${region}) saved`);
  } catch (e) { return fail(e); }
}

/** Vendor and rate for an item (both regions): unit price, MOQ, lead days. Blank price = no rate. */
export async function saveRate(i: { item: string; vendor: string; unitPrice: string | number | null; moq: string | number | null; leadDays: string | number | null; note?: string }): Promise<ActionResult> {
  try {
    const u = await requirePackagingStock();
    const item = String(i.item ?? "").trim();
    if (!item || item.length > 80) throw new Error("Item is required");
    const n = (v: unknown, what: string, int = false) => {
      if (v == null || String(v).trim() === "") return null;
      const x = Number(v);
      if (!Number.isFinite(x) || x < 0 || (int && !Number.isInteger(x))) throw new Error(`${what} must be a ${int ? "whole " : ""}number ≥ 0`);
      return x;
    };
    const leadDays = n(i.leadDays, "Lead days", true);
    if (leadDays != null && leadDays > 365) throw new Error("Lead days: 0–365");
    await q(`insert into pstock_rates (item, vendor, unit_price, moq, lead_days, note, updated_by) values ($1,$2,$3,$4,$5,$6,$7)
             on conflict (item) do update set vendor = excluded.vendor, unit_price = excluded.unit_price, moq = excluded.moq, lead_days = excluded.lead_days,
               note = excluded.note, updated_by = excluded.updated_by, updated_at = now()`,
      [item, String(i.vendor ?? "").trim().slice(0, 80) || null, n(i.unitPrice, "Unit price"), n(i.moq, "MOQ", true), leadDays, i.note?.trim().slice(0, 200) || null, u.id]);
    refresh();
    return ok(undefined, `${item}: rate saved`);
  } catch (e) { return fail(e); }
}

/** Freeze one vendor's current draft as "approved by <user> <date>". Recomputed here — the client's numbers are not trusted. Sends nothing. */
export async function approveDraft(vendor: string): Promise<ActionResult> {
  try {
    const u = await requirePackagingStock();
    const d = (await loadStock()).drafts.find((x) => x.vendor === vendor);
    if (!d || vendor === "No rate") throw new Error(vendor === "No rate" ? "Give these items a vendor and price first" : "That draft is empty now — reload");
    await q(`insert into pstock_orders (vendor, lines, total, approved_by, approved_on) values ($1, $2, $3, $4, $5)`, [vendor, JSON.stringify(d.lines), d.total, u.id, today()]);
    refresh();
    return ok(undefined, `${vendor}: approved by ${u.name} ${today()} — place the order yourself`);
  } catch (e) { return fail(e); }
}
