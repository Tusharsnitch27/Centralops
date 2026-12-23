import "server-only";
import { cache } from "react";
import { one, q } from "../db";
import { redirect } from "next/navigation";
import { canManage, getUser, requireUser, type User } from "./index";
import { costScope, seesAop, seesFn, type CostScope } from "./scope";
import type { FnKey } from "../functions/types";

/**
 * Object-level access from Settings › Permissions, for AOP functions (sections) and S&OP streams.
 * A grant to a person or to a team they belong to; entity_id null = every object of that type. Levels: view < edit < manage.
 */
export type GrantType = "aop_section" | "sop_stream";
export type GrantLevel = "view" | "edit" | "manage";
export interface Grant { entity_id: string | null; level: GrantLevel }

export async function grantsFor(userId: string, type: GrantType): Promise<Grant[]> {
  return q<Grant>(
    `select p.entity_id, p.level from permissions p
     where p.entity_type = $2 and (p.user_id = $1 or p.team_id in (select team_id from team_members where user_id = $1))`, [userId, type]);
}

const RANK: Record<GrantLevel, number> = { view: 1, edit: 2, manage: 3 };
/** Does any grant reach this object (or one of its ancestors) at the given level or above? */
export function granted(grants: Grant[], ids: (string | null)[], min: GrantLevel = "edit") {
  return grants.some((g) => RANK[g.level] >= RANK[min] && (g.entity_id == null || ids.includes(g.entity_id)));
}

/**
 * Entitlements: a `permissions` row on the person (entity_type = the entitlement, entity_id null). No role bypass — admins need the row too.
 *  cost_control    — Cost Control (/functions), AOP › Packaging and the payroll / packaging tables in the admin export. Toggled in Settings › Users.
 *  cost_fn:<function> — that function's Cost Control page and nothing else there (a function owner). Settings › Users › Edit.
 *                    They also lose AOP and the company spend on Summary (canAop), which cover every function.
 *  sop_view        — every S&OP page except Processing cost, read only. Settings › Users › Edit.
 *  packaging_stock — Packaging stock (/packaging-stock) and the pstock_* tables in the admin export. Seeded by migration only; not grantable from the UI.
 */
export type Entitlement = "cost_control" | "packaging_stock" | "sop_view";
const has = cache(async (userId: string, e: Entitlement) =>
  !!(await one(`select 1 from permissions where user_id = $1 and entity_type = $2 limit 1`, [userId, e])));
export const canCostControl = (u: Pick<User, "id">) => has(u.id, "cost_control");
export const canPackagingStock = (u: Pick<User, "id">) => has(u.id, "packaging_stock");

export const canSopView = (u: Pick<User, "id">) => has(u.id, "sop_view");
/** All of Cost Control, or only the functions this person owns. */
export const costScopeOf = cache(async (userId: string): Promise<CostScope> =>
  costScope((await q<{ t: string }>(`select entity_type as t from permissions where user_id = $1 and (entity_type = 'cost_control' or entity_type like 'cost\\_fn:%')`, [userId])).map((r) => r.t)));

/** The signed-in user when they hold the entitlement, else null (signed out → null too; pages show NoAccess, actions throw). */
export async function entitledUser(e: Entitlement): Promise<User | null> {
  const u = await getUser();
  return u && (await has(u.id, e)) ? u : null;
}
/** For server actions and data loaders: throws unless the signed-in user holds Cost Control. */
export async function requireCostControl(): Promise<User> {
  const u = await entitledUser("cost_control");
  if (!u) throw new Error("You don't have access to Cost Control — ask an admin");
  return u;
}
export const canAop = async (u: Pick<User, "id" | "role">) => seesAop(await costScopeOf(u.id), canManage(u));
/** AOP pages: a function owner goes back to Summary. */
export async function requireAop(): Promise<User> {
  const u = await requireUser();
  if (!(await canAop(u))) redirect("/");
  return u;
}
/** For loaders a function owner may use: their scope, or throws when they have none (or not this function). */
export async function requireCostScope(fn?: FnKey): Promise<CostScope> {
  const u = await getUser(), s = u && (await costScopeOf(u.id));
  if (!s || !s.fns.length || (fn && !seesFn(s, fn))) throw new Error("You don't have access to this part of Cost Control — ask an admin");
  return s;
}
/** For packaging stock actions, loaders and routes: throws unless the signed-in user holds the packaging_stock entitlement. */
export async function requirePackagingStock(): Promise<User> {
  const u = await entitledUser("packaging_stock");
  if (!u) throw new Error("You don't have access to Packaging stock");
  return u;
}
