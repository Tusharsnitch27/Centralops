import Link from "next/link";
import { n0 } from "@/components/aop/processing/bits";
import { heads1 as hc } from "@/lib/format";
import { FN } from "@/server/functions/types";
import type { DodCell, DodData } from "@/server/functions/dayOnDay";
import type { Key } from "@/server/functions/costBase";
import { fmtDate } from "@/lib/dates";
import { fnHref, type FnQuery } from "@/lib/functions";
import { cn } from "@/lib/cn";

export type DodMode = "cost" | "heads" | "item";
export const parseDod = (v?: string): DodMode => (v === "heads" || v === "item" ? v : "cost");
const MODES: { k: DodMode; label: string }[] = [{ k: "cost", label: "₹" }, { k: "heads", label: "Staff" }, { k: "item", label: "₹ per item" }];
const COLS: { k: Key; label: string }[] = [...(Object.keys(FN) as (keyof typeof FN)[]).map((k) => ({ k: k as Key, label: FN[k].label })), { k: "support", label: "Support" }, { k: "total", label: "Total" }];

const k1 = (v: number | null) => (v == null ? "—" : Math.abs(v) >= 1000 ? `₹${(v / 1000).toFixed(1)}k` : `₹${Math.round(v)}`);
const show = (c: DodCell, m: DodMode) => (m === "heads" ? hc(c.heads) : m === "item" ? (c.perTxn == null ? "—" : `₹${c.perTxn.toFixed(2)}`) : k1(c.cost));
/** (actual − needed) ÷ needed on the shown measure (₹ per item is tinted on ₹, its needed figure being a cost). */
const over = (c: DodCell, m: DodMode) => {
  const [a, i] = m === "heads" ? [c.heads, c.neededHeads] : [c.cost, c.neededCost];
  return a == null || i == null || i <= 0 ? null : (a - i) / i;
};
const full = (v: number | null) => (v == null ? "—" : `₹${Math.round(v).toLocaleString("en-IN")}`);
const tip = (c: DodCell, m: DodMode) => c.neededCost == null && c.neededHeads == null ? "Staff needed not known (no target or no volume)"
  : m === "item" ? `${c.perTxn == null ? "—" : `₹${c.perTxn.toFixed(2)}`} · needed ${c.neededCost == null || !c.txn ? "—" : `₹${(c.neededCost / c.txn).toFixed(2)}`} per item`
  : `${m === "heads" ? `${hc(c.heads)} staff` : full(c.cost)} · needed ${m === "heads" ? `${hc(c.neededHeads)} staff` : `${full(c.neededCost)} · ${hc(c.neededHeads)} staff`}`;
const tint = (r: number | null) => (r == null || r <= 0 ? "" : r <= 0.15 ? "bg-warn-soft" : "bg-bad-soft");

/** Day on day: the selected days, newest first, actual per function with a tint for how far it ran over its needed heads; plan line for the latest day with attendance. */
export function DayOnDay({ d, q, mode, plan }: { d: DodData; q: FnQuery & { site: NonNullable<FnQuery["site"]> }; mode: DodMode; plan: { day: string; depts: { dept: string; present: number | null; plan: number | null }[] } | null }) {
  const deploys = (day: string) => d.deploys.filter((x) => x.day === day).map((x) => `${Math.round(x.heads)} ${x.fromDept} → ${x.toDept}${q.site === "Both" ? ` (${x.site})` : ""}`);
  return (
    <div className="px-4 py-3">
      <div className="mb-2 flex flex-wrap items-center gap-3">
        <div className="seg" role="group" aria-label="Show">
          {MODES.map((m) => <Link key={m.k} href={fnHref(null, { ...q, dod: m.k }).replace("/functions", "/functions/detail")} scroll={false} data-on={m.k === mode} className="seg-item">{m.label}</Link>)}
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="table-base w-full text-[12px]">
          <thead><tr><th className="sticky left-0 bg-surface">Day</th>{COLS.map((c) => <th key={c.k} className="text-right">{c.label}</th>)}</tr></thead>
          <tbody>
            {[...d.days].reverse().map((day) => {
              const dep = deploys(day);
              return (
                <tr key={day}>
                  <td className="sticky left-0 whitespace-nowrap bg-surface" title={dep.join("\n") || undefined}>{fmtDate(day)}{dep.length > 0 && <span role="img" aria-label={`Deployments: ${dep.join(", ")}`} className="ml-1 inline-block size-1.5 rounded-full bg-accent align-middle" />}</td>
                  {COLS.map(({ k }) => {
                    const c = d.rows[day]![k], r = over(c, mode);
                    return (
                      <td key={k} className={cn("text-right tabular", k === "total" && "font-medium", tint(r), r != null && r > 0.15 && "font-medium text-bad")}
                        title={tip(c, mode) + (r != null && r > 0 ? ` · +${Math.round(100 * r)} % over needed` : "")}>{show(c, mode)}</td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {plan && (
        <p className="mt-2 text-[12px] text-ink-3">
          {fmtDate(plan.day)} · staff present / planned:{" "}
          {plan.depts.map((x, i) => (
            <span key={x.dept} className={x.present != null && x.plan != null && x.present < x.plan ? "text-bad" : undefined}>{i > 0 && " · "}{x.dept} {n0(x.present)} / {hc(x.plan)}</span>
          ))}
        </p>
      )}
    </div>
  );
}
