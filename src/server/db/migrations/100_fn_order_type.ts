// fn_category_month also carries B2B Retail items by order-type group (metric 'order_type', pullCategories); B2C Shopify orders and packages per month ('orders', 'packages').
export const sql = /* sql */ `
alter table fn_category_month drop constraint if exists fn_category_month_metric_check;
alter table fn_category_month add constraint fn_category_month_metric_check check (metric in ('units','shipments','gate_put_h','asns','issue_qty','order_type','orders','packages'));
`;
