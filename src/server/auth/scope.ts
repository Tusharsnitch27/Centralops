// Who sees what in Cost Control, as pure rules (no server imports; scripts/check-access.mjs runs them).
import type { FnKey } from "../functions/types";
import type { DodData } from "../functions/dayOnDay";
import { FN_KEYS } from "../../lib/functions.ts";

/** full = all of Cost Control; otherwise only the functions listed (none = no access). */
export interface CostScope { full: boolean; fns: FnKey[] }

/** From a person's `permissions` rows: 'cost_control' opens everything, 'cost_fn:<function>' opens that function's page only. */
export function costScope(types: string[]): CostScope {
  const full = types.includes("cost_control");
  return { full, fns: full ? FN_KEYS : FN_KEYS.filter((k) => types.includes(`cost_fn:${k}`)) };
}
export const seesFn = (s: CostScope, fn: FnKey) => s.full || s.fns.includes(fn);

/** The Logistics page's views, by the function whose carrier bills each one shows. An owner opens only their own; Inwards and B2C Marketplace have none. */
export const LOGISTICS_FN = { b2c: "b2c_shopify", b2b: "b2b_retail", returns: "b2b_returns", marketplace: "b2b_marketplace" } as const satisfies Record<string, FnKey>;
export type LogisticsView = keyof typeof LOGISTICS_FN;
export const logisticsViews = (s: CostScope) => (Object.keys(LOGISTICS_FN) as LogisticsView[]).filter((v) => seesFn(s, LOGISTICS_FN[v]));

/** AOP and the company spend on Summary show every function's cost, so a function owner doesn't get them. Admins, PMs and full Cost Control do, as does anyone who owns no function. */
export const seesAop = (s: CostScope, manage: boolean) => manage || s.full || !s.fns.length;

/** Day-on-day data cut to the functions a person owns: no other function, no totals, support, inventory, transfers or excluded roles. Copies, as the source is shared. */
export function scopeDaily(d: DodData, fns: FnKey[]): DodData {
  const pick = <T,>(o: Record<string, T>) => Object.fromEntries(fns.map((k) => [k, o[k]]));
  return { pay: d.pay, days: d.days, availability: d.availability, deploys: [], inventory: d.days.map(() => null), excluded: d.excluded.map((e) => ({ ...e, heads: null, cost: null })),
    rows: Object.fromEntries(d.days.map((x) => [x, pick(d.rows[x]!)])) as DodData["rows"], allocations: pick(d.allocations) as DodData["allocations"] };
}
