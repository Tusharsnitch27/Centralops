import { OverviewTrend, type TrendPoint } from "./OverviewTrend";
import { fmtDate, fmtMonth } from "@/lib/dates";
import { perTxn, sumAll } from "@/server/functions/overviewMath";
import type { DodData } from "@/server/functions/dayOnDay";
import type { FnKey, FnMode } from "@/server/functions/types";

/** An owner's workstreams together, by day or month. A day counts only when every workstream has attendance, a rate and volume; a month with gaps is marked partial.
 *  People planned show only when every counted day has a projection, so the two lines cover the same days. */
export function OwnerTrend({ daily, functions, mode }: { daily: DodData; functions: FnKey[]; mode: FnMode }) {
  const keys = [...new Set(daily.days.map((d) => (mode === "day" ? d : d.slice(0, 7))))];
  const data: TrendPoint[] = keys.map((key) => {
    const ds = daily.days.filter((d) => d.startsWith(key)), cells = (d: string) => functions.map((fn) => daily.rows[d]![fn]);
    const ok = ds.filter((d) => cells(d).every((c) => c.heads != null && c.cost != null && c.txn != null)), on = ok.flatMap(cells);
    const heads = sumAll(on.map((c) => c.heads)), plan = sumAll(on.map((c) => c.planHeads)), txn = sumAll(on.map((c) => c.txn));
    return { label: mode === "day" ? fmtDate(key) : fmtMonth(`${key}-01`), txn, heads: heads == null ? null : heads / ok.length, plan: plan == null ? null : plan / ok.length, partial: ok.length < ds.length, perTxn: perTxn(sumAll(on.map((c) => c.cost)), txn) };
  });
  return <section aria-label="Trend" className="card mb-3 px-4 py-3"><OverviewTrend data={data} /></section>;
}
