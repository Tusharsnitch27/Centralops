import { activityPage } from "@/lib/ailabs";
import { adminEmail } from "@/lib/ailabs-grant";

export const dynamic = "force-dynamic";

export const GET = async (req: Request) => activityPage(req, !!(await adminEmail()));
