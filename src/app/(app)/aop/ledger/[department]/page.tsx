import { Fragment } from "react";
import { notFound } from "next/navigation";
import { AopHeader } from "@/components/aop/AopNav";
import { EmptyState } from "@/components/ui";
import { inrFull } from "@/lib/format";
import { requireAop } from "@/server/auth/grants";
import { allItemsOf, editableItemIds, listCycles, loadModel, resolveCycle, type ItemRow } from "@/server/aop/model";
import { ledgerDetails, setInvoiceStatus, statuses } from "@/server/aop/ledger";
import { tracker } from "@/server/aop/tracker";
import { monLabel } from "@/server/aop/calc";

const departments = { warehouse: "Warehousing & Fulfilment", logistics: "Logistics", packaging: "Packaging", saas: "SaaS" };
const money = (n: number | null) => n == null ? <span className="text-ink-4">not booked</span> : inrFull(n);

export default async function Ledger({ params, searchParams }: {
  params: Promise<{ department: string }>;
  searchParams: Promise<{ cycle?: string }>;
}) {
  const user = await requireAop();
  const { department } = await params;
  if (!Object.hasOwn(departments, department)) notFound();
  const active = department as keyof typeof departments;
  const [cycles, cycle] = await Promise.all([listCycles(), resolveCycle((await searchParams).cycle)]);
  const model = cycle && await loadModel(cycle.id);
  const fn = model?.functions.find((f) => f.name === departments[active]);
  const header = <AopHeader active={active} cycleId={cycle?.id ?? null} cycles={cycles} title={departments[active]}
    subtitle="Actuals show amounts posted so far. Owners confirm invoice status separately. Full-year totals sum entered months." />;
  if (!fn || !model || !cycle) return <>{header}<EmptyState title="No lines in this cycle" /></>;

  const { months } = model;
  const { id: cycleId, source_file: sourceFile } = cycle;
  const items = allItemsOf(fn);
  const details = await ledgerDetails(items.map((i) => i.id));
  const editable = editableItemIds(model, user);
  const groups = [...new Set(items.map((i) => i.section_id))];
  const columns = [...model.months, "FY"];
  function row(label: string, lines: ItemRow[], line?: ItemRow) {
    return <tr key={line?.id ?? label} className={line ? "tabular" : "bg-subtle font-semibold tabular"}>
      <th scope="row" className="sticky left-0 z-10 min-w-56 bg-canvas text-left">{label}</th>
      {columns.map((period) => {
        const total = tracker(lines, period === "FY" ? months : [period]);
        const key = line && line.id + period;
        const status = key && details.status.get(key);
        const source = key && details.source.get(key);
        const populated = total.actual != null || total.provision != null || total.budget != null;
        return <Fragment key={period}>
          <td className="border-l border-line text-right">{money(total.budget)}</td>
          <td className="text-right">{money(total.provision)}</td>
          <td className="text-right">{money(total.actual)}</td>
          {period !== "FY" && (line ? <>
            <td>{editable.has(line.id) ?
              <form action={setInvoiceStatus.bind(null, cycleId, line.id, period)} className="flex gap-2">
                <select aria-label={label + " " + period} name="status" required defaultValue={status ?? ""}>
                  <option disabled value="">Unconfirmed</option>
                  {statuses.map((option) => <option key={option}>{option}</option>)}
                </select>
                <button className="text-accent-ink">Save</button>
              </form> : status ?? "Unconfirmed"}</td>
            <td className="max-w-80 whitespace-normal text-xs">{source || (populated ? line.reference || sourceFile || "AOP entry · source unrecorded" : "—")}</td>
          </> : <td colSpan={2}>{total.reported} / {total.expected} lines in</td>)}
        </Fragment>;
      })}
    </tr>;
  }
  return <>{header}
    <div className="card max-h-[75vh] overflow-auto">
      <table className="table-base whitespace-nowrap">
        <thead className="sticky top-0 z-20 bg-canvas">
          <tr><th rowSpan={2} className="sticky left-0 bg-canvas">Section / line</th>
            {columns.map((p) => <th key={p} colSpan={p === "FY" ? 3 : 5} className="border-l border-line">{p === "FY" ? "Full year" : monLabel(p)}</th>)}</tr>
          <tr>{columns.map((p) => <Fragment key={p}><th>Budget</th><th>Provision</th><th>Actual</th>
            {p !== "FY" && <><th>Invoice status</th><th>Source</th></>}</Fragment>)}</tr>
        </thead>
        <tbody>
          {row(fn.name + " total", items)}
          {groups.map((id) => {
            const lines = items.filter((i) => i.section_id === id);
            return <Fragment key={id}>{row(model.sectionById.get(id)!.name, lines)}
              {lines.map((i) => row(i.name, [i], i))}</Fragment>;
          })}
        </tbody>
      </table>
    </div>
  </>;
}
