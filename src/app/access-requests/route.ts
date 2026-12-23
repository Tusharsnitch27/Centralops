import { accessRequests } from "@/lib/ailabs-access";
export const dynamic = "force-dynamic";

export const GET = (req: Request) => accessRequests(req);
export const POST = GET;
