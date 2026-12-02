/**
 * Warehouse manpower payroll, pre-tax (Malhar M, 26 Nov 2026): "WH Cost_3PL Vs Snitch" › Manpower cost — Quess SubTotal (salary + service charge
 * + app + sourcing, before GST) + Keka executed salary payout, per site (Quess: Bangalore = South, Haryana = North; Keka: 2nd column = Bangalore,
 * Oct's pair entered the other way round). Oct total 1,50,68,005 = 1,00,44,043 Quess + 50,23,962 Keka. This is the booked payroll for Cost
 * Control; months not listed fall back to the AOP Cost Master, else the salary calculation. Add a month here when the sheet gets one.
 */
export const PAYROLL: Record<string, { South: { quess: number; keka: number }; North: { quess: number; keka: number } }> = {
  "2026-04-01": { South: { quess: 1123630, keka: 4126504 }, North: { quess: 4468032, keka: 497649 } },
  "2026-05-01": { South: { quess: 989979, keka: 3811288 }, North: { quess: 4970705, keka: 498649 } },
  "2026-06-01": { South: { quess: 1357751, keka: 3803785 }, North: { quess: 7064442, keka: 540034 } },
  "2026-07-01": { South: { quess: 1894161, keka: 4124312 }, North: { quess: 6905208, keka: 615045 } },
  "2026-08-01": { South: { quess: 1421688, keka: 3775447 }, North: { quess: 5523882, keka: 545644 } },
  "2026-09-01": { South: { quess: 1281356, keka: 4158508 }, North: { quess: 6200015, keka: 534380 } },
  "2026-10-01": { South: { quess: 2003785, keka: 4453869 }, North: { quess: 8040258, keka: 570093 } },
};
export const payrollOf = (site: "South" | "North", month: string) => { const p = PAYROLL[month]?.[site]; return p ? p.quess + p.keka : null; };
