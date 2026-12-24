"use client";
import { useState } from "react";
import { cn } from "@/lib/cn";

/** One chart series in the legend: a box for bars, a line for lines. */
export interface Series { key: string; label: string; color: string; box?: boolean; edge?: string; dash?: boolean; opacity?: number }

/** Which series are hidden, and how to switch one. `off` = hidden to begin with. */
export function useSeries(off: string[] = []) {
  const [hidden, set] = useState(() => new Set(off));
  return { on: (k: string) => !hidden.has(k), toggle: (k: string) => set((h) => { const n = new Set(h); if (!n.delete(k)) n.add(k); return n; }) };
}

/** Legend whose names are switches: click one to hide or show it on the chart. */
export function ChartLegend({ items, s }: { items: Series[]; s: ReturnType<typeof useSeries> }) {
  return (
    <div role="group" aria-label="Show or hide on the chart" className="flex flex-wrap gap-1.5">
      {items.map((k) => { const on = s.on(k.key); return (
        <button key={k.key} type="button" aria-pressed={on} onClick={() => s.toggle(k.key)} title={on ? `Hide ${k.label}` : `Show ${k.label}`}
          className={cn("inline-flex min-h-7 items-center gap-1.5 rounded-full border px-2.5 text-[12px] transition-colors hover:border-ink-3", on ? "border-line bg-surface text-ink-2" : "border-dashed border-line bg-subtle text-ink-4 line-through")}>
          {k.box ? <span aria-hidden className="inline-block h-2.5 w-2.5 rounded-[3px]" style={{ background: k.color, opacity: on ? k.opacity ?? 1 : 0.2, boxShadow: k.edge ? `inset 0 0 0 1px ${k.edge}` : undefined }} />
            : <span aria-hidden className="inline-block w-4 border-t-2" style={{ borderColor: k.color, borderTopStyle: k.dash ? "dashed" : "solid", opacity: on ? 1 : 0.3 }} />}
          {k.label}
        </button>); })}
    </div>
  );
}
