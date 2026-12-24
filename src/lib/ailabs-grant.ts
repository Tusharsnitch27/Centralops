// What approving an access request means in this app.
import "server-only";
import { getUser } from "@/server/auth";
import { one } from "@/server/db";
import { updateUserAccess } from "@/server/settings/actions";

export const CHOICES: [string, string][] = [["viewer", "Viewer (read-only)"], ["owner", "Owner"], ["leadership", "Leadership (read-only)"], ["pm", "Program manager"]];
/** Where admins manage people: requests wait there. */
export const USERS_PAGE = "/settings?tab=users";
export const HINT = "Already in the list below without an email? Decline here and add this email to their account instead. Cost and S&OP access is still given per person below.";

export async function adminEmail(): Promise<string | null> {
  const u = await getUser();
  return u?.role === "admin" ? (u.email ?? u.name) : null;
}

/** Switch the waiting account on with this role, through the same logged action the Users screen uses. */
export async function grant(email: string, role: string): Promise<string | null> {
  const u = await one<{ id: string; active: boolean }>(`select id, active from users where lower(email) = $1 order by active desc limit 1`, [email]);
  if (!u) return "Their account is gone. Ask them to sign in again.";
  if (u.active) return null;
  const r = await updateUserAccess(u.id, { role, active: true });
  return r.ok ? null : r.error;
}
