import Link from "next/link";
import { entitledUser } from "@/server/auth/grants";
import { monthHistory } from "@/server/wcm/dayCost";
import { monLabel } from "@/server/aop/calc";
import { today, addMonths, monthStart } from "@/lib/dates";

export async function UnitCostStrip({ month = addMonths(monthStart(today()), -1) }: { month?: string }) {
  if (!(await entitledUser("cost_control"))) return null;
  const booked = (await monthHistory()).find((h) => h.month === month);
  const format = (n?: number | null) => n == null ? "not booked" : `₹${n.toFixed(2)}`;
  return <section className="card my-4 flex flex-wrap gap-4 p-4 text-sm">
    <strong>{monLabel(month)} · All India</strong>
    <Link href={`/functions/logistics?month=${month}`}>B2C courier cost per forward AWB · {format(booked?.cpsB2c)}</Link>
    <Link href={`/functions/cost?month=${month}`}>B2B fulfilment per unit · {format(booked?.cpuB2b)}</Link>
  </section>;
}
