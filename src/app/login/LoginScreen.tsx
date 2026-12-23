import { redirect } from "next/navigation";
import { ArrowRight, Bell, CalendarCheck2, Lock, Mail, Target } from "lucide-react";
import { getUser } from "@/server/auth";
import { ailabsOn } from "@/lib/ailabs-switch";
import { safeNext } from "@/lib/session";
import { LogoGlyph, LogoMark } from "@/components/shell/Logo";

export type LoginSearch = Promise<{ next?: string; error?: string; left?: string; m?: string; u?: string; signedout?: string }>;

const ERRORS: Record<string, string> = {
  invalid: "Incorrect email or password.",
  missing: "Enter your email and password.",
  locked: "Too many attempts from this network. Try again in 15 minutes.",
  denied: "Your account has been deactivated. Ask a Central Ops admin.",
  office: "Your Snitch account signs in with Google through AI Labs. Open the Central Ops link to sign in.",
  no_password: "Your account has no password yet. Ask a Central Ops admin to set one.",
  session: "Your session ended — please sign in again.",
  config: "Sign-in isn’t set up on this server (NEXTAUTH_SECRET or DATABASE_URL missing). Tell the admin.",
  config_secret: "Server setting missing: NEXTAUTH_SECRET isn’t available while the app runs. In Coolify add it under Environment Variables (not as build-only), save, then Restart.",
  config_secret_short: "Server setting too short: NEXTAUTH_SECRET must be at least 32 characters. Fix it in Coolify → Environment Variables, then Restart.",
  cookie: "Your password was right, but the browser didn’t keep the sign-in cookie. Allow cookies for this site (or turn off strict tracking protection) and try again.",
  cookie_http: "Your password was right, but this page was opened over http://. Open the https:// address of the app and sign in again.",
  session_invalid: "Signed in, but the server couldn’t read the session (NEXTAUTH_SECRET may have changed between restarts). Restart the app in Coolify and sign in again.",
  config_db: "Server setting missing: DATABASE_URL isn’t available while the app runs. Paste the Postgres internal URL in Coolify → Environment Variables, then Restart.",
  db: "Can’t reach the database right now. Try again in a minute; if it keeps failing, tell the admin.",
  google: "Google sign-in didn’t complete. Try again, or use your email and password.",
  google_cancelled: "Google sign-in was cancelled.",
  google_domain: "Use your verified @snitch.com Google account.",
  google_off: "Google sign-in isn’t set up on this server yet. Use your email and password.",
  server: "Something went wrong signing you in. Try again; if it keeps failing, tell the admin.",
};
const left = (n: number) => `${n} attempt${n === 1 ? "" : "s"} left.`;

export async function LoginScreen({ searchParams, google }: { searchParams: LoginSearch; google: boolean }) {
  const sp = await searchParams;
  const next = safeNext(sp.next);
  if (!sp.signedout && (await getUser().catch(() => null))) redirect(next);
  const err = sp.error === "account_locked" ? `Account locked after 5 wrong passwords. Try again in ${Number(sp.m) || 15} minute${Number(sp.m) === 1 ? "" : "s"}, or ask an admin to reset it.`
    : sp.error === "invalid" && Number(sp.left) > 0 ? `Incorrect email or password. ${left(Number(sp.left))}`
    : sp.error ? ERRORS[sp.error] ?? "Sign-in failed." : null;

  return (
    <div className="grid min-h-dvh lg:grid-cols-[1fr_minmax(440px,0.9fr)]">
      {/* ---------- Brand panel (desktop) ---------- */}
      <section className="relative hidden flex-col justify-between bg-hero p-12 text-white lg:flex">
        <div className="flex items-center gap-2.5">
          <span className="flex size-8 items-center justify-center rounded-lg bg-white text-ink"><LogoGlyph style={{ width: 20, height: 20 }} /></span>
          <span className="leading-tight">
            <span className="block text-[14px] font-semibold">Central Ops</span>
            <span className="block text-[11.5px] text-white/50">Program Manager 2.0</span>
          </span>
        </div>
        <div className="max-w-[440px]">
          <h1 className="text-[32px] font-semibold leading-[1.15] tracking-[-0.02em]">Run every program from one place.</h1>
          <p className="mt-3 text-[14px] leading-relaxed text-white/60">Meetings become actions, actions get followed up, and AOP &amp; S&amp;OP stay on plan.</p>
          <ul className="mt-8 space-y-3 border-t border-white/10 pt-6 text-[13px] text-white/75">
            <li className="flex items-center gap-3"><CalendarCheck2 size={15} className="text-white/45" /> MoM owners write, you review and distribute</li>
            <li className="flex items-center gap-3"><Bell size={15} className="text-white/45" /> Follow-ups and WhatsApp reminders on delays</li>
            <li className="flex items-center gap-3"><Target size={15} className="text-white/45" /> Budget, provision and actuals by function</li>
          </ul>
        </div>
        <div className="text-[11.5px] text-white/35">Information → Insight → Action → Follow-up → Closure</div>
      </section>

      {/* ---------- Sign-in ---------- */}
      <section className="flex flex-col justify-center px-6 py-12 sm:px-12">
        <div className="mx-auto w-full max-w-[360px]">
          <div className="mb-10 flex items-center gap-2.5 lg:hidden">
            <LogoMark size={32} />
            <div className="leading-tight"><div className="text-[14px] font-semibold">Central Ops</div><div className="text-[11.5px] text-ink-4">Program Manager 2.0</div></div>
          </div>
          <h2 className="text-[22px] font-semibold tracking-[-0.02em]">Sign in</h2>
          <p className="mt-1 text-[13px] text-ink-3">Use your Snitch work email.</p>

          {err && <div role="alert" className="mt-5 rounded-lg border border-bad/20 bg-bad-soft px-3.5 py-2.5 text-[12.5px] font-medium text-bad">{err}</div>}
          {sp.signedout && !err && <div className="mt-5 rounded-lg border border-line bg-surface px-3.5 py-2.5 text-[12.5px] text-ink-3">You’ve been signed out.</div>}

          {google && (
            <>
              <a href={`/api/auth/google?next=${encodeURIComponent(next)}`} className="mt-6 flex h-11 w-full items-center justify-center gap-2.5 rounded-lg border border-line bg-white text-[13.5px] font-medium text-ink transition-colors hover:bg-surface">
                <svg aria-hidden width="16" height="16" viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.7 13.3l7.9 6.1C12.5 13.6 17.8 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 2.9-2.2 5.4-4.7 7.1l7.6 5.9c4.4-4.1 6.9-10.1 6.9-17.5z"/><path fill="#FBBC05" d="M10.6 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.1C1 16.6 0 20.2 0 24s1 7.4 2.7 10.7l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.9 2.3-8.3 2.3-6.2 0-11.5-4.1-13.4-9.9l-7.9 6.1C6.6 42.6 14.6 48 24 48z"/></svg>
                Sign in with Google
              </a>
              <div className="my-5 flex items-center gap-3 text-[11.5px] text-ink-4"><span className="h-px flex-1 bg-line" />or with email and password<span className="h-px flex-1 bg-line" /></div>
            </>
          )}
          <form action="/api/auth/login" method="post" className={google ? "space-y-4" : "mt-6 space-y-4"}>
            <input type="hidden" name="next" value={next} />
            <label className="block">
              <span className="label">Email</span>
              <span className="relative block">
                <Mail size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-4" />
                <input name="username" type="text" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false} required autoFocus={!sp.u} defaultValue={sp.u ?? ""} placeholder="name@snitch.com" className="field h-11 pl-9" />
              </span>
            </label>
            <label className="block">
              <span className="label">Password</span>
              <span className="relative block">
                <Lock size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-4" />
                <input name="password" type="password" autoComplete="current-password" required autoFocus={!!sp.u} placeholder="••••••••" className="field h-11 pl-9" />
              </span>
            </label>
            <button className="group flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-ink text-[13.5px] font-medium text-white transition-colors hover:bg-ink-2">
              Sign in <ArrowRight size={15} className="transition-transform group-hover:translate-x-0.5" />
            </button>
          </form>
          {!ailabsOn() && <p className="mt-6 text-[12px] text-ink-4">Anyone with a Snitch Google account can sign in to view; S&amp;OP stream owners can also enter their projections. Password accounts are created by an admin.</p>}
        </div>
      </section>
    </div>
  );
}
