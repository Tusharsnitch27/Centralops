import "server-only";
import { q } from "../db";
import { requireUser } from "../auth";
import { logActivity } from "../core/activity";
import { canEditField, loadModel } from "./model";
import { revalidatePath } from "next/cache";

export const statuses = ["Received", "Pending", "Disputed", "Not due"];

export async function setInvoiceStatus(cycleId: string, itemId: string, period: string, form: FormData) {
  "use server";
  const user = await requireUser();
  const model = await loadModel(cycleId);
  const item = model?.itemById.get(itemId);
  const status = String(form.get("status"));
  if (!model || !item || !model.months.includes(period) || !statuses.includes(status)
    || !canEditField(model, user, item, "actual")) throw new Error("Invalid invoice update");
  await logActivity({ actorId: user.id, entityType: "aop_item", entityId: itemId,
    action: "invoice_status", field: period, to: status, summary: `${item.name} · ${period} · ${status}` });
  revalidatePath("/aop/ledger/[department]", "page");
}

// Invoice receipt is explicitly recorded by owners, independently of a posted amount.
export async function ledgerDetails(ids: string[]) {
  const [events, sources] = await Promise.all([
    q<{ id: string; period: string; status: string }>(
      `select distinct on (entity_id, field) entity_id as id, field as period, to_value as status
       from activity_log where entity_type = 'aop_item' and action = 'invoice_status' and entity_id = any($1::uuid[])
       order by entity_id, field, created_at desc, id desc`, [ids]),
    q<{ id: string; period: string; origin: string }>(
      `with cells as (
         select i.id, v.period, i.name, s.name as section, v.plan, v.forecast, v.actual
         from aop_items i join aop_sections s on s.id = i.section_id
         join aop_period_values v on v.item_id = i.id where i.id = any($1::uuid[])
       ), evidence as (
         select c.id, c.period, 'Cost Master ' || w.basis || ' · ' || string_agg(distinct w.cell, ', ') as origin
         from cells c join wcm_source_line w on w.period = c.period and lower(trim(w.head)) = lower(trim(c.name))
           and w.snapshot_id = (select value #>> '{}' from app_settings where key = 'wcm.snapshot')
           and ((w.site = 'North' and c.section = 'North Warehouse') or (w.site = 'South' and c.section = 'YLK 1 & 2 (South)')
             or (w.family = 'packaging' and c.section = 'Channel level'))
           and ((w.basis = 'budget' and c.plan is not null and w.family <> 'packaging') or (w.basis = 'actual' and c.actual is not null))
         where w.amount is not null group by c.id, c.period, w.basis, c.plan, c.actual
         having abs(sum(w.amount) - case when w.basis = 'budget' then c.plan else c.actual end) < 0.005
         union all
         select c.id, c.period, case when u.field = 'actual' and c.section = 'Channel level' and exists (
           select 1 from pkg_monthly p where p.period = c.period and lower(p.aop_line) = lower(trim(c.name))
           having round(sum(p.amount), 2) = c.actual
         ) then 'Packaging · monthly calculation' else 'Owner entry · ' || u.field end
         from cells c join (select distinct on (item_id, period, field) * from aop_updates
           where item_id = any($1::uuid[]) order by item_id, period, field, created_at desc) u
           on u.item_id = c.id and u.period = c.period
         where u.field in ('actual','plan','forecast') and case when u.new_value ~ '^-?[0-9]+([.][0-9]+)?$' then u.new_value::numeric end = (case u.field when 'plan' then c.plan when 'actual' then c.actual else c.forecast end)
         union all
         select c.id, c.period, 'Partner file · ' || a.summary from cells c join activity_log a on a.entity_id = c.id
         where a.action = 'actual_from_logistics_file' and a.to_value::jsonb->>'period' = c.period::text
           and (a.to_value::jsonb->>'actual')::numeric = c.actual
       )
       select id, period::text, string_agg(distinct origin, ' · ') as origin from evidence group by id, period`, [ids]),
  ]);
  return {
    status: new Map(events.map((e) => [e.id + e.period, e.status])),
    source: new Map(sources.map((e) => [e.id + e.period, e.origin])),
  };
}
