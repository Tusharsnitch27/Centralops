import { askForAccess } from "@/lib/ailabs-access";
export const dynamic = "force-dynamic";

export const POST = (req: Request) => askForAccess(req);
