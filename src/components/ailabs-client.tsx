"use client";
import { useEffect } from "react";

/** /login with the switch on: draws nothing and goes to AI Labs. In the browser, because the # part never reaches the server. */
export function GoToAilabs({ next }: { next: string }) {
  useEffect(() => {
    window.location.replace("/auth/ailabs/start?next=" + encodeURIComponent(next + window.location.hash));
  }, [next]);
  return <noscript><a href={"/auth/ailabs/start?next=" + encodeURIComponent(next)}>Sign in with AI Labs</a></noscript>;
}

/** While a page is open, a 401 from this app's own API means the session ended: sign in again and come back to this exact link. */
export function SignInAgainOn401({ param }: { param: string }) {
  useEffect(() => {
    const real = window.fetch;
    window.fetch = async (...args) => {
      const r = await real(...args);
      if (r.status === 401 && r.url.startsWith(window.location.origin + "/api/")) {
        const { pathname, search, hash } = window.location;
        window.location.replace(`/login?${param}=${encodeURIComponent(pathname + search)}${hash}`);
      }
      return r;
    };
    return () => { window.fetch = real; };
  }, [param]);
  return null;
}
