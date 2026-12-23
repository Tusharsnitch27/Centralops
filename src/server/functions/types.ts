// Shared types and the function list for the AOP Functions view (pure; no server imports).
import type { StreamKey } from "../aop/processingTypes";
import type { Pointers } from "./slaMath";
export type FnKey = "inwards" | "b2c_shopify" | "b2c_marketplace" | "b2b_retail" | "b2b_marketplace" | "b2c_returns" | "b2b_returns";
export type FnSite = "South" | "North" | "Both";
export type FnMode = "day" | "month";
export interface DayRow { day: string; site: "South" | "North"; projected: number | null; received: number | null; processed: number | null;
  issues: number | null; presentHeads: number | null; overlay: number | null; overlayBase?: number | null } // overlay: SLA % or merchandising SLA %, function-specific; overlayBase: its denominator (units judged), so Both / months weight it
export type Cause = "plan_peak" | "volume" | "held_up" | "adhoc" | "below_ipp" | "absenteeism" | "cross_zone" | "dearer_wh" | "courier_rate" | "other";
export interface GapPart { cause: Cause; rupees: number | null; note: string }
export interface Point { key: string; projected: number | null; received: number | null; processed: number | null; issues: number | null;
  /** ideal = what the processed units needed at the norm (units ÷ units per head + crew), over the days and units the actual ₹ covers */
  idealHeads: number | null; actualHeads: number | null; idealCost: number | null; actualCost: number | null;
  costPerUnit: number | null; idealCostPerUnit: number | null; overlay: number | null;
  /** plan = the people the projection needs on shift (aggregate.projectedStaff), daily average, over every day; ₹ / unit on projected units */
  planHeads: number | null; planCost: number | null; planCostPerUnit: number | null;
  /** units the actual ₹ per unit divides by: month = Processing's volume over the days the actual ₹ covers; day = processed */
  actualUnits: number | null;
  /** people to have on roll for the plan: planHeads ÷ availability */
  roster?: number | null }
export interface FunctionView { fn: FnKey; site: FnSite; mode: FnMode; points: Point[]; manpowerGap: GapPart[]; logisticsGap: GapPart[] | null;
  summary: string[]; grey: string[];
  /** where cost can come down: SLA, actual ₹, a team at the projected average day, what it would miss, heads by TAT */
  pointers: Pointers;
  /** pre-pack ROI lines (Inwards, B2B Retail), [] elsewhere */
  prepack: string[];
  /** What explains the gap: event notes and ad-hoc work outside BAU (justification workbook) in the window, and for B2B the shared team's pattern. */
  explain: { notes: { month: string; site: string; note: string }[]; adhoc: AdhocRow[]; sharedTeam: string | null };
  /** B2B Retail: cross-zone freight over the window (+ = extra paid); null when a month lacks a bill, named in missing */
  crossZone: { rupees: number | null; missing: string | null } | null }
/** Carrier cost for each unit sent out (freight.ts). total = the parts added up; perRto / perReturn = ₹ for each unit that came back. */
export interface FreightCost { fwd: number | null; rto: number | null; ret: number | null; total: number | null; billed: number | null; perRto: number | null; perReturn: number | null; /** months with a return bill */ retIn: string[] }
/** from = the billed month whose rates stand in */
export interface FreightMonth extends FreightCost { month: string; from: string | null }
/** ret = what return charges are called, null when the function has none; rto = RTO is billed apart. period = the billed months in the dates picked, added up (inRange false: none is billed, so the last bill); prior = as many months just before; unbilled = picked months without a bill. */
export interface Freight { unit: "item" | "AWB"; ret: string | null; rto: boolean; months: FreightMonth[]; period: (FreightCost & { months: string[] }) | null; prior: (FreightCost & { months: string[] }) | null; inRange: boolean; unbilled: string[]; /** shown on the card */ own?: string; notes: string[] }
/** One ad-hoc task: ₹ = man-days × the month's salary ÷ 23; covers = its share of that site-month's gap left after volume and plan
 *  (output per head + ad-hoc), % — null when the month has no gap to set it against. */
export interface AdhocRow { month: string; site: string; task: string; dates: string | null; manDays: number; rupees: number | null; covers: number | null; note: string | null }

/** Per function: Processing's streams (heads, ₹ and month units tie to AOP › Processing) and the stage that counts as processed. */
type Stage = { streams: string[]; event: string };
export const FN: Record<FnKey, { label: string; streams: StreamKey[]; processed: Stage }> = {
  inwards: { label: "Inwards", streams: ["Inward"], processed: { streams: ["Inward"], event: "putaway" } },
  b2c_shopify: { label: "B2C Shopify", streams: ["B2C Shopify"], processed: { streams: ["B2C Shopify"], event: "dispatched" } },
  b2c_marketplace: { label: "B2C Marketplace", streams: ["B2C Marketplace"], processed: { streams: ["B2C Marketplace"], event: "dispatched" } },
  b2b_retail: { label: "B2B Retail", streams: ["B2B Retail"], processed: { streams: ["B2B Retail"], event: "dispatched" } },
  b2b_marketplace: { label: "B2B Marketplace", streams: ["B2B Marketplace"], processed: { streams: ["B2B Marketplace"], event: "dispatched" } },
  b2c_returns: { label: "B2C Returns", streams: ["B2C Returns Shopify", "B2C Returns Marketplace"], processed: { streams: ["B2C Returns (channel open)"], event: "putaway" } },
  b2b_returns: { label: "B2B Returns", streams: ["B2B Returns Retail", "B2B Returns Marketplace"], processed: { streams: ["B2B Returns Retail", "B2B Returns Marketplace"], event: "putaway" } },
};

/** Non-apparel long tail (categories as CAT folds them; FOOTWEAR → SHOES). SKU prefixes: SHOES SH…, PERFUMES 4MSFR, SUNGLASSES SN…,
 *  ACCESSORIES 4MAC / 4MBD / 4MCP / 4MHT / 4MSCK / 4MSFC / 4MSFL, BELTS 4MBL0, BAGS BP…, TROLLEY 4MTL0. */
export const LONG_TAIL = ["SHOES", "PERFUMES", "SUNGLASSES", "ACCESSORIES", "BELTS", "BAGS", "TROLLEY"];
export const LONG_TAIL_KEY = "(long tail)";
/** UC ORDER_TYPE → store channel group (Malhar M, 2 Dec 2026). 'FRESH-<category>' variants fold into Fresh (prefix match); anything else, or null, is Other. */
export const ORDER_TYPE_GROUP: Record<string, string> = { RPL: "Replenishment", FRESH: "Fresh", NSO: "NSO", QCOM: "Qcom" };
export const ORDER_TYPE_OTHER = "Other";
export const ORDER_TYPES = ["NSO", "Replenishment", "Fresh", "Qcom", ORDER_TYPE_OTHER];
