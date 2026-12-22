import { UnitCosts } from "@/components/aop/UnitCosts";
import { today } from "@/lib/dates";
import Link from "next/link";
import { EmptyState } from "@/components/ui";
import { AopHeader, carry, pickedMonth } from "@/components/aop/AopNav";
import { monLabel, Section } from "@/components/aop/processing/bits";
import { entitledUser } from "@/server/auth/grants";
import { NoAccess } from "@/components/ui";
import { listCycles, resolveCycle } from "@/server/aop/model";
import { currentSnapshot, wcmMonths } from "@/server/wcm/queries";
import { SITES, type Site } from "@/server/wcm/math";
import { inr } from "@/lib/format";
import { storageView } from "@/server/wcm/storage";
import { cn } from "@/lib/cn";

export const metadata = { title: "Cost Control · Warehouse" };
type SP = { month?: string; site?: string; from?: string; to?: string; mode?: string; cycle?: string };

const nf = (v: number) => new Intl.NumberFormat("en-IN").format(Math.round(v));
/** Cost Control › Warehouse: what storing, receiving and processing an item costs per site, and by category. Spend against budget by cost head is AOP › Ledger › Warehouse. */
export default async function WarehousePage({ searchParams }: { searchParams: Promise<SP> }) {
  const sp = await searchParams;
  const u = await entitledUser("cost_control");
  if (!u) return <NoAccess what="Cost Control" />;
  const [cycles, cycle, snap] = await Promise.all([listCycles(), resolveCycle(sp.cycle), currentSnapshot()]);
  const header = <AopHeader analysis keep={sp} active="warehouse" cycleId={cycle?.id ?? null} cycles={cycles} title="Warehouse"
    actions={<><Link href={`/aop/ledger/warehouse${cycles.length > 1 && cycle ? `?cycle=${cycle.id}` : ""}`} className="text-[12.5px] text-ink-3 hover:text-ink">Spend and budget in AOP →</Link><Link href="/functions/warehouse/3pl" className="text-[12.5px] text-ink-3 hover:text-ink">3PL comparison →</Link></>} />;
  if (!snap) return <div className="animate-fade-in">{header}<div className="card"><EmptyState title="No Cost Master loaded" /></div></div>;

  const months = await wcmMonths(snap.id);
  const month = months.find((m) => m === pickedMonth(sp)) ?? months.filter((m) => m < today().slice(0, 7) + "-01").at(-1) ?? months.at(-1)!;
  const site: Site = (SITES as readonly string[]).includes(sp.site ?? "") ? (sp.site as Site) : "Both";
  const href = (o: Partial<SP>) => `/functions/warehouse?${new URLSearchParams(Object.entries({ ...carry(sp), cycle: cycles.length > 1 ? cycle?.id : undefined, month, site, ...o }).filter(([, v]) => v) as [string, string][])}`;
  const stor = await storageView([month]);
  const sites = stor.months.filter((x) => site === "Both" || x.site === site);

  return (
    <div className="animate-fade-in">
      {header}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="seg"><span className="seg-label">Site</span>{SITES.map((s) => <Link key={s} href={href({ site: s })} data-on={site === s} className="seg-item">{s}</Link>)}</div>
        <div className="ml-auto flex flex-wrap gap-1">{months.map((p) => (
          <Link key={p} href={href({ month: p })} className={cn("rounded-md px-2 py-1 text-[12px]", p === month ? "bg-ink text-white" : "text-ink-3 ring-1 ring-inset ring-line hover:text-ink")}>{monLabel(p)}</Link>))}</div>
      </div>

      <div className="mb-4 grid grid-cols-2 gap-2 md:grid-cols-4">
        {sites.flatMap((x) => [
          <Tile key={`${x.site} item`} label={`${x.site} · storage & handling per item`} value={x.perItem == null ? "—" : `₹${x.perItem.toFixed(2)}`} sub={x.sh == null ? "rent or manpower not booked" : monLabel(month)} />,
          <Tile key={`${x.site} bin`} label={`${x.site} · per bin`} value={x.perBin == null ? "—" : `₹${x.perBin.toFixed(0)}`} sub={monLabel(month)} />,
        ])}
      </div>

      <div className="space-y-3">
        <UnitCosts months={stor.months} href="#categories" />
        <div id="categories" />
        <Section open title="Storage & handling by category" sub={monLabel(month)}>
          <div className="grid gap-4 p-3 lg:grid-cols-2">
            {sites.map((x) => {
              const top = x.categories.slice(0, 10), rest = x.categories.slice(10);
              const restRow = rest.length ? { category: `${rest.length} other categories`, avgUnits: rest.reduce((s, c) => s + c.avgUnits, 0), bins: rest.reduce((s, c) => s + c.bins, 0), holding: x.sh != null && x.bins ? (x.sh * rest.reduce((s, c) => s + c.bins, 0)) / x.bins : null } : null;
              return (
                <div key={x.site} className="rounded-lg border border-line">
                  <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line px-3 py-2.5">
                    <div className="text-[13.5px] font-semibold">{x.site}</div>
                    <div className="text-[12px] text-ink-3">{x.sh == null ? "manpower or rent not booked for the month" : <>{inr(x.sh)} · <b className="font-semibold text-ink">{x.perItem == null ? "—" : `₹${x.perItem.toFixed(2)}`}</b> per item · ₹{x.perBin == null ? "—" : x.perBin.toFixed(0)} per bin</>}</div>
                  </div>
                  {x.categories.length ? <div style={{ overflowX: "auto" }}><table className="table-base min-w-[460px]">
                    <thead><tr><th>Category</th><th className="text-right">Avg units</th><th className="text-right">Bins</th><th className="text-right">₹</th><th className="text-right">₹ / unit</th></tr></thead>
                    <tbody>{[...top, ...(restRow ? [restRow] : [])].map((c) => (
                      <tr key={c.category}><td className="font-medium">{c.category}</td><td className="text-right tabular">{nf(c.avgUnits)}</td><td className="text-right tabular">{nf(c.bins)}</td>
                        <td className="text-right tabular">{c.holding == null ? "—" : inr(c.holding)}</td><td className="text-right tabular">{c.holding == null || !c.avgUnits ? "—" : `₹${(c.holding / c.avgUnits).toFixed(2)}`}</td></tr>))}</tbody>
                  </table></div> : <p className="px-3 py-2.5 text-[12.5px] text-ink-4">Inventory by category not loaded yet.</p>}
                </div>
              );
            })}
          </div>
        </Section>
      </div>
    </div>
  );
}

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="card px-3 py-2.5">
      <div className="text-[11px] text-ink-4">{label}</div>
      <div className={"text-[20px] font-semibold leading-tight tabular"}>{value}</div>
      {sub && <div className="text-[11px] text-ink-4">{sub}</div>}
    </div>
  );
}
