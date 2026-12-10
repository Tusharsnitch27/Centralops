"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, Download, Upload } from "lucide-react";
import { Button } from "@/components/ui";
import { useToast } from "@/components/ui/client";
import { approveDraft, saveItem, saveRate, uploadStock } from "@/server/packagingStock/actions";
import type { ItemRow, RateRow } from "@/server/packagingStock/data";

type Res = { ok: boolean; error?: string; message?: string };
function useRun() {
  const [pending, start] = useTransition();
  const toast = useToast();
  const router = useRouter();
  const run = (fn: () => Promise<Res>, after?: () => void) => start(async () => {
    const r = await fn();
    if (!r.ok) return toast(r.error ?? "Failed", "error");
    toast(r.message ?? "Saved", "success"); after?.(); router.refresh();
  });
  return { pending, run };
}

/** Paste or upload a stock count CSV (date, region, item code, item name, closing stock, in-transit; optional receipts, transfer_out). */
export function StockUpload() {
  const [text, setText] = useState("");
  const { pending, run } = useRun();
  return (
    <div className="card p-3 md:p-4">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="text-[13px] font-semibold">Add a stock count</span>
        <label className="ml-auto inline-flex cursor-pointer items-center gap-1 text-[12px] text-ink-3 hover:text-ink">
          <Upload size={13} />Choose CSV
          <input type="file" accept=".csv,.tsv,.txt,text/csv" className="sr-only" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setText(await f.text()); e.target.value = ""; }} />
        </label>
      </div>
      <textarea className="field min-h-[140px] font-mono text-[12px]" value={text} onChange={(e) => setText(e.target.value)}
        placeholder={"date,region,item code,item name,closing stock,in-transit,receipts,transfer_out\n2026-12-01,North,NT000427,Nykaa Medium,1200,0,500,0"} />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Button variant="primary" disabled={pending || !text.trim()} onClick={() => run(() => uploadStock(text), () => setText(""))}>{pending ? "Saving…" : "Save counts"}</Button>
        <span className="text-[11.5px] text-ink-4">Paste from the sheet or upload a CSV. Receipts = stock received since the last count; transfer_out = stock sent to the other region (not usage). A bad line rejects the whole upload; the same date × region × code replaces the earlier one.</span>
      </div>
    </div>
  );
}

const blank = { region: "SOUTH", item: "", codes: "", safetyDays: "30", leadDays: "15", cycleDays: "30", note: "" };
/** Create an item, or edit one's codes and safety / lead / order-cycle days. */
export function ItemForm({ item, onDone }: { item?: ItemRow; onDone?: () => void }) {
  const [f, setF] = useState(item ? { region: item.region, item: item.item, codes: item.codes.join(", "), safetyDays: String(item.safety_days), leadDays: String(item.lead_days), cycleDays: String(item.cycle_days), note: item.note ?? "" } : blank);
  const { pending, run } = useRun();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <div className="grid gap-2 sm:grid-cols-[0.7fr_1.2fr_1.6fr_0.5fr_0.5fr_0.5fr_1fr_auto]">
      <select className="field" value={f.region} onChange={set("region")} aria-label="Region"><option value="NORTH">North</option><option value="SOUTH">South</option></select>
      <input className="field" placeholder="Item (e.g. Nykaa M)" value={f.item} onChange={set("item")} aria-label="Item" />
      <input className="field" placeholder="Codes, comma-separated" value={f.codes} onChange={set("codes")} aria-label="Codes" />
      <input className="field" inputMode="numeric" title="Safety days" value={f.safetyDays} onChange={set("safetyDays")} aria-label="Safety days" />
      <input className="field" inputMode="numeric" title="Lead days" value={f.leadDays} onChange={set("leadDays")} aria-label="Lead days" />
      <input className="field" inputMode="numeric" title="Order cycle days" value={f.cycleDays} onChange={set("cycleDays")} aria-label="Order cycle days" />
      <input className="field" placeholder="Note (e.g. to confirm)" value={f.note} onChange={set("note")} aria-label="Note" />
      <Button variant="primary" disabled={pending || !f.item.trim() || !f.codes.trim()}
        onClick={() => run(() => saveItem({ id: item?.id ?? null, ...f, safetyDays: Number(f.safetyDays), leadDays: Number(f.leadDays), cycleDays: Number(f.cycleDays) }), () => { if (!item) setF(blank); onDone?.(); })}>
        <Check size={13} />Save
      </Button>
    </div>
  );
}

/** Vendor, unit price, MOQ and vendor lead days for one item. */
export function RateForm({ rate, items }: { rate?: RateRow; items: string[] }) {
  const init = { item: rate?.item ?? "", vendor: rate?.vendor ?? "", unitPrice: rate?.unit_price?.toString() ?? "", moq: rate?.moq?.toString() ?? "", leadDays: rate?.lead_days?.toString() ?? "", note: rate?.note ?? "" };
  const [f, setF] = useState(init);
  const { pending, run } = useRun();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <div className="grid gap-2 sm:grid-cols-[1.3fr_1fr_0.6fr_0.6fr_0.6fr_1fr_auto]">
      <input className="field" list="pstock-items" placeholder="Item" value={f.item} onChange={set("item")} disabled={!!rate} aria-label="Item" />
      <datalist id="pstock-items">{items.map((i) => <option key={i} value={i} />)}</datalist>
      <input className="field" placeholder="Vendor" value={f.vendor} onChange={set("vendor")} aria-label="Vendor" />
      <input className="field" inputMode="decimal" placeholder="₹ / unit" value={f.unitPrice} onChange={set("unitPrice")} aria-label="Unit price" />
      <input className="field" inputMode="numeric" placeholder="MOQ" value={f.moq} onChange={set("moq")} aria-label="MOQ" />
      <input className="field" inputMode="numeric" placeholder="Lead days" value={f.leadDays} onChange={set("leadDays")} aria-label="Vendor lead days" />
      <input className="field" placeholder="Note" value={f.note} onChange={set("note")} aria-label="Note" />
      <Button variant="primary" disabled={pending || !f.item.trim()} onClick={() => run(() => saveRate(f), () => { if (!rate) setF(init); })}><Check size={13} />Save</Button>
    </div>
  );
}

/** Approve (records who and when — nothing is sent), copy as text, or download the CSV. Placing the order stays with a person. */
export function DraftActions({ vendor, text, canApprove }: { vendor: string; text: string; canApprove: boolean }) {
  const { pending, run } = useRun();
  const toast = useToast();
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {canApprove && <Button size="sm" variant="primary" disabled={pending} onClick={() => confirm(`Mark the ${vendor} draft as approved by you today? Nothing is sent — you place the order.`) && run(() => approveDraft(vendor))}><Check size={13} />Approve</Button>}
      <Button size="sm" onClick={() => navigator.clipboard.writeText(text).then(() => toast("Copied", "success"), () => toast("Couldn't copy", "error"))}><Copy size={13} />Copy</Button>
      <a className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[12px] text-ink-3 ring-1 ring-inset ring-line hover:text-ink" href={`/api/packaging-stock/export?vendor=${encodeURIComponent(vendor)}`}><Download size={13} />CSV</a>
    </div>
  );
}
