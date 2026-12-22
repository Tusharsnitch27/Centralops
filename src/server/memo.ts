import "server-only";

/**
 * Results kept across requests until source data is written (db/index.ts calls clearKept for every write) or TTL_MS passes, whichever is first.
 * Memoise data only: entitlement checks stay outside, and callers must not change what they get back.
 * ponytail: in-process, for one app instance; with several, a write on one shows on the others within TTL_MS.
 */
const TTL_MS = 10 * 60_000;
const g = globalThis as unknown as { __dataRev?: number }; // global: routes and pages can hold separate copies of this module
/** Writes to the tables Cost Control reads. People's activity, tasks and sessions don't clear anything. */
const SOURCE = /\b(insert into|update|delete from|truncate)\s+(table\s+|only\s+)?"?(lg_|wcm_|mp_|fn_|pkg_|aop_|sop_|app_settings)/i;
export const writesSource = (sql: string) => SOURCE.test(sql);
export const clearKept = () => { g.__dataRev = (g.__dataRev ?? 0) + 1; };

export function memo<A extends unknown[], R>(fn: (...a: A) => Promise<R>) {
  const m = new Map<string, { at: number; p: Promise<R> }>();
  let rev = g.__dataRev ?? 0;
  return (...a: A) => {
    const now = Date.now(), cur = g.__dataRev ?? 0;
    if (cur !== rev) { m.clear(); rev = cur; }
    const key = JSON.stringify(a), hit = m.get(key);
    if (hit && now - hit.at < TTL_MS) return hit.p;
    for (const [k, v] of m) if (now - v.at >= TTL_MS) m.delete(k);
    const p = fn(...a), entry = { at: now, p }; m.set(key, entry);
    p.catch(() => { if (m.get(key) === entry) m.delete(key); }); // a failed load is dropped so the next render retries
    return p;
  };
}
