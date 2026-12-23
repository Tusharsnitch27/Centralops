import { finishSignin } from "@/lib/ailabs";
import { admitAilabs } from "@/server/auth/ailabs";

export const POST = (req: Request) => finishSignin(req, (who) => admitAilabs(req, who));
