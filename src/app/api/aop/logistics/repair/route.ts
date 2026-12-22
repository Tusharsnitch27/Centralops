import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { canManage, getUser } from "@/server/auth";
import { applyRepair, checkRepair, purposeRows, undoRepair } from "@/server/aop/lgRepair";

// Stored logistics labels: GET = the B2B label mapping as CSV; POST action=check (keeps nothing) | apply | undo. Admins / PMs only.
const deny = (msg: string, status = 400) => NextResponse.json({ error: msg }, { status });
const guard = async () => { const u = await getUser(); return !u ? deny("Not signed in", 401) : !canManage(u) ? deny("Only admins and PMs can correct logistics data", 403) : u; };
/** Text cells open as text in Excel, never as a formula. */
const csv = (v: unknown) => { const s = v == null ? "" : String(v); return `"${(typeof v === "string" && /^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replaceAll('"', '""')}"`; };

export async function GET() {
  const u = await guard();
  if (u instanceof NextResponse) return u;
  const rows = await purposeRows(), head = ["month", "site", "partner", "type", "category", "purpose", "mode", "lrs", "unpriced", "freight"] as const;
  return new NextResponse(["Month,Site,Carrier,Type (as stored),Dispatch category (as stored),Purpose,Mode,LRs,LRs with no freight,Freight ₹", ...rows.map((r) => head.map((h) => csv(r[h])).join(","))].join("\n"),
    { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="b2b-purpose-mapping.csv"', "cache-control": "no-store" } });
}

export async function POST(req: Request) {
  const u = await guard();
  if (u instanceof NextResponse) return u;
  const b = await req.json().catch(() => null) as { action?: string; expected?: number; id?: string } | null;
  try {
    if (b?.action === "apply" && typeof b.expected === "number") await applyRepair(u.id, b.expected);
    else if (b?.action === "undo" && typeof b.id === "string") await undoRepair(u.id, b.id);
    else if (b?.action !== "check") return deny("Unknown action");
    if (b.action !== "check") { revalidatePath("/aop", "layout"); revalidatePath("/functions", "layout"); }
    return NextResponse.json(await checkRepair());
  } catch (e) { return deny(e instanceof Error ? e.message : "It didn't go through"); }
}
