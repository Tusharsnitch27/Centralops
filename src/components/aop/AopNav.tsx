import type { ReactNode } from "react";
import Link from "next/link";
import { PageHeader } from "@/components/ui";
import type { CycleLite } from "@/server/aop/model";
import { CycleSwitcher } from "./CycleSwitcher";
import { COST_TABS } from "@/lib/nav";

export type AopTab = "saas" | "overview" | "plan" | "inputs" | "review" | "packaging" | "processing" | "warehouse" | "logistics" | "cost" | "analysis" | "data" | "import" | "setup";
// Leadership tabs only; entry, uploads, controls and setup live under Data.
const GROUPS: { label: string; tabs: { key: AopTab; label: string; path: string }[] }[] = [
  { label: "Plan", tabs: [
    { key: "overview", label: "Overview", path: "/aop" },
    { key: "review", label: "Review", path: "/aop/review" },
  ] },
  { label: "Ledger", tabs: [
    { key: "warehouse", label: "Warehouse", path: "/aop/ledger/warehouse" },
    { key: "logistics", label: "Logistics", path: "/aop/ledger/logistics" },
    { key: "packaging", label: "Packaging", path: "/aop/ledger/packaging" },
    { key: "saas", label: "SaaS", path: "/aop/ledger/saas" },
  ] },
];
const UTIL: { key: AopTab; label: string; path: string }[] = [
  { key: "inputs", label: "Enter figures", path: "/aop/inputs" },
  { key: "data", label: "Data", path: "/aop/data" },
];

type Kept = { cycle?: string; site?: string; wh?: string; from?: string; to?: string; mode?: string; month?: string };
/** The site and dates a Cost Control tab hands to the next one, so a selection survives moving between tabs. */
export const carry = (sp: Kept) => Object.fromEntries(Object.entries({ cycle: sp.cycle, site: sp.wh ?? sp.site, from: sp.from, to: sp.to, mode: sp.mode, month: sp.month })
  .filter((e): e is [string, string] => typeof e[1] === "string" && !!e[1]));
/** Month a monthly tab opens on: the picked one, else the month the chosen dates end in. */
export const pickedMonth = (sp: Kept) => sp.month ?? (/^\d{4}-\d{2}-\d{2}$/.test(sp.to ?? "") ? `${sp.to!.slice(0, 7)}-01` : undefined);

/** Views inside the open tab: a second level under the tabs, not more tabs beside them. */
export function SubNav({ label, items }: { label: string; items: { label: string; href: string; on: boolean }[] }) {
  return <nav aria-label={label} className="mb-4 flex gap-5 overflow-x-auto border-b border-line [scrollbar-width:none]">
    {items.map((x) => <Link key={x.label} scroll={false} href={x.href} aria-current={x.on ? "page" : undefined}
      className="-mb-px flex h-9 shrink-0 items-center border-b-2 border-transparent text-[13px] font-medium text-ink-3 transition-colors hover:text-ink aria-[current]:border-accent aria-[current]:text-ink">{x.label}</Link>)}
  </nav>;
}

export function CostControlNav({ active = "overview", qs = "", sub }: { active?: AopTab; qs?: string; sub?: boolean }) {
  return <nav aria-label="Cost Control" className={`seg flex-wrap ${sub ? "mb-1.5" : "mb-5"}`}>
    {COST_TABS.map(([key, label, href]) => (
      <Link key={key} className="seg-item" data-on={active === key} aria-current={active === key ? "page" : undefined} href={href + qs}>{label}</Link>
    ))}
  </nav>;
}

export async function AopHeader({ analysis, active, cycleId, cycles, title, subtitle, eyebrow, actions, counts, keep, sub, nav }: {
  /** replaces the Cost Control tabs (a function owner's own tabs) */ nav?: ReactNode;
  analysis?: boolean; active: AopTab; cycleId: string | null; cycles: CycleLite[]; title: ReactNode; subtitle?: ReactNode; eyebrow?: ReactNode; actions?: ReactNode;
  counts?: Partial<Record<AopTab, number>>; keep?: Kept; sub?: Parameters<typeof SubNav>[0];
}) {
  const qs = cycleId && cycles.length > 1 ? `?cycle=${cycleId}` : "";
  return (
    <>
      <PageHeader
        eyebrow={eyebrow ?? (analysis ? "Cost Control" : "Annual operating plan")}
        title={title}
        subtitle={subtitle}
        className="mb-4"
        actions={<>{cycles.length > 1 && <CycleSwitcher cycles={cycles} current={cycleId} />}{actions}</>}
      />
      {analysis ? <>{nav ?? <CostControlNav active={active} sub={!!sub} qs={keep ? `?${new URLSearchParams(carry(keep))}` : qs} />}{sub && <SubNav {...sub} />}</> : <div className="mb-6 flex flex-wrap items-center gap-x-4 gap-y-2">
        <nav aria-label="AOP sections" className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          {GROUPS.map((g) => (
            <div key={g.label} className="seg">
              <span className="seg-label">{g.label}</span>
              {g.tabs.map((t) => (
                <Link key={t.key} href={`${t.path}${qs}`} scroll={false} data-on={t.key === active} aria-current={t.key === active ? "page" : undefined} className="seg-item gap-1.5">
                  {t.label}
                  {!!counts?.[t.key] && <span className="rounded-md bg-accent-soft px-1.5 text-[11px] font-semibold tabular text-accent-ink">{counts[t.key]}</span>}
                </Link>
              ))}
            </div>
          ))}
        </nav>
        <div className="flex items-center gap-1 text-[12px] text-ink-4">
          {UTIL.map((t) => (
            <Link key={t.key} href={`${t.path}${qs}`} className={active === t.key || (t.key === "data" && (active === "import" || active === "setup")) ? "rounded-md bg-muted px-2 py-1 font-medium text-ink" : "rounded-md px-2 py-1 hover:bg-subtle hover:text-ink-2"}>{t.label}</Link>
          ))}
        </div>
      </div>}
    </>
  );
}

export const cycleQs = (cycleId: string, cycles: CycleLite[], extra = "") => {
  const parts = [cycles.length > 1 ? `cycle=${cycleId}` : "", extra].filter(Boolean);
  return parts.length ? `?${parts.join("&")}` : "";
};
