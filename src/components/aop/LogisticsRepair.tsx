"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";
import { useToast } from "@/components/ui/client";
import { fmtDate } from "@/lib/dates";
import { inrFull } from "@/lib/format";
import type { RepairView } from "@/server/aop/lgRepair";

/** Check first, then correct. The latest correction can be undone until one of its rows changes. */
export function LogisticsRepair() {
  const [view, setView] = useState<RepairView>(), [error, setError] = useState<string>(), [pending, start] = useTransition();
  const toast = useToast(), router = useRouter();
  const post = (body: Record<string, unknown>, done?: string) => start(async () => {
    setError(undefined);
    const res = await fetch("/api/aop/logistics/repair", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    const j = await res?.json().catch(() => null);
    if (!res?.ok || !j) return setError(j?.error ?? "It didn't go through. Try again.");
    setView(j);
    if (done) { toast(done, "success"); router.refresh(); }
  });
  const n = view?.changes.length ?? 0;
  return (
    <div className="text-[12.5px]">
      <p className="mb-3 text-ink-3">Checking changes nothing. Billed amounts are never split or estimated, and AOP figures a person has edited are kept.</p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={pending} onClick={() => post({ action: "check" })}>{pending && !view ? "Checking…" : "Check stored labels"}</Button>
        {n > 0 && <Button size="sm" variant="primary" disabled={pending} onClick={() => post({ action: "apply", expected: n }, "Labels corrected")}>Correct {n} {n === 1 ? "row" : "rows"}</Button>}
        {view?.last && <Button size="sm" disabled={pending} onClick={() => post({ action: "undo", id: view.last!.id }, "Correction undone")}>Undo last correction</Button>}
        <a href="/api/aop/logistics/repair" download className="self-center text-[12.5px] text-ink-3 underline">Download B2B purpose mapping</a>
      </div>
      <div aria-live="polite">
        {error && <p className="mt-2 text-bad">{error}</p>}
        {view && <div className="mt-3 space-y-3">
          {view.last && <p className="text-ink-3">Last correction: {view.last.changes} rows, {fmtDate(view.last.at)}{view.last.by && ` by ${view.last.by}`}.</p>}
          {n ? <ul className="list-disc space-y-1 pl-4">{view.changes.map((c, i) => <li key={i}>{c.what}</li>)}</ul> : <p className="text-ok">No stored label needs correcting.</p>}
          {view.open.length > 0 && <div className="overflow-x-auto"><table className="table-base min-w-[640px]">
            <thead><tr><th>Still open</th><th className="text-right">Rows</th><th className="text-right">Billed</th><th>What it needs</th></tr></thead>
            <tbody>{view.open.map((o) => <tr key={o.what}><td>{o.what}</td><td className="text-right tabular">{o.rows.toLocaleString("en-IN")}</td><td className="whitespace-nowrap text-right tabular">{o.amount == null ? "—" : inrFull(o.amount)}</td><td className="text-ink-3">{o.next}</td></tr>)}</tbody>
          </table></div>}
        </div>}
      </div>
    </div>
  );
}
