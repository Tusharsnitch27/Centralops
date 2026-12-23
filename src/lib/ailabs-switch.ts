// AI Labs single sign-in: the switch and the "where to go back to" rule. No imports, so middleware can use it.

/** Read at runtime on every call. Only the exact value "on" counts; anything else is today's app, unchanged. */
export const ailabsOn = () => (process.env.AILABS_SIGNIN ?? "").trim() === "on";

/** The request header middleware uses to tell server components which link was opened. */
export const PATH_HEADER = "x-ailabs-path";

const NEXT_RE = /^\/(?![/\\])[^\s\\]{0,511}$/;
// Sign-in's own pages and API routes are never a place to land on: /login would send the person round again.
const NOT_A_PAGE = /^\/(login|password-login|store-login|auth|api)(?=$|[/?#])/;

/** A path on this site, or "/". Non-ASCII is percent-encoded so the value is always a legal Location header. */
export function safeNext(v: unknown): string {
  const s = String(v ?? "");
  const head = s.split(/[?#]/)[0];
  if (!NEXT_RE.test(s) || head.includes(":") || NOT_A_PAGE.test(s)) return "/";
  try {
    return s.replace(/[^\x21-\x7e]/gu, encodeURIComponent);
  } catch {
    return "/"; // a lone surrogate
  }
}
