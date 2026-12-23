// AI Labs single sign-in (contract of 22 Dec 2026). AI Labs proves WHO someone is; this app decides whether they may
// come in. The app session carries only the AI Labs session id (sid); everything about that session is in the
// ailabs_sessions table, so it survives a redeploy and every process agrees. Server only.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { ailabsOn, safeNext } from "./ailabs-switch";
import { ACTIVITY_SQL, sql } from "./ailabs-db";

export const AILABS = "https://ailabs.snitch-workflow.com";
export const APP_ID = "centralops"; // exactly as in AI Labs' tile list
export const SITE = "https://centralops.snitch-workflow.com";
export const APP_NAME = "Central Ops";
const PATH = "/auth/ailabs";
const SID_RE = /^[A-Za-z0-9_-]{16,128}$/;
const CHECK_EVERY_S = 60, GRACE_S = 300, SESSION_S = 12 * 3600;
const nowS = () => Date.now() / 1000;
/** ACCESS_OWNER: name and email of whoever decides on access; requests are emailed to them. */
export const owner = () => process.env.ACCESS_OWNER?.trim() || "the app's admin";

export type Who = { email: string; name: string; sid: string; until: number };

export const fingerprint = (state: string) => createHash("sha256").update(state).digest("base64url");

// ---------- cookies ----------
export function readCookie(req: Request, name: string): string {
  for (const part of (req.headers.get("cookie") ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return "";
}
// SameSite=None: AI Labs posts back from another site. No Domain, so sibling sites can neither read nor plant them.
const flowCookie = (name: string, value: string, age: number) => `${name}=${value}; Path=${PATH}; Max-Age=${age}; HttpOnly; Secure; SameSite=None`;
const pack = (v: string) => Buffer.from(v).toString("base64url");
const unpack = (v: string) => Buffer.from(v, "base64url").toString("utf8");

export function reply(status: number, headers: Record<string, string>, cookies: string[], body: string | null = null) {
  const h = new Headers({ "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", ...headers });
  for (const c of cookies) h.append("Set-Cookie", c);
  return new Response(body, { status, headers: h });
}
export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The one plain page for "no access", a refusal, or AI Labs being down. Nothing of the app is on it. */
export function plain(status: number, msg: string, next?: string, extra = "") {
  const again = next === undefined ? "" : `<p><a href="${esc(`${PATH}/start?next=${encodeURIComponent(next)}`)}">Try again</a></p>`;
  return reply(status, { "Content-Type": "text/html; charset=utf-8" }, [flowCookie("ailabs_state", "", 0), flowCookie("ailabs_next", "", 0)],
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(APP_NAME)}</title>` +
    `<body style="font:16px/1.5 system-ui,sans-serif;max-width:32rem;margin:20vh auto;padding:0 1.5rem"><p>${esc(msg)}</p>${again}${extra}</body></html>`);
}

/** No access: the owner's name and a button that asks them. The cookie says who is asking; the page itself carries nothing. */
async function noAccess(who: Who): Promise<Response> {
  const token = randomBytes(32).toString("base64url");
  const [r] = await sql<{ status: string; recent: boolean }>(
    `INSERT INTO access_requests (email, name, token, token_until) VALUES ($1, $2, $3, $4::float8)
     ON CONFLICT (email) DO UPDATE SET name = excluded.name, token = excluded.token, token_until = excluded.token_until
     RETURNING status, coalesce(requested_at > now() - interval '24 hours', false) AS recent`,
    [who.email, who.name || who.email, fingerprint(token), nowS() + 900]);
  if (r.recent && r.status === "pending") return plain(403, `You don't have access to ${APP_NAME} yet. Your request is waiting for ${owner()}.`);
  if (r.recent && r.status === "declined") return plain(403, `Your request for access to ${APP_NAME} was declined. If you need it, speak to ${owner()}.`);
  const page = plain(403, `You don't have access to ${APP_NAME} yet. Ask ${owner()} for access.`, undefined,
    `<form method="post" action="${PATH}/request"><button style="font:inherit;min-height:44px;padding:0 1.25rem">Request access</button></form>`);
  page.headers.set("Referrer-Policy", "same-origin"); // with no-referrer the browser hides the form's origin
  page.headers.append("Set-Cookie", `ailabs_ask=${token}; Path=${PATH}; Max-Age=900; HttpOnly; Secure; SameSite=Lax`);
  return page;
}

// ---------- GET /auth/ailabs/start ----------
export function startSignin(req: Request): Response {
  if (!ailabsOn()) return reply(302, { Location: "/login" }, []);
  const state = randomBytes(32).toString("base64url");
  const next = safeNext(new URL(req.url).searchParams.get("next"));
  return reply(302, { Location: `${AILABS}/go/${APP_ID}?state=${fingerprint(state)}` },
    [flowCookie("ailabs_state", state, 300), flowCookie("ailabs_next", pack(next), 300)]);
}

// ---------- POST /auth/ailabs ----------
class Unreachable extends Error {}

/** Who this pass is for, or null. A pass can be checked once, so this is never retried. */
async function verifyPass(token: string, state: string): Promise<Who | null> {
  if (!token || token.length > 4096 || token.split(".").length !== 3 || state.length < 16) return null; // AI Labs is not called for these
  let r: Response;
  try {
    r = await fetch(`${AILABS}/api/pass/check`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token }), signal: AbortSignal.timeout(10_000), cache: "no-store",
    });
  } catch { throw new Unreachable(); }
  if (r.status >= 500) throw new Unreachable();
  if (r.status !== 200) return null; // only a 200 can sign anyone in, whatever the body says
  const c = await r.json().catch(() => null);
  if (!c || c.ok !== true || c.aud !== APP_ID) return null;
  const want = Buffer.from(fingerprint(state)), got = Buffer.from(String(c.state ?? ""));
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  const email = String(c.email ?? "").trim().toLowerCase();
  if (!c.sub || !/^[^@\s]+@snitch\.com$/.test(email)) return null;
  if (typeof c.sid !== "string" || !SID_RE.test(c.sid)) return null;
  if (typeof c.until !== "number" || !(c.until > nowS())) return null;
  return { email, name: String(c.name ?? "").trim(), sid: c.sid, until: Math.min(Math.floor(c.until), Math.floor(nowS()) + SESSION_S) };
}

/**
 * `admit` finds the person in this app's own users. It returns the Set-Cookie line(s) of the app's normal session, or
 * null when they have no access (having recorded a newcomer in the no-access state).
 */
export async function finishSignin(req: Request, admit: (who: Who) => Promise<string[] | null>): Promise<Response> {
  if (!ailabsOn()) return new Response("Not found", { status: 404 });
  if (req.headers.get("origin") !== AILABS) return plain(403, "This sign-in didn't come from AI Labs.");
  if (Number(req.headers.get("content-length") ?? 0) > 8192) return plain(401, "AI Labs sign-in failed.", "/");
  const token = new URLSearchParams(await req.text()).get("token") ?? "";
  const next = safeNext(unpack(readCookie(req, "ailabs_next")));
  let who: Who | null;
  try {
    who = await verifyPass(token, readCookie(req, "ailabs_state"));
  } catch (e) {
    if (e instanceof Unreachable) return plain(503, "AI Labs could not be reached, try again.", next);
    throw e;
  }
  if (!who) {
    await logSignin("", "AI Labs sign-in refused");
    return plain(401, "AI Labs sign-in failed or expired.", next);
  }
  const session = await admit(who);
  if (!session) {
    await logSignin(who.email, "AI Labs sign-in refused: no access");
    return noAccess(who);
  }
  const now = nowS();
  await sql("DELETE FROM ailabs_sessions WHERE until < $1::float8", [now]);
  await sql(
    `INSERT INTO ailabs_sessions (sid, email, until, checked_at, fail_since) VALUES ($1, $2, $3::float8, $4::float8, NULL)
     ON CONFLICT (sid) DO UPDATE SET email = excluded.email, until = excluded.until, checked_at = excluded.checked_at, fail_since = NULL`,
    [who.sid, who.email, who.until, now]);
  await logSignin(who.email, "signed in through AI Labs");
  return reply(303, { Location: next }, [...session, flowCookie("ailabs_state", "", 0), flowCookie("ailabs_next", "", 0)]);
}

// ---------- the one session ----------
/** true = alive, false = ended (alive:false or any 4xx), null = AI Labs trouble. */
async function askAilabs(sid: string): Promise<boolean | null> {
  try {
    const r = await fetch(`${AILABS}/api/session/check`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sid }), signal: AbortSignal.timeout(3_000), cache: "no-store",
    });
    if (r.status >= 500) return null;
    if (r.status >= 400) return false; // the status alone decides
    const out = await r.json().catch(() => null);
    return out?.ok === true && typeof out.alive === "boolean" ? out.alive : null;
  } catch { return null; }
}

// Shared across Next's separate bundles of this file.
const inFlight = ((globalThis as { __ailabsChecks?: Map<string, Promise<boolean>> }).__ailabsChecks ??= new Map());

/**
 * Call on every signed-in request whose session has a sid. False = the session is over.
 * A page and its layout ask at the same moment: they share one answer, so an ended session cannot draw half a page.
 */
export function ailabsSessionAlive(sid: string): Promise<boolean> {
  let check = inFlight.get(sid);
  if (!check) inFlight.set(sid, (check = checkSession(sid).finally(() => inFlight.delete(sid))));
  return check;
}

async function checkSession(sid: string): Promise<boolean> {
  const now = nowS();
  const [s] = await sql<{ until: number; checked_at: number; fail_since: number | null }>(
    "SELECT until, checked_at, fail_since FROM ailabs_sessions WHERE sid = $1", [sid]);
  if (!s) return false;
  if (now >= s.until || (s.fail_since !== null && now - s.fail_since > GRACE_S)) { await endAilabsSession(sid); return false; }
  if (!ailabsOn() || now - s.checked_at < CHECK_EVERY_S) return true;
  // Whoever moves checked_at does the asking, so two processes (a redeploy) still ask at most once a minute.
  const claimed = await sql("UPDATE ailabs_sessions SET checked_at = $2::float8 WHERE sid = $1 AND checked_at <= $3::float8 RETURNING sid", [sid, now, now - CHECK_EVERY_S]);
  if (!claimed.length) return true;
  const alive = await askAilabs(sid);
  if (alive === false) { await endAilabsSession(sid); return false; }
  // Grace counts from the FIRST failure; a good answer clears it.
  if (alive) await sql("UPDATE ailabs_sessions SET fail_since = NULL WHERE sid = $1", [sid]);
  else await sql("UPDATE ailabs_sessions SET fail_since = coalesce(fail_since, $2::float8) WHERE sid = $1", [sid, now]);
  return true;
}

export const endAilabsSession = (sid: string) => sql("DELETE FROM ailabs_sessions WHERE sid = $1", [sid]);

/** A form post from this site's own pages. */
export function sameSite(req: Request): boolean {
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  return !!origin && URL.canParse(origin) && new URL(origin).host === host;
}

/** Sign out: end this app's session, then the one AI Labs session. `sid` comes from the server's own session, never from the browser's word. */
export async function signOut(req: Request, sid: string | undefined, clear: string[], ownDoor = "/login"): Promise<Response> {
  if (!sameSite(req)) return new Response("Forbidden", { status: 403 });
  if (sid) await endAilabsSession(sid);
  return reply(303, { Location: sid ? `${AILABS}/auth/signout` : ownDoor }, clear);
}

// ---------- activity ----------
/** Email from our own users table or from AI Labs, never what someone typed. Never breaks the sign-in it records. */
export async function logSignin(email: string, action: string): Promise<void> {
  try {
    await sql("INSERT INTO signin_log (email, action) VALUES ($1, $2)", [email, action]);
    await sql("DELETE FROM signin_log WHERE at < now() - interval '180 days'");
  } catch (e) {
    console.error("[ailabs] activity row not written:", e instanceof Error ? e.message : e);
  }
}

/** GET /activity: sign-ins and the app's own change history. ACTIVITY_OWNERS only, matched on the email AI Labs verified. */
export async function activityPage(req: Request, sid: string | undefined): Promise<Response> {
  const [me] = sid ? await sql<{ email: string }>("SELECT email FROM ailabs_sessions WHERE sid = $1", [sid]) : [];
  const owners = (process.env.ACTIVITY_OWNERS ?? "").toLowerCase().split(",").map((s) => s.trim()).filter(Boolean);
  if (!me || !owners.includes(me.email)) return new Response("Not found", { status: 404 });
  const p = new URL(req.url).searchParams;
  const get = (k: string) => (p.get(k) ?? "").trim().slice(0, 100);
  const day = (k: string) => (/^\d{4}-\d{2}-\d{2}$/.test(get(k)) && !Number.isNaN(Date.parse(get(k))) ? get(k) : "");
  const f = { who: get("who"), q: get("q"), from: day("from"), to: day("to") };
  const page = Math.min(10_000, Math.max(1, Math.trunc(Number(get("page"))) || 1));
  const rows = await sql<{ at: string; who: string; action: string }>(
    `SELECT to_char(at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD HH24:MI') AS at, who, action FROM (${ACTIVITY_SQL}) a
     WHERE ($1::text = '' OR position(lower($1::text) in lower(who)) > 0) AND ($2::text = '' OR position(lower($2::text) in lower(action)) > 0)
       AND ($3::text = '' OR (at AT TIME ZONE 'Asia/Kolkata')::date >= nullif($3::text, '')::date)
       AND ($4::text = '' OR (at AT TIME ZONE 'Asia/Kolkata')::date <= nullif($4::text, '')::date)
     ORDER BY a.at DESC LIMIT 101 OFFSET $5::int`, [f.who, f.q, f.from, f.to, (page - 1) * 100]);
  const link = (n: number, label: string) => `<a href="${esc("/activity?" + new URLSearchParams({ ...f, page: String(n) }))}">${label}</a>`;
  const input = (k: keyof typeof f, label: string, type = "text") => `<label>${label} <input type="${type}" name="${k}" value="${esc(f[k])}"></label> `;
  return reply(200, { "Content-Type": "text/html; charset=utf-8" }, [],
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Activity · ${esc(APP_NAME)}</title>` +
    `<style>body{font:14px/1.5 system-ui,sans-serif;margin:2rem}td,th{text-align:left;padding:.3rem 1rem .3rem 0;border-bottom:1px solid #ddd;vertical-align:top}td:first-child{white-space:nowrap}</style>` +
    `<body><p><a href="/">${esc(APP_NAME)}</a></p><h1>Activity</h1><form>${input("who", "Person")}${input("q", "Text")}${input("from", "From", "date")}${input("to", "To", "date")}<button>Filter</button></form>` +
    `<table><thead><tr><th>When (IST)</th><th>Who</th><th>What</th></tr></thead><tbody>` +
    rows.slice(0, 100).map((r) => `<tr><td>${esc(r.at)}</td><td>${esc(r.who || "no matching account")}</td><td>${esc(r.action)}</td></tr>`).join("") +
    `</tbody></table><p>${page > 1 ? link(page - 1, "Newer") : ""} Page ${page} ${rows.length > 100 ? link(page + 1, "Older") : ""}</p></body></html>`);
}
