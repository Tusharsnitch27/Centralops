import { decideAccess } from "@/lib/ailabs-access";
import { USERS_PAGE } from "@/lib/ailabs-grant";
export const dynamic = "force-dynamic";

/** Signing in again after a timed-out Approve lands here. */
export const GET = () => new Response(null, { status: 303, headers: { Location: USERS_PAGE } });
export const POST = (req: Request) => decideAccess(req);
