import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { canManage, getUser } from "@/server/auth";
import { checkLogistics, loadLogistics, type Control } from "@/server/aop/lgImport";

// Logistics working-file upload: POST multipart (kind, file) with check=1 → what the file would replace, nothing kept; without it → replaces the included months. seen = the stored figures that check showed. Admins / PMs only.
const deny = (msg: string, status = 400) => NextResponse.json({ error: msg }, { status });

export async function POST(req: Request) {
  const u = await getUser();
  if (!u) return deny("Not signed in", 401);
  if (!canManage(u)) return deny("Only admins and PMs can load logistics working files", 403);
  const form = await req.formData().catch(() => null);
  const kind = form?.get("kind"), file = form?.get("file");
  if (kind !== "b2c" && kind !== "b2b" && kind !== "rvp" && kind !== "b2ccat") return deny("Say which file this is (B2C partner file, B2B LR file, B2B RVP & MP file or courier cost by package CSV)");
  if (!file || typeof file === "string") return deny("Choose the file");
  if (kind === "b2ccat" ? !/\.csv$/i.test(file.name) : !/\.xlsx$/i.test(file.name)) return deny(kind === "b2ccat" ? "Upload the .csv that scripts/courier-category.mjs wrote" : "Upload the .xlsx working file");
  if (file.size > 25 * 1024 * 1024) return deny("File is larger than 25 MB");
  try {
    const buf = await file.arrayBuffer();
    if (form?.get("check")) return NextResponse.json(await checkLogistics(u.id, kind, file.name, buf));
    const seen = form?.get("seen");
    if (typeof seen !== "string") return deny("Check the file before replacing its months");
    const r = await loadLogistics(u.id, kind, file.name, buf, JSON.parse(seen) as Control[]);
    revalidatePath("/aop", "layout");
    revalidatePath("/functions", "layout");
    return NextResponse.json(r);
  } catch (e) {
    return deny(`Nothing was loaded. ${e instanceof Error ? e.message : "unknown error"}`);
  }
}
