"use server";
import { revalidatePath } from "next/cache";
import { q } from "../db";
import { canManage, requireUser } from "../auth";
import { logActivity } from "../core/activity";
import { fail, ok, type ActionResult } from "../core/result";

/** Add / replace a salary-master rate for a site from a date (admins / PMs). Earlier days keep their rate. */
export async function saveMpRate(site: string, effectiveFrom: string, monthlySalary: number, daysBasis: number, otHourly: number | null, note: string): Promise<ActionResult> {
  try {
    const u = await requireUser();
    if (!canManage(u)) throw new Error("Only admins and program managers can set salary rates");
    if (site !== "South" && site !== "North") throw new Error("Pick South or North");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveFrom)) throw new Error("Pick the date the rate applies from");
    if (!(monthlySalary > 0)) throw new Error("Monthly ₹ per head must be above 0");
    if (!(daysBasis >= 20 && daysBasis <= 31)) throw new Error("Days basis must be 20–31");
    if (otHourly != null && !(otHourly > 0)) throw new Error("OT ₹ / hour must be above 0, or left blank");
    if (!note.trim()) throw new Error("Say where the rate comes from (e.g. Quess billing Oct'26)");
    await q(`insert into wcm_mp_rate (site, effective_from, monthly_salary, days_basis, ot_hourly, note, created_by) values ($1,$2,$3,$4,$5,$6,$7)
             on conflict (site, effective_from) do update set monthly_salary = excluded.monthly_salary, days_basis = excluded.days_basis, ot_hourly = excluded.ot_hourly,
               note = excluded.note, created_by = excluded.created_by, created_at = now()`, [site, effectiveFrom, monthlySalary, daysBasis, otHourly, note.trim(), u.id]);
    await logActivity({ actorId: u.id, entityType: "aop_section", entityId: null, action: "wcm_mp_rate_saved", from: null, to: { site, effectiveFrom, monthlySalary, daysBasis, otHourly },
      summary: `${site} salary master from ${effectiveFrom}: ₹${monthlySalary} / ${daysBasis} days${otHourly ? `, OT ₹${otHourly}/h` : ""} (${note.trim()})` });
    revalidatePath("/aop/cost"); revalidatePath("/aop/data");
    return ok(undefined, "Rate saved");
  } catch (e) { return fail(e); }
}

/** Share of the people on roll expected on shift, from a month on (admins / PMs). Used once, between roster and shift, on Cost Control. */
export async function saveAvailability(month: string, percent: number): Promise<ActionResult> {
  try {
    const u = await requireUser();
    if (!canManage(u)) throw new Error("Only admins and program managers can set availability");
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error("Pick the month it applies from");
    if (!(percent >= 40 && percent <= 100)) throw new Error("Availability must be between 40 and 100 %");
    const share = Math.round(percent * 100) / 10000;
    const before = (await q<{ v: number | null }>(`select (value ->> $1)::float8 as v from app_settings where key = 'staffing.availability'`, [month]))[0]?.v ?? null;
    await q(`insert into app_settings (key, value) values ('staffing.availability', jsonb_build_object($1::text, $2::numeric))
             on conflict (key) do update set value = app_settings.value || excluded.value`, [month, share]);
    await logActivity({ actorId: u.id, entityType: "aop_section", entityId: null, action: "staffing_availability_saved", from: before == null ? null : { month, share: before }, to: { month, share },
      summary: `Availability from ${month}: ${percent} % of the people on roll on shift` });
    revalidatePath("/functions", "layout"); revalidatePath("/aop/data");
    return ok(undefined, "Availability saved");
  } catch (e) { return fail(e); }
}
