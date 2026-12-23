"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ChevronDown, Search } from "lucide-react";
import { Button } from "@/components/ui";
import { cn } from "@/lib/cn";

type Go = (param: string, next: string[]) => void;
export type Pick = { label: string; param: string; options: { value: string; note?: string }[]; picked: string[] };
const BOX = "flex h-8 w-full items-center gap-1.5 rounded-lg border bg-surface px-2.5 text-[12.5px] transition-colors hover:border-ink-4";

/** Bill month (or a run of months), site and list filters on one line, kept in the URL. The figures dim while a new selection loads. Nothing picked = everything. */
export function FilterRow({ months, month, spans = [], span, sites, site, picks, note }: { months: { value: string; label: string }[]; month: string; spans?: { value: string; label: string }[]; span?: string | null; sites?: string[]; site?: string; picks: Pick[]; note?: string }) {
  const router = useRouter(), path = usePathname(), sp = useSearchParams(), [pending, start] = useTransition();
  const push = (p: URLSearchParams) => start(() => router.replace(`${path}?${p}`, { scroll: false }));
  const go: Go = (param, next) => { const p = new URLSearchParams(sp); p.delete(param); next.forEach((v) => p.append(param, v)); push(p); };
  const used = picks.filter((x) => x.picked.length);
  return (
    <div role="group" aria-label="Filters" aria-busy={pending} data-pending={pending || undefined} className="peer mb-3 flex flex-wrap items-center gap-2 lg:flex-nowrap">
      <label className={cn(BOX, "relative w-auto shrink-0 border-line pr-7 focus-within:border-accent")}><span className="text-ink-3">Bill month</span>
        <select value={span ? `span:${span}` : month} onChange={(e) => { const p = new URLSearchParams(sp), v = e.target.value; p.delete("span"); p.delete("month"); if (v.startsWith("span:")) p.set("span", v.slice(5)); else p.set("month", v); push(p); }} className="-mr-7 cursor-pointer appearance-none bg-transparent pr-7 font-medium outline-none">{[...months].reverse().map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
          {spans.length > 0 && <optgroup label="Several months">{spans.map((x) => <option key={x.value} value={`span:${x.value}`}>{x.label}</option>)}</optgroup>}</select>
        <ChevronDown size={13} aria-hidden className="pointer-events-none absolute right-2.5 text-ink-4" /></label>
      {sites && <div className="seg shrink-0 !p-[2px]" role="group" aria-label="Site">{sites.map((s) => <button key={s} type="button" data-on={s === site} aria-pressed={s === site} onClick={() => go("site", [s])} className="seg-item !h-[26px] !px-2.5">{s}</button>)}</div>}
      {picks.map((x) => <MultiPick key={`${x.param}${x.picked}`} {...x} go={go} />)}
      {used.length > 0 && <button type="button" onClick={() => { const p = new URLSearchParams(sp); picks.forEach((x) => p.delete(x.param)); push(p); }} className="h-8 shrink-0 rounded-md px-1.5 text-[12.5px] font-medium text-accent-ink hover:underline">Clear</button>}
      {note && <span className="text-[12px] text-ink-3">{note}</span>}
      <span role="status" className="sr-only">{pending ? "Loading" : ""}</span>
    </div>
  );
}

/** A searchable list of filters. */
function MultiPick({ label, param, options, picked, go }: Pick & { go: Go }) {
  const box = useRef<HTMLDetailsElement>(null), [sel, setSel] = useState(picked), [find, setFind] = useState("");
  const shown = options.filter((o) => o.value.toLowerCase().includes(find.trim().toLowerCase())), shut = () => { if (box.current) box.current.open = false; };
  useEffect(() => { const out = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) shut(); }; document.addEventListener("pointerdown", out); return () => document.removeEventListener("pointerdown", out); }, []);
  const apply = (next: string[]) => { setSel(next); shut(); go(param, next); };
  return (
    <details ref={box} className="group/pick relative min-w-36 flex-1 lg:min-w-0 lg:max-w-60" onKeyDown={(e) => { if (e.key === "Escape") { shut(); box.current?.querySelector("summary")?.focus(); } }}
      onBlur={(e) => { if (e.relatedTarget && !box.current?.contains(e.relatedTarget as Node)) shut(); }}>
      <summary title={picked.length ? `${label}: ${picked.join(", ")}` : undefined} className={cn(BOX, "cursor-pointer list-none", picked.length ? "border-accent/50 bg-accent-soft" : "border-line")}>
        <span className="shrink-0 text-ink-3">{label}</span><span className="min-w-0 flex-1 truncate font-medium">{!picked.length ? "All" : picked.length === 1 ? picked[0] : `${picked.length} picked`}</span>
        <ChevronDown size={13} aria-hidden className="shrink-0 text-ink-4 transition-transform group-open/pick:rotate-180" /></summary>
      <div className="absolute left-0 z-20 mt-1 w-[min(20rem,calc(100vw-2.5rem))] rounded-lg border border-line bg-surface p-2 lg:group-last-of-type/pick:left-auto lg:group-last-of-type/pick:right-0" style={{ boxShadow: "var(--shadow-pop)" }}>
        {options.length > 8 && <label className="mb-1.5 flex items-center gap-1.5 rounded-md border border-line px-2"><Search size={13} aria-hidden className="text-ink-4" />
          <input value={find} onChange={(e) => setFind(e.target.value)} aria-label={`Search ${label.toLowerCase()}`} placeholder="Search" className="h-7 w-full bg-transparent text-[12.5px] outline-none" /></label>}
        <div className="max-h-64 overflow-y-auto">{shown.map((o) => (
          <label key={o.value} className="flex min-h-7 cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-[12.5px] hover:bg-subtle">
            <input type="checkbox" checked={sel.includes(o.value)} onChange={() => setSel(sel.includes(o.value) ? sel.filter((x) => x !== o.value) : [...sel, o.value])} />
            <span className="min-w-0 flex-1">{o.value}</span>{o.note && <span className="whitespace-nowrap text-[11px] text-ink-4 tabular">{o.note}</span>}</label>))}
          {!shown.length && <p className="px-1.5 py-2 text-[12.5px] text-ink-3">Nothing matches “{find}”.</p>}</div>
        <div className="mt-2 flex justify-end gap-2 border-t border-line pt-2"><Button size="sm" variant="ghost" onClick={() => apply([])}>Show all</Button><Button size="sm" variant="primary" onClick={() => apply(sel)}>Apply</Button></div>
      </div>
    </details>
  );
}
