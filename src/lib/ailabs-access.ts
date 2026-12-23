// "Request access" for people AI Labs vouches for but this app does not let in. The person asks from the no-access
// page; the owner gets an email; an admin decides at /access-requests, signed in. The email link only opens that page:
// nothing is ever granted by a link, so a forwarded mail or a mail scanner cannot let anyone in. Server only.
import { esc, fingerprint, logSignin, owner, plain, readCookie, reply, sameSite, SITE, APP_NAME } from "./ailabs";
import { ailabsOn } from "./ailabs-switch";
import { sql } from "./ailabs-db";
import { adminEmail, CHOICES, grant, HINT, sendMail } from "./ailabs-grant";

async function mail(to: string, subject: string, text: string): Promise<boolean> {
  try {
    return await sendMail(to, subject.replace(/\s+/g, " "), text);
  } catch (e) {
    console.error("[ailabs] access email not sent:", e instanceof Error ? e.message : e);
    return false;
  }
}

/** POST /auth/ailabs/request: the button on the no-access page. Who is asking comes from the one-time cookie set with that page. */
export async function askForAccess(req: Request): Promise<Response> {
  if (!ailabsOn()) return new Response("Not found", { status: 404 });
  if (!sameSite(req)) return new Response("Forbidden", { status: 403 });
  const token = readCookie(req, "ailabs_ask");
  const [who] = token ? await sql<{ email: string; name: string }>(
    `UPDATE access_requests SET status = 'pending', requested_at = now(), decided_by = NULL, token = NULL
     WHERE token = $1 AND token_until > $2::float8 RETURNING email, name`, [fingerprint(token), Date.now() / 1000]) : [];
  if (!who) return plain(401, "This page has expired. Sign in again to ask for access.", "/");
  await logSignin(who.email, "requested access");
  const to = process.env.ACCESS_OWNER?.match(/[^\s()<>,]+@[^\s()<>,]+/)?.[0];
  const sent = to ? await mail(to, `${APP_NAME}: ${who.name} is asking for access`,
    `${who.name} (${who.email}) signed in with their Snitch Google account and is asking for access to ${APP_NAME}.\n\nApprove or decline: ${SITE}/access-requests\n`) : false;
  return plain(200, sent ? `Your request has been sent to ${owner()}. You'll get an email with the answer.` : `Your request is saved. Please also tell ${owner()}, as the email could not be sent.`);
}

async function page(message = ""): Promise<Response> {
  const rows = await sql<{ email: string; name: string; at: string }>(
    `SELECT email, name, to_char(requested_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI') AS at FROM access_requests WHERE status = 'pending' ORDER BY requested_at`);
  const field = CHOICES.length
    ? `<label>Access <select name="choice">${CHOICES.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join("")}</select></label>`
    : `<label>Employee code <input name="choice" maxlength="40"></label>`;
  return reply(200, { "Content-Type": "text/html; charset=utf-8", "Referrer-Policy": "same-origin" }, [],
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Access requests · ${esc(APP_NAME)}</title>` +
    `<style>body{font:16px/1.5 system-ui,sans-serif;max-width:44rem;margin:2rem auto;padding:0 1.25rem}li{border-top:1px solid #ddd;padding:1rem 0;list-style:none}ul{padding:0}form{display:flex;flex-wrap:wrap;gap:.75rem;align-items:center;margin-top:.5rem}button,select,input{font:inherit;min-height:44px;padding:0 .9rem}</style>` +
    `<body><p><a href="/">${esc(APP_NAME)}</a></p><h1>Access requests</h1>${message ? `<p role="status"><strong>${esc(message)}</strong></p>` : ""}` +
    (rows.length ? `<p>${esc(HINT)}</p><ul>` + rows.map((r) => `<li><strong>${esc(r.name)}</strong> · ${esc(r.email)}<br>Asked ${esc(r.at)} IST` +
      `<form method="post" action="/access-requests"><input type="hidden" name="email" value="${esc(r.email)}">${field}<button name="decision" value="approve">Approve</button><button name="decision" value="decline">Decline</button></form></li>`).join("") + "</ul>"
      : "<p>Nobody is waiting.</p>") + "</body></html>");
}

/** GET and POST /access-requests. Admins of this app only. */
export async function accessRequests(req: Request): Promise<Response> {
  const admin = ailabsOn() ? await adminEmail() : null;
  if (!admin) return new Response("Not found", { status: 404 });
  if (req.method !== "POST") return page();
  if (!sameSite(req)) return new Response("Forbidden", { status: 403 });
  const f = new URLSearchParams(await req.text());
  const [who] = await sql<{ email: string; name: string }>("SELECT email, name FROM access_requests WHERE email = $1 AND status = 'pending'", [f.get("email") ?? ""]);
  if (!who) return page("That request has already been decided.");
  const approve = f.get("decision") === "approve";
  if (!approve && f.get("decision") !== "decline") return page("Choose Approve or Decline.");
  if (approve) {
    const choice = (f.get("choice") ?? "").trim();
    if (CHOICES.length && !CHOICES.some(([v]) => v === choice)) return page("Pick the access to give.");
    const problem = await grant(who.email, choice);
    if (problem) return page(problem);
  }
  const done = await sql("UPDATE access_requests SET status = $2, decided_by = $3 WHERE email = $1 AND status = 'pending' RETURNING email", [who.email, approve ? "approved" : "declined", admin]);
  if (!done.length) return page("That request has already been decided.");
  await logSignin(admin, `${approve ? "approved" : "declined"} access for ${who.email}`);
  const sent = await mail(who.email, `${APP_NAME}: your access request was ${approve ? "approved" : "declined"}`,
    approve ? `Hi ${who.name},\n\nYou now have access to ${APP_NAME}. Open it here: ${SITE}/\n` : `Hi ${who.name},\n\nYour request for access to ${APP_NAME} was declined. If you need it, please speak to ${owner()}.\n`);
  return page(`${who.name} ${approve ? "now has access" : "was declined"}.${sent ? " They have been emailed." : " The email to them could not be sent, so please tell them."}`);
}
