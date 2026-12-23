import { activityPage, readCookie } from "@/lib/ailabs";
import { readSession, SESSION_COOKIE } from "@/lib/session";
import { getUser } from "@/server/auth";

export async function GET(req: Request) {
  return activityPage(req, (await getUser()) ? (await readSession(readCookie(req, SESSION_COOKIE)))?.sid : undefined);
}
