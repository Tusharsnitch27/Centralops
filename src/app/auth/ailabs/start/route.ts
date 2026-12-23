import { startSignin } from "@/lib/ailabs";

export const dynamic = "force-dynamic";
export const GET = (req: Request) => startSignin(req);
