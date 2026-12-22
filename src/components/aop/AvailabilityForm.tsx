"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";
import { useToast } from "@/components/ui/client";
import { saveAvailability } from "@/server/wcm/rateActions";

/** Availability from a month on: the share of the people on roll who are on shift. */
export function AvailabilityForm() {
  const [month, setMonth] = useState(""), [pct, setPct] = useState("70");
  const [pending, start] = useTransition();
  const toast = useToast(), router = useRouter();
  return (
    <div className="flex flex-wrap items-end gap-2">
      <label className="flex flex-col gap-0.5"><span className="label">From month</span><input type="month" className="field h-8" value={month} onChange={(e) => setMonth(e.target.value)} /></label>
      <label className="flex flex-col gap-0.5"><span className="label">On shift, % of people on roll</span><input className="field h-8 w-28" inputMode="decimal" value={pct} onChange={(e) => setPct(e.target.value)} /></label>
      <Button size="sm" variant="primary" disabled={pending} onClick={() => start(async () => {
        const r = await saveAvailability(month, Number(pct));
        if (!r.ok) return toast(r.error, "error"); toast(r.message ?? "Saved", "success"); router.refresh();
      })}>Save availability</Button>
    </div>
  );
}
