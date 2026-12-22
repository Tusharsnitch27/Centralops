// Functions module URLs (client-safe): /functions (overview) and /functions/<slug> (one function). Filters travel in the query string.
import type { FnKey, FnMode, FnSite } from "@/server/functions/types";
import { addDays, addMonths, diffDays, monthStart, today } from "./dates.ts";

export const FN_KEYS: FnKey[] = ["inwards", "b2c_shopify", "b2c_marketplace", "b2b_retail", "b2b_marketplace", "b2c_returns", "b2b_returns"];
export const slugOf = (fn: FnKey) => fn.replace(/_/g, "-");
export const fnOfSlug = (slug: string): FnKey | null => FN_KEYS.find((k) => slugOf(k) === slug) ?? null;

/**
 * Two ways into the same costs. Workstreams (FN_KEYS) say what an activity or channel costs. Owner views say what one team answers for across
 * workstreams, so only owners that differ from a single workstream have one: Inwards is its own team and has just the workstream page.
 */
export const OWNERS: Record<string, { label: string; functions: FnKey[]; external?: boolean }> = {
  "b2c-dispatch": { label: "B2C dispatch team", functions: ["b2c_shopify", "b2c_marketplace"] },
  "b2b-dispatch": { label: "B2B dispatch team", functions: ["b2b_retail", "b2b_marketplace"] },
  returns: { label: "Returns team", functions: ["b2c_returns", "b2b_returns"] },
  marketplace: { label: "Marketplace, both channels", functions: ["b2c_marketplace", "b2b_marketplace"] },
  inventory: { label: "Inventory team", functions: [] },
  planning: { label: "Planning / S&OP", functions: FN_KEYS.filter((fn) => fn !== "b2b_retail"), external: true },
  production: { label: "Production", functions: ["inwards"], external: true },
  "retail-ops": { label: "Retail ops", functions: ["b2b_retail"], external: true },
};
/** The team that runs a workstream; slug null = the workstream page is the team's page. */
export const teamOf = (fn: FnKey): { slug: string | null; label: string } => {
  if (fn === "inwards") return { slug: null, label: "Inwards team" };
  const [slug, o] = Object.entries(OWNERS).find(([, x]) => !x.external && x.functions.includes(fn))!;
  return { slug, label: o.label };
};
export const ownerHref = (slug: string, q: FnQuery) => fnHref(null, q).replace("/functions", `/functions/${slug}`);
/** The help page for a view, carrying its filters so Return goes back to the same site and dates. */
export const howHref = (slug: string, q: FnQuery) => { const s = fnHref(null, { ...q, dod: undefined }).split("?")[1]; return `/functions/how-counted?for=${slug}${s ? `&${s}` : ""}`; };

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
