// Pure maths for the AOP Functions view (no server imports).

/** Units one head clears per day across all stages: 1 ÷ Σ (pass ÷ IPP); box IPP counts 30 units. Stages with no IPP are skipped. */
export function unitsPerHead(stages: { ipp: number | null; unit: string; pass?: number }[]): number | null {
  const used = stages.filter((s) => s.ipp);
  if (!used.length) return null;
  return 1 / used.reduce((a, s) => a + (s.pass ?? 1) / (s.ipp! * (s.unit === "box" ? 30 : 1)), 0);
}

/** Heads needed for the peak day: floor = ⌈peak ÷ uph⌉, roll = same with a 10 % allowance. */
export function idealHeads(peak: number | null, uph: number | null): { floor: number; roll: number } | null {
  if (peak == null || !uph) return null;
  return { floor: Math.ceil(peak / uph), roll: Math.ceil((peak / uph) * 1.1) };
}

/**
 * The projected day the ideal is sized for (Malhar, 24 Nov 2026): the average day plus PEAK_SHARE of the gap to the busiest day, so the peak counts
 * without one spike setting the whole month. 1 = the literal peak (as built 23 Nov), 0 = the average day.
 */
export const PEAK_SHARE = 0.5;
export const planDay = (s: { peak: number; avg: number } | null) => (s == null ? null : s.avg + PEAK_SHARE * (s.peak - s.avg));

export function monthStats(values: (number | null)[]): { peak: number; avg: number; days: number } | null {
  const v = values.filter((x): x is number => x != null);
  return v.length ? { peak: Math.max(...v), avg: v.reduce((a, x) => a + x, 0) / v.length, days: v.length } : null;
}

import type { GapPart } from "./types";

/**
 * Splits actual − ideal head-days (× ₹ per head-day = salary ÷ 23) into causes that add up exactly (Malhar M, 7 Dec 2026). Every figure is
 * head-days present, the one basis actual ₹ uses: S = ideal (processed units ÷ units per head + the minimum crew), A = actual present,
 * Pavg = the projected average day's need, P = the plan's (Pavg + its cover for the busiest days). From S up to A:
 *  held_up and adhoc first (measured: heads idle on held-up units, man-days on work outside BAU); then of what is left, idle on the projection
 *  (volume) = heads the projection asked for that the volume never needed, min(left, Pavg − S); then the plan's peak cover (plan_peak),
 *  min(rest, P − max(Pavg, S)); below_ipp = the remainder — heads beyond the plan and the work, or (a minus) more units per head than the norm.
 *  Idle is only counted up to the heads actually present: a site that staffed below the plan carries no idle cost for it.
 */
export function manpowerGap(i: { salary: number; actualHeadDays: number; idealHeadDays: number; planAvgHeadDays: number; planHeadDays: number;
  heldUpHeadDays: number | null; adhocHeadDays?: number | null }): GapPart[] {
  const r = i.salary / 23, S = i.idealHeadDays, held = i.heldUpHeadDays, adhoc = i.adhocHeadDays ?? null;
  const rest = i.actualHeadDays - S - (held ?? 0) - (adhoc ?? 0), idle = Math.max(0, rest);
  const volume = Math.min(idle, Math.max(0, i.planAvgHeadDays - S));
  const peak = Math.min(idle - volume, Math.max(0, i.planHeadDays - Math.max(i.planAvgHeadDays, S)));
  const R = (d: number | null) => (d == null ? null : d * r);
  return [
    { cause: "volume", rupees: R(volume), note: "heads rostered for projected volume that did not come: the projected average day above what was processed, up to the heads present. A cost of the projection, not of the floor" },
    { cause: "plan_peak", rupees: R(peak), note: "heads the plan carries for its busiest days (half the gap from the average to the peak day) on days the work did not need them, up to the heads present" },
    { cause: "held_up", rupees: R(held), note: held == null ? "held-up units not available" : "heads idle on held-up units" },
    { cause: "adhoc", rupees: R(adhoc), note: adhoc == null ? "no ad-hoc work recorded" : "man-days on tasks outside BAU (re-tagging, re-stickering, physical counts …), from the justification workbook" },
    { cause: "below_ipp", rupees: R(rest - volume - peak), note: "heads present beyond the plan and the work: fewer units per head than the norm. A minus means more units per head than the norm" },
    { cause: "absenteeism", rupees: null, note: "not a cost here: ₹ is per head-day present, so an absent head costs nothing; the 10 % allowance only sizes heads on roll" },
  ];
}

/** Cost per unit; null on near-zero days (< 10 % of the median) so ratios don't explode. */
export function perUnit(rupees: number | null, units: number | null, medianUnits: number): number | null {
  if (rupees == null || !units || units < 0.1 * medianUnits) return null;
  return rupees / units;
}

/** North / South stores: home or cross-zone by the shipping site; East / West stores have no home site (cheaper lane wins); else unmapped. */
export function zoneClass(site: "South" | "North", zone: string | null): "home" | "cross" | "eastwest" | "unmapped" {
  const z = zone?.trim().toUpperCase();
  if (z === "EAST" || z === "WEST") return "eastwest";
  if (z !== "NORTH" && z !== "SOUTH") return "unmapped";
  return z === site.toUpperCase() ? "home" : "cross";
}

/** East / West zone in a month: the cheaper site's lane (₹ per unit) is the ideal; extra = units shipped from the dearer site × the rate gap.
 *  Null when either site has no rate for the zone that month (nothing to compare against). */
export function dearerWh(rate: { North: number | null; South: number | null }, qty: { North: number; South: number }) {
  if (rate.North == null || rate.South == null) return null;
  const dear = rate.North > rate.South ? "North" : "South", cheap = dear === "North" ? "South" : "North";
  return { cheaper: cheap as "North" | "South", units: qty[dear], rupees: qty[dear] * (rate[dear]! - rate[cheap]!) };
}

/** Courier cost the long tail adds over apparel: per courier, Σ long-tail groups' shipments × (their ₹ per shipment − that courier's apparel-only ₹ per
 *  shipment), so courier mix doesn't count. A courier with no apparel-only shipments can't be compared: its long-tail shipments are returned unpriced. */
export function longTailPremium(rows: { courier: string; grp: string; ships: number; cost: number }[], longTail: string[], base = "Apparel only") {
  let rupees = 0, ships = 0, unpriced = 0;
  for (const c of new Set(rows.map((r) => r.courier))) {
    const mine = rows.filter((r) => r.courier === c), b = mine.find((r) => r.grp === base);
    for (const r of mine.filter((x) => longTail.includes(x.grp))) {
      if (!b?.ships) { unpriced += r.ships; continue; }
      rupees += r.cost - (r.ships * b.cost) / b.ships; ships += r.ships;
    }
  }
  return { rupees, ships, unpriced };
}

/**
 * Split a function's heads and ₹ by each group's share of items. ponytail: item share ignores that NSO loads are bigger per package (picks per
 * item differ); upgrade path: weight by package-level IPPs.
 */
export function splitByShare(items: Record<string, number>, heads: number | null, rupees: number | null) {
  const total = Object.values(items).reduce((a, x) => a + x, 0);
  return Object.entries(items).map(([group, n]) => {
    const share = total ? n / total : null;
    return { group, items: n, share, heads: share == null || heads == null ? null : heads * share, rupees: share == null || rupees == null ? null : rupees * share,
      perItem: n && share != null && rupees != null ? (rupees * share) / n : null };
  });
}

/** A function's excess over a month: Σ (actual − ideal) ₹ and heads a day, over days where both are known. Null when no day has both. */
export function excessOver(days: { heads: number | null; idealHeads: number | null; cost: number | null; idealCost: number | null }[]) {
  const ok = days.filter((d) => d.heads != null && d.idealHeads != null && d.cost != null && d.idealCost != null);
  if (!ok.length) return null;
  return { rupees: ok.reduce((a, d) => a + d.cost! - d.idealCost!, 0), heads: ok.reduce((a, d) => a + d.heads! - d.idealHeads!, 0) / ok.length };
}

/** B2C order splitting: shipments beyond one per order × the month's ₹ per shipment. */
export const splitSavings = (orders: number, packages: number, cps: number) => ({ extra: Math.max(0, packages - orders), rupees: Math.max(0, packages - orders) * cps });
