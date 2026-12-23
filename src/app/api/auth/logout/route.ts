import { NextResponse } from "next/server";
import { readCookie, signOut } from "@/lib/ailabs";
import { ailabsOn } from "@/lib/ailabs-switch";
import { readSession, SESSION_COOKIE } from "@/lib/session";

export async function POST(req: Request) {
  if (ailabsOn()) {
    const s = await readSession(readCookie(req, SESSION_COOKIE));
    return signOut(req, s?.sid, [`${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`], "/password-login?signedout=1");
  }
  // relative Location — see the note in ../login/route.ts
  const res = new NextResponse(null, { status: 303, headers: { Location: "/login?signedout=1" } });
  res.cookies.delete(SESSION_COOKIE);
  return res;
}
