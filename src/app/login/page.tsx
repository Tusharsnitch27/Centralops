import { redirect } from "next/navigation";
import { GoToAilabs } from "@/components/ailabs-client";
import { ailabsOn, safeNext } from "@/lib/ailabs-switch";
import { getUser } from "@/server/auth";
import { googleConfigured } from "@/server/integrations/google";
import { LoginScreen, type LoginSearch } from "./LoginScreen";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sign in" };

export default async function Login({ searchParams }: { searchParams: LoginSearch }) {
  if (!ailabsOn()) return <LoginScreen searchParams={searchParams} google={googleConfigured()} />;
  const next = safeNext((await searchParams).next);
  if (await getUser().catch(() => null)) redirect(next);
  return <GoToAilabs next={next} />;
}
