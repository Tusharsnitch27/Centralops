import "server-only";
import { redirect } from "next/navigation";
import { canManage, canOverview, requireUser, type User } from "../auth";
import { canSopView } from "../auth/grants";

/** Sees all of S&OP: full overview, or the S&OP view grant (function owners). */
export const seesSop = async (u: User) => canOverview(u) || (await canSopView(u));

/** S&OP pages: everyone else goes to their own inputs. On the view grant alone the page gets a read-only user; what they may submit (Inputs) doesn't change. */
export async function requireSopOverview(): Promise<User> {
  const u = await requireUser();
  if (canOverview(u)) return u;
  if (!(await canSopView(u))) redirect("/sop/inputs");
  return canManage(u) ? u : { ...u, role: "viewer" };
}

/** Processing cost shows the whole warehouse's ₹ across functions, so the view grant doesn't open it. */
export async function requireSopCost(): Promise<User> {
  const u = await requireUser();
  if (!canOverview(u)) redirect("/sop");
  return u;
}
