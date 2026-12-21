import { redirect } from "next/navigation";

export default async function LegacyPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) {
    if (value != null) for (const part of [value].flat()) query.append(key, part);
  }
  redirect("/functions/processing/daily" + (query.size ? "?" + query : ""));
}
