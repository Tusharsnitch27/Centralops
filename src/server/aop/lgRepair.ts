import "server-only";
import { tx, type Tx } from "../db";
import { logActivity } from "../core/activity";
import { autoPosted, FILLED, MP_UNSPLIT, RETIRED_LINE } from "./lgImport";

/**
 * Corrects labels earlier logistics loads stored wrongly. Every changed row is kept whole, before and after, in lg_repair, so an undo puts back
 * exactly what was there, and refuses when a row has changed since. No amount is split, estimated or removed:
 *  1. marketplace shipments stored as store returns, or under a combined carrier label → Marketplace, carrier and direction unresolved;
 *  2. Blitz Hyperlocal bill rows → added into Blitz of the same month and type;
 *  3. the AOP figures those rows posted, only where nobody has changed them since.
 */
type Row = Record<string, unknown>;
export type Change = { table: "lg_rvp_month" | "lg_b2c_month" | "aop_period_values" | "aop_items"; what: string; before: Row | null; after: Row | null };
export type OpenItem = { what: string; rows: number; amount: number | null; next: string };
const rs = (v: unknown) => `₹${Number(v).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const mon = (m: unknown) => String(m).slice(0, 7);

async function plan(t: Tx): Promise<Change[]> {
  const rowsOf = async (table: string, where: string, args: unknown[] = []) => (await t.q<{ r: Row }>(`select to_jsonb(x) as r from ${table} x where ${where} order by 1`, args)).map((x) => x.r);
  const out: Change[] = [];
  for (const r of await rowsOf("lg_rvp_month", "direction = 'UNKNOWN'")) {
    const mp = /^mp([^a-z]|$)|\(mp\)/i.test(String(r.partner)) || /marketplace/i.test(String(r.flow));
    out.push({ table: "lg_rvp_month", before: r, after: { ...r, ...(mp ? MP_UNSPLIT : { flow: "Store returns", direction: "RVP" }) },
      what: mp ? `${mon(r.month)}: "${r.partner}" was stored as ${r.flow}. It is marketplace, carrier and direction not stated in the file` : `${mon(r.month)}: ${r.partner} store returns, direction recorded` });
  }
  const hyper = await rowsOf("lg_b2c_month", "courier = $1", [RETIRED_LINE]), blitz = await rowsOf("lg_b2c_month", "courier = 'Blitz'");
  const add = (a: unknown, b: unknown) => (a == null || b == null ? null : Number(a) + Number(b));
  for (const h of hyper) {
    const b = blitz.find((x) => x.month === h.month && x.type === h.type);
    out.push({ table: "lg_b2c_month", before: h, after: b ? null : { ...h, courier: "Blitz" }, what: `${mon(h.month)}: Hyperlocal ${h.type}, ${h.awbs} AWBs, ${rs(h.cost)}, back into Blitz` });
    if (b) out.push({ table: "lg_b2c_month", before: b, after: { ...b, awbs: add(b.awbs, h.awbs), cost: add(b.cost, h.cost), qty: add(b.qty, h.qty), cell: `${b.cell} + ${h.cell}` }, what: `${mon(b.month)}: Blitz ${b.type} now ${add(b.awbs, h.awbs)} AWBs, ${rs(add(b.cost, h.cost))}` });
  }
  const months = [...new Set(hyper.map((h) => String(h.month)))], auto = await autoPosted(t);
  const cells = (name: string) => rowsOf("aop_period_values", `x.actual is not null and x.item_id in (select i.id from aop_items i join aop_cycles c on c.id = i.cycle_id and c.status = 'active' where i.name = $1)`, [name]);
  const mine = (c: Row) => auto(String(c.item_id), String(c.period), Number(c.actual), c.updated_by as string | null);
  const retired = await cells(RETIRED_LINE);
  for (const c of retired.filter(mine)) out.push({ table: "aop_period_values", before: c, after: { ...c, actual: null }, what: `${mon(c.period)}: AOP line ${RETIRED_LINE}, ${rs(c.actual)} posted from the file, taken back out` });
  for (const c of (await cells("Bigshort Pvt Ltd (Blitz)")).filter((c) => months.includes(String(c.period)) && mine(c))) {
    const all = [...hyper, ...blitz].filter((r) => r.month === c.period).reduce((a, r) => a + Number(r.cost), 0);
    out.push({ table: "aop_period_values", before: c, after: { ...c, actual: all }, what: `${mon(c.period)}: AOP line Bigshort Pvt Ltd (Blitz) ${rs(c.actual)} → ${rs(all)}` });
  }
  // the line goes only when nothing but its own postings was on it
  if (retired.length && retired.every(mine)) for (const i of await rowsOf("aop_items", `x.active and x.name = $1 and x.cycle_id in (select id from aop_cycles where status = 'active')
      and not exists (select 1 from aop_period_values v where v.item_id = x.id and coalesce(v.plan, v.forecast) is not null)`, [RETIRED_LINE]))
    out.push({ table: "aop_items", before: i, after: { ...i, active: false }, what: `AOP line ${RETIRED_LINE} hidden. It holds no other figure` });
  return out;
}

/** One change, only if the row is still exactly `from`. */
async function put(t: Tx, table: string, from: Row | null, to: Row | null) {
  if (from && to) {
    const cols = Object.keys(to);
    return (await t.q(`update ${table} t set ${cols.map((c) => `"${c}" = x."${c}"`).join(", ")} from jsonb_populate_record(null::${table}, $2::jsonb) x where to_jsonb(t) = $1::jsonb returning 1`, [JSON.stringify(from), JSON.stringify(to)])).length;
  }
  if (from) return (await t.q(`delete from ${table} t where to_jsonb(t) = $1::jsonb returning 1`, [JSON.stringify(from)])).length;
  return (await t.q(`insert into ${table} select * from jsonb_populate_record(null::${table}, $1::jsonb) returning 1`, [JSON.stringify(to)])).length;
}
async function run(t: Tx, actorId: string, changes: Change[], back: boolean) {
  for (const c of back ? [...changes].reverse() : changes) {
    const [from, to] = back ? [c.after, c.before] : [c.before, c.after];
    if (await put(t, c.table, from, to) !== 1) throw new Error(`Changed since: ${c.what}. Nothing was ${back ? "undone" : "corrected"}`);
    // logged as a file posting, so the next bill still recognises the figure as its own
    if (c.table === "aop_period_values" && to?.actual != null) await logActivity({ actorId, entityType: "aop_item", entityId: String(to.item_id), action: FILLED, from: { period: from!.period, actual: from!.actual }, to: { period: to.period, actual: to.actual },
      summary: `${back ? "Undid" : "Corrected"} a logistics label repair. ${c.what}` }, t);
  }
}

/** What stays open after the repair: the files hold no evidence for it, or it needs its file loaded again. */
const openItems = async (t: Tx): Promise<OpenItem[]> => (await t.q<OpenItem>(`
  select 'Marketplace months with no carrier or direction split' as what, count(*)::int as rows, sum(amount)::float8 as amount, 'Needs an invoice list with carrier and shipment type' as next
    from lg_rvp_month where partner in ('Mp', 'Movemate / Ekart (MP)', '${MP_UNSPLIT.partner}')
  union all select 'B2B LRs whose labels disagree or are blank', count(*)::int, sum(freight)::float8, 'Owner to state the business purpose' from lg_b2b_lr where lg_purpose(type, category) = 'To review'
  union all select 'B2B LRs with no billed freight, own vehicles aside', count(*)::int, null, 'Confirm the shared trip or invoice group before any allocation' from lg_b2b_lr where coalesce(freight, 0) = 0 and lg_mode(type, category, remark) <> 'Own vehicle'
  union all select 'Ad hoc LRs stored without their subtype', count(*)::int, sum(freight)::float8, 'Load the April to October master again to keep the subtype' from lg_b2b_lr where type = 'Adhoc' and source_type is null
  union all select 'Hyperlocal rows in courier cost by category', count(*)::int, sum(cost)::float8, 'Load the category CSV for that month again' from lg_b2c_cat where courier = '${RETIRED_LINE}'
  union all select 'Courier months with more returns than ten times forward AWBs', count(*)::int, sum(cost)::float8, 'Check the forward AWB count before using the rate. May 2026 Prozo has 46' from
    (select sum(cost) as cost from lg_b2c_month group by courier, month having sum(awbs) filter (where type = 'DTO') > 10 * coalesce(sum(awbs) filter (where type = 'FWD'), 0) and sum(awbs) filter (where type = 'FWD') > 0) x`)).filter((x) => x.rows > 0);

const summary = (changes: Change[]) => changes.map((c) => ({ table: c.table, what: c.what }));
export type RepairView = { changes: ReturnType<typeof summary>; open: OpenItem[]; last: { id: string; at: string; by: string | null; changes: number } | null };

export const checkRepair = () => tx(async (t): Promise<RepairView> => ({
  changes: summary(await plan(t)), open: await openItems(t),
  last: (await t.q<{ id: string; at: string; by: string | null; changes: number }>(`select r.id, (r.applied_at at time zone 'Asia/Kolkata')::date::text as at, u.name as by, jsonb_array_length(r.changes) as changes from lg_repair r left join users u on u.id = r.applied_by where r.undone_at is null order by r.applied_at desc limit 1`))[0] ?? null,
}));

export const applyRepair = (actorId: string, expected: number) => tx(async (t) => {
  await t.q("lock table lg_rvp_month, lg_b2c_month in share row exclusive mode");
  const changes = await plan(t);
  if (changes.length !== expected) throw new Error("The data changed after you checked it. Check it again.");
  if (!changes.length) return;
  await run(t, actorId, changes, false);
  const [r] = await t.q<{ id: string }>(`insert into lg_repair (applied_by, changes) values ($1, $2) returning id`, [actorId, JSON.stringify(changes)]);
  await logActivity({ actorId, entityType: "aop_section", entityId: null, action: "logistics_labels_repaired", to: { repair: r!.id, changes: changes.length }, summary: `Corrected ${changes.length} stored logistics rows` }, t);
});

/** Puts the latest repair's rows back exactly as they were. */
export const undoRepair = (actorId: string, id: string) => tx(async (t) => {
  const [r] = await t.q<{ id: string; changes: Change[] }>(`select id, changes from lg_repair where undone_at is null order by applied_at desc limit 1 for update`);
  if (r?.id !== id) throw new Error("Only the latest correction can be undone");
  await run(t, actorId, r.changes, true);
  await t.q(`update lg_repair set undone_at = now(), undone_by = $2 where id = $1`, [id, actorId]);
  await logActivity({ actorId, entityType: "aop_section", entityId: null, action: "logistics_labels_repair_undone", to: { repair: id }, summary: `Undid the correction of ${r.changes.length} stored logistics rows` }, t);
});

/** Stored B2B label beside the purpose and mode read from it, per month, site and carrier. Labels and freight are never rewritten, so both sides hold the same LRs. */
export const purposeRows = () => tx((t) => t.q<{ month: string; site: string; partner: string; type: string; category: string; purpose: string; mode: string; lrs: number; unpriced: number; freight: number | null }>(
  `select month::text as month, site, partner, type, category, lg_purpose(type, category) as purpose, lg_mode(type, category, remark) as mode, count(*)::int as lrs,
     (count(*) filter (where coalesce(freight, 0) = 0))::int as unpriced, sum(freight)::float8 as freight from lg_b2b_lr group by 1, 2, 3, 4, 5, 6, 7 order by 1, 2, 3, 6, 7, 4, 5`));
