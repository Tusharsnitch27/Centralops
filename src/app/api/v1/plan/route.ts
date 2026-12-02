import { NextResponse } from "next/server";
import { addDays, today } from "@/lib/dates";
import { planFor } from "@/server/functions/dayOnDay";
import { planAuth } from "@/server/functions/planMath";

// Heads needed per department for the warehouse attendance app (server-to-server, bearer token, no session).
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const H = { "Cache-Control": "no-store" };
const fail = (error: string, status: number) => NextResponse.json({ error }, { status, headers: H });

export async function GET(req: Request) {
  if (!planAuth(req.headers.get("authorization"), process.env.CENTRALOPS_PLAN_TOKEN)) return new NextResponse(null, { status: 401, headers: H });
  const q = new URL(req.url).searchParams;
  const site = q.get("site");
  if (site !== "South" && site !== "North") return fail("site must be South or North", 400);
  const day = q.get("day") ?? "";
  const t = today();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || (day !== t && day !== addDays(t, 1))) return fail("day must be today or tomorrow (YYYY-MM-DD, IST)", 400);
  const rows = (await planFor(site, day)).map((r) => ({ ...r, needed: r.needed == null ? null : Math.round(r.needed * 10) / 10 }));
  return NextResponse.json({ site, day, rows }, { headers: H });
}
