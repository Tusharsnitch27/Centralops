import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { canManage, getUser } from "@/server/auth";
import { checkWorkbook, saveExplanations } from "@/server/aop/lgChecks";

// Bill checks: GET ?month=YYYY-MM-01 → the month's workbook; POST multipart (file) → keeps the explanations in it. Admins / PMs only: it holds LR and AWB rows.
const deny = (msg: string, status = 400) => NextResponse.json({ error: msg }, { status });
const refuse = async () => { const u = await getUser(); return !u ? deny("Not signed in", 401) : !canManage(u) ? deny("Only admins and PMs can use bill checks", 403) : u; };

export async function GET(req: Request) {
  const u = await refuse();
  if (u instanceof NextResponse) return u;
  const month = new URL(req.url).searchParams.get("month") ?? "";
  if (!/^\d{4}-(0[1-9]|1[0-2])-01$/.test(month)) return deny("Choose a month");
  const buf = await checkWorkbook(month);
  if (!buf) return deny("No bills are loaded for that month", 404);
  return new NextResponse(new Uint8Array(buf), { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="bill-checks-${month.slice(0, 7)}.xlsx"`, "Cache-Control": "no-store" } });
}

export async function POST(req: Request) {
  const u = await refuse();
  if (u instanceof NextResponse) return u;
  const file = (await req.formData().catch(() => null))?.get("file");
  if (!file || typeof file === "string" || !/\.xlsx$/i.test(file.name)) return deny("Upload the .xlsx workbook downloaded from Bill checks");
  if (file.size > 25 * 1024 * 1024) return deny("File is larger than 25 MB");
  try {
    const r = await saveExplanations(u.id, file.name, await file.arrayBuffer());
    revalidatePath("/aop/data");
    return NextResponse.json(r);
  } catch (e) {
    return deny(`Nothing was saved. ${e instanceof Error ? e.message : "unknown error"}`);
  }
}
