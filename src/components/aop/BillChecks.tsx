"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { fmtMonth } from "@/lib/dates";

const n = (v: number) => v.toLocaleString("en-IN");
/** Send a month's open questions to Logistics as a workbook, and take the explanations back. */
export function BillChecks({ months }: { months: { month: string; total: number; explained: number; resolved: number }[] }) {
  const [msg, setMsg] = useState<{ bad: boolean; text: string }>(), [pending, start] = useTransition(), router = useRouter();
  const send = (file: File) => start(async () => {
    const body = new FormData(); body.set("file", file); setMsg(undefined);
    const res = await fetch("/api/aop/logistics/checks", { method: "POST", body }).catch(() => null), j = await res?.json().catch(() => null);
    if (!res?.ok || !j) return setMsg({ bad: true, text: j?.error ?? "The upload didn't go through. Try again." });
    setMsg({ bad: false, text: `${n(j.saved)} ${j.saved === 1 ? "explanation" : "explanations"} saved, ${n(j.resolved)} resolved.${j.gone ? ` ${n(j.gone)} skipped: those checks are no longer open.` : ""}` });
    router.refresh();
  });
  return (
    <div>
      <p className="mb-3 text-[12.5px] text-ink-3">Download a month, have Logistics fill in the explanations, then upload the same file. It holds the open questions, every B2B LR, and the pickups of couriers whose forward bill is missing or short. Explanations don’t change billed figures.</p>
      <div className="overflow-x-auto"><table className="table-base min-w-[560px]">
        <thead><tr><th>Bill month</th><th className="text-right">Checks</th><th className="text-right">Explained</th><th className="text-right">Resolved</th><th className="text-right">Still open</th><th /></tr></thead>
        <tbody>{months.map((m) => <tr key={m.month}><td className="font-medium">{fmtMonth(m.month)}</td><td className="text-right tabular">{n(m.total)}</td><td className="text-right tabular">{n(m.explained)}</td><td className="text-right tabular">{n(m.resolved)}</td><td className="text-right tabular">{n(m.total - m.resolved)}</td>
          <td className="text-right"><a href={`/api/aop/logistics/checks?month=${m.month}`} download aria-label={`Download ${fmtMonth(m.month)} bill checks`} className="font-medium text-accent-ink hover:underline">Download</a></td></tr>)}</tbody>
      </table></div>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5"><label htmlFor="bill-checks-file" className="text-[13px] font-medium">Upload explanations</label>
        <input id="bill-checks-file" type="file" accept=".xlsx" disabled={pending} className="max-w-full text-[12px]" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) send(f); }} /></div>
      <p aria-live="polite" className={`mt-2 text-[12.5px] ${msg?.bad ? "text-bad" : "text-ink-2"}`}>{pending ? "Reading the file…" : msg?.text}</p>
    </div>
  );
}
