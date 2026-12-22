// Pure aggregation for the AOP Functions view: day rows → chart points (no server imports; scripts/check-functions.mjs runs it).
import { idealHeads, manpowerGap, monthStats, perUnit, planDay } from "./math.ts";
import { UC_ALL_DAYS_EVENTS, UC_ALL_DAYS_STREAM } from "../wcm/math.ts";
import type { Cause, DayRow, GapPart, Point } from "./types";

/** Per-month value, site-specific first: keys "South|2026-11" or "2026-11". */
export type ByMonth = Record<string, number | null | undefined>;
/** Processing's month heads and ₹; share = the part of the month that ₹ covers (attendance days ÷ days in month; 1 for sheet months). */
export type Actuals = Record<string, { heads: number | null; cost: number | null; share?: number } | undefined>;

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const weekdayOf = (day: string) => DAYS[new Date(`${day}T00:00:00Z`).getUTCDay()]!;
export const daysIn = (m: string) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).getUTCDate();

/** Rulebook handover slot → the day the warehouse does the work: "<W> 6 PM" → W, "<W> 5 AM" → the day before W. */
export function processingWeekday(tat: string | null): string | null {
  const m = /^(\w+day) (5 AM|6 PM)$/i.exec(tat?.trim() ?? "");
  const i = m ? DAYS.findIndex((d) => d.toLowerCase() === m[1]!.toLowerCase()) : -1;
  if (i < 0) return null;
  return /AM/i.test(m![2]!) ? DAYS[(i + 6) % 7]! : DAYS[i]!;
}

/**
 * Store-order placement against the rulebook cutoff ("Wednesday 9 AM"), Central Ops' rule (Malhar, 25 Nov 2026), measured to the next cutoff on or
 * after the order day (retail_journey_spine's ORDER_CUTOFF_TS): within 48 hours before it = WITHIN_SLA (the rulebook window); 48–72 hours = EARLY_CREATION
 * (out of the window, moved forward in the scenario); after it, or more than 72 hours before (placed after the previous cutoff) = BREACHED. No rule → null.
 * PLACEMENT_SQL is the same rule in Snowflake; keep the two in step.
 */
export const PLACEMENT_SQL = `CASE WHEN ORDER_CUTOFF_TS IS NULL OR ORDER_TIMESTAMP IS NULL THEN NULL
  WHEN DATEDIFF('minute', ORDER_TIMESTAMP, ORDER_CUTOFF_TS) < 0 OR DATEDIFF('minute', ORDER_TIMESTAMP, ORDER_CUTOFF_TS) > 4320 THEN 'BREACHED'
  WHEN DATEDIFF('minute', ORDER_TIMESTAMP, ORDER_CUTOFF_TS) <= 2880 THEN 'WITHIN_SLA' ELSE 'EARLY_CREATION' END`;
export function placementSla(orderTs: string, rule: { cutoff: string | null } | null): "WITHIN_SLA" | "EARLY_CREATION" | "BREACHED" | null {
  const m = /^(\w+day) (\d{1,2})(?::(\d{2}))? ?(AM|PM)$/i.exec(rule?.cutoff?.trim() ?? "");
  const t = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})/.exec(orderTs);
  const ci = m ? DAYS.findIndex((d) => d.toLowerCase() === m[1]!.toLowerCase()) : -1;
  if (ci < 0 || !t) return null;
  const ahead = (ci - new Date(`${t[1]}T00:00:00Z`).getUTCDay() + 7) % 7;
  const cut = ((+m![2]! % 12) + (/PM/i.test(m![4]!) ? 12 : 0)) * 60 + +(m![3] ?? 0);
  const before = ahead * 1440 + cut - (+t[2]! * 60 + +t[3]!); // minutes from the order to its cutoff
  return before < 0 || before > 4320 ? "BREACHED" : before <= 2880 ? "WITHIN_SLA" : "EARLY_CREATION";
}

/** The nearest `weekday` on or after `orderDate` (forward) or on or before it (back), within 6 days; an unknown weekday leaves the date as it is. */
export function retimeToWeekday(orderDate: string, weekday: string, dir: "forward" | "back"): string {
  const i = DAYS.findIndex((d) => d.toLowerCase() === weekday.trim().toLowerCase());
  if (i < 0) return orderDate;
  const d = new Date(`${orderDate}T00:00:00Z`), cur = d.getUTCDay();
  d.setUTCDate(d.getUTCDate() + (dir === "forward" ? (i - cur + 7) % 7 : -((cur - i + 7) % 7)));
  return d.toISOString().slice(0, 10);
}

type Placement = "WITHIN_SLA" | "EARLY_CREATION" | "BREACHED" | null;
export interface StoreOrders { day: string; site: "South" | "North"; tat: string | null; sla: Placement | string; qty: number }

/** "Rulebook followed": early orders move forward to their slot's next processing weekday, breached ones back to the last one (≤ 6 days); WITHIN_SLA,
 *  no-rule (null) and no-slot orders keep their day. Received per day × site within [from, to] (other fields null). */
export function retimeOrders(orders: StoreOrders[], from: string, to: string): DayRow[] {
  const by = new Map<string, number>();
  for (const o of orders) {
    const wd = o.sla === "EARLY_CREATION" || o.sla === "BREACHED" ? processingWeekday(o.tat) : null;
    const day = wd ? retimeToWeekday(o.day, wd, o.sla === "EARLY_CREATION" ? "forward" : "back") : o.day;
    if (day >= from && day <= to) by.set(`${o.site}|${day}`, (by.get(`${o.site}|${day}`) ?? 0) + o.qty);
  }
  return [...by].map(([k, qty]) => { const [s, d] = k.split("|") as ["South" | "North", string];
    return { day: d, site: s, projected: null, received: qty, processed: null, issues: null, presentHeads: null, overlay: null }; });
}

/** Store orders placed in the rulebook window (≤ 48 hours before the cutoff), % of the units judged (WITHIN ÷ flagged units); no-rule (null) units are not judged. */
export function placementShare(rows: { sla: string | null; qty: number }[]) {
  const judged = rows.filter((r) => r.sla != null).reduce((a, r) => a + r.qty, 0), within = rows.filter((r) => r.sla === "WITHIN_SLA").reduce((a, r) => a + r.qty, 0);
  return judged ? { overlay: (100 * within) / judged, overlayBase: judged } : { overlay: null, overlayBase: null };
}

/** The scenario's saving in two parts over the same periods: staffing = Σ(as placed − rulebook) heads' ₹ over periods with both; freight =
 *  Σ cross-zone ₹ of those periods (null when any is missing). Total and per unit only when both parts exist. */
export function scenarioDelta(pairs: { asIsCost: number; cost: number }[], freight: (number | null)[], units: number | null) {
  const deltaManpower = pairs.length ? pairs.reduce((a, p) => a + p.asIsCost - p.cost, 0) : null;
  const deltaFreight = freight.length && freight.every((x) => x != null) ? freight.reduce<number>((a, x) => a + x!, 0) : null;
  const deltaRupees = deltaManpower == null || deltaFreight == null ? null : deltaManpower + deltaFreight;
  const per = (x: number | null) => (x == null || !units ? null : x / units);
  return { deltaManpower, deltaFreight, deltaRupees, manpowerPerUnit: per(deltaManpower), deltaPerUnit: per(deltaRupees) };
}

/** A month's ₹ shared to part of the month by units: ₹ × window units ÷ month units; null when either is unknown or the month has none. */
export const unitShare = (rupees: number | null, monthUnits: number | null, windowUnits: number | null) =>
  rupees == null || !monthUnits || windowUnits == null ? null : (rupees * windowUnits) / monthUnits;

/** Σ a stage's units for these streams on one site-day: null when the feed has no row for that site × day × event (it did not cover the day),
 *  0 when it ran with none of these streams. B2B Marketplace packed / dispatched / shipments come from UC items only: the feed ran only
 *  when UC items wrote that site-day (its 'ordered' row, written daily) — another source's rows don't make it 0. */
export function stageTotal(rows: { day: string; site: string; stream: string; event: string; qty: number; source?: string | null }[], site: string, day: string, event: string, streams: string[]) {
  const mine = rows.filter((r) => r.site === site && r.day === day);
  const ran = streams.includes(UC_ALL_DAYS_STREAM) && UC_ALL_DAYS_EVENTS.includes(event) ? mine.some((r) => r.source === "uc_items") : mine.some((r) => r.event === event);
  return ran ? mine.filter((r) => r.event === event && streams.includes(r.stream)).reduce((a, r) => a + r.qty, 0) : null;
}

const monthKey = (day: string) => day.slice(0, 7);
const at = (r: number | ByMonth, site: string, month: string) => (typeof r === "number" ? r : r[`${site}|${month}`] ?? r[month] ?? null);
const sumN = (xs: (number | null)[]) => (xs.some((x) => x != null) ? xs.reduce<number>((a, x) => a + (x ?? 0), 0) : null);
/** Σ only when every part is known (one site with no norm makes the Both figure missing, not half). */
const sumAll = (xs: (number | null)[]) => (xs.length && xs.every((x) => x != null) ? xs.reduce<number>((a, x) => a + x!, 0) : null);
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2) : 0; };

/**
 * A dated plan put on the days its work is done: each Monday–Sunday week's volume (inside one month, so month totals hold) goes on the days in proportion
 * to `weight`. A week with no weights keeps the plan's own days. A month the plan does not cover is null, a day without work in a covered month 0.
 */
export function weekPlan(plan: { day: string; qty: number }[], days: string[], weight: (day: string) => number | null): Map<string, number | null> {
  const own = new Map(plan.map((p) => [p.day, p.qty])), months = new Set(plan.map((p) => monthKey(p.day))), weeks = new Map<string, string[]>(), out = new Map<string, number | null>();
  for (const d of days) {
    const t = new Date(`${d}T00:00:00Z`); t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7));
    const k = `${monthKey(d)}|${t.toISOString().slice(0, 10)}`; weeks.set(k, [...(weeks.get(k) ?? []), d]);
  }
  for (const ds of weeks.values()) {
    if (!months.has(monthKey(ds[0]!))) { for (const d of ds) out.set(d, null); continue; }
    const w = ds.map(weight), sum = w.reduce<number>((a, x) => a + (x ?? 0), 0), total = ds.reduce((a, d) => a + (own.get(d) ?? 0), 0);
    ds.forEach((d, i) => out.set(d, sum > 0 && w.every((x) => x != null) ? (total * w[i]!) / sum : own.get(d) ?? 0));
  }
  return out;
}

/** Heads on shift per site × month sized to the month's planned day (planDay: average + PEAK_SHARE of the gap to the peak), plus the crew's daily presence.
 *  Only the store-order scenario sizes a team this way; a page's plan is each day's own projection (projectedStaff). */
function idealBySiteMonth(rows: DayRow[], uph: ByMonth, wd?: ByMonth, crew?: Record<string, number | null>) {
  const groups = new Map<string, (number | null)[]>();
  for (const r of rows) { const k = `${r.site}|${monthKey(r.day)}`; groups.set(k, [...(groups.get(k) ?? []), r.projected]); }
  const out = new Map<string, number | null>();
  for (const [k, v] of groups) {
    const [site, month] = k.split("|") as [string, string], floor = idealHeads(planDay(monthStats(v)), at(uph, site, month))?.floor;
    out.set(k, floor == null ? null : floor + ((crew?.[site] ?? 0) * ((wd && at(wd, site, month)) || 23)) / daysIn(month));
  }
  return out;
}

/**
 * The plan on each point: people the projection needs on shift, day by day (projected ÷ units per head + the crew's daily presence), averaged over the
 * point's days, their ₹ at the site-month rate, and the roster those people need (÷ availability, once). A day or site without a projection or a norm
 * leaves the point's plan missing. Same rule as day on day, so the two agree.
 */
export function projectedStaff(points: Point[], rows: DayRow[], mode: "day" | "month", uph: ByMonth, salary: number | ByMonth, wd: ByMonth, crew: Record<string, number | null>, from: string, to: string) {
  const win = rows.filter((r) => r.day >= from && r.day <= to);
  for (const p of points) {
    const rs = win.filter((r) => (mode === "day" ? r.day : monthKey(r.day)) === monthOrDay(p.key, mode)), days = new Set(rs.map((r) => r.day)).size;
    const each = rs.map((r) => {
      const m = monthKey(r.day), u = at(uph, r.site, m), sl = at(salary, r.site, m), share = (at(wd, r.site, m) || 23) / daysIn(m);
      const heads = r.projected == null || !u ? null : r.projected / u + (crew[r.site] ?? 0) * share;
      return { heads, cost: heads == null || sl == null ? null : (heads * sl) / 23, roster: heads == null ? null : heads / share, projected: r.projected };
    });
    const sum = (k: "heads" | "cost" | "roster" | "projected") => sumAll(each.map((x) => x[k])), avg = (x: number | null) => (x == null ? null : x / days);
    p.planHeads = avg(sum("heads")); p.planCost = sum("cost"); p.roster = avg(sum("roster")); p.planCostPerUnit = perUnit(p.planCost, sum("projected"), 0);
  }
}
const monthOrDay = (key: string, mode: "day" | "month") => (mode === "day" ? key : monthKey(key));

/**
 * Rows → points (Malhar M, 7 Dec 2026). Every ₹ is head-days present × the site-month rate (salary ÷ 23), so actual, ideal and plan compare:
 *  actual = present heads; ideal = the heads the processed units needed at the norm (units ÷ units per head + the minimum crew's daily presence),
 *  over the days actual ₹ covers and on the same units, so ideal ₹ / unit never moves with the projection; plan = a team sized to the planned day
 *  (idealBySiteMonth) over every day of the window, ₹ / unit on projected units: the pages replace it with projectedStaff. Every head figure is people
 *  on shift: the day's, or the month's daily average. `wd` = the days a month a person on roll is on shift (availability × days in the month).
 * `rows` must cover whole months (the plan's peak is the month's); only days in [from, to] become points. Month units = `volume` (Processing's
 * units per site × month) over the share of the month the actual ₹ covers (Processing's share, else attendance days ÷ the month's days in the
 * window); a month without it has no ₹ / unit. Day units = processed.
 */
function toPoints(mode: "day" | "month", rows: DayRow[], uph: ByMonth, salary: number | ByMonth, from = "0000", to = "9999", actuals?: Actuals, wd?: ByMonth, keep?: (r: DayRow) => boolean, volume?: ByMonth, crew?: Record<string, number | null>): Point[] {
  const plan = idealBySiteMonth(rows, uph, wd, crew);
  const win = rows.filter((r) => r.day >= from && r.day <= to && (!keep || keep(r))); // peaks still use every row
  const groups = new Map<string, DayRow[]>();
  for (const r of win) { const k = mode === "day" ? r.day : monthKey(r.day); groups.set(k, [...(groups.get(k) ?? []), r]); }
  const pts = [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([key, rs]) => {
    const sites = [...new Set(rs.map((r) => r.site))];
    const month = monthKey(rs[0]!.day), dim = daysIn(month), sal = (site: string) => at(salary, site, month);
    const fixed = (s: string) => (mode === "month" ? actuals?.[`${s}|${month}`] : undefined);
    // across sites a part missing on either site is missing for Both (never half the cost or volume)
    const bySite = (s: string, v: (r: DayRow) => number | null) => sumN(rs.filter((r) => r.site === s).map(v));
    const per = sites.map((s) => {
      const mine = rs.filter((r) => r.site === s), cov = mine.filter((r) => r.presentHeads != null), f = fixed(s), u = at(uph, s, month), sl = sal(s);
      const w = (wd && at(wd, s, month)) || 23, c = crew?.[s] ?? 0, p = plan.get(`${s}|${month}`) ?? null;
      // the days the actual ₹ covers, and the units processed over them
      const covDays = f?.cost != null ? mine.length * (f.share ?? 1) : cov.length;
      const v = mode === "month" && volume ? at(volume, s, month) : undefined;
      const units = v !== undefined ? (v == null ? null : f?.cost != null ? v * (f.share ?? 1) : (v * cov.length) / mine.length) : sumN(cov.map((r) => r.processed));
      const idealHd = units == null || !u ? null : units / u + (c * w * covDays) / dim;
      const idealHeads = idealHd == null ? null : !covDays ? null : idealHd / covDays;
      return {
        units, idealHeads, idealCost: idealHd == null || sl == null ? null : (idealHd * sl) / 23,
        planHeads: p,
        planCost: p == null || sl == null ? null : (p * sl * mine.length) / 23,
        actualCost: f?.cost ?? bySite(s, (r) => (r.presentHeads == null || sl == null ? null : (r.presentHeads * sl) / 23)),
        actualHeads: mode === "day" ? bySite(s, (r) => r.presentHeads) : f?.heads ?? (cov.length ? cov.reduce((a, r) => a + r.presentHeads!, 0) / cov.length : null),
      };
    });
    const tot = (k: keyof (typeof per)[number]) => sumAll(per.map((x) => x[k]));
    const base = rs.filter((r) => r.overlay != null && (r.overlayBase ?? 0) > 0), baseSum = base.reduce((a, r) => a + r.overlayBase!, 0);
    return {
      key, projected: sumAll(sites.map((s) => bySite(s, (r) => r.projected))), received: sumAll(sites.map((s) => bySite(s, (r) => r.received))),
      processed: sumAll(sites.map((s) => bySite(s, (r) => r.processed))), issues: sumAll(sites.map((s) => bySite(s, (r) => r.issues))),
      idealHeads: tot("idealHeads"), actualHeads: tot("actualHeads"), idealCost: tot("idealCost"), actualCost: tot("actualCost"),
      planHeads: tot("planHeads"), planCost: tot("planCost"), planCostPerUnit: null as number | null,
      costPerUnit: null as number | null, idealCostPerUnit: null as number | null, actualUnits: tot("units"),
      overlay: baseSum ? base.reduce((a, r) => a + r.overlay! * r.overlayBase!, 0) / baseSum : null,
    };
  });
  const med = mode === "day" ? median(pts.map((p) => p.processed).filter((x): x is number => x != null)) : 0;
  for (const p of pts) {
    p.costPerUnit = perUnit(p.actualCost, p.actualUnits, med); p.idealCostPerUnit = perUnit(p.idealCost, p.actualUnits, med);
    p.planCostPerUnit = perUnit(p.planCost, p.projected, 0);
  }
  return pts;
}

/** Day view: heads on the floor; ideal = that day's processed units at the norm, plan = the month's planned day. */
export const toDayPoints = (rows: DayRow[], uph: ByMonth, salary: number | ByMonth, from?: string, to?: string, wd?: ByMonth, crew?: Record<string, number | null>) => toPoints("day", rows, uph, salary, from, to, undefined, wd, undefined, undefined, crew);
/** `actuals` ("South|2026-10" → Processing's heads and ₹ for the month) replace the attendance figure, and `volume` (Processing's units) is the ₹/unit base, so months tie to AOP › Processing. */
export const toMonthPoints = (rows: DayRow[], uph: ByMonth, salary: number | ByMonth, from?: string, to?: string, actuals?: Actuals, wd?: ByMonth, volume?: ByMonth, crew?: Record<string, number | null>) => toPoints("month", rows, uph, salary, from, to, actuals, wd, undefined, volume, crew);

/**
 * Manpower gap for the window, per site × month segment, summed by cause. Only periods whose chart point has both actual and ideal ₹
 * count (the summary's pairing), so Σ causes = Σ paired (actual − ideal). `dropped` = the points left out; `left` = site-months with no
 * norm, salary, projection or processed volume. Month view: pass the chart's `volume`.
 */
export function windowGap(mode: "day" | "month", rows: DayRow[], uph: ByMonth, salary: number | ByMonth, sites: string[], from: string, to: string,
  o: { actuals?: Actuals; wd?: ByMonth; heldUp?: boolean; adhoc?: ByMonth; crew?: Record<string, number | null>; volume?: ByMonth } = {}) {
  const acts = mode === "month" ? o.actuals : undefined, vol = mode === "month" ? o.volume : undefined; // the chart's units, so Σ causes = Σ (actual − ideal)
  const pts = toPoints(mode, rows, uph, salary, from, to, acts, o.wd, undefined, vol, o.crew);
  const paired = new Set(pts.filter((p) => p.actualCost != null && p.idealCost != null).map((p) => p.key));
  const inWin = (d: string) => d >= from && d <= to, keyOf = (d: string) => (mode === "day" ? d : monthKey(d));
  const parts: GapPart[][] = [], left: string[] = [], segs: { key: string; parts: GapPart[] }[] = [];
  for (const s of sites) {
    const mine = rows.filter((r) => r.site === s);
    for (const seg of toPoints("month", mine, uph, salary, from, to, acts, o.wd, (r) => paired.has(keyOf(r.day)), vol, o.crew)) {
      const u = at(uph, s, seg.key), sal = at(salary, s, seg.key);
      const win = mine.filter((r) => monthKey(r.day) === seg.key && inWin(r.day) && paired.has(keyOf(r.day)));
      const proj = monthStats(rows.filter((r) => r.site === s && monthKey(r.day) === seg.key).map((r) => r.projected));
      const covDays = win.filter((r) => r.presentHeads != null).length, dim = daysIn(seg.key), w = (o.wd && at(o.wd, s, seg.key)) || 23, crewDaily = ((o.crew?.[s] ?? 0) * w) / dim;
      if (!u || !sal || !proj || !covDays || seg.idealCost == null || seg.actualCost == null) { left.push(`${s}|${seg.key}`); continue; }
      const issueDays = win.filter((r) => r.issues != null);
      const held = o.heldUp && issueDays.length ? issueDays.filter((r) => r.issues! > 0 && r.processed != null).reduce((a, r) => a + Math.max(0, (r.received ?? 0) - (r.processed ?? 0)), 0) : null;
      // ad-hoc man-days are recorded per month: the window's share of the month's days. ponytail: pro rata by days, not by each task's dates.
      const ad = o.adhoc ? at(o.adhoc, s, seg.key) : null;
      // head-days present over the days the actual ₹ covers: actual and ideal exactly as the chart costs them, the plan over the same days
      parts.push(manpowerGap({ salary: sal, actualHeadDays: (seg.actualCost * 23) / sal, idealHeadDays: (seg.idealCost * 23) / sal,
        planAvgHeadDays: (proj.avg / u + crewDaily) * covDays, planHeadDays: (proj.avg / u + crewDaily) * covDays, // the plan is the projection's own days: no peak cover
        heldUpHeadDays: held == null ? null : held / u, adhocHeadDays: ad == null ? null : (ad * win.length) / dim }));
      segs.push({ key: `${s}|${seg.key}`, parts: parts.at(-1)! });
    }
  }
  const causes = [...new Set(parts.flatMap((p) => p.map((x) => x.cause)))] as Cause[];
  const gap = causes.map((c) => {
    const xs = parts.map((p) => p.find((x) => x.cause === c)!);
    return { cause: c, rupees: sumN(xs.map((x) => x.rupees)), note: (xs.find((x) => x.rupees != null) ?? xs[0]!).note };
  });
  return { gap, left, segs, dropped: pts.filter((p) => !paired.has(p.key)).map((p) => p.key) };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthName = (m: string) => `${MONTHS[+m.slice(5, 7) - 1]} ${m.slice(0, 4)}`;
const nextMonth = (m: string) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 1)).toISOString().slice(0, 7);
/** "South|2026-04" keys → one short phrase: "Apr–Sep 2026 (both sites), North Oct 2026" (runs of consecutive months per site set). */
export function spans(keys: string[], sites: string[]) {
  const months = [...new Set(keys.map((k) => monthKey(k.split("|")[1]!)))].sort();
  const who = (m: string) => { const ss = sites.filter((s) => keys.some((k) => k === `${s}|${m}` || k === `${s}|${m}-01`)); return ss.length === sites.length ? (sites.length > 1 ? "both" : "") : ss.join(" and "); };
  const runs: { who: string; from: string; to: string }[] = [];
  for (const m of months) { const w = who(m), last = runs.at(-1); if (last && last.who === w && nextMonth(last.to) === m) last.to = m; else runs.push({ who: w, from: m, to: m }); }
  const range = (a: string, b: string) => (a === b ? monthName(a) : a.slice(0, 4) === b.slice(0, 4) ? `${monthName(a).split(" ")[0]}–${monthName(b)}` : `${monthName(a)}–${monthName(b)}`);
  return runs.map((r) => (r.who === "both" ? `${range(r.from, r.to)} (both sites)` : `${r.who ? `${r.who} ` : ""}${range(r.from, r.to)}`)).join(", ");
}

/**
 * B2C Shopify courier gap, each courier against its own Jul–Sep all-in cost per forward shipment (Σ cost ÷ Σ FWD AWBs over `base` months).
 * Require complete same-month pricing and baseline coverage for the window comparison.
 */
export function courierSplit(ships: { month: string; courier: string; n: number }[], months: { courier: string; month: string; cost: number | null; fwd: number | null }[], base: string[]) {
  const ok = months.filter((m) => m.cost != null && m.fwd);
  const baseline = new Map<string, number>();
  for (const c of new Set(ok.map((m) => m.courier))) {
    const b = ok.filter((m) => m.courier === c && base.includes(monthKey(m.month)));
    if (b.length) baseline.set(c, b.reduce((a, m) => a + m.cost!, 0) / b.reduce((a, m) => a + m.fwd!, 0));
  }
  let rate = 0, priced = 0;
  const missing = new Map<string, number>();
  for (const s of ships) {
    if (s.n <= 0) continue;
    const month = monthKey(s.month);
    const bill = ok.find((m) => m.courier === s.courier && monthKey(m.month) === month);
    const baseRate = baseline.get(s.courier);
    if (!bill || baseRate == null) {
      const reason = bill ? "no Jul–Sep baseline" : "no usable bill";
      const label = `${s.courier} (${month}, ${reason})`;
      missing.set(label, (missing.get(label) ?? 0) + s.n);
      continue;
    }
    rate += s.n * (bill.cost! / bill.fwd! - baseRate);
    priced += s.n;
  }
  const parts: GapPart[] | null = priced && !missing.size ? [
    { cause: "courier_rate", rupees: rate, note: "Same-month bill against each courier’s own Jul–Sep cost per shipment." },
  ] : null;
  return { parts, unpriced: [...missing].map(([label, n]) => ({ label, n })) };
}
