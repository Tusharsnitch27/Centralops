// What approving an access request means in this app, and how it sends mail.
import "server-only";
import { getUser } from "@/server/auth";
import { one } from "@/server/db";
import { updateUserAccess } from "@/server/settings/actions";
import { emailConfig } from "@/server/weekly/delivery";
import { esc } from "./ailabs";

export const CHOICES: [string, string][] = [["viewer", "Viewer (read-only)"], ["owner", "Owner"], ["leadership", "Leadership (read-only)"], ["pm", "Program manager"]];
export const HINT = "Approve someone who already has a Central Ops account under a name with no email by adding the email to that account in Settings › Users instead.";

export async function adminEmail(): Promise<string | null> {
  const u = await getUser();
  return u?.role === "admin" ? (u.email ?? u.name) : null;
}

/** Switch the waiting account on with this role, through the same logged action the Users screen uses. */
export async function grant(email: string, role: string): Promise<string | null> {
  const u = await one<{ id: string; active: boolean }>(`select id, active from users where lower(email) = $1 order by active desc limit 1`, [email]);
  if (!u) return "Their account is gone. Ask them to sign in again.";
  if (u.active) return null;
  const r = await updateUserAccess(u.id, { role, active: true });
  return r.ok ? null : r.error;
}

/** The email webhook set up under Settings › Integrations. */
export async function sendMail(to: string, subject: string, text: string): Promise<boolean> {
  const { webhookUrl, secret } = await emailConfig();
  if (!webhookUrl) return false;
  const r = await fetch(webhookUrl, {
    method: "POST",
    headers: { "content-type": "application/json", ...(secret ? { "x-central-ops-secret": secret } : {}) },
    body: JSON.stringify({ event: "access_request", to, cc: "", subject, html: esc(text).replace(/\n/g, "<br>"), from_name: "Central Ops", attachments: [] }),
    signal: AbortSignal.timeout(10_000),
  });
  return r.ok;
}
