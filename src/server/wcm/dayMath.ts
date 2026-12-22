// D-1 cost of doing business — pure maths (no server imports; used by dayCost.ts and scripts/check-wcm.mjs).

/** estimate = priced from an earlier bill or booked month, named in the note. none = the source confirms there was nothing. */
export type Basis = "measured" | "run-rate" | "booked" | "estimate" | "none" | "missing";
export interface CostLine { key: string; label: string; amount: number | null; basis: Basis; note: string; side: "B2C" | "B2B" | "shared"; units?: number;
  /** shipments with no comparable rate, left out of amount */ unpriced?: number;
  /** missing without blanking the baseline (OT) */ optional?: boolean }

/**
 * Split a day's cost into B2C and B2B: direct lines go to their side; shared lines are split by dispatched items
 * (B2C items ÷ all items). Missing lines are listed, never priced as 0. Returns totals that always tie:
 * total = b2c + b2b (shared included in both by share), and the shared amount separately for display.
 * Unit of measure, the same in the day and month views: B2C = cost per shipment (order / package — S&OP orders and
 * Unicommerce packages agree within ~2%); B2B = cost per unit (an LR, a box and a unit differ, and only units exist both daily
 * and monthly).
 */
export function splitDay(lines: CostLine[], items: { b2c: number; b2b: number }, shipments: { b2c: number }) {
  const known = lines.filter((l) => l.amount != null);
  const sum = (side: CostLine["side"]) => known.filter((l) => l.side === side).reduce((a, l) => a + l.amount!, 0);
  const shared = sum("shared"), allItems = items.b2c + items.b2b;
  const share = allItems ? items.b2c / allItems : null; // no dispatch that day ⇒ shared can't be split
  const b2c = share == null ? null : sum("B2C") + shared * share;
  const b2b = share == null ? null : sum("B2B") + shared * (1 - share);
  const total = known.reduce((a, l) => a + l.amount!, 0);
  return {
    total, shared, shareB2c: share, b2c, b2b,
    cpsB2c: b2c != null && shipments.b2c ? b2c / shipments.b2c : null,
    cpuB2b: b2b != null && items.b2b ? b2b / items.b2b : null,
    missing: lines.filter((l) => l.amount == null && !l.optional).map((l) => l.label),
    partial: lines.some((l) => (l.amount == null && !l.optional) || !!l.unpriced),
  };
}

/** ₹ per present day-equivalent from the salary master. */
export const perDe = (monthly: number, daysBasis: number) => monthly / daysBasis;

export interface MonthRate { key: string; month: string; rate: number | null }
/** The latest billed rate up to the day's month. Two different rates for one key and month are ambiguous: no rate. */
export function rateOn(rates: MonthRate[], key: string, month: string): { rate: number; month: string } | null {
  const own = rates.filter((r) => r.key === key && r.month <= month && r.rate != null), last = own.map((r) => r.month).sort().at(-1);
  const at = [...new Set(own.filter((r) => r.month === last).map((r) => r.rate!))];
  return last && at.length === 1 ? { rate: at[0]!, month: last } : null;
}

/** Shipments × their own rate. Shipments with no rate are counted and named, never priced at 0 or at another carrier's rate. */
export function priceUnits(units: { key: string; n: number }[], rates: MonthRate[], month: string) {
  let amount = 0, priced = 0, unpriced = 0;
  const gaps: string[] = [], vintage = new Set<string>();
  for (const u of units.filter((x) => x.n > 0)) {
    const r = rateOn(rates, u.key, month);
    if (r) { amount += u.n * r.rate; priced += u.n; vintage.add(r.month); } else { unpriced += u.n; gaps.push(`${u.key} ${Math.round(u.n)}`); }
  }
  return { amount: priced ? amount : null, priced, unpriced, gaps, vintage: [...vintage].sort() };
}

const ONE_OFF = /ad-?hoc|misc|gtm/i, FIXED = /rent/i;
/**
 * A month of recurring warehousing for one site. A head booked for the month counts as booked. Otherwise rent-type heads take the
 * latest booked month and the rest the middle of their last three booked months. Ad-hoc heads, and heads booked in fewer than
 * two of those three, are one-offs: named, left out.
 */
export function recurringMonth(lines: { head: string; period: string; amount: number | null }[], month: string) {
  const known = lines.filter((l) => l.amount != null && l.period <= month), months = [...new Set(known.map((l) => l.period).filter((p) => p < month))].sort().slice(-3);
  let amount = 0, any = false, booked = true;
  const vintage = new Set<string>(), oneOffs: string[] = [];
  for (const head of [...new Set(known.map((l) => l.head))].sort()) {
    const now = known.filter((l) => l.head === head && l.period === month);
    if (now.length) { amount += now.reduce((a, l) => a + l.amount!, 0); any = true; continue; }
    booked = false;
    const past = months.map((p) => { const x = known.filter((l) => l.head === head && l.period === p); return { p, v: x.length ? x.reduce((a, l) => a + l.amount!, 0) : null }; }).filter((x) => x.v);
    if (!past.length) continue;
    if (ONE_OFF.test(head) || (!FIXED.test(head) && past.length < Math.min(2, months.length))) { oneOffs.push(head); continue; }
    const s = past.map((x) => x.v!).sort((a, b) => a - b), mid = s.length >> 1;
    amount += FIXED.test(head) ? past.at(-1)!.v! : s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
    any = true; vintage.add(past.at(-1)!.p);
  }
  return { amount: any ? amount : null, booked: any && booked, vintage: [...vintage].sort(), oneOffs };
}

/** Overtime of one site-day. ₹0 only when the attendance feed covered the day and reported no OT. */
export function otState(x: { covered: boolean; approved: number; pending: number; hourly: number | null }): { state: "none" | "awaiting" | "pending" | "unpriced" | "priced"; amount: number | null; note: string } {
  if (x.approved > 0) return x.hourly == null ? { state: "unpriced", amount: null, note: `${x.approved} approved hours, no hourly rate set` }
    : { state: "priced", amount: x.approved * x.hourly, note: `${x.approved} approved hours × ₹${x.hourly}${x.pending ? `, ${x.pending} hours awaiting approval` : ""}` };
  if (x.pending > 0) return { state: "pending", amount: null, note: `${x.pending} hours awaiting approval` };
  return x.covered ? { state: "none", amount: 0, note: "No OT reported" } : { state: "awaiting", amount: null, note: "Awaiting OT data" };
}

const RETURN_COURIER: [RegExp, string][] = [[/blue ?dart/i, "Bluedart"], [/mudita/i, "Mudita"], [/movemate/i, "Movemate"], [/self/i, "Self Delivery"]];
/**
 * Store-return requests → shipments picked up per day × site × courier. One AWB is one shipment, on its first pickup day, however
 * many requests carry it. A request with no AWB or no pickup is counted apart on the day it was raised.
 */
export function returnPickups(rows: { awb: string | null; courier: string | null; day: string | null; site: string; asked: string }[]) {
  const seen = new Set<string>(), out = new Map<string, { day: string; site: string; key: string; n: number }>();
  for (const r of [...rows].sort((a, b) => (a.day ?? "9").localeCompare(b.day ?? "9"))) {
    const awb = r.awb?.replace(/\s/g, "").toUpperCase() || null, moved = !!awb && !!r.day;
    if (awb && seen.has(awb)) continue;
    if (awb) seen.add(awb);
    const key = moved ? RETURN_COURIER.find(([re]) => re.test(r.courier ?? ""))?.[1] ?? (r.courier || "Unknown courier") : "No pickup", day = moved ? r.day! : r.asked;
    const k = `${day}|${r.site}|${key}`, cur = out.get(k);
    if (cur) cur.n++; else out.set(k, { day, site: r.site, key, n: 1 });
  }
  return [...out.values()];
}

/** One row per cost line over a run of days: how many days are priced, the latest pricing note, and shipments left unpriced. */
export function lineCoverage(days: { day: string; lines: CostLine[] }[]) {
  const label = new Map<string, string>();
  for (const d of days) for (const l of d.lines) label.set(groupOf(l), groupLabel(l));
  return [...label].map(([key, name]) => {
    const has = days.map((d) => ({ day: d.day, ls: d.lines.filter((l) => groupOf(l) === key) })), priced = has.filter((x) => x.ls.length && x.ls.every((l) => l.amount != null));
    const last = priced.at(-1) ?? has.filter((x) => x.ls.length).at(-1)!;
    return { key, label: name, priced: priced.length, of: days.length, optional: last.ls.some((l) => l.optional), estimated: priced.filter((x) => x.ls.some((l) => l.basis === "estimate")).length,
      unpriced: has.reduce((t, x) => t + x.ls.reduce((a, l) => a + (l.unpriced ?? 0), 0), 0), note: last.ls[0]!.note, noteDay: last.day, gap: has.filter((x) => !priced.includes(x)).map((x) => x.day) };
  });
}
// manpower and packaging come as one line per side
const groupOf = (l: CostLine) => /^(mp|pkg)\b/.exec(l.key)?.[1] ?? l.key;
const groupLabel = (l: CostLine) => (/^mp\b/.test(l.key) ? "Manpower" : /^pkg\b/.test(l.key) ? "Packaging" : l.label);
