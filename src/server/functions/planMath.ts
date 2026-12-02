// Pure maths for Cost Control's day on day and the warehouse plan (no server imports; scripts/check-functions.mjs runs it).
import { timingSafeEqual } from "node:crypto";

/** Heads on the floor a day needs: projection ÷ units per head + the minimum crew's daily presence. No projection or norm → null, never 0. */
export const idealDayHeads = (projected: number | null, uph: number | null, crewDaily = 0): number | null =>
  !projected || !uph ? null : projected / uph + crewDaily;

/** The average-day ideal: month projection ÷ calendar days ÷ units per head. */
export const avgDayHeads = (monthProjected: number | null, calendarDays: number, uph: number | null): number | null =>
  !monthProjected || !uph || !calendarDays ? null : monthProjected / calendarDays / uph;

/** Split a department's need by its Day / Night mix of present heads; no mix (or all zero) → all Day. */
export function shiftSplit(need: number, mix: { Day: number; Night: number } | null): { Day: number; Night: number } {
  const tot = mix ? mix.Day + mix.Night : 0;
  return tot ? { Day: (need * mix!.Day) / tot, Night: (need * mix!.Night) / tot } : { Day: need, Night: 0 };
}

/** Both = South + North; any site missing makes it missing. */
export { sumAll as sumSites } from "./overviewMath.ts";

/** Bearer-token check for the plan endpoint: constant-time; unset secret or different length → false. */
export function planAuth(header: string | null, secret: string | undefined): boolean {
  if (!header || !secret) return false;
  if (!/^Bearer\s/i.test(header)) return false;
  const a = Buffer.from(header.replace(/^Bearer\s+/i, ""));
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}
