import { Fragment } from "react";
import { ArrowDownToLine, ArrowUpFromLine, Warehouse } from "lucide-react";
import { cn } from "@/lib/cn";
import { Collapsible, ExpandAll } from "@/components/ui/Collapsible";
import type { MonthlyReview as Data } from "@/server/sop/monthly";
import type { DailyView } from "@/server/sop/daily";
import { FunctionTile } from "./FunctionTile";
import { ExpandTable } from "./ExpandTable";
import { returnRate, type OverallRow, type FlowCalc, type Insight, type ReturnsRow, type Row, type Seg, type WhPoint } from "./reviewMath";

const fmt = (v: number) => new Intl.NumberFormat("en-IN").format(Math.round(v));
const lakh = (v: number) => `${(v / 100000).toFixed(2)}L`;
const pc = (v: number | null) => (v == null ? "—" : `${Math.round(v * 100)}%`);
const mon = (p: string) => new Date(`${p}T00:00:00Z`).toLocaleString("en-IN", { month: "short", year: "2-digit", timeZone: "UTC" });

export { UtilChip } from "./UtilChip";
import { UtilChip } from "./UtilChip";

function Rich({ segs }: { segs: Seg[] }) {
  return <>{segs.map((s, i) => typeof s === "string" ? <span key={i}>{s}</span>
    : <b key={i} className={cn("font-semibold", s.tone === "bad" ? "text-bad" : s.tone === "good" ? "text-accent-ink" : s.tone === "warn" ? "text-warn" : "text-ink")}>{s.b}</b>)}</>;
}

function InsightCards({ items }: { items: Insight[] }) {
  if (!items.length) return <div className="rounded-2xl bg-accent-soft/60 px-4 py-3 text-[13px] font-medium text-accent-ink">No material deviation — plan and actual are within ±20%.</div>;
  return (
    <div className="grid gap-3 md:grid-cols-3">
      {items.map((i, n) => (
        <div key={i.key} className={cn("relative overflow-hidden rounded-2xl border p-3.5",
          i.tone === "bad" ? "border-bad/20 bg-bad-soft/50" : i.tone === "warn" ? "border-warn/20 bg-warn-soft/60" : i.tone === "good" ? "border-accent/20 bg-accent-soft/60" : "border-line bg-subtle/70")}>
          <div className="mb-1.5 flex items-center gap-2">
            <span className={cn("flex size-5 items-center justify-center rounded-full text-[11px] font-semibold text-white", i.tone === "bad" ? "bg-bad" : i.tone === "warn" ? "bg-warn" : i.tone === "good" ? "bg-accent" : "bg-ink-3")}>{n + 1}</span>
            <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-4">{i.tone === "bad" ? "Critical" : i.tone === "warn" ? "Watch" : i.tone === "good" ? "Healthy" : "Note"}</span>
          </div>
          <div className="text-[13px] leading-snug text-ink"><Rich segs={i.title} /></div>
          <div className="mt-1.5 text-[12.5px] leading-snug text-ink-3"><span className="font-semibold text-ink-2">Impact: </span><Rich segs={i.impact} /></div>
        </div>
      ))}
    </div>
  );
}

function ViewTable({ rows, label }: { rows: Row[]; label: string }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[980px] border-collapse text-[13px]">
        <thead>
          <tr className="text-[10.5px] font-semibold uppercase tracking-[0.08em]">
            <th rowSpan={2} className="thead-hl rounded-tl-xl px-3 py-2 text-left">{label}</th>
            <th colSpan={4} className="border-l-2 border-white px-3 py-1.5 text-center text-white" style={{ background: "var(--color-hero)" }}>Total</th>
            <th colSpan={3} className="border-l-2 border-white bg-[#e8f0fe] px-3 py-1.5 text-center text-[#1e40af]">South</th>
            <th colSpan={3} className="rounded-tr-xl border-l-2 border-white bg-[#fdf2e3] px-3 py-1.5 text-center text-[#9a3412]">North</th>
          </tr>
          <tr className="thead-hl text-[10.5px] font-semibold uppercase tracking-[0.06em]">
            {["Plan", "Actual", "Variance", "Util %", "Plan", "Actual", "Util %", "Plan", "Actual", "Util %"].map((h, i) => (
              <th key={i} className={cn("px-3 py-2 text-right", (i === 0 || i === 4 || i === 7) && "border-l-2 border-white")}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label} className={cn("border-b border-line/70", r.kind === "total" ? "bg-subtle font-semibold" : r.kind === "subtotal" ? "bg-subtle/60 font-semibold" : "hover:bg-subtle/40")}>
              <td className="px-3 py-2.5 font-semibold text-ink">{r.label}</td>
              <td className="border-l-2 border-line/0 px-3 text-right tabular">{fmt(r.tp)}</td>
              <td className="px-3 text-right font-semibold tabular">{fmt(r.ta)}</td>
              <td className={cn("px-3 text-right font-semibold tabular", r.gap > 0 ? "text-bad" : r.gap < 0 ? "text-warn" : "text-ink-4")}>{r.gap === 0 ? "—" : `${r.gap > 0 ? "+" : "−"}${fmt(Math.abs(r.gap))}`}</td>
              <td className="px-3 text-right"><UtilChip u={r.tu} plan={r.tp} actual={r.ta} /></td>
              <td className="px-3 text-right tabular text-ink-2">{fmt(r.sp)}</td>
              <td className="px-3 text-right tabular">{fmt(r.sa)}</td>
              <td className="px-3 text-right"><UtilChip u={r.su} plan={r.sp} actual={r.sa} /></td>
              <td className="px-3 text-right tabular text-ink-2">{fmt(r.np)}</td>
              <td className="px-3 text-right tabular">{fmt(r.na)}</td>
              <td className="px-3 text-right"><UtilChip u={r.nu} plan={r.np} actual={r.na} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// space used, split: sellable · bad · other (blocked + not found + putaway pending)
const SEG = [
  { k: "good" as const, label: "Good", cls: "bg-ink/80" },
  { k: "bad" as const, label: "Bad", cls: "bg-bad" },
  { k: "other" as const, label: "Blocked / not found / putaway", cls: "bg-warn" },
];
function WhTile({ name, pts, tone }: { name: string; pts: WhPoint[]; tone: string }) {
  const cur = [...pts].reverse().find((p) => p.util != null);
  const prev = cur ? [...pts].reverse().find((p) => p.util != null && p.period < cur.period) : undefined;
  const u = cur?.util ?? 0;
  const cap = cur?.capacity || 1;
  const split = cur && cur.good != null;
  const free = cur ? Math.max(0, cur.capacity - (cur.inventory ?? 0)) : 0;
  const notSellable = cur && cur.inventory ? ((cur.bad ?? 0) + (cur.other ?? 0)) / cur.inventory : null;
  return (
    <div className="card p-4">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-2 text-[13px] font-semibold"><span className="size-2.5 rounded-full" style={{ background: tone }} />{name}</span>
        {cur && <span className={cn("rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold", u >= 0.9 ? "bg-bad-soft text-bad" : u >= 0.8 ? "bg-warn-soft text-warn" : "bg-accent-soft text-accent-ink")}>{u >= 0.9 ? "Near full" : u >= 0.8 ? "Tight" : "Healthy"}</span>}
      </div>
      <div className="mt-3 flex items-end gap-2">
        <span className="text-[28px] font-semibold leading-none tracking-[-0.02em] tabular">{pc(cur?.util ?? null)}</span>
        <span className="mb-1 text-[12.5px] font-medium text-ink-3">used · {cur ? mon(cur.period) : ""}</span>
        {prev?.util != null && cur?.util != null && <span className={cn("mb-1 ml-auto text-[12px] font-semibold tabular", cur.util > prev.util ? "text-bad" : "text-ok")}>{cur.util > prev.util ? "▲" : "▼"} {Math.abs((cur.util - prev.util) * 100).toFixed(1)} pts</span>}
      </div>
      {/* capacity bar: good | bad | other | free */}
      <div className="mt-3 flex h-2.5 rounded-full bg-muted">
        {(split ? [...SEG.map((sg) => ({ label: sg.label, cls: sg.cls, v: cur![sg.k] ?? 0 })), { label: "Free", cls: "", v: free }]
          : [{ label: "Used", cls: "bg-ink/80", v: cur?.inventory ?? 0 }, { label: "Free", cls: "", v: free }]).filter((x) => x.v > 0).map((x, i, all) => (
          <span key={x.label} className={cn("group relative h-full cursor-default transition-transform hover:scale-y-[1.6]", x.cls, i === 0 && "rounded-l-full", i === all.length - 1 && "rounded-r-full")} style={{ width: `${Math.min(100, (x.v / cap) * 100)}%` }}>
            <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 hidden -translate-x-1/2 whitespace-nowrap rounded-md bg-ink px-2 py-1 text-[11.5px] font-medium text-white shadow-lg group-hover:block">
              {x.label} · <b className="tabular">{lakh(x.v)}</b> · {pc(x.v / cap)} of capacity
            </span>
          </span>
        ))}
      </div>
      {split ? (
        <div className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-1 text-[12px]">
          {SEG.map((sg) => (
            <span key={sg.k} className="flex items-center gap-1.5 text-ink-3"><span className={cn("size-2 rounded-sm", sg.cls)} />{sg.label}<b className="ml-auto font-semibold tabular text-ink">{lakh(cur![sg.k] ?? 0)}</b></span>
          ))}
          <span className="flex items-center gap-1.5 text-ink-3"><span className="size-2 rounded-sm bg-muted ring-1 ring-inset ring-line" />Free<b className="ml-auto font-semibold tabular text-ink">{lakh(free)}</b></span>
          <span className="col-span-2 mt-1 flex items-center gap-1.5 border-t border-line pt-1.5 text-ink-2"><b className="font-semibold">Total used</b><b className="ml-auto font-semibold tabular text-ink">{lakh(cur!.inventory ?? 0)}</b><span className="text-ink-4">of {lakh(cur!.capacity)} capacity</span></span>
        </div>
      ) : <div className="mt-2 text-[12.5px] text-ink-3"><b className="font-semibold text-ink">{cur?.inventory != null ? lakh(cur.inventory) : "—"}</b> used of <b className="font-semibold text-ink">{cur ? lakh(cur.capacity) : "—"}</b> capacity</div>}
      {cur && cur.spUsed != null && <AreaMeter p={cur} />}
      {notSellable != null && notSellable > 0 && (
        <div className={cn("mt-2.5 rounded-lg px-2.5 py-1.5 text-[12px]", notSellable >= 0.08 ? "bg-bad-soft text-bad" : "bg-subtle text-ink-2")}>
          <b className="font-semibold">{pc(notSellable)}</b> of used space isn’t sellable (bad + blocked / not found / pending)
        </div>
      )}
    </div>
  );
}
// the Details column stays pinned beside the Warehouse column while months scroll
const PIN2 = "pin left-[140px] whitespace-nowrap px-4 py-2 shadow-[inset_-1px_0_0_var(--color-line)]";
/** The pre-pack area (pre-packs as packs + perfumes / shoes / bags / trolleys) against its own capacity, hoverable like the main bar. */
function AreaMeter({ p }: { p: WhPoint }) {
  const cap = p.spCap || Math.max(1, p.spUsed ?? 0);
  const parts = [{ label: "Pre-packs (pieces)", cls: "bg-accent", v: p.prepack ?? 0 }, { label: "Non-apparel (accessories, bags, perfumes, shoes …)", cls: "bg-[#7c5cbf]", v: p.special ?? 0 },
    ...(p.spCap ? [{ label: "Free", cls: "", v: Math.max(0, p.spCap - (p.spUsed ?? 0)) }] : [])].filter((x) => x.v > 0);
  return (
    <div className="mt-3 border-t border-line pt-2.5">
      <div className="flex items-baseline justify-between text-[12px]">
        <span className="font-semibold text-ink-2">Floor space (pre-pack area)</span>
        <span className="text-ink-3"><b className="font-semibold tabular text-ink">{lakh(p.spUsed ?? 0)}</b>{p.spCap ? <> of {lakh(p.spCap)} · <b className={cn("font-semibold tabular", (p.spUtil ?? 0) >= 0.9 ? "text-bad" : (p.spUtil ?? 0) >= 0.8 ? "text-warn" : "text-ok")}>{pc(p.spUtil)}</b></> : <span className="text-ink-4"> · set its capacity in Controls</span>}</span>
      </div>
      <div className="mt-1.5 flex h-2 rounded-full bg-muted">
        {parts.map((x, i, all) => (
          <span key={x.label} className={cn("group relative h-full cursor-default transition-transform hover:scale-y-[1.6]", x.cls, i === 0 && "rounded-l-full", i === all.length - 1 && "rounded-r-full")} style={{ width: `${Math.min(100, (x.v / cap) * 100)}%` }}>
            <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 hidden -translate-x-1/2 whitespace-nowrap rounded-md bg-ink px-2 py-1 text-[11.5px] font-medium text-white shadow-lg group-hover:block">
              {x.label} · <b className="tabular">{lakh(x.v)}</b>{p.spCap ? ` · ${pc(x.v / p.spCap)} of floor space` : ""}
            </span>
          </span>
        ))}
      </div>
      <div className="mt-1.5 flex flex-wrap gap-x-3 text-[11.5px] text-ink-3">
        <span className="flex items-center gap-1.5"><span className="size-2 rounded-sm bg-accent" />Pre-packs (pieces) <b className="tabular text-ink">{lakh(p.prepack ?? 0)}</b></span>
        <span className="flex items-center gap-1.5"><span className="size-2 rounded-sm bg-[#7c5cbf]" />Non-apparel <b className="tabular text-ink">{lakh(p.special ?? 0)}</b></span>
      </div>
    </div>
  );
}
function WhTable({ wh, prepack }: { wh: Data["wh"]; prepack: Data["prepack"] }) {
  const blocks: [string, WhPoint[], string][] = [["South (BLR)", wh.South, "#e8f0fe"], ["North (GGN)", wh.North, "#fdf2e3"], ["Total", wh.Total, "#e7f7ed"]];
  const pp = (name: string, m: string) => { const k = name.startsWith("South") ? "South" : name.startsWith("North") ? "North" : null; const v = prepack[m]; if (!v) return null; return k ? v[k] : (v.South ?? 0) + (v.North ?? 0); };
  const hasPP = Object.keys(prepack).length > 0;
  const hasArea = wh.Total.some((p) => p.spUsed != null || p.spCap != null);
  const hasSplit = wh.Total.some((p) => p.good != null);
  return (
    <div className="card overflow-x-auto">
      <table className="w-full min-w-[900px] border-collapse text-[13px]">
        <thead>
          <tr className="thead-hl text-[10.5px] font-semibold uppercase tracking-[0.08em]">
            <th className="pin left-0 w-[140px] min-w-[140px] px-4 py-2.5 text-left">Warehouse</th><th className="pin left-[140px] px-4 py-2.5 text-left shadow-[inset_-1px_0_0_var(--color-line)]">Details</th>
            {wh.months.map((m) => <th key={m} className="px-4 py-2.5 text-right">{new Date(`${m}T00:00:00Z`).toLocaleString("en-IN", { month: "short", year: "numeric", timeZone: "UTC" })}</th>)}
          </tr>
        </thead>
        <tbody>
          {blocks.map(([name, pts, bg]) => (
            <Fragment key={name}>
              <tr className="border-t border-line">
                <td rowSpan={3 + (hasSplit ? 3 : 0) + (hasArea ? 5 : hasPP ? 1 : 0)} className="pin left-0 w-[140px] min-w-[140px] px-4 py-2 align-middle text-[13px] font-semibold" style={{ background: bg }}>{name}</td>
                <td className={cn(PIN2, "text-ink-3")}>Capacity (lakh units)</td>
                {pts.map((p) => <td key={p.period} className="px-4 py-2 text-right tabular">{(p.capacity / 100000).toFixed(2)}</td>)}
              </tr>
              {hasSplit && ([["good", "Good stock"], ["bad", "Bad inventory"], ["other", "Blocked + not found + putaway pending"]] as const).map(([k, label]) => (
                <tr key={k} className="border-t border-line/60">
                  <td className={cn(PIN2, k === "bad" ? "text-bad" : k === "other" ? "text-warn" : "text-ink-3")}>{label}</td>
                  {pts.map((p) => <td key={p.period} className={cn("px-4 py-2 text-right tabular", k === "good" ? "text-ink-2" : k === "bad" ? "text-bad" : "text-warn")}>{p[k] != null ? (p[k]! / 100000).toFixed(2) : <span className="text-ink-4">—</span>}</td>)}
                </tr>
              ))}
              <tr className="border-t border-line/60">
                <td className={cn(PIN2, "text-ink-3")}>{hasSplit ? "Space used (lakh units)" : "Inventory (lakh units)"}</td>
                {pts.map((p) => <td key={p.period} className="px-4 py-2 text-right font-semibold tabular">{p.inventory != null ? (p.inventory / 100000).toFixed(2) : <span className="font-normal text-ink-4">—</span>}</td>)}
              </tr>
              <tr className="border-t border-line/60 bg-subtle/50">
                <td className={cn(PIN2, "bg-subtle font-semibold")}>Utilisation %</td>
                {pts.map((p) => (
                  <td key={p.period} className="px-4 py-2 text-right">
                    {p.util != null ? <span className={cn("rounded-full px-2 py-0.5 text-[12px] font-semibold tabular", p.util >= 0.9 ? "bg-bad-soft text-bad" : p.util >= 0.8 ? "bg-warn-soft text-warn" : "bg-accent-soft text-accent-ink")}>{(p.util * 100).toFixed(2)}%</span> : <span className="text-ink-4">—</span>}
                  </td>
                ))}
              </tr>
              {hasArea && ([["spCap", "Floor space capacity (lakh units)"], ["prepack", "Pre-pack stock (pieces, PP4 = 4)"], ["special", "Non-apparel (accessories, bags, belts, caps, perfumes, shoes, socks, sunglasses, trolleys)"], ["spUsed", "Floor space used"]] as const).map(([k, label]) => (
                <tr key={k} className="border-t border-line/60">
                  <td className={cn(PIN2, k === "spUsed" ? "font-medium text-ink-2" : "text-ink-3")}>{label}</td>
                  {pts.map((p) => <td key={p.period} className={cn("px-4 py-2 text-right tabular", k === "spUsed" ? "font-semibold" : "text-ink-3")}>{p[k] != null ? (p[k]! / 100000).toFixed(2) : <span className="font-normal text-ink-4">—</span>}</td>)}
                </tr>
              ))}
              {hasArea && (
                <tr className="border-t border-line/60 bg-subtle/50">
                  <td className={cn(PIN2, "bg-subtle font-semibold")}>Floor space utilisation %</td>
                  {pts.map((p) => <td key={p.period} className="px-4 py-2 text-right">{p.spUtil != null ? <span className={cn("rounded-full px-2 py-0.5 text-[12px] font-semibold tabular", p.spUtil >= 0.9 ? "bg-bad-soft text-bad" : p.spUtil >= 0.8 ? "bg-warn-soft text-warn" : "bg-accent-soft text-accent-ink")}>{(p.spUtil * 100).toFixed(2)}%</span> : <span className="text-ink-4">—</span>}</td>)}
                </tr>
              )}
              {hasPP && !hasArea && (
                <tr className="border-t border-line/60">
                  <td className={cn(PIN2, "text-ink-3")}>Pre-pack stock (separate area, units)</td>
                  {pts.map((p) => { const v = pp(name, p.period); return <td key={p.period} className="px-4 py-2 text-right tabular text-ink-3">{v != null ? (v / 100000).toFixed(2) : "—"}</td>; })}
                </tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function MonthlyReviewView({ d, daily = [] }: { d: Data; daily?: DailyView[] }) {
  const flows: { key: "outbound" | "inbound"; title: string }[] = [
    { key: "outbound", title: "Outbound — channels & stores" },
    { key: "inbound", title: "Inbound — inward, pre-pack, returns & categories" },
  ];
  const days = d.through;
  const ids = ["sop:trend", "sop:wh", "sop:flow", "sop:returns", ...d.views.map((v) => `sop:${v.def.key}`)];
  const flagged = (items: Insight[]) => items.filter((i) => i.tone === "bad" || i.tone === "warn").length;
  const Flags = ({ items }: { items: Insight[] }) => {
    const n = flagged(items);
    return n ? <span className="rounded-md bg-warn-soft px-1.5 py-0.5 text-[11px] font-semibold text-warn">{n} to watch</span> : <span className="rounded-md bg-accent-soft px-1.5 py-0.5 text-[11px] font-semibold text-accent-ink">On plan</span>;
  };
  const whTotal = d.wh.Total.findLast((p) => p.util != null);
  return (
    <div className="space-y-6">
      <div className="flex justify-end -mt-2"><ExpandAll ids={ids} /></div>
      <OverallAccuracy rows={d.overall} label={d.multi ? d.label : `${mon(d.period)}${d.mtd ? ` · MTD 1–${d.through}` : ""}`} mtd={d.mtd ? { through: d.through, days: d.days } : null} />

      <section className="space-y-2">
        <h2 className="label-caps px-1">Overview</h2>
        <Collapsible id="sop:trend" title="Month on month" sub="Actual ÷ plan for every view, Apr → now"
          summary={<span className="text-ink-3">{d.trend[0]?.periods.length ?? 0} months</span>}>
          <TrendTable trend={d.trend} current={d.months} mtdLabel={d.mtd ? `1–${d.through}` : null} />
        </Collapsible>
      </section>

      <section className="space-y-2">
        <h2 className="label-caps px-1">Capacity</h2>
        {/* how stock is counted — once, for utilisation and the inventory flow below */}
        <details className="card group px-4 py-2.5 text-[12px] text-ink-3 md:px-5">
          <summary className="cursor-pointer select-none font-medium text-ink-2">How stock is counted</summary>
          <div className="mt-2 space-y-1">
          <p><b className="font-semibold text-ink">Stock</b> = <span className="font-mono text-[11.5px] text-ink-2">INVENTORY + Inventory Blocked + Not Found + Bad Inventory + Putaway Pending</span> <span className="text-ink-4">(Putback Pending and Pending Inventory Assessment not counted)</span></p>
          <p><b className="font-semibold text-ink">Bin space utilisation</b> = stock of warehouse categories ÷ bin space (warehouse) capacity · <b className="font-semibold text-ink">Floor space utilisation</b> = (pre-pack stock in pieces — PP4 = 4 — + non-apparel stock) ÷ floor space capacity</p>
          <p><b className="font-semibold text-ink">Inventory flow</b> · opening = stock on the last day before the month, closing = stock on the last day in it (both areas) · inward = category putaway + return putaway · outward = B2C + B2B marketplace + store dispatch · capacity = bin space + floor space, each also on its own line</p>
          </div>
        </details>
        <Collapsible id="sop:wh" icon={<Warehouse size={15} />} title="Warehouse utilisation" sub="South (BLR) · North (GGN) · space used = good + bad + blocked + not found + putaway pending, vs capacity, by month"
          summary={<>
            {whTotal && <span className="flex items-center gap-1.5 text-ink-3">Total <span className="font-semibold text-ink tabular">{pc(whTotal.util)}</span><span className="text-ink-4">· {mon(whTotal.period)}</span></span>}
            <Flags items={d.whInsights} />
          </>}>
          <p className="border-b border-line bg-subtle/50 px-4 py-2 text-[12px] text-ink-3 md:px-5">Warehouse and floor-space capacity are set by month in <a href="/sop/controls" className="font-medium text-ink underline underline-offset-2">S&amp;OP › Controls</a>.</p>
          <div className="space-y-4 p-4 md:p-5">
            <div className="grid gap-3 lg:grid-cols-3">
              <WhTile name="South (BLR)" pts={d.wh.South} tone="#2563eb" />
              <WhTile name="North (GGN)" pts={d.wh.North} tone="#ea580c" />
              <WhTile name="Total" pts={d.wh.Total} tone="var(--color-ink)" />
            </div>
            {d.whInsights.length > 0 && <InsightCards items={d.whInsights} />}
            <WhTable wh={d.wh} prepack={d.prepack} />
          </div>
        </Collapsible>
        <Collapsible id="sop:flow" icon={<ArrowDownToLine size={15} />} title="Inventory flow" sub="Opening → inward (category + returns) → outward → closing, by warehouse"
          summary={<>
            {d.flowNow.map((f) => <span key={f.warehouse} className="text-ink-3">{f.warehouse} close <b className={cn("font-semibold tabular", f.utilClose >= 1 ? "text-bad" : f.utilClose >= 0.9 ? "text-warn" : "text-ink")}>{pc(f.utilClose)}</b></span>)}
            <Flags items={d.flowInsights} />
          </>}>
          <div className="space-y-4 p-4 md:p-5">
            {d.flowInsights.length > 0 && <InsightCards items={d.flowInsights} />}
            <FlowTable rows={d.flow} current={d.period} wh={d.wh} />
          </div>
        </Collapsible>
        <Collapsible id="sop:returns" title="Returns" sub="Units returned into each warehouse, and as a share of forward volume"
          summary={<Flags items={d.returnsInsights.filter((i) => i.tone !== "info")} />}>
          <div className="space-y-4 p-4 md:p-5">
            {d.returnsInsights.length > 0 && <InsightCards items={d.returnsInsights} />}
            <ReturnsTable rows={d.returns} />
          </div>
        </Collapsible>
      </section>

      {flows.map((f) => (
        <section key={f.key} className="space-y-2">
          <h2 className="label-caps flex items-center gap-1.5 px-1">{f.key === "outbound" ? <ArrowUpFromLine size={12} /> : <ArrowDownToLine size={12} />}{f.title}</h2>
          {d.views.filter((v) => v.def.flow === f.key).map((v) => {
            const t = v.rows.find((r) => r.kind === "total")!;
            // month still running: the plan shown is the MTD plan (B2B marketplace: month plan and % of month)
            const monthOnly = d.mtd && v.noMtd, full = t.ftp ?? t.tp;
            const planLabel = monthOnly ? "Month plan" : d.mtd ? `MTD plan 1–${d.through}` : "Plan";
            const planVal = monthOnly ? full : t.tp;
            return (
              <Collapsible key={v.def.key} id={`sop:${v.def.key}`} title={v.def.title} sub={d.multi ? `${v.def.sub.replace(/ by week$/, "")} · ${d.label}` : `${v.def.sub} · 1–${days} ${mon(d.period)}`}
                summary={<>
                  <span className="hidden text-ink-3 sm:inline">{planLabel} <b className="font-semibold text-ink tabular">{fmt(planVal)}</b></span>
                  <span className="hidden text-ink-3 sm:inline">Actual <b className="font-semibold text-ink tabular">{fmt(t.ta)}</b></span>
                  {t.ta === 0 && planVal > 0 ? <span className="text-[12px] text-ink-4">awaiting actuals</span>
                    : monthOnly ? <span className="text-ink-3"><b className="font-semibold text-ink tabular">{full > 0 ? Math.round((t.ta / full) * 100) : 0}%</b> of month</span>
                    : <><UtilChip u={t.tu} plan={t.tp} actual={t.ta} /><Flags items={v.insights} /></>}
                </>}>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-line px-4 py-2.5 text-[12px] md:px-5">
                  {d.mtd && !monthOnly && <span className="text-ink-3">Month plan <b className="font-semibold text-ink tabular">{fmt(full)}</b></span>}
                  <span className="text-ink-3">{planLabel} <b className="font-semibold text-ink tabular">{fmt(planVal)}</b></span>
                  <span className="text-ink-3">Actual <b className="font-semibold text-ink tabular">{fmt(t.ta)}</b></span>
                  {monthOnly ? <span className="text-ink-3">Achieved <b className="font-semibold text-ink tabular">{full > 0 ? Math.round((t.ta / full) * 100) : 0}%</b> of month · balance <b className="font-semibold text-ink tabular">{fmt(Math.max(0, full - t.ta))}</b></span> : (<>
                  <span className="flex items-center gap-1.5 text-ink-3">South <UtilChip u={t.su} plan={t.sp} actual={t.sa} /></span>
                  <span className="flex items-center gap-1.5 text-ink-3">North <UtilChip u={t.nu} plan={t.np} actual={t.na} /></span>
                  {d.mtd && <span className="text-ink-3">Achieved <b className="font-semibold text-ink tabular">{full > 0 ? Math.round((t.ta / full) * 100) : 0}%</b> of month ({Math.round((d.through / d.days) * 100)}% of days gone)</span>}</>)}
                </div>
                {/* table on the left, the function's own insight tile on the right (stacks on smaller screens) */}
                <div className="grid gap-4 p-3 md:p-4 xl:grid-cols-[minmax(0,1fr)_320px]">
                  <div className="min-w-0 overflow-hidden rounded-xl border border-line">
                    {d.multi ? <ViewTable rows={v.rows} label={v.def.rowLabel} />
                      : <ExpandTable rows={v.rows} label={v.def.rowLabel} viewKey={v.def.key} weekly={!!v.def.weekly} split={d.daySplit[v.def.key] ?? null} period={d.period} mtd={d.mtd ? { through: d.through, days: d.days } : null} noMtd={v.noMtd} />}
                  </div>
                  <FunctionTile viewKey={v.def.key} total={t} rows={v.rows} insights={v.insights} daily={daily} notes={d.notes} owners={d.owners} period={d.multi ? null : d.period} mtd={d.mtd ? { through: d.through, days: d.days } : null} noMtd={v.noMtd} />
                </div>
              </Collapsible>
            );
          })}
        </section>
      ))}
      <div className="flex flex-wrap items-center gap-2 text-[12px] text-ink-3">
        <span className="font-semibold text-ink-2">Utilisation key:</span>
        <UtilChip u={1} plan={1} actual={1} /> within ±20% <UtilChip u={0.7} plan={1} actual={1} /> 50–80% <UtilChip u={0.4} plan={1} actual={1} /> below 50% <UtilChip u={1.3} plan={1} actual={1} /> 120–150% <UtilChip u={1.6} plan={1} actual={1} /> 150%+ · Totals are calculated from the South + North figures.
      </div>
    </div>
  );
}

const monL = (p: string) => new Date(`${p}T00:00:00Z`).toLocaleString("en-IN", { month: "short", timeZone: "UTC" });

function TrendTable({ trend, current, mtdLabel }: { trend: { def: { key: string; title: string }; periods: string[]; cells: ({ period: string; plan: number; actual: number; util: number | null } | null)[] }[]; current: string[]; mtdLabel: string | null }) {
  const last = current.at(-1);
  const periods = trend[0]?.periods ?? [];
  return (
    <div className="overflow-x-auto">
      <table className="table-base min-w-[640px]">
        <thead><tr><th>View</th>{periods.map((p) => <th key={p} className={cn("text-right", current.includes(p) && "!text-ink")}>{monL(p)}{p === last && mtdLabel ? ` · ${mtdLabel}` : ""}</th>)}</tr></thead>
        <tbody>{trend.map((r) => (
          <tr key={r.def.key}>
            <td className="font-medium">{r.def.title}</td>
            {r.cells.map((c, i) => (
              <td key={i} className={cn("text-right", current.includes(periods[i]) && "bg-subtle/60")} title={c ? `Plan ${fmt(c.plan)} · Actual ${fmt(c.actual)}` : undefined}>
                {c ? <UtilChip u={c.util} plan={c.plan} actual={c.actual} /> : <span className="text-ink-4">—</span>}
              </td>
            ))}
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

/** Opening → closing per warehouse (both areas), with bin space (racked categories) and floor space (pre-pack area) each on a line under it. */
function FlowTable({ rows, current, wh }: { rows: FlowCalc[]; current: string; wh: Data["wh"] }) {
  const periods = [...new Set(rows.map((r) => r.period))].sort().reverse();
  const cell = (v: number) => <td className="text-right tabular">{lakh(v)}</td>;
  const area = (w: "South" | "North", p: string) => {
    const pts = wh[w], i = pts.findIndex((x) => x.period === p), at = pts[i], prev = i > 0 ? pts[i - 1] : undefined;
    if (!at || (at.spUsed == null && at.spCap == null)) return null;
    return {
      bin: { label: "Bin space", note: "warehouse categories", cap: at.capacity || null, open: prev?.inventory ?? null, close: at.inventory },
      floor: { label: "Floor space", note: "pre-packs (pieces) + non-apparel", cap: at.spCap, open: prev?.spUsed ?? null, close: at.spUsed },
    };
  };
  const u = (v: number | null, c: number | null) => (v != null && c ? v / c : null);
  const utilCls = (x: number | null) => (x == null ? "text-ink-4" : x >= 1 ? "text-bad" : x >= 0.9 ? "text-warn" : "text-ink");
  return (
    <div className="card overflow-x-auto">
      <table className="table-base min-w-[900px]">
        <thead><tr><th>Month</th><th>WH</th><th className="text-right">Capacity</th><th className="text-right">Opening</th><th className="text-right">Util (open)</th><th className="text-right">Inward · category</th><th className="text-right">Inward · returns</th><th className="text-right">Outward</th><th className="text-right">Closing</th><th className="text-right">Util (close)</th><th className="text-right">Change</th></tr></thead>
        <tbody>{periods.flatMap((p) => rows.filter((r) => r.period === p).flatMap((r, i) => {
          const ar = area(r.warehouse, p);
          // the warehouse line holds both areas (capacity already = warehouse + floor space)
          const cap = r.capacity, uo = u(r.opening, cap), uc = u(r.closing, cap);
          return [
          <tr key={`${p}${r.warehouse}`} className={cn(p === current && "bg-subtle/50")}>
            <td className="font-medium">{i === 0 ? monL(p) : ""}</td>
            <td>{r.warehouse}</td>
            {cell(cap)}{cell(r.opening)}
            <td className="text-right tabular text-ink-3">{pc(uo)}</td>
            {cell(r.inward_category)}{cell(r.inward_returns)}{cell(r.outward)}{cell(r.closing)}
            <td className={cn("text-right font-semibold tabular", utilCls(uc))}>{pc(uc)}</td>
            <td className={cn("text-right tabular", r.build > 0 ? "text-warn" : "text-ok")}>{r.build >= 0 ? "+" : "−"}{lakh(Math.abs(r.build))}</td>
          </tr>,
          ...(ar ? [ar.bin, ar.floor].map((fl) => (
          <tr key={`${p}${r.warehouse}${fl.label}`} className={cn("text-[12px] text-ink-3", p === current && "bg-subtle/50")}>
            <td />
            <td className="whitespace-nowrap pl-5">↳ {fl.label}</td>
            <td className="text-right tabular">{fl.cap != null ? lakh(fl.cap) : "—"}</td>
            <td className="text-right tabular">{fl.open != null ? lakh(fl.open) : "—"}</td>
            <td className="text-right tabular">{pc(u(fl.open, fl.cap))}</td>
            <td colSpan={3} className="text-right text-[11.5px] text-ink-4">{fl.note}</td>
            <td className="text-right tabular">{fl.close != null ? lakh(fl.close) : "—"}</td>
            <td className={cn("text-right font-semibold tabular", utilCls(u(fl.close, fl.cap)))}>{pc(u(fl.close, fl.cap))}</td>
            <td className="text-right tabular">{fl.open != null && fl.close != null ? `${fl.close >= fl.open ? "+" : "−"}${lakh(Math.abs(fl.close - fl.open))}` : "—"}</td>
          </tr>)) : []),
          ];
        }))}</tbody>
      </table>
    </div>
  );
}

function ReturnsTable({ rows }: { rows: ReturnsRow[] }) {
  const periods = [...new Set(rows.map((r) => r.period))].sort().reverse();
  const at = (p: string, w: "South" | "North") => rows.find((r) => r.period === p && r.warehouse === w);
  const rate = (v: number | null) => <span className={cn("tabular", v == null ? "text-ink-4" : v >= 0.35 ? "font-semibold text-bad" : v >= 0.25 ? "text-warn" : "text-ink-2")}>{pc(v)}</span>;
  return (
    <div className="card overflow-x-auto">
      <table className="table-base min-w-[820px]">
        <thead>
          <tr><th rowSpan={2}>Month</th><th colSpan={4} className="text-center">South</th><th colSpan={4} className="text-center">North</th></tr>
          <tr>{["South", "North"].flatMap((w) => [<th key={`${w}1`} className="text-right">B2C</th>, <th key={`${w}2`} className="text-right">B2C rate</th>, <th key={`${w}3`} className="text-right">Store / B2B</th>, <th key={`${w}4`} className="text-right">Store rate</th>])}</tr>
        </thead>
        <tbody>{periods.map((p) => (
          <tr key={p}>
            <td className="font-medium">{monL(p)}</td>
            {(["South", "North"] as const).flatMap((w) => { const r = at(p, w); return [
              <td key={`${w}a`} className="text-right tabular">{r?.b2c != null ? lakh(r.b2c) : "—"}</td>,
              <td key={`${w}b`} className="text-right">{rate(returnRate(r?.b2c ?? null, r?.fwd_b2c ?? null))}</td>,
              <td key={`${w}c`} className="text-right tabular">{r?.b2b != null ? lakh(r.b2b) : "—"}</td>,
              <td key={`${w}d`} className="text-right">{rate(returnRate(r?.b2b ?? null, r?.fwd_retail ?? null))}</td>,
            ]; })}
          </tr>
        ))}</tbody>
      </table>
      <p className="border-t border-line px-3 py-2 text-[11.5px] text-ink-4">Rate = returns ÷ forward volume of the same month (B2C forward; retail forward for store returns). Months without a forward split show volumes only.</p>
    </div>
  );
}

/** Overall plan vs actual by flow: a tile per flow, then plan, actual and accuracy for Total, South and North. */
const accTone = (a: number) => (a >= 0.9 ? "text-ok" : a >= 0.75 ? "text-warn" : "text-bad");
const Acc = ({ a, strong }: { a: number | null; strong?: boolean }) => (a == null ? <span className="text-ink-4">—</span>
  : <span className={cn("tabular", strong && "font-semibold", accTone(a))}>{pc(a)}</span>);
const awaiting = (r: OverallRow) => (r.fta ?? r.ta) === 0 && (r.ftp ?? r.tp) > 0;

function FlowTile({ r, mtd }: { r: OverallRow; mtd: boolean }) {
  const wait = awaiting(r);
  return (
    <div className="card p-4">
      <div className="flex items-center justify-between text-[12px] font-medium text-ink-3"><span>{r.label}</span><span>{mtd ? "MTD accuracy" : "Accuracy"}</span></div>
      <div className={cn("mt-2 text-[26px] font-semibold leading-none tracking-[-0.02em] tabular", r.acc == null || wait ? "text-ink-4" : accTone(r.acc))}>{wait ? "—" : pc(r.acc)}</div>
      <div className="mt-2 text-[12px] text-ink-3">{wait ? "Awaiting actuals" : <>Actual <b className="font-semibold tabular text-ink">{fmt(r.ta)}</b> of <b className="font-semibold tabular text-ink">{fmt(r.tp)}</b>
        {r.devPct != null && <span className={cn("ml-1.5 tabular", Math.abs(r.devPct) > 0.2 ? "font-semibold text-bad" : "text-ink-3")}>{r.devPct > 0 ? "+" : ""}{Math.round(r.devPct * 100)}%</span>}</>}</div>
      <div className="mt-2.5 flex gap-4 border-t border-line pt-2 text-[12px] text-ink-3">
        <span>South <Acc a={wait ? null : r.sAcc} strong /></span><span>North <Acc a={wait ? null : r.nAcc} strong /></span>
      </div>
    </div>
  );
}

function OverallAccuracy({ rows, label, mtd }: { rows: OverallRow[]; label: string; mtd?: { through: number; days: number } | null }) {
  if (!rows.length) return null;
  const left = mtd ? Math.max(1, mtd.days - mtd.through) : 0;
  const totalCols = mtd ? 5 : 4, cols = 1 + totalCols + 6 + (mtd ? 3 : 0);
  const G = "border-l border-line";
  const groups = ["Inwards", "Outwards", "Returns"] as const;
  return (
    <section className="space-y-2">
      <h2 className="label-caps px-1">Overall accuracy · {label}</h2>
      <div className="grid gap-3 sm:grid-cols-3">{rows.filter((r) => r.kind === "subtotal").map((r) => <FlowTile key={r.key} r={r} mtd={!!mtd} />)}</div>
      <div className="card overflow-x-auto">
        <table className="table-base min-w-[1040px]">
          <thead>
            <tr><th />
              <th colSpan={totalCols} className="text-center">Total</th>
              <th colSpan={3} className={cn("text-center", G)}>South</th>
              <th colSpan={3} className={cn("text-center", G)}>North</th>
              {mtd && <th colSpan={3} className={cn("text-center", G)}>Rest of month</th>}
            </tr>
            <tr><th>Flow</th>
              {mtd && <th className="text-right">Month plan</th>}
              <th className="text-right">{mtd ? `Plan 1–${mtd.through}` : "Plan"}</th><th className="text-right">Actual</th><th className="text-right">Dev %</th><th className="text-right">Accuracy</th>
              {["South", "North"].map((w) => <Fragment key={w}><th className={cn("text-right", G)}>Plan</th><th className="text-right">Actual</th><th className="text-right">Accuracy</th></Fragment>)}
              {mtd && <><th className={cn("text-right", G)}>% of month</th><th className="text-right">Balance</th><th className="text-right">Needed / day</th></>}
            </tr>
          </thead>
          {groups.map((g) => {
            const rs = rows.filter((r) => r.flow === g);
            if (!rs.length) return null;
            return (
              <tbody key={g}>
                <tr><td colSpan={cols} className="!h-8 bg-subtle/60 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-ink-4">{g}</td></tr>
                {rs.map((r) => (
                  <tr key={r.key} className={cn(r.kind === "subtotal" && "bg-subtle/40 font-semibold")}>
                    <td className={cn(r.kind ? "font-semibold" : r.subset ? "pl-8 text-ink-3" : "pl-5")}>{r.label}{r.noMtd && <span className="ml-1.5 text-[11px] font-normal text-ink-4">month plan only</span>}</td>
                    {mtd && <td className="text-right tabular text-ink-3">{fmt(r.ftp ?? r.tp)}</td>}
                    <td className="text-right tabular">{r.noMtd ? <span className="text-ink-4">—</span> : fmt(r.tp)}</td>
                    {awaiting(r) ? (
                      // Sep onwards comes from Snowflake: no feed yet is not a −100% miss
                      <td colSpan={cols - (mtd ? 3 : 2)} className="text-right text-[12px] text-ink-4">Awaiting Snowflake actuals{r.key === "liquidation" ? " — Malhar uploads gatepass actuals (Inputs)" : ""}</td>
                    ) : (<>
                      <td className="text-right tabular">{fmt(r.noMtd ? (r.fta ?? r.ta) : r.ta)}</td>
                      {r.noMtd ? <td colSpan={8} className="text-right text-[11.5px] text-ink-4">planned for the month — any day</td> : (<>
                        <td className={cn("text-right tabular", r.devPct == null ? "text-ink-4" : Math.abs(r.devPct) > 0.2 ? "font-semibold text-bad" : "text-ink-2")}>{r.devPct == null ? "—" : `${r.devPct > 0 ? "+" : ""}${Math.round(r.devPct * 100)}%`}</td>
                        <td className="text-right"><Acc a={r.acc} strong /></td>
                        <td className={cn("text-right tabular text-ink-3", G)}>{fmt(r.sp)}</td><td className="text-right tabular">{fmt(r.sa)}</td><td className="text-right"><Acc a={r.sAcc} /></td>
                        <td className={cn("text-right tabular text-ink-3", G)}>{fmt(r.np)}</td><td className="text-right tabular">{fmt(r.na)}</td><td className="text-right"><Acc a={r.nAcc} /></td>
                      </>)}
                      {mtd && (() => {
                        const full = r.ftp ?? r.tp, got = r.fta ?? r.ta, bal = full - got, share = full > 0 ? got / full : null;
                        return (<>
                          <td className={cn("text-right tabular", G)}>{share == null ? "—" : <span className={cn(share >= (mtd.through / mtd.days) * 0.8 ? "text-ink-2" : "text-bad")}>{pc(share)}</span>}</td>
                          <td className="text-right tabular">{bal > 0 ? fmt(bal) : <span className="text-ok">done</span>}</td>
                          <td className="text-right tabular text-ink-2">{bal > 0 ? fmt(bal / left) : "—"}</td>
                        </>);
                      })()}
                    </>)}
                  </tr>
                ))}
              </tbody>
            );
          })}
        </table>
        <p className="border-t border-line px-3 py-2 text-[11.5px] text-ink-4">Accuracy = 1 − |actual − plan| ÷ plan · Dev % + is above plan{mtd
          ? <> · Plan 1–{mtd.through} is the plan through the last day with actuals; % of month is against {pc(mtd.through / mtd.days)} of days gone · B2B marketplace has a month plan only</>
          : <> · Pre-pack sits inside category inward and is counted once</>}.</p>
      </div>
    </section>
  );
}
