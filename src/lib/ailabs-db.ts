import "server-only";
import { q } from "@/server/db";

export const sql = q;

/** What /activity lists: sign-ins plus the app's own activity log. */
export const ACTIVITY_SQL = `
  select at, email as who, action from signin_log
  union all
  select a.created_at, coalesce(u.email, u.name, ''), a.entity_type || ' ' || a.action || coalesce(': ' || a.summary, coalesce(' ' || a.field, ''))
    from activity_log a left join users u on u.id = a.actor_id`;
