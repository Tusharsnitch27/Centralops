import "server-only";
import { requirePackagingStock } from "../auth/grants";
import { q } from "../db";
import { dailyUsage, daysOfCover, periods, suggestedOrder, type Region, type Snap } from "./math";

export interface ItemRow { id: number; region: Region; item: string; codes: string[]; safety_days: number; lead_days: number; cycle_days: number; note: string | null }
export interface RateRow { item: string; vendor: string | null; unit_price: number | null; moq: number | null; lead_days: number | null; note: string | null }
export interface OrderLine { region: Region; item: string; codes: string[]; qty: number; unitPrice: number | null; amount: number | null }
export interface ItemStock extends ItemRow {
  lastDate: string | null; closing: number; inTransit: number; usage: number | null; cover: number | null; target: number; leadUsed: number;
  low: boolean; suggested: number; rate: RateRow | null; amount: number | null;
}
export interface Draft { vendor: string; lines: OrderLine[]; total: number; unpriced: number }
export interface Approved { id: number; vendor: string; lines: OrderLine[]; total: number | null; approved_on: string; approver: string | null }

type SnapRow = { snap_date: string; region: Region; code: string; name: string | null; closing: number; in_transit: number; receipts: number; transfer_out: number };

/** Everything the packaging stock page shows. Checks the entitlement itself, so no caller can skip it. */
export async function loadStock() {
  await requirePackagingStock();
  const [items, rates, snaps, orders] = await Promise.all([
    q<ItemRow>(`select id, region, item, codes, safety_days, lead_days, cycle_days, note from pstock_items order by region, item`),
    q<RateRow>(`select item, vendor, unit_price, moq, lead_days, note from pstock_rates order by item`),
    q<SnapRow>(`select snap_date::text, region, code, name, closing, in_transit, receipts, transfer_out from pstock_snapshots order by snap_date`),
    q<Approved>(`select o.id, o.vendor, o.lines, o.total, o.approved_on::text, u.name as approver from pstock_orders o left join users u on u.id = o.approved_by order by o.created_at desc limit 30`),
  ]);
  const rateOf = new Map(rates.map((r) => [r.item, r]));
  const issues: { region: Region; label: string; text: string }[] = [];

  // code → item per region; a code claimed by two items is itself a data issue (first one wins)
  const byCode = new Map<string, ItemRow>();
  for (const it of items) for (const c of it.codes) {
    const k = `${it.region}|${c}`, prev = byCode.get(k);
    if (prev) issues.push({ region: it.region, label: c, text: `code is mapped to both ${prev.item} and ${it.item}` }); else byCode.set(k, it);
  }

  // sum every code of an item per count date; unmapped codes are kept per code, never dropped
  const series = new Map<string, Map<string, Snap>>();
  const unmapped = new Map<string, { region: Region; code: string; name: string | null; lastDate: string; closing: number; inTransit: number }>();
  for (const s of snaps) {
    const it = byCode.get(`${s.region}|${s.code}`);
    if (!it) { unmapped.set(`${s.region}|${s.code}`, { region: s.region, code: s.code, name: s.name, lastDate: s.snap_date, closing: s.closing, inTransit: s.in_transit }); continue; }
    const m = series.get(String(it.id)) ?? new Map<string, Snap>();
    const cur = m.get(s.snap_date) ?? { date: s.snap_date, closing: 0, inTransit: 0, receipts: 0, transferOut: 0 };
    m.set(s.snap_date, { date: s.snap_date, closing: cur.closing + s.closing, inTransit: cur.inTransit + s.in_transit, receipts: cur.receipts + s.receipts, transferOut: cur.transferOut + s.transfer_out });
    series.set(String(it.id), m);
  }

  const stock: ItemStock[] = items.map((it) => {
    const ss = [...(series.get(String(it.id))?.values() ?? [])].sort((a, b) => a.date.localeCompare(b.date));
    const ps = periods(ss);
    for (const p of ps) if (p.issue) issues.push({ region: it.region, label: it.item, text: `${p.from} → ${p.to}: ${p.issue}` });
    const last = ss.at(-1), usage = dailyUsage(ps), rate = rateOf.get(it.item) ?? null;
    const closing = last?.closing ?? 0, inTransit = last?.inTransit ?? 0, leadUsed = rate?.lead_days ?? it.lead_days;
    const cover = daysOfCover(closing, inTransit, usage), target = leadUsed + it.safety_days;
    const suggested = suggestedOrder({ usage, leadDays: leadUsed, safetyDays: it.safety_days, cycleDays: it.cycle_days, closing, inTransit, moq: rate?.moq ?? null });
    if (ss.length >= 2 && usage == null) issues.push({ region: it.region, label: it.item, text: "no valid period between counts — usage unknown" });
    return { ...it, lastDate: last?.date ?? null, closing, inTransit, usage, cover, target, leadUsed, low: cover != null && cover < target, suggested, rate,
      amount: rate?.unit_price != null ? Math.round(suggested * rate.unit_price * 100) / 100 : null };
  });

  // one draft per vendor from today's suggestions; items without a vendor/price are grouped under "No rate"
  const drafts = new Map<string, Draft>();
  for (const s of stock.filter((x) => x.suggested > 0)) {
    const vendor = s.rate?.vendor && s.rate.unit_price != null ? s.rate.vendor : "No rate";
    const d = drafts.get(vendor) ?? { vendor, lines: [], total: 0, unpriced: 0 };
    d.lines.push({ region: s.region, item: s.item, codes: s.codes, qty: s.suggested, unitPrice: s.rate?.unit_price ?? null, amount: s.amount });
    if (s.amount == null) d.unpriced++; else d.total += s.amount;
    drafts.set(vendor, d);
  }
  const lastCount = Object.fromEntries((["NORTH", "SOUTH"] as Region[]).map((r) => [r, snaps.filter((s) => s.region === r).at(-1)?.snap_date ?? null])) as Record<Region, string | null>;
  return { stock, rates, unmapped: [...unmapped.values()], issues, drafts: [...drafts.values()].sort((a, b) => b.total - a.total), orders, lastCount };
}

/** CSV for one vendor's draft (current suggestion) or an approved order. */
export function orderCsv(vendor: string, lines: OrderLine[], approved?: { by: string | null; on: string }) {
  const esc = (v: unknown) => (/[",\n]/.test(String(v ?? "")) ? `"${String(v).replace(/"/g, '""')}"` : String(v ?? ""));
  const head = approved ? [`# ${vendor} — approved by ${approved.by ?? "unknown"} ${approved.on}`] : [`# ${vendor} — DRAFT, not approved`];
  return [...head, "region,item,codes,qty,unit_price,amount", ...lines.map((l) => [l.region, l.item, l.codes.join(" / "), l.qty, l.unitPrice ?? "no rate", l.amount ?? ""].map(esc).join(","))].join("\n") + "\n";
}
