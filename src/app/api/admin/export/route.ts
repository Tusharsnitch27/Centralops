import { NextResponse } from "next/server";
import { requireUser } from "@/server/auth";
import { q } from "@/server/db";
import { canCostControl, canPackagingStock } from "@/server/auth/grants";

/** Payroll- and packaging-bearing tables, exported only to admins who also hold Cost Control: pkg_* (packaging rates, usage, monthly ₹),
 *  wcm_mp_rate (salary master behind Cost Control's ₹ per head-day), aop_proc_norms / aop_proc_monthly (₹ salary per head). */
const COST_TABLE = (t: string) => t.startsWith("pkg_") || ["wcm_mp_rate", "aop_proc_norms", "aop_proc_monthly"].includes(t);
/** Packaging stock tables (counts, vendor rates, approved orders), exported only to admins who also hold packaging_stock. */
const PSTOCK_TABLE = (t: string) => t.startsWith("pstock_");

export const dynamic = "force-dynamic";

/**
 * Admin: download everything in the database as one JSON file (every table, every row) — a manual safety copy
 * on top of Coolify's scheduled Postgres backups. Password hashes and session secrets are left out; COST_TABLE tables unless the admin holds Cost Control, PSTOCK_TABLE unless packaging_stock.
 */
export async function GET() {
  const u = await requireUser();
  if (u.role !== "admin") return NextResponse.json({ error: "Admins only" }, { status: 403 });
  const [cost, pstock] = await Promise.all([canCostControl(u), canPackagingStock(u)]);
  const all = (await q<{ t: string }>(`select table_name as t from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by 1`)).map((r) => r.t);
  const tables = all.filter((t) => (cost || !COST_TABLE(t)) && (pstock || !PSTOCK_TABLE(t)));
  const withheld = all.filter((t) => !tables.includes(t) && COST_TABLE(t)), withheldPstock = all.filter((t) => !tables.includes(t) && PSTOCK_TABLE(t));
  const out: Record<string, unknown[]> = {};
  for (const t of tables) {
    const rows = await q<Record<string, unknown>>(`select * from "${t.replace(/"/g, "")}"`);
    out[t] = rows.map((r) => { const { password_hash: _p, ...rest } = r; return t === "app_settings" && /secret|token|password/i.test(String(rest.key)) ? { ...rest, value: "(hidden)" } : rest; });
  }
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
  return new NextResponse(JSON.stringify({ exported_at: new Date().toISOString(), by: u.email ?? u.id, ...(withheld.length ? { withheld_no_cost_control: withheld } : {}), ...(withheldPstock.length ? { withheld_no_packaging_stock: withheldPstock } : {}), tables: out }, null, 1), {
    headers: { "content-type": "application/json", "content-disposition": `attachment; filename="central-ops-backup-${stamp}.json"` },
  });
}
