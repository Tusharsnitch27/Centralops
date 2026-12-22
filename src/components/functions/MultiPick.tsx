"use client";
import { useRef, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Search } from "lucide-react";
import { Button } from "@/components/ui";

/** A searchable list of filters kept in the URL. Nothing picked = everything. */
export function MultiPick({ label, param, options, picked }: { label: string; param: string; options: { value: string; note?: string }[]; picked: string[] }) {
  const box = useRef<HTMLDetailsElement>(null), router = useRouter(), path = usePathname(), sp = useSearchParams();
  const [sel, setSel] = useState(picked), [find, setFind] = useState(""), [pending, start] = useTransition();
  const shown = options.filter((o) => o.value.toLowerCase().includes(find.trim().toLowerCase()));
  const go = (next: string[]) => {
    const p = new URLSearchParams(sp); p.delete(param); next.forEach((v) => p.append(param, v));
    setSel(next); if (box.current) box.current.open = false; start(() => router.replace(`${path}?${p}`, { scroll: false }));
  };
  return (
    <details ref={box} className="relative" onKeyDown={(e) => { if (e.key === "Escape" && box.current) box.current.open = false; }}
      onBlur={(e) => { if (box.current && e.relatedTarget && !box.current.contains(e.relatedTarget as Node)) box.current.open = false; }}>
      <summary className="flex h-8 cursor-pointer list-none items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 text-[12.5px] hover:bg-subtle">
        <span className="text-ink-3">{label}</span><span className="max-w-48 truncate font-medium">{!picked.length ? "All" : picked.length === 1 ? picked[0] : `${picked.length} picked`}</span></summary>
      <div className="absolute left-0 z-20 mt-1 w-[min(20rem,calc(100vw-2.5rem))] rounded-lg border border-line bg-surface p-2" style={{ boxShadow: "var(--shadow-pop)" }}>
        {options.length > 8 && <label className="mb-1.5 flex items-center gap-1.5 rounded-md border border-line px-2"><Search size={13} aria-hidden className="text-ink-4" />
          <input value={find} onChange={(e) => setFind(e.target.value)} aria-label={`Search ${label.toLowerCase()}`} placeholder="Search" className="h-7 w-full bg-transparent text-[12.5px] outline-none" /></label>}
        <div className="max-h-64 overflow-y-auto">{shown.map((o) => (
          <label key={o.value} className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-[12.5px] hover:bg-subtle">
            <input type="checkbox" checked={sel.includes(o.value)} onChange={() => setSel(sel.includes(o.value) ? sel.filter((x) => x !== o.value) : [...sel, o.value])} />
            <span className="min-w-0 flex-1">{o.value}</span>{o.note && <span className="whitespace-nowrap text-[11px] text-ink-4 tabular">{o.note}</span>}</label>))}
          {!shown.length && <p className="px-1.5 py-2 text-[12.5px] text-ink-3">Nothing matches “{find}”.</p>}</div>
        <div className="mt-2 flex justify-end gap-2 border-t border-line pt-2"><Button size="sm" variant="ghost" disabled={pending} onClick={() => go([])}>Show all</Button><Button size="sm" variant="primary" disabled={pending} onClick={() => go(sel)}>Apply</Button></div>
      </div>
    </details>
  );
}
