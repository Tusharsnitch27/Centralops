import "server-only";
import { one, q } from "../db";
import { notify } from "../core/notify";
import { logActivity } from "../core/activity";

/**
 * "Sign in with Google" (7 Dec 2026), modelled on the Retail Journey tool: any verified @snitch.com account gets in, but
 * only as a read-only viewer until it owns something.
 *
 * Who you sign in as, in order:
 *   1. the account with your email (a deactivated one stays out);
 *   2. an admin-created account with no email yet whose full name is exactly yours — it is claimed and gets your email
 *      (only when exactly one such account exists, and never an admin account);
 *   3. otherwise a new viewer account.
 * Then streams whose POC label is your full or first name, and that have no POC account yet, become yours
 * (unless another active person has the same first name). A viewer who becomes a POC is raised to owner so they can
 * input; every link is logged and sent to the admins, who can reassign it under S&OP › Streams.
 */

export const nameKey = (s: string | null | undefined) => (s ?? "").toLowerCase().normalize("NFKD").replace(/[^a-z ]/g, "").replace(/\s+/g, " ").trim();
const NAME_SQL = (col: string) => `trim(regexp_replace(regexp_replace(lower(${col}), '[^a-z ]', '', 'g'), '\\s+', ' ', 'g'))`;

type Signed = { id: string; name: string } | { error: "denied" | "no_name" };

export async function googleSignIn(email: string, name: string): Promise<Signed> {
  const byEmail = await one<{ id: string; name: string; active: boolean }>(
    `select id, name, active from users where lower(email) = $1 order by active desc limit 1`, [email]);
  if (byEmail && !byEmail.active) return { error: "denied" };
  let u: { id: string; name: string } | null = byEmail;

  const full = nameKey(name);
  if (!u && full.includes(" ")) {
    const byName = await q<{ id: string; name: string; active: boolean; role: string }>(
      `select id, name, active, role from users where email is null and ${NAME_SQL("name")} = $1`, [full]);
    if (byName.length === 1 && byName[0]!.role !== "admin") {
      if (!byName[0]!.active) return { error: "denied" };
      await q(`update users set email = $2 where id = $1`, [byName[0]!.id, email]);
      await logActivity({ actorId: byName[0]!.id, entityType: "user", entityId: byName[0]!.id, action: "updated", summary: `Signed in with Google for the first time (${email})` });
      u = byName[0]!;
    }
  }
  if (!u) {
    if (!full) return { error: "no_name" };
    u = await one<{ id: string; name: string }>(
      `insert into users (email, name, role, title) values ($1, $2, 'viewer', 'Signed in with Google') returning id, name`, [email, name.trim()]);
    await logActivity({ actorId: u!.id, entityType: "user", entityId: u!.id, action: "created", summary: `Joined with Google (${email}) as a viewer` });
  }
  await claimStreams(u!.id, u!.name);
  await q(`update users set last_seen_at = now(), failed_logins = 0, locked_until = null where id = $1`, [u!.id]);
  return u!;
}

/** S&OP streams whose POC label names this person, with no POC account yet, become theirs. */
async function claimStreams(userId: string, name: string) {
  const full = nameKey(name), first = full.split(" ")[0] ?? "";
  if (!first) return;
  // a first name shared with another active person is ambiguous: leave it for an admin to assign
  const twin = await one<{ n: number }>(
    `select count(*)::int as n from users where active and id <> $1 and split_part(${NAME_SQL("name")}, ' ', 1) = $2`, [userId, first]);
  const keys = twin?.n ? [full] : [full, first];
  const got = await q<{ id: string; name: string }>(
    `update sop_streams set poc_id = $1 where active and poc_id is null and ${NAME_SQL("poc_label")} = any($2::text[]) returning id, name`, [userId, keys]);
  if (!got.length) return;
  await q(`update users set role = 'owner' where id = $1 and role = 'viewer'`, [userId]);
  const list = got.map((s) => s.name).join(", ");
  await logActivity({ actorId: userId, entityType: "user", entityId: userId, action: "updated", summary: `Became POC of ${list} by name match on Google sign-in` });
  const admins = await q<{ id: string }>(`select id from users where active and role = 'admin'`);
  for (const a of admins)
    await notify({ userId: a.id, kind: "sop_input", title: `${name} is now POC of ${list}`, body: "Matched by name on Google sign-in. Reassign under S&OP › Streams if this is the wrong person.", href: "/sop/streams", actorId: userId });
}
