import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getUser } from "@/server/auth";
import { exchangeCode, googleProfile, saveGoogleTokens } from "@/server/integrations/google";
import { ailabsOn } from "@/lib/ailabs-switch";
import { safeNext, secureCookies, SESSION_COOKIE, SESSION_SECONDS, signSession } from "@/lib/session";
import { googleSignIn } from "@/server/auth/google";
import { logActivity } from "@/server/core/activity";
import { syncCalendar } from "@/server/meetings/calendarSync";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const jar = await cookies();
  let state: { nonce: string; mode: "connect" | "signin"; next: string } | null = null;
  try { state = JSON.parse(jar.get("co_oauth")?.value ?? "null"); } catch { state = null; }
  const fail = (path: string) => { const r = NextResponse.redirect(new URL(path, req.url)); r.cookies.delete("co_oauth"); return r; };
  if (state?.mode === "signin" && ailabsOn()) return new NextResponse("Not found", { status: 404 }); // sign-in is AI Labs only; connecting a calendar still works
  if (state?.mode === "signin") return signIn(req, url, state, state.nonce === url.searchParams.get("state"));
  if (!state || state.nonce !== url.searchParams.get("state") || !url.searchParams.get("code")) return fail("/integrations?error=google");

  try {
    const tokens = await exchangeCode(url.searchParams.get("code")!);
    const profile = await googleProfile(tokens.access_token);
    const email = profile.email.toLowerCase();

    const u = await getUser();
    if (!u) return fail("/login");
    await saveGoogleTokens(u.id, email, tokens);
    await logActivity({ actorId: u.id, entityType: "integration", entityId: null, action: "connected", summary: `Google Calendar (${email})` });
    // first import right away so meetings show up on landing; failures surface on the integrations card
    await syncCalendar(u.id).catch((e) => console.error("[google] initial sync failed", e));
    const r = NextResponse.redirect(new URL(`${safeNext(state.next)}?connected=google`, req.url));
    r.cookies.delete("co_oauth");
    return r;
  } catch (e) {
    console.error("[google] callback failed", e);
    return fail("/integrations?error=google");
  }
}

/** Sign in with Google: a verified @snitch.com address only; who it becomes is decided in server/auth/google.ts. */
async function signIn(req: Request, url: URL, state: { next: string }, stateOk: boolean) {
  const next = safeNext(state.next);
  // relative Location: behind Coolify's proxy req.url carries the internal host (0.0.0.0:3000)
  const go = (path: string) => { const r = new NextResponse(null, { status: 303, headers: { Location: path } }); r.cookies.delete("co_oauth"); return r; };
  const back = (error: string) => go(`/login?error=${error}&next=${encodeURIComponent(next)}`);
  if (!stateOk || !url.searchParams.get("code")) return back(url.searchParams.get("error") === "access_denied" ? "google_cancelled" : "google");
  try {
    const tokens = await exchangeCode(url.searchParams.get("code")!);
    const profile = await googleProfile(tokens.access_token);
    const email = (profile.email ?? "").trim().toLowerCase();
    // hd is only a hint to Google's chooser: the domain and the verified flag are enforced here
    if (profile.email_verified !== true || !email.endsWith("@snitch.com")) {
      console.warn(`[auth] google sign-in refused (domain / unverified): ${email || "<no email>"}`);
      return back("google_domain");
    }
    const u = await googleSignIn(email, profile.name ?? "");
    if ("error" in u) return back(u.error === "denied" ? "denied" : "google");
    const res = go(`/api/auth/check?next=${encodeURIComponent(next)}`);
    res.cookies.set(SESSION_COOKIE, await signSession({ uid: u.id, name: u.name }), { httpOnly: true, sameSite: "lax", secure: secureCookies(req), path: "/", maxAge: SESSION_SECONDS });
    return res;
  } catch (e) {
    console.error("[auth] google sign-in failed:", e instanceof Error ? e.message : e);
    return back("google");
  }
}
