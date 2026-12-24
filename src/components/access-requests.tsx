import { cookies } from "next/headers";
import { waiting } from "@/lib/ailabs-access";
import { CHOICES, HINT } from "@/lib/ailabs-grant";
import { ailabsOn } from "@/lib/ailabs-switch";

/** People waiting for access, on top of the users list. Render it on admin-only screens. */
export async function AccessRequests() {
  if (!ailabsOn()) return null;
  const rows = await waiting();
  const note = (await cookies()).get("access_note")?.value;
  return (
    <section id="access-requests" aria-labelledby="access-requests-title" className="mb-4 rounded-xl border border-line bg-surface">
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <h2 id="access-requests-title" className="text-[14px] font-semibold text-ink">Access requests{rows.length ? ` (${rows.length})` : ""}</h2>
        <a href="/activity" className="text-[12.5px] font-medium text-accent">Activity</a>
      </div>
      {note && <p role="status" className="px-4 pt-3 text-[13px] font-semibold text-ink">{note}</p>}
      <p className="px-4 py-3 text-[12.5px] text-ink-3">{rows.length ? HINT : "Nobody is waiting."}</p>
      {rows.map((r) => (
        <form key={r.email} method="post" action="/access-requests" className="flex flex-wrap items-center gap-3 border-t border-line px-4 py-3 text-[13px]">
          <input type="hidden" name="email" value={r.email} />
          <div className="min-w-[220px] flex-1">
            <strong>{r.name}</strong>
            <div className="text-[12px] text-ink-4">{r.email} · asked {r.at}</div>
          </div>
          {CHOICES.length ? (
            <select name="choice" aria-label={`Access for ${r.name}`} className="field h-9 w-auto py-1">
              {CHOICES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          ) : (
            <input name="choice" maxLength={40} placeholder="Employee code" aria-label={`Employee code of ${r.name}`} className="field h-9 w-auto py-1" />
          )}
          <button name="decision" value="approve" className="h-9 rounded-lg bg-ink px-3 font-semibold text-white">Approve</button>
          <button name="decision" value="decline" className="h-9 rounded-lg border border-line px-3 font-medium text-ink-2">Decline</button>
        </form>
      ))}
    </section>
  );
}
