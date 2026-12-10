// Packaging stock: pure maths and the CSV boundary (no DB, no server-only) so scripts/check-packaging-stock.mjs can run it under node.
import { diffDays } from "../../lib/dates.ts";

export type Region = "NORTH" | "SOUTH";
export const REGIONS: Region[] = ["NORTH", "SOUTH"];

/** One stock count for a region × item (or code). receipts / transferOut are what came in / went out since the previous count. */
export interface Snap { date: string; closing: number; inTransit: number; receipts: number; transferOut: number }
export interface Period { from: string; to: string; days: number; used: number; perDay: number; issue: string | null }

/** Consumption between consecutive counts: (previous closing + receipts − transfer-out − closing) ÷ days. Impossible periods carry an issue. */
export function periods(snaps: Snap[]): Period[] {
  const s = [...snaps].sort((a, b) => a.date.localeCompare(b.date));
  return s.slice(1).map((cur, i) => {
    const prev = s[i]!, days = diffDays(cur.date, prev.date);
    const used = prev.closing + cur.receipts - cur.transferOut - cur.closing;
    const issue = days <= 0 ? "two counts on the same day"
      : used < 0 ? `stock rose by ${Math.round(-used)} more than the receipts entered — receipt missing?`
      : null;
    return { from: prev.date, to: cur.date, days, used, perDay: days > 0 ? used / days : 0, issue };
  });
}

/** Daily usage over the latest `n` valid periods (total used ÷ total days); null when there is no valid period yet. */
export function dailyUsage(ps: Period[], n = 3): number | null {
  const ok = ps.filter((p) => !p.issue).slice(-n);
  const days = ok.reduce((a, p) => a + p.days, 0);
  return days ? ok.reduce((a, p) => a + p.used, 0) / days : null;
}

/** Days of cover = (closing + in-transit) ÷ daily usage; null when usage is unknown or zero. */
export const daysOfCover = (closing: number, inTransit: number, usage: number | null) => (usage && usage > 0 ? (closing + inTransit) / usage : null);

/** Suggested order = max(0, usage × (lead + safety + cycle) − closing − in-transit), rounded up to a multiple of the MOQ. */
export function suggestedOrder(i: { usage: number | null; leadDays: number; safetyDays: number; cycleDays: number; closing: number; inTransit: number; moq: number | null }) {
  if (!i.usage || i.usage <= 0) return 0;
  const need = Math.max(0, i.usage * (i.leadDays + i.safetyDays + i.cycleDays) - i.closing - i.inTransit);
  if (need <= 0) return 0;
  const m = i.moq && i.moq > 0 ? i.moq : 1;
  return Math.ceil(need / m - 1e-9) * m;
}

// ---- CSV / paste boundary ----
export interface StockRow { date: string; region: Region; code: string; name: string; closing: number; inTransit: number; receipts: number; transferOut: number }

/** Minimal CSV/TSV splitter: tab-separated when the header has a tab (a paste from Sheets), else commas; "quoted, fields" supported. */
function split(text: string): string[][] {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim());
  const sep = lines[0]?.includes("\t") ? "\t" : ",";
  return lines.map((l) => {
    const out: string[] = []; let cur = "", q = false;
    for (let i = 0; i < l.length; i++) {
      const c = l[i]!;
      if (q) { if (c === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
      else if (c === '"') q = true; else if (c === sep) { out.push(cur); cur = ""; } else cur += c;
    }
    out.push(cur);
    return out.map((x) => x.trim());
  });
}

/** Calendar date from YYYY-MM-DD, DD-MM-YYYY or DD/MM/YYYY; null when it isn't a real date. */
export function parseDate(s: string): string | null {
  const m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/) ?? s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (!m) return null;
  const [y, mo, d] = m[1]!.length === 4 ? [m[1]!, m[2]!, m[3]!] : [m[3]!, m[2]!, m[1]!];
  const iso = `${y}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}`;
  const t = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === iso ? iso : null;
}

const COLS: Record<string, keyof StockRow> = {
  date: "date", region: "region", itemcode: "code", code: "code", itemname: "name", name: "name", item: "name",
  closingstock: "closing", closing: "closing", intransit: "inTransit", receipts: "receipts", received: "receipts", transferout: "transferOut",
};
const REQUIRED: (keyof StockRow)[] = ["date", "region", "code", "closing", "inTransit"];

/** Parse and validate an upload. All-or-nothing: any bad line → errors and no rows. */
export function parseStockCsv(text: string, maxRows = 5000): { rows: StockRow[]; errors: string[] } {
  const grid = split(text);
  if (grid.length < 2) return { rows: [], errors: ["Paste a header row and at least one data row"] };
  if (grid.length - 1 > maxRows) return { rows: [], errors: [`At most ${maxRows} rows per upload`] };
  const idx = new Map<keyof StockRow, number>();
  grid[0]!.forEach((h, i) => { const k = COLS[h.toLowerCase().replace(/[^a-z]/g, "")]; if (k && !idx.has(k)) idx.set(k, i); });
  const missing = REQUIRED.filter((k) => !idx.has(k));
  if (missing.length) return { rows: [], errors: [`Missing column(s): ${missing.join(", ")} — expected date, region, item code, item name, closing stock, in-transit (optional: receipts, transfer_out)`] };
  const rows: StockRow[] = [], errors: string[] = [], seen = new Set<string>();
  const num = (v: string | undefined) => { const t = (v ?? "").replace(/,/g, ""); if (t === "" || t === "-") return 0; const n = Number(t); return Number.isFinite(n) && n >= 0 ? n : NaN; };
  grid.slice(1).forEach((r, i) => {
    const line = i + 2, get = (k: keyof StockRow) => (idx.has(k) ? r[idx.get(k)!] : undefined);
    const date = parseDate(get("date") ?? ""), reg = (get("region") ?? "").toUpperCase();
    const region: Region | null = reg.startsWith("NORTH") ? "NORTH" : reg.startsWith("SOUTH") ? "SOUTH" : null;
    const code = (get("code") ?? "").toUpperCase().replace(/\s+/g, "");
    const v = { closing: num(get("closing")), inTransit: num(get("inTransit")), receipts: num(get("receipts")), transferOut: num(get("transferOut")) };
    const bad = [!date && "date", !region && "region (North/South)", !code && "item code", ...Object.entries(v).filter(([, n]) => Number.isNaN(n)).map(([k]) => k)].filter(Boolean);
    if (bad.length) return void errors.push(`Line ${line}: bad ${bad.join(", ")}`);
    const key = `${date}|${region}|${code}`;
    if (seen.has(key)) return void errors.push(`Line ${line}: ${code} ${region} ${date} appears twice`);
    seen.add(key);
    rows.push({ date: date!, region: region!, code, name: get("name") ?? "", ...v });
  });
  return errors.length ? { rows: [], errors: errors.slice(0, 50) } : { rows, errors };
}
