import { NextResponse, type NextRequest } from "next/server";
import { ailabsOn, PATH_HEADER } from "@/lib/ailabs-switch";
import { readSession, SESSION_COOKIE } from "@/lib/session";

// Fast gate: every page/API needs a valid signed session. Roles/permissions are enforced server-side.
const withPath = (req: NextRequest) => {
  const h = new Headers(req.headers);
  h.set("x-pathname", req.nextUrl.pathname);
  if (ailabsOn()) h.set(PATH_HEADER, req.nextUrl.pathname + req.nextUrl.search);
  return NextResponse.next({ request: { headers: h } });
};

export async function proxy(req: NextRequest) {
  if (process.env.AUTH_MODE === "dev" && process.env.NODE_ENV !== "production") return withPath(req);
  const session = await readSession(req.cookies.get(SESSION_COOKIE)?.value);
  if (session) return withPath(req);
  if (req.nextUrl.pathname.startsWith("/api/")) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  // absolute URL on the PUBLIC host: behind Coolify's proxy req.url can carry the container address (0.0.0.0:3000)
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? req.nextUrl.host;
  const proto = req.headers.get("x-forwarded-proto")?.split(",")[0].trim() ?? req.nextUrl.protocol.replace(":", "");
  return NextResponse.redirect(new URL(`/login?next=${encodeURIComponent(req.nextUrl.pathname + req.nextUrl.search)}`, `${proto}://${host}`));
}

export const config = {
  matcher: ["/((?!login|password-login|auth/ailabs|api/auth|api/health|api/cron|api/v1/plan$|api/integrations/google/callback|_next/static|_next/image|favicon.ico|icon.svg).*)"],
};
