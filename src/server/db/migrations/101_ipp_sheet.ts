// IPP in force = "WH Cost_3PL Vs Snitch › IPP - Targets" (Malhar M, 3 Dec 2026: the final sheet, not to be changed). The
// warehouse answer-sheet version (083/091) is retired. Feeds carry over: B2C returns Receiving / Processing, and the Unloader
// measured in units received (the sheet's 2500 is units, not boxes).
export const sql = /* sql */ `
update wcm_ipp set status = 'active', effective_from = '2026-04-01' where version = 'ipp-targets-2026-11-20';
update wcm_ipp set status = 'legacy' where version = 'ipp-updated-2026-11-21' and status <> 'legacy';
update wcm_ipp set feed = 'received' where version = 'ipp-targets-2026-11-20' and stream like 'B2C Returns%' and stage = 'Receiving';
update wcm_ipp set feed = 'qc' where version = 'ipp-targets-2026-11-20' and stream like 'B2C Returns%' and stage in ('Processing', 'Processing & QC');
update wcm_ipp set feed = 'received' where version = 'ipp-targets-2026-11-20' and stream = 'Inward' and stage = 'Unloader';
`;
