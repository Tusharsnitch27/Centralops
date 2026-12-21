import { OwnerLinks } from "./OwnerCosts";
import Link from "next/link";
import type { ReactNode } from "react";
import { Button, PageHeader } from "@/components/ui";
import { dayRange, FN_KEYS, fnHref, rangePresets, slugOf, type FnQuery } from "@/lib/functions";
import { FN } from "@/server/functions/types";
import type { FnKey } from "@/server/functions/types";

/** Functions module header: Overview + the seven functions, then Site and the view (Day on day over a date range / Month on month). Filters carry across. */
export function FunctionsHeader({ active, q, title, subtitle, owner }: { owner?: string; active: FnKey | "overview"; q: FnQuery & { site: NonNullable<FnQuery["site"]>; mode: NonNullable<FnQuery["mode"]> }; title: ReactNode; subtitle?: ReactNode }) {
  const fn = active === "overview" ? null : active;
  const href = (query: FnQuery) => owner ? fnHref(null, query).replace("/functions", "/functions/" + owner) : fnHref(fn, query);
  return (
    <>
      <PageHeader eyebrow="Warehouse functions" title={title} subtitle={subtitle} className="mb-4" />
      <nav aria-label="Cost Control" className="mb-3 flex flex-wrap items-center gap-2">
        <div className="seg">
          <Link href={fnHref(null, q)} scroll={false} data-on={active === "overview" && !owner} aria-current={active === "overview" && !owner ? "page" : undefined} className="seg-item">Overview</Link>
        </div>
        <div className="seg">
          {FN_KEYS.map((k) => (
            <Link key={k} href={fnHref(k, q)} scroll={false} data-on={k === active} aria-current={k === active ? "page" : undefined} className="seg-item">{FN[k].label}</Link>
          ))}
        </div>
      </nav>
      <OwnerLinks q={q} active={owner} />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="seg" role="group" aria-label="Site">
          <span className="seg-label">Site</span>
          {(["Both", "South", "North"] as const).map((s) => <Link key={s} href={href({ ...q, site: s })} scroll={false} data-on={s === q.site} className="seg-item">{s}</Link>)}
        </div>
        <div className="seg" role="group" aria-label="View">
          <Link href={href({ ...q, mode: "day", from: undefined, to: undefined })} scroll={false} data-on={q.mode === "day"} className="seg-item">Day on day</Link>
          <Link href={href({ ...q, mode: "month" })} scroll={false} data-on={q.mode === "month"} className="seg-item">Month on month</Link>
        </div>
        {q.mode === "day" && <Range fn={fn} q={q} href={href} owner={owner} />}
      </div>
    </>
  );
}

/** Day view range: quick ranges, or any from–to (native date inputs, a plain GET form). */
function Range({ fn, q, href, owner }: { owner?: string; href: (query: FnQuery) => string; fn: FnKey | null; q: FnQuery }) {
  const r = dayRange(q.from, q.to), presets = rangePresets();
  const hidden = { site: q.site !== "Both" ? q.site : undefined, cycle: q.cycle, dod: fn == null && q.dod !== "cost" ? q.dod : undefined, scenario: fn === "b2b_retail" ? q.scenario : undefined };
  return (
    <>
      <div className="seg" role="group" aria-label="Date range">
        {presets.map((p) => <Link key={p.label} href={href({ ...q, ...p })} scroll={false} data-on={p.from === r.from && p.to === r.to} className="seg-item">{p.label}</Link>)}
      </div>
      <form action={owner ? `/functions/${owner}` : `/functions${fn ? `/${slugOf(fn)}` : ""}`} className="flex items-center gap-1.5 text-[12.5px]">
        {Object.entries(hidden).map(([k, v]) => v && <input key={k} type="hidden" name={k} value={v} />)}
        <input type="date" name="from" defaultValue={r.from} max={r.to} aria-label="From" className="field h-8 w-[9.5rem] py-0" />
        <span className="text-ink-4">to</span>
        <input type="date" name="to" defaultValue={r.to} aria-label="To" className="field h-8 w-[9.5rem] py-0" />
        <Button type="submit" size="sm">Show</Button>
      </form>
    </>
  );
}
