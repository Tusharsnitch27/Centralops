import "server-only";
import { logSignin, type Who } from "@/lib/ailabs";
import { SESSION_COOKIE, secureCookies, signSession } from "@/lib/session";
import { one, q, type Tx } from "../db";

const NEWCOMER = "Asked for access through AI Labs";

/**
 * Who comes in through AI Labs: the active account with that email, with exactly the role it already has. Nothing is
 * matched by name and no role is ever raised here. Anyone else is listed under Settings › Users, switched off, for an admin.
 */
export async function admitAilabs(req: Request, who: Who): Promise<string[] | null> {
  const u = await one<{ id: string; name: string; active: boolean }>(
    `select id, name, active from users where lower(email) = $1 order by active desc limit 1`, [who.email]);
  if (!u) {
    // no username: the seeds match people by username, and must never switch this account on
    const added = await q(`insert into users (email, name, role, title, active) values ($1, $2, 'viewer', $3, false) on conflict do nothing returning id`,
      [who.email, who.name || who.email.split("@")[0], NEWCOMER]);
    if (added.length) await logSignin(who.email, "asked for access through AI Labs");
    return null;
  }
  if (!u.active) return null;
  await q(`update users set last_seen_at = now() where id = $1`, [u.id]);
  const age = who.until - Math.floor(Date.now() / 1000);
  return [`${SESSION_COOKIE}=${await signSession({ uid: u.id, name: u.name }, who)}; Path=/; Max-Age=${age}; HttpOnly; SameSite=Lax${secureCookies(req) ? "; Secure" : ""}`];
}

/** An admin is giving this email to an account: drop the switched-off newcomer row that holds it, if there is one. */
export const releaseNewcomer = (email: string, t: Pick<Tx, "q">) =>
  t.q(`delete from users where lower(email) = $1 and not active and title = $2 and password_hash is null and last_seen_at is null`, [email, NEWCOMER]);
