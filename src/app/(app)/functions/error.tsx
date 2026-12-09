"use client";
import { Button, EmptyState } from "@/components/ui";

/** A feed or query failing shows this card instead of a crashed page; Try again re-renders the route. */
export default function CostControlError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="card mx-auto mt-10 max-w-lg">
      <EmptyState title="Cost Control couldn't load" body={`Something went wrong loading these figures${error.digest ? ` (ref ${error.digest})` : ""}. Try again; if it keeps failing, tell an admin.`}
        action={<Button onClick={reset}>Try again</Button>} />
    </div>
  );
}
