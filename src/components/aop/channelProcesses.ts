import type { AttributionRow } from "@/server/aop/processingTypes";

export interface SiteCost { amount: number; units: number | null }
export interface ProcessCost { label: string; South: SiteCost | null; North: SiteCost | null; amount: number }

/** What a warehouse cost row is for. Returns and forward stages share names (Processing, Receiving), so returns say so; booked site heads fold into one line (the heads are in the AOP ledger). */
const labelOf = (r: AttributionRow) => {
  const [first = "", second = ""] = r.key.split(" · ");
  if (/· booked$/.test(r.key)) return "Rent, utilities, security and other site costs";
  if (/ heads$/.test(first)) return `${first.replace(/ heads$/, "")} staff`;
  if (/Returns/.test(first)) return `Returns · ${r.process}`;
  return r.channel === "Shared" && second ? `${first} · ${second}` : r.process;
};

/** One channel's warehouse cost by process, South and North apart. Units null = that process has no volume measure at the site. */
export function channelProcesses(rows: AttributionRow[]): ProcessCost[] {
  const out = new Map<string, ProcessCost>();
  for (const r of rows) {
    if (r.warehouse !== "South" && r.warehouse !== "North") continue;
    const label = labelOf(r), p = out.get(label) ?? { label, South: null, North: null, amount: 0 }, s = p[r.warehouse] ?? { amount: 0, units: null };
    s.amount += r.amount;
    if (r.units != null) s.units = Math.max(s.units ?? 0, r.units); // the rows of one process repeat its volume
    p[r.warehouse] = s; p.amount += r.amount;
    out.set(label, p);
  }
  return [...out.values()].sort((a, b) => b.amount - a.amount);
}
