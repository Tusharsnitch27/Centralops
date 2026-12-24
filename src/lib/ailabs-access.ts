// "Request access" for people AI Labs vouches for but this app does not let in. The person asks from the no-access
// page; the request waits on this app's users screen, where a signed-in admin approves or declines it. Server only.
import { fingerprint, logSignin, owner, plain, readCookie, reply, sameSite } from "./ailabs";
import { ailabsOn } from "./ailabs-switch";
import { sql } from "./ailabs-db";
import { adminEmail, CHOICES, grant, USERS_PAGE } from "./ailabs-grant";

/** POST /auth/ailabs/request: the button on the no-access page. Who is asking comes from the one-time cookie set with that page. */
export async function askForAccess(req: Request): Promise<Response> {
  if (!ailabsOn()) return new Response("Not found", { status: 404 });
  if (!sameSite(req)) return new Response("Forbidden", { status: 403 });
  const token = readCookie(req, "ailabs_ask");
  const [who] = token ? await sql<{ email: string }>(
    `UPDATE access_requests SET status = 'pending', requested_at = now(), decided_by = NULL, token = NULL
     WHERE token = $1 AND token_until > $2::float8 RETURNING email`, [fingerprint(token), Date.now() / 1000]) : [];
  if (!who) return plain(401, "This page has expired. Sign in again to ask for access.", "/");
  await logSignin(who.email, "requested access");
  return plain(200, `Your request has been sent to ${owner()}. Once it is approved, sign in again to get in.`);
}

export type Waiting = { email: string; name: string; at: string };
export const waiting = () => sql<Waiting>(
  `SELECT email, name, to_char(requested_at AT TIME ZONE 'Asia/Kolkata', 'DD Mon, HH24:MI') AS at FROM access_requests WHERE status = 'pending' ORDER BY requested_at`);

/** For the menu. Callers ask only for admins. */
export const waitingCount = async () => (ailabsOn() ? (await waiting()).length : 0);

async function decide(admin: string, f: URLSearchParams): Promise<string> {
  const [who] = await sql<{ email: string; name: string }>("SELECT email, name FROM access_requests WHERE email = $1 AND status = 'pending'", [f.get("email") ?? ""]);
  if (!who) return "That request has already been decided.";
  const approve = f.get("decision") === "approve";
  if (!approve && f.get("decision") !== "decline") return "Choose Approve or Decline.";
  if (approve) {
    const choice = (f.get("choice") ?? "").trim();
    if (CHOICES.length && !CHOICES.some(([v]) => v === choice)) return "Pick the access to give.";
    const problem = await grant(who.email, choice);
    if (problem) return problem;
  }
  const done = await sql("UPDATE access_requests SET status = $2, decided_by = $3 WHERE email = $1 AND status = 'pending' RETURNING email", [who.email, approve ? "approved" : "declined", admin]);
  if (!done.length) return "That request has already been decided.";
  await logSignin(admin, `${approve ? "approved" : "declined"} access for ${who.email}`);
  return approve ? `${who.name} now has access. Tell them to sign in again.` : `${who.name} was declined.`;
}

/** POST /access-requests: Approve or Decline on the users screen. Admins of this app only. */
export async function decideAccess(req: Request): Promise<Response> {
  const admin = ailabsOn() ? await adminEmail() : null;
  if (!admin) return new Response("Not found", { status: 404 });
  if (!sameSite(req)) return new Response("Forbidden", { status: 403 });
  const note = await decide(admin, new URLSearchParams(await req.text()));
  return reply(303, { Location: USERS_PAGE }, [`access_note=${encodeURIComponent(note)}; Path=/; Max-Age=10; HttpOnly; SameSite=Lax`]);
}
