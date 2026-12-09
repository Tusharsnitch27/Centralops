import { Skeleton } from "@/components/ui";

/** Cost Control loads several feeds; tiles, exceptions and the day table placeholders keep the layout steady. */
export default function Loading() {
  return (
    <div>
      <Skeleton className="mb-2 h-3 w-24" />
      <Skeleton className="mb-4 h-8 w-48" />
      <Skeleton className="mb-4 h-8 w-full max-w-[720px]" />
      <div className="mb-3 grid grid-cols-1 gap-3 sm:grid-cols-3">{[0, 1, 2].map((i) => <div key={i} className="card space-y-3 p-4"><Skeleton className="h-3 w-24" /><Skeleton className="h-6 w-32" /><Skeleton className="h-3 w-40" /></div>)}</div>
      <div className="card mb-3 space-y-3 p-4">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-5 w-full" />)}</div>
      <div className="card space-y-3 p-4">{[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-6 w-full" />)}</div>
    </div>
  );
}
