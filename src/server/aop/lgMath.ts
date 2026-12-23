/**
 * Why a freight bill moved between two months. Every part is ₹ and they add up to the change exactly, so nothing is counted twice.
 * Units are what the cost is compared on: AWBs, items or boxes. A cell = one carrier, or one site and purpose.
 */
export type Cell = { k: string; units: number | null; cost: number };
export type Rate = { k: string; rupees: number; units: number; from: number | null; to: number };
export type Bridge = { total: number; volume: number; mix: number; returns: number; rates: Rate[]; fresh: Rate[]; other: number };
const sum = <T,>(xs: T[], f: (x: T) => number) => xs.reduce((a, x) => a + f(x), 0);
export const per = (a: number | null | undefined, b: number | null | undefined) => (a == null || !b ? null : a / b);

/**
 * volume = change in units at last month's average rate; mix = this month's units moving between cells at last month's rates; rates = each cell's own rate change
 * on this month's units; fresh = cells with no rate last month, against last month's average; other = cost with no units on either side.
 */
export function priceBridge(prev: Cell[], cur: Cell[]): Bridge {
  const a = prev.filter((c) => c.units), b = cur.filter((c) => c.units), u0 = sum(a, (c) => c.units!), u1 = sum(b, (c) => c.units!), c0 = sum(a, (c) => c.cost);
  const total = sum(cur, (c) => c.cost) - sum(prev, (c) => c.cost), out: Bridge = { total, volume: 0, mix: 0, returns: 0, rates: [], fresh: [], other: total };
  if (!u0) return out; // nothing to compare with: the whole change stays unexplained
  const p0 = c0 / u0;
  out.volume = (u1 - u0) * p0;
  for (const c of b) {
    const was = a.find((x) => x.k === c.k), to = c.cost / c.units!, from = was ? was.cost / was.units! : null;
    if (from != null) out.mix += c.units! * (from - p0);
    (from == null ? out.fresh : out.rates).push({ k: c.k, units: c.units!, from, to, rupees: c.units! * (to - (from ?? p0)) });
  }
  out.other = total - out.volume - out.mix - sum([...out.rates, ...out.fresh], (r) => r.rupees);
  return out;
}

export type CourierRow = { courier: string; type: string; awbs: number; cost: number; qty: number | null };
/** B2C: volume is forward AWBs at last month's all-in cost; returns = RTO and return pickups moving more or less than forward AWBs did. */
export function b2cBridge(prev: CourierRow[], cur: CourierRow[]): Bridge {
  const of = (rs: CourierRow[], t: string) => rs.filter((r) => r.type === t), cells = (rs: CourierRow[]) => rs.map((r) => ({ k: r.courier, units: r.awbs, cost: r.cost }));
  const f0 = sum(of(prev, "FWD"), (r) => r.awbs), f1 = sum(of(cur, "FWD"), (r) => r.awbs);
  const out: Bridge = { total: sum(cur, (r) => r.cost) - sum(prev, (r) => r.cost), volume: 0, mix: 0, returns: 0, rates: [], fresh: [], other: 0 };
  const add = (to: Rate[], r: Rate) => { const x = to.find((y) => y.k === r.k); if (x) x.rupees += r.rupees; else to.push({ ...r }); };
  for (const t of ["FWD", "RTO", "DTO"]) {
    const b = priceBridge(cells(of(prev, t)), cells(of(cur, t))), base = sum(of(prev, t).filter((r) => r.awbs), (r) => r.cost), scaled = f0 && base ? base * (f1 / f0 - 1) : 0;
    out.volume += scaled; out.returns += b.volume - scaled; out.mix += b.mix;
    b.rates.forEach((r) => add(out.rates, r)); b.fresh.forEach((r) => add(out.fresh, r));
  }
  out.other = out.total - out.volume - out.returns - out.mix - sum([...out.rates, ...out.fresh], (r) => r.rupees);
  return out;
}

/** A carrier with far more returns than forward AWBs has no usable all-in cost per forward AWB (Prozo, May 2026: 46 forward, 19,802 returns). */
export const thinForward = (forward: number, returns: number) => forward > 0 && returns > 10 * forward;

type Lr = { lrs: number; qty: number; freight: number; oneLrs: number; oneFreight: number; ratedLrs: number; ratedQty: number; ratedFreight: number; ownLrs: number };
/** B2B LRs added up. rate = ₹ per item on the LRs that have both a price and a quantity; one = share of one-box LRs. */
export const lrSum = (rs: Lr[]) => ({ lrs: sum(rs, (r) => r.lrs), freight: sum(rs, (r) => r.freight), items: sum(rs, (r) => r.qty), rated: sum(rs, (r) => r.ratedLrs), own: sum(rs, (r) => r.ownLrs), rate: per(sum(rs, (r) => r.ratedFreight), sum(rs, (r) => r.ratedQty)),
  one: per(sum(rs, (r) => r.oneLrs), sum(rs, (r) => r.lrs)), oneF: per(sum(rs, (r) => r.oneFreight), sum(rs, (r) => r.freight)) });
/** A rate is shown only when nearly every carrier LR has a price and a quantity. */
export const lrUsable = (a: ReturnType<typeof lrSum>) => a.rated > 0 && a.rated >= 0.95 * (a.lrs - a.own);

/** Months whose own vehicle items aren't in the rate: no trips loaded, or no running cost entered. Only South runs one. */
export const ownMissing = (rs: { month: string; site: string; mode: string; ownLrs: number }[], months: string[]) =>
  months.filter((m) => { const x = rs.filter((r) => r.month === m && r.site === "South" && r.mode === "Own vehicle"); return !x.length || x.some((r) => r.ownLrs > 0); });

/** Bills come by month: the billed months inside the dates picked, else the last bill before they end (inRange false), and the same number of months just before, when all are billed. */
export function billedIn(window: string[], billed: string[], shift: (m: string, n: number) => string) {
  const all = [...billed].sort(), hit = all.filter((m) => window.includes(m)), end = window.at(-1) ?? "", last = all.filter((m) => m <= end).at(-1) ?? all.at(-1);
  const months = hit.length ? hit : last ? [last] : [], back = months.map((m) => shift(m, -months.length));
  return { months, before: back.length && back.every((m) => all.includes(m)) ? back : [], inRange: hit.length > 0, unbilled: window.filter((m) => !all.includes(m)) };
}
