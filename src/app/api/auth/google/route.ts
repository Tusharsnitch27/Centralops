import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { googleAuthUrl, googleConfigured } from "@/server/integrations/google";
import { ailabsOn } from "@/lib/ailabs-switch";
import { safeNext, secureCookies } from "@/lib/session";

// Login page → "Sign in with Google". Comes back through /api/integrations/google/callback (the one registered redirect URI).
export async function GET(req: Request) {
  if (ailabsOn()) return new NextResponse("Not found", { status: 404 }); // this app's own Google door is closed
  const next = safeNext(new URL(req.url).searchParams.get("next"));
  // relative Location: behind Coolify's proxy req.url carries the internal host
  if (!googleConfigured()) return new NextResponse(null, { status: 303, headers: { Location: `/login?error=google_off&next=${encodeURIComponent(next)}` } });
  const nonce = randomBytes(16).toString("base64url");
  const res = NextResponse.redirect(googleAuthUrl(nonce, undefined, true));
  res.cookies.set("co_oauth", JSON.stringify({ nonce, mode: "signin", next }), { httpOnly: true, sameSite: "lax", secure: secureCookies(req), path: "/", maxAge: 600 });
  return res;
}
