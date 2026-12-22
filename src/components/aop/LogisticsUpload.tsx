"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";
import { useToast } from "@/components/ui/client";
import { fmtMonth } from "@/lib/dates";

import type { loadLogistics } from "@/server/aop/lgImport";

type Result = Awaited<ReturnType<typeof loadLogistics>>;
type Kind = "b2c" | "b2b" | "rvp" | "b2ccat";
const rs = (v: number | null | undefined) => (v == null ? "—" : `${v < 0 ? "−" : ""}₹${Math.abs(v).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`);
const n = (v: number) => v.toLocaleString("en-IN");
const many = (k: number, one: string, more: string) => `${n(k)} ${k === 1 ? one : more}`;
const months = (r: Result) => r.controls.map((c) => fmtMonth(c.period)).join(", ");

const FILES: { kind: Kind; label: string; accept: string; format: string }[] = [
  { kind: "b2c", label: "B2C courier bills", accept: ".xlsx", format: "Excel (.xlsx) with a RAW sheet: Month, Courier, Shipment Type (FWD, RTO, DTO, or OTHER for fees), AWB No, Billed Cost, Quantity. A Delhivery Heavy sheet lists shipments awaiting an invoice" },
  { kind: "b2b", label: "B2B freight by LR", accept: ".xlsx", format: "Excel (.xlsx) with a DATA sheet, one row per LR: Month, Partner, LR, Box, QTY, Facility, Store, Charged Weight, Freight Charged. BLR Own vehicle and Held and coverage sheets are optional" },
  { kind: "rvp", label: "Store returns and marketplace trucks", accept: ".xlsx", format: "Excel (.xlsx) with a Summary sheet: one block per carrier, flow and direction, one row per month" },
  { kind: "b2ccat", label: "B2C courier cost by category", accept: ".csv", format: "The CSV made by scripts/courier-category.mjs: month, channel, courier, group, shipments, cost" },
];

/** Choosing a file checks it; months are replaced only after the person sees what changes. */
export function LogisticsUpload({ loaded }: { loaded: Record<Kind, string | null> }) {
  const [state, setState] = useState<{ kind: Kind; file: File; result: Result; done: boolean }>();
  const [busy, setBusy] = useState<Kind>();
  const [error, setError] = useState<{ kind: Kind; text: string }>();
  const [pending, start] = useTransition();
  const toast = useToast(), router = useRouter();
  const post = (kind: Kind, file: File, extra: [string, string]) => start(async () => {
    const body = new FormData(); body.set("kind", kind); body.set("file", file); body.set(...extra);
    setBusy(kind); setError(undefined);
    const res = await fetch("/api/aop/logistics", { method: "POST", body }).catch(() => null);
    const j = await res?.json().catch(() => null);
    setBusy(undefined);
    if (!res?.ok || !j) { setState(undefined); return setError({ kind, text: j?.error ?? "The upload didn't go through. Try again." }); }
    const done = extra[0] === "seen";
    setState({ kind, file, result: j, done });
    if (done) { toast(`${months(j)} replaced`, "success"); router.refresh(); }
  });
  return (
    <div>
      <p className="mb-3 text-[12.5px] text-ink-3">Choose a file to check it. Nothing is saved until you replace the months. Each file must hold every partner for its months, because those months are replaced in full. Use billed amounts before credit notes.</p>
      <ul className="divide-y divide-line">
        {FILES.map((f) => { const on = state?.kind === f.kind ? state : undefined;
          return (
            <li key={f.kind} className="py-3">
              <div className="grid gap-x-4 gap-y-1.5 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
                <div className="min-w-0"><p className="text-[13px] font-medium text-ink" id={`lg-${f.kind}`}>{f.label}</p>
                  <p className="text-[12px] text-ink-3" id={`lg-${f.kind}-format`}>{f.format}</p>
                  <p className="mt-0.5 break-words text-[11.5px] text-ink-4">{loaded[f.kind] ? `Last file: ${loaded[f.kind]!.split(" · ")[0]}` : "No file loaded yet"}</p></div>
                <input type="file" accept={f.accept} aria-labelledby={`lg-${f.kind}`} aria-describedby={`lg-${f.kind}-format`} disabled={pending} className="max-w-full text-[12px]"
                  onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) { setState(undefined); post(f.kind, file, ["check", "1"]); } }} />
              </div>
              <div aria-live="polite">
                {busy === f.kind && <p className="mt-2 text-[12.5px] text-ink-3">{on ? "Replacing…" : "Checking the file…"}</p>}
                {error?.kind === f.kind && <p className="mt-2 text-[12.5px] text-bad">{error.text}</p>}
                {on && <Outcome r={on.result} name={on.file.name} done={on.done}
                  actions={!on.done && <div className="mt-3 flex flex-wrap gap-2">
                    <Button size="sm" variant="primary" disabled={pending} onClick={() => post(f.kind, on.file, ["seen", JSON.stringify(on.result.controls.flatMap((c) => c.previous ?? []))])}>Replace {months(on.result)}</Button>
                    <Button size="sm" disabled={pending} onClick={() => setState(undefined)}>Cancel</Button></div>} />}
              </div>
            </li>); })}
      </ul>
    </div>
  );
}

function Outcome({ r, name, done, actions }: { r: Result; name: string; done: boolean; actions: React.ReactNode }) {
  const missing = r.controls.reduce((t, c) => t + c.missing, 0), fewer = r.controls.filter((c) => c.previous && c.rows < c.previous.rows);
  return (
    <div className="mt-3 rounded-lg border border-line p-3 text-[12.5px]">
      <p className="mb-2 break-words font-medium text-ink">{done ? "Replaced from" : "Check of"} {name}</p>
      <div className="overflow-x-auto"><table className="table-base min-w-[560px]">
        <thead><tr><th>Month</th><th className="text-right">Rows {done ? "before" : "now"}</th><th className="text-right">₹ {done ? "before" : "now"}</th><th className="text-right">Rows in file</th><th className="text-right">₹ in file</th><th className="text-right">Change</th></tr></thead>
        <tbody>{r.controls.map((c) => <tr key={c.period}>
          <td className="font-medium">{fmtMonth(c.period)}</td><td className="text-right tabular">{c.previous ? n(c.previous.rows) : "New month"}</td><td className="text-right tabular">{rs(c.previous?.amount)}</td>
          <td className="text-right tabular">{n(c.rows)}</td><td className="text-right tabular">{rs(c.amount)}</td><td className="text-right tabular">{c.previous?.amount == null || c.amount == null ? "—" : rs(c.amount - c.previous.amount)}</td></tr>)}</tbody>
      </table></div>
      <details className="mt-2" open={!done}><summary className="cursor-pointer font-medium text-ink-2">What the months hold</summary><Parts now={r.partsBefore} file={r.parts} done={done} /></details>
      <ul className="mt-2 space-y-1 text-ink-3">
        {!done && fewer.length > 0 && <li className="font-medium text-bad">{fewer.map((c) => fmtMonth(c.period)).join(", ")} would lose rows. Check that the file holds every partner.</li>}
        {missing > 0 && <li className="text-warn">{many(missing, "row has", "rows have")} no billed amount.</li>}
        {r.noSite.rows > 0 && <li className="text-warn">{many(r.noSite.rows, "LR has", "LRs have")} a facility that is neither South nor North, {rs(r.noSite.amount)}.</li>}
        {r.pending.length > 0 && <li><details><summary className="cursor-pointer text-warn">{many(r.pending.reduce((t, x) => t + x.items, 0), "item is", "items are")} listed outside the billed total. {r.pending.some((x) => x.amount != null) ? `${rs(r.pending.reduce((t, x) => t + (x.amount ?? 0), 0))} held` : "Not priced"}</summary>
          <ul className="mt-1 pl-4">{r.pending.map((x) => <li key={x.cell}>{x.label}{x.ref && ` ${x.ref}`}: {x.items > 1 ? `${n(x.items)} shipments` : ""} {x.amount == null ? "no amount" : rs(x.amount)}. {x.reason}</li>)}</ul></details></li>}
        {r.reversed.map((x) => <li key={`r${x.period}`}>AOP {x.line}, {fmtMonth(x.period)}: {rs(x.from)} posted by an earlier file {done ? "was" : "will be"} taken back out.</li>)}
        {r.corrected.map((x) => <li key={`c${x.line}${x.period}`}>AOP {x.line}, {fmtMonth(x.period)}: {rs(x.from)} posted by an earlier file {done ? "became" : "becomes"} {rs(x.to)}.</li>)}
        {r.filled > 0 && <li>{r.filled} empty AOP {r.filled === 1 ? "cell" : "cells"} {done ? "filled" : "will be filled"}.</li>}
        {r.unmapped.length > 0 && <li><details><summary className="cursor-pointer text-warn">{many(r.unmapped.length, "charge has", "charges have")} no AOP line, {rs(r.unmapped.reduce((t, x) => t + Number(x.cost), 0))}</summary>
          <ul className="mt-1 pl-4">{r.unmapped.map((x) => <li key={x.cell}>{fmtMonth(x.month)}, {x.courier} {x.type}: {rs(x.cost)}</li>)}</ul></details></li>}
        {r.differences.length > 0 && <li><details><summary className="cursor-pointer">{many(r.differences.length, "AOP figure differs", "AOP figures differ")} from the file. AOP {done ? "was kept" : "will be kept"}</summary>
          <ul className="mt-1 pl-4">{r.differences.map((x) => <li key={x.period + x.line}>{fmtMonth(x.period)}, {x.line}: AOP {rs(x.booked)}, file {rs(x.billed)}</li>)}</ul></details></li>}
        {!missing && !fewer.length && !r.noSite.rows && !r.filled && !r.pending.length && !r.reversed.length && !r.corrected.length && !r.unmapped.length && !r.differences.length && <li>No problems found.</li>}
      </ul>
      {actions}
    </div>
  );
}

/** Each part of the months beside what is stored now, largest amount first. */
function Parts({ now, file, done }: { now: Result["parts"]; file: Result["parts"]; done: boolean }) {
  const rows = [...file.map((f) => ({ f, b: now.find((x) => x.label === f.label) })), ...now.filter((b) => !file.some((f) => f.label === b.label)).map((b) => ({ f: undefined, b }))];
  const num = (v: number | null | undefined) => (v == null ? "—" : n(v));
  return (
    <div className="mt-1 overflow-x-auto"><table className="table-base min-w-[520px]">
      <thead><tr><th>Part</th><th className="text-right">Count {done ? "before" : "now"}</th><th className="text-right">₹ {done ? "before" : "now"}</th><th className="text-right">Count in file</th><th className="text-right">₹ in file</th></tr></thead>
      <tbody>{rows.map(({ f, b }) => <tr key={(f ?? b)!.label}><td className="whitespace-nowrap">{(f ?? b)!.label}</td><td className="text-right tabular">{num(b?.count)}</td><td className="whitespace-nowrap text-right tabular">{rs(b?.amount)}</td>
        <td className="text-right tabular">{num(f?.count)}</td><td className="whitespace-nowrap text-right tabular">{rs(f?.amount)}</td></tr>)}</tbody>
    </table></div>
  );
}
