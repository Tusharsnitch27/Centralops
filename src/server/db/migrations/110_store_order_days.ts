// Store orders by the day the work is done, beside the day they were placed (B2B Retail, "Rulebook followed").
//  processed_on  the shift that dispatched the order (spine UC_DISPATCHED_TIMESTAMP; a dispatch before 8 AM belongs to the night before)
//  rulebook_on   the shift its store's rulebook slot falls on; null = no rule (new stores, quick commerce, other order types)
// Both are filled by the next store-order pull; until then the scenario stays blank.
export const sql = /* sql */ `
alter table fn_retail_order add column if not exists processed_on date;
alter table fn_retail_order add column if not exists rulebook_on date;
create index if not exists fn_retail_order_processed on fn_retail_order (processed_on);
`;
