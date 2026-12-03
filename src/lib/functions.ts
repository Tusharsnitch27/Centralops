// Functions module URLs (client-safe): /functions (overview) and /functions/<slug> (one function). Filters travel in the query string.
import type { FnKey, FnMode, FnSite } from "@/server/functions/types";
import { addDays, addMonths, diffDays, monthStart, today } from "./dates.ts";

export const FN_KEYS: FnKey[] = ["inwards", "b2c_shopify", "b2c_marketplace", "b2b_retail", "b2b_marketplace", "b2c_returns", "b2b_returns"];
export const slugOf = (fn: FnKey) => fn.replace(/_/g, "-");
export const fnOfSlug = (slug: string): FnKey | null => FN_KEYS.find((k) => slugOf(k) === slug) ?? null;

export interface FnQuery { site?: FnSite; mode?: FnMode; cycle?: string; scenario?: string; dod?: string; from?: string; to?: string }
/** Link to the overview (fn = null) or a function, keeping site, mode and cycle; the Rulebook scenario only on B2B Retail. Defaults are left out. */
export function fnHref(fn: FnKey | null, q: FnQuery) {
  const p = new URLSearchParams();
  if (q.site && q.site !== "Both") p.set("site", q.site);
  if (q.mode && q.mode !== "day") p.set("mode", q.mode);
  if (q.cycle) p.set("cycle", q.cycle);
  if (q.mode !== "month" && q.from && q.to) { p.set("from", q.from); p.set("to", q.to); } // day view range; the default (last 30 days) is left out
  if (fn == null && q.dod && q.dod !== "cost") p.set("dod", q.dod); // overview's day-on-day measure
  if (fn === "b2b_retail" && q.scenario === "1") p.set("scenario", "1");
  const s = p.toString();
  return `/functions${fn ? `/${slugOf(fn)}` : ""}${s ? `?${s}` : ""}`;
}
export const parseSite = (v?: string): FnSite => (v === "South" || v === "North" ? v : "Both");
export const parseMode = (v?: string): FnMode => (v === "month" ? "month" : "day");

export interface FnRange { from: string; to: string }
const ISO = /^\d{4}-\d{2}-\d{2}$/;
/** Day view range: to ≤ yesterday, from ≤ to, at most 186 days; anything missing or invalid falls back to the last 30 days. */
export function dayRange(from?: string, to?: string): FnRange {
  const y = addDays(today(), -1), t = to && ISO.test(to) && to < y ? to : y;
  const f = from && ISO.test(from) && from <= t ? from : addDays(t, -29);
  return { from: diffDays(t, f) > 185 ? addDays(t, -185) : f, to: t };
}
/** Quick ranges for the day view, ending yesterday. */
export function rangePresets(): (FnRange & { label: string })[] {
  const y = addDays(today(), -1), m = monthStart(y);
  return [
    { label: "7 days", from: addDays(y, -6), to: y }, { label: "30 days", from: addDays(y, -29), to: y }, { label: "90 days", from: addDays(y, -89), to: y },
    { label: "This month", from: m, to: y }, { label: "Last month", from: addMonths(m, -1), to: addDays(m, -1) },
  ];
}
