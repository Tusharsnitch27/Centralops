import { CostControlNav } from "@/components/aop/AopNav";
import Link from "next/link";
import type { ReactNode } from "react";
import { Button, PageHeader } from "@/components/ui";
import { dayRange, FN_KEYS, fnHref, howHref, OWNERS, ownerHref, rangePresets, slugOf, type FnQuery } from "@/lib/functions";
import { logisticsViews } from "@/server/auth/scope";
import { FN } from "@/server/functions/types";
import type { FnKey } from "@/server/functions/types";

/** A function owner's tabs: their functions, then Logistics when one of them has carrier bills. Nothing to switch between = no tabs. */
export function OwnerNav({ fns, active, q }: { fns: FnKey[]; active: FnKey | "logistics"; q: FnQuery }) {
  const logistics = logisticsViews({ full: false, fns }).length > 0;
  if (fns.length + +logistics < 2) return null;
  return <nav aria-label="Cost Control" className="seg mb-5 flex-wrap">
    {fns.map((k) => <Link key={k} href={fnHref(k, q)} data-on={k === active} aria-current={k === active ? "page" : undefined} className="seg-item">{FN[k].label}</Link>)}
    {logistics && <Link href={fnHref(null, q).replace("/functions", "/functions/logistics")} data-on={active === "logistics"} aria-current={active === "logistics" ? "page" : undefined} className="seg-item">Logistics</Link>}
  </nav>;
}

type Q = FnQuery & { site: NonNullable<FnQuery["site"]>; mode: NonNullable<FnQuery["mode"]> };

/** Cost Control header: the section tabs, one view switch (workstreams or owners), then Site and period. Filters carry across every link. */
export function FunctionsHeader({ active, q, title, subtitle, owner, detail, only }: { /** a function owner's functions: no section tabs or owner views */ only?: FnKey[]; owner?: string; active: FnKey | "overview"; q: Q; title: string; subtitle?: ReactNode; detail?: boolean }) {
  const fn = active === "overview" ? null : active;
  const path = detail ? "/functions/detail" : owner ? `/functions/${owner}` : `/functions${fn ? `/${slugOf(fn)}` : ""}`;
  const href = (query: FnQuery) => fnHref(fn, query).replace(/^[^?]*/, path);
  const topic = owner ?? (fn ? slugOf(fn) : "overview");
  return (
    <>
      <PageHeader eyebrow="Cost Control" subtitle={subtitle} className="mb-4" title={
        <span className="inline-flex items-center gap-2">{title}
          <Link href={howHref(topic, q)} aria-label={`How ${title} figures are counted`} title="How these figures are counted"
            className="grid size-6 place-items-center rounded-full border border-line text-[12px] font-semibold text-ink-3 hover:border-ink-3 hover:text-ink">?</Link>
        </span>} />
      {only ? <OwnerNav fns={only} active={fn!} q={q} /> : <><CostControlNav qs={fnHref(null, q).replace(/^\/functions/, "")} />
      <nav aria-label={owner ? "Owners" : "Workstreams"} className="mb-3 flex flex-wrap items-center gap-2">
        <div className="seg" role="group" aria-label="View costs by">
          <Link href={fnHref(null, q)} scroll={false} data-on={!owner} aria-current={owner ? undefined : "true"} className="seg-item" title="What an activity or channel costs">By workstream</Link>
          <Link href={ownerHref(owner ?? "b2c-dispatch", q)} scroll={false} data-on={!!owner} aria-current={owner ? "true" : undefined} className="seg-item" title="What a team answers for across workstreams">By owner</Link>
        </div>
        <div className="seg">
          {owner ? Object.entries(OWNERS).map(([slug, o]) => (
            <Link key={slug} href={ownerHref(slug, q)} scroll={false} data-on={slug === owner} aria-current={slug === owner ? "page" : undefined} className="seg-item">{o.label}</Link>
          )) : FN_KEYS.map((k) => (
            <Link key={k} href={fnHref(k, q)} scroll={false} data-on={k === active} aria-current={k === active ? "page" : undefined} className="seg-item">{FN[k].label}</Link>
          ))}
        </div>
      </nav></>}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="seg" role="group" aria-label="Site">
          <span className="seg-label">Site</span>
          {(["Both", "South", "North"] as const).map((s) => <Link key={s} href={href({ ...q, site: s })} scroll={false} data-on={s === q.site} aria-current={s === q.site ? "true" : undefined} className="seg-item">{s}</Link>)}
        </div>
        <div className="seg" role="group" aria-label="View">
          <Link href={href({ ...q, mode: "day", from: undefined, to: undefined })} scroll={false} data-on={q.mode === "day"} aria-current={q.mode === "day" ? "true" : undefined} className="seg-item">Day on day</Link>
          <Link href={href({ ...q, mode: "month" })} scroll={false} data-on={q.mode === "month"} aria-current={q.mode === "month" ? "true" : undefined} className="seg-item">Month on month</Link>
        </div>
        {q.mode === "day" && <Range fn={fn} q={q} href={href} path={path} />}
      </div>
    </>
  );
}

/** Day view range: quick ranges, or any from–to (native date inputs, a plain GET form). */
function Range({ fn, q, href, path }: { path: string; href: (query: FnQuery) => string; fn: FnKey | null; q: FnQuery }) {
  const r = dayRange(q.from, q.to), presets = rangePresets();
  const hidden = { site: q.site !== "Both" ? q.site : undefined, cycle: q.cycle, dod: fn == null && q.dod !== "cost" ? q.dod : undefined };
  return (
    <>
      <div className="seg" role="group" aria-label="Date range">
        {presets.map((p) => <Link key={p.label} href={href({ ...q, ...p })} scroll={false} data-on={p.from === r.from && p.to === r.to} className="seg-item">{p.label}</Link>)}
      </div>
      <form key={`${r.from}${r.to}`} action={path} className="flex flex-wrap items-center gap-1.5 text-[12.5px]">
        {Object.entries(hidden).map(([k, v]) => v && <input key={k} type="hidden" name={k} value={v} />)}
        <input type="date" name="from" defaultValue={r.from} max={r.to} aria-label="From" className="field h-8 w-[9.5rem] py-0" />
        <span className="text-ink-4">to</span>
        <input type="date" name="to" defaultValue={r.to} aria-label="To" className="field h-8 w-[9.5rem] py-0" />
        <Button type="submit" size="sm">Show</Button>
      </form>
    </>
  );
}
