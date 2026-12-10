import { NextResponse } from "next/server";
import { entitledUser } from "@/server/auth/grants";
import { one } from "@/server/db";
import { loadStock, orderCsv, type Approved } from "@/server/packagingStock/data";

export const dynamic = "force-dynamic";

/** CSV of one vendor's current draft (?vendor=) or an approved order (?order=). Packaging stock entitlement only; admins get no bypass. */
export async function GET(req: Request) {
  if (!(await entitledUser("packaging_stock"))) return NextResponse.json({ error: "No access to Packaging stock" }, { status: 403 });
  const sp = new URL(req.url).searchParams, id = Number(sp.get("order")), vendor = sp.get("vendor");
  let csv: string, name: string;
  if (Number.isInteger(id) && id > 0) {
    const o = await one<Approved>(`select o.id, o.vendor, o.lines, o.total, o.approved_on::text, u.name as approver from pstock_orders o left join users u on u.id = o.approved_by where o.id = $1`, [id]);
    if (!o) return NextResponse.json({ error: "Order not found" }, { status: 404 });
    csv = orderCsv(o.vendor, o.lines, { by: o.approver, on: o.approved_on }); name = `${o.vendor}-approved-${o.approved_on}`;
  } else if (vendor) {
    const d = (await loadStock()).drafts.find((x) => x.vendor === vendor);
    if (!d) return NextResponse.json({ error: "No draft for that vendor" }, { status: 404 });
    csv = orderCsv(d.vendor, d.lines); name = `${d.vendor}-draft`;
  } else return NextResponse.json({ error: "Pass ?vendor= or ?order=" }, { status: 400 });
  return new NextResponse(csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="packaging-${name.replace(/[^\w.-]+/g, "_")}.csv"` } });
}
