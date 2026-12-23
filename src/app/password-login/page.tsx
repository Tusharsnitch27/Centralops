import { redirect } from "next/navigation";
import { ailabsOn } from "@/lib/ailabs-switch";
import { LoginScreen, type LoginSearch } from "../login/LoginScreen";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sign in" };

/** The password form at its own address: people with no Snitch email on file yet, and the admins' backup. */
export default function PasswordLogin({ searchParams }: { searchParams: LoginSearch }) {
  if (!ailabsOn()) redirect("/login");
  return <LoginScreen searchParams={searchParams} google={false} />;
}
