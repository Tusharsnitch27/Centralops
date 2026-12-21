import Link from "next/link";
import { entitledUser } from "@/server/auth/grants";
import { monthHistory } from "@/server/wcm/dayCost";
import { b2cRows } from "@/server/aop/lgAnalysis";
import { monLabel } from "@/server/aop/calc";
import { today } from "@/lib/dates";
import { addMonths, monthStart } from "@/lib/dates";

export async function UnitCostStrip({ month = addMonths(monthStart(today()), -1) }: { month?: string }) {
  if (!(await entitledUser("cost_control"))) return null;
  const [bills, history] = await Promise.all([b2cRows([month]), monthHistory()]);
  const billed = bills.reduce((sum, r) => sum + r.cost, 0);
  const forward = bills.filter((r) => r.type === "FWD").reduce((sum, r) => sum + r.awbs, 0);
  const booked = history.find((h) => h.month === month && h.complete);
  const format = (n?: number | null) => n == null ? "not booked" : `₹${n.toFixed(2)}`;
  return <section className="card my-4 flex flex-wrap gap-4 p-4 text-sm">
    <strong>{monLabel(month)} · All India</strong>
    <Link href={`/functions/logistics?month=${month}`}>B2C courier cost per forward AWB · {format(forward ? billed / forward : null)}</Link>
    <Link href={`/functions/cost?month=${month}`}>B2B fulfilment per unit · {format(booked?.cpuB2b)}</Link>
  </section>;
}
