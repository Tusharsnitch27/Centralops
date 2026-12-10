import Link from "next/link";
import { NoAccess, PageHeader } from "@/components/ui";
import { DraftActions, ItemForm, RateForm, StockUpload } from "@/components/packagingStock/Forms";
import { entitledUser } from "@/server/auth/grants";
import { loadStock, orderCsv, type ItemStock } from "@/server/packagingStock/data";
import { REGIONS } from "@/server/packagingStock/math";
import { fmtDate, today } from "@/lib/dates";
import { inrFull } from "@/lib/format";
import { cn } from "@/lib/cn";

export const metadata = { title: "Packaging stock" };
export const dynamic = "force-dynamic";

const n = (v: number) => new Intl.NumberFormat("en-IN").format(Math.round(v));
const reg = (r: string) => (r === "NORTH" ? "North" : "South");
const VIEWS = [["stock", "Stock"], ["order", "Draft orders"], ["upload", "Add count"], ["setup", "Items & rates"]] as const;
type View = (typeof VIEWS)[number][0];

/** Packaging stock: days of cover per region × item from the ~15-day warehouse counts, exceptions first, and a draft order per vendor.
 *  Approval only records who and when; placing the order (email, PO) stays with a person — nothing here sends anything. */
export default async function PackagingStockPage({ searchParams }: { searchParams: Promise<{ v?: string }> }) {
  const u = await entitledUser("packaging_stock");
  if (!u) return <NoAccess what="Packaging stock" body="Access is limited to the packaging owners and is set by the product team, not in Settings." />;
  const sp = await searchParams;
  const view: View = VIEWS.some(([k]) => k === sp.v) ? (sp.v as View) : "stock";
  const d = await loadStock();
  const low = d.stock.filter((s) => s.low).sort((a, b) => (a.cover ?? 0) - (b.cover ?? 0));
  const draftTotal = d.drafts.reduce((a, x) => a + x.total, 0);
  const counted = d.lastCount.NORTH || d.lastCount.SOUTH;

  return (
    <div className="animate-fade-in space-y-4">
      <PageHeader eyebrow="Programs" title="Packaging stock"
        subtitle={`Days of cover from the warehouse stock counts · last count North ${fmtDate(d.lastCount.NORTH)}, South ${fmtDate(d.lastCount.SOUTH)}`} />

      {/* headline */}
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <Tile label="Below lead + safety" value={String(low.length)} sub={`of ${d.stock.filter((s) => s.lastDate).length} counted items`} tone={low.length ? "text-bad" : "text-ok"} />
        <Tile label="Unmapped codes" value={String(d.unmapped.length)} sub="in counts, not in the item master" tone={d.unmapped.length ? "text-warn" : undefined} />
        <Tile label="Data issues" value={String(d.issues.length)} sub="periods left out of usage" tone={d.issues.length ? "text-warn" : undefined} />
        <Tile label="Draft orders" value={inrFull(draftTotal)} sub={`${d.drafts.length} vendor(s)${d.drafts.some((x) => x.unpriced) ? " · some lines have no rate" : ""}`} />
      </div>

      {/* exceptions */}
      {!counted ? (
        <div className="card px-4 py-6 text-center text-[13px] text-ink-3">No stock counts yet. <Link className="font-medium text-ink underline" href="?v=upload">Add the first count</Link> (two counts per item give usage).</div>
      ) : (low.length > 0 || d.unmapped.length > 0 || d.issues.length > 0) && (
        <div className="card overflow-x-auto">
          <div className="border-b border-line px-4 py-2.5 text-[13px] font-semibold">Needs attention</div>
          <table className="table-base min-w-[720px]">
            <tbody>
              {low.map((s) => (
                <tr key={`l${s.id}`}>
                  <td className="w-28"><span className="text-[11.5px] font-semibold text-bad">Low cover</span></td>
                  <td className="font-medium">{s.item} <span className="text-[11.5px] text-ink-4">{reg(s.region)}</span></td>
                  <td className="tabular">{s.cover!.toFixed(0)} days cover vs {s.target} needed (lead {s.leadUsed} + safety {s.safety_days})</td>
                  <td className="text-right tabular">{s.suggested ? `order ${n(s.suggested)}` : "—"}</td>
                </tr>
              ))}
              {d.unmapped.map((x) => (
                <tr key={`u${x.region}${x.code}`}>
                  <td><span className="text-[11.5px] font-semibold text-warn">Unmapped</span></td>
                  <td className="font-medium">{x.code} <span className="text-[11.5px] text-ink-4">{reg(x.region)}</span></td>
                  <td className="text-ink-3">{x.name || "—"} · {n(x.closing)} on {fmtDate(x.lastDate)}</td>
                  <td className="text-right"><Link className="text-[12px] text-ink-3 underline hover:text-ink" href="?v=setup">Map it</Link></td>
                </tr>
              ))}
              {d.issues.map((x, i) => (
                <tr key={`i${i}`}>
                  <td><span className="text-[11.5px] font-semibold text-warn">Data issue</span></td>
                  <td className="font-medium">{x.label} <span className="text-[11.5px] text-ink-4">{reg(x.region)}</span></td>
                  <td colSpan={2} className="text-ink-3">{x.text}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="seg w-fit">{VIEWS.map(([k, l]) => <Link key={k} href={`?v=${k}`} data-on={view === k} className="seg-item">{l}</Link>)}</div>

      {view === "stock" && REGIONS.map((r) => <RegionTable key={r} title={reg(r)} rows={d.stock.filter((s) => s.region === r)} />)}

      {view === "order" && (
        <div className="space-y-4">
          {!d.drafts.length && <div className="card px-4 py-6 text-center text-[13px] text-ink-3">Nothing to order at current usage.</div>}
          {d.drafts.map((x) => (
            <div key={x.vendor} className="card overflow-x-auto">
              <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2.5">
                <span className="text-[13px] font-semibold">{x.vendor}</span>
                <span className="text-[12px] text-ink-3">{x.lines.length} line(s) · {inrFull(x.total)}{x.unpriced ? ` + ${x.unpriced} without a rate` : ""}</span>
                <span className="ml-auto"><DraftActions vendor={x.vendor} canApprove={x.vendor !== "No rate"} text={orderCsv(x.vendor, x.lines)} /></span>
              </div>
              <table className="table-base min-w-[640px]">
                <thead><tr><th>Region</th><th>Item</th><th>Codes</th><th className="text-right">Qty</th><th className="text-right">₹ / unit</th><th className="text-right">Amount</th></tr></thead>
                <tbody>{x.lines.map((l) => (
                  <tr key={`${l.region}${l.item}`}>
                    <td>{reg(l.region)}</td><td className="font-medium">{l.item}</td><td className="text-[12px] text-ink-3">{l.codes.join(" / ")}</td>
                    <td className="text-right font-semibold tabular">{n(l.qty)}</td>
                    <td className={cn("text-right tabular", l.unitPrice == null && "text-bad")}>{l.unitPrice == null ? "no rate" : `₹${l.unitPrice}`}</td>
                    <td className="text-right tabular">{inrFull(l.amount)}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          ))}
          <div className="card overflow-x-auto">
            <div className="border-b border-line px-4 py-2.5 text-[13px] font-semibold">Approved orders <span className="font-normal text-ink-4">· recorded only; the order itself is placed by you</span></div>
            {d.orders.length ? (
              <table className="table-base min-w-[560px]">
                <thead><tr><th>Vendor</th><th>Approved</th><th className="text-right">Lines</th><th className="text-right">Total</th><th /></tr></thead>
                <tbody>{d.orders.map((o) => (
                  <tr key={o.id}>
                    <td className="font-medium">{o.vendor}</td><td className="text-ink-3">by {o.approver ?? "—"} {o.approved_on}</td>
                    <td className="text-right tabular">{o.lines.length}</td><td className="text-right tabular">{inrFull(o.total)}</td>
                    <td className="text-right"><a className="text-[12px] text-ink-3 underline hover:text-ink" href={`/api/packaging-stock/export?order=${o.id}`}>CSV</a></td>
                  </tr>
                ))}</tbody>
              </table>
            ) : <p className="px-4 py-3 text-[12.5px] text-ink-4">None yet.</p>}
          </div>
        </div>
      )}

      {view === "upload" && <StockUpload />}

      {view === "setup" && (
        <div className="space-y-4">
          <div className="card p-3 md:p-4">
            <div className="mb-2 text-[13px] font-semibold">Add an item <span className="font-normal text-ink-4">· region, item, codes, safety / lead / order-cycle days</span></div>
            <ItemForm />
          </div>
          <div className="card p-3 md:p-4">
            <div className="mb-2 text-[13px] font-semibold">Item master</div>
            <div className="space-y-2">{d.stock.map((s) => <ItemForm key={`${s.id}-${s.codes.join()}-${s.safety_days}-${s.lead_days}-${s.cycle_days}`} item={s} />)}</div>
          </div>
          <div className="card p-3 md:p-4">
            <div className="mb-2 text-[13px] font-semibold">Vendors and rates <span className="font-normal text-ink-4">· per item, both regions; vendor lead days override the item&apos;s</span></div>
            <div className="space-y-2">
              <RateForm items={[...new Set(d.stock.map((s) => s.item))]} />
              {d.rates.map((r) => <RateForm key={`${r.item}-${r.vendor}-${r.unit_price}-${r.moq}-${r.lead_days}`} rate={r} items={[]} />)}
            </div>
            {(() => { const missing = [...new Set(d.stock.map((s) => s.item))].filter((i) => !d.rates.some((r) => r.item === i && r.unit_price != null)); return missing.length ? <p className="mt-2 text-[11.5px] text-ink-4">No rate: {missing.join(", ")}</p> : null; })()}
          </div>
        </div>
      )}
      <p className="text-[11.5px] text-ink-4">Usage = (previous closing + receipts − transfer-out − closing) ÷ days, over the latest three valid periods. Cover = (closing + in-transit) ÷ usage. Suggested order = usage × (lead + safety + order cycle) − closing − in-transit, rounded up to the MOQ. As of {fmtDate(today())}.</p>
    </div>
  );
}

function RegionTable({ title, rows }: { title: string; rows: ItemStock[] }) {
  return (
    <div className="card overflow-x-auto">
      <div className="border-b border-line px-4 py-2.5 text-[13px] font-semibold">{title}</div>
      <table className="table-base min-w-[860px]">
        <thead><tr><th>Item</th><th>Codes</th><th>Last count</th><th className="text-right">Closing</th><th className="text-right">In transit</th><th className="text-right">Usage / day</th><th className="text-right">Cover</th><th className="text-right">Needed</th><th className="text-right">Suggested</th><th>Vendor</th></tr></thead>
        <tbody>{rows.map((s) => (
          <tr key={s.id}>
            <td className="font-medium">{s.item}{s.note && <span className="ml-1 text-[11px] text-warn">{s.note}</span>}</td>
            <td className="text-[12px] text-ink-3">{s.codes.join(" / ")}</td>
            <td className="text-ink-3">{s.lastDate ? fmtDate(s.lastDate) : "no count"}</td>
            <td className="text-right tabular">{s.lastDate ? n(s.closing) : "—"}</td>
            <td className="text-right tabular text-ink-3">{s.lastDate ? n(s.inTransit) : "—"}</td>
            <td className="text-right tabular">{s.usage == null ? "—" : s.usage.toFixed(1)}</td>
            <td className={cn("text-right font-semibold tabular", s.low ? "text-bad" : "text-ink")}>{s.cover == null ? "—" : `${s.cover.toFixed(0)} d`}</td>
            <td className="text-right tabular text-ink-3">{s.target} d</td>
            <td className="text-right font-semibold tabular">{s.suggested ? n(s.suggested) : "—"}</td>
            <td className="text-[12px] text-ink-3">{s.rate?.vendor ?? <span className="text-ink-4">no rate</span>}</td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

function Tile({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: string }) {
  return (
    <div className="card px-3 py-2.5">
      <div className="text-[11px] text-ink-4">{label}</div>
      <div className={cn("text-[20px] font-semibold leading-tight tabular", tone)}>{value}</div>
      {sub && <div className="text-[11px] text-ink-4">{sub}</div>}
    </div>
  );
}
