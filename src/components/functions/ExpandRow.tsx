"use client";
import { useId, useState, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";

/** A table row whose first cell opens a detail row under it. `cells` are the remaining <td>s. */
export function ExpandRow({ name, label, cells, cols, children }: { name: string; label: ReactNode; cells: ReactNode; cols: number; children: ReactNode }) {
  const [open, setOpen] = useState(false), id = useId();
  return <>
    <tr>
      <td className="whitespace-nowrap"><span className="inline-flex items-center gap-1.5">
        <button type="button" aria-expanded={open} aria-controls={id} aria-label={`${name} details`} onClick={() => setOpen(!open)} className="grid size-6 place-items-center rounded text-ink-4 hover:bg-muted hover:text-ink">
          <ChevronRight size={14} aria-hidden className={open ? "rotate-90" : undefined} /></button>{label}</span></td>
      {cells}
    </tr>
    <tr id={id} hidden={!open}><td colSpan={cols} className="bg-subtle/50 py-3 pl-11">{children}</td></tr>
  </>;
}
