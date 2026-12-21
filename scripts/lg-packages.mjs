import fs from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const sf = require("snowflake-sdk");

export async function packages(month) {
  // AWB → package profile, packages dispatched from 45 days before to 10 days after the month
  for (const l of fs.readFileSync(new URL("../.env.local", import.meta.url), "utf8").split(/\r?\n/)) { const m = l.match(/^(SNOWFLAKE_[A-Z_]+)=(.*)$/); if (m) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, ""); }
  const e = process.env;
  sf.configure({ logLevel: "ERROR" });
  const conn = sf.createConnection({ account: e.SNOWFLAKE_ACCOUNT, username: e.SNOWFLAKE_USERNAME, role: e.SNOWFLAKE_ROLE, warehouse: e.SNOWFLAKE_WAREHOUSE, database: e.SNOWFLAKE_DATABASE, authenticator: "PROGRAMMATIC_ACCESS_TOKEN", token: e.SNOWFLAKE_PAT });
  await new Promise((ok, no) => conn.connect((err) => (err ? no(err) : ok())));
  const SQL = `with i as (select upper(trim(awb)) awb, suborder_quantity, iff(marketplace_mapped = 'SHOPIFY', 'B2C Shopify', 'B2C Marketplace') ch,
    case upper(trim(category)) when 'FOOTWEAR' then 'SHOES' when 'SWEATER' then 'SWEATERS' else upper(trim(category)) end cat
    from snitch_db.maplemonk.UNICOMMERCE_FACT_ITEMS_INTERMEDIATE
    where dispatched_timestamp >= dateadd(day, -45, to_date(?)) and dispatched_timestamp < dateadd(day, 10, dateadd(month, 1, to_date(?)))
      and warehouse_name in ('SAPL-WH1','SAPL-WH2','SAPL-NORTH-TAURU') and awb is not null
      and marketplace_mapped in ('SHOPIFY','AJIO','AMAZON','COCOBLU','FLIPKART','MYNTRA','NYKAA.COM','NYKAA_FASHION'))
  select awb, sum(suborder_quantity) qty, max(ch) ch, max(iff(cat = 'SHOES', 1, 0)) sh, max(iff(cat = 'PERFUMES', 1, 0)) pf, max(iff(cat in ('BAGS','TROLLEY'), 1, 0)) bg,
    max(iff(cat in ('SUNGLASSES','ACCESSORIES','BELTS'), 1, 0)) ac, max(iff(cat in ('JACKETS','SWEATERS','HOODIES','SWEATSHIRTS','BLAZERS'), 1, 0)) wn from i group by 1`;
  try {
    const pk = await new Promise((ok, no) => conn.execute({ sqlText: SQL, binds: [month, month], complete: (err, _s, rows) => (err ? no(err) : ok(rows)) }));
    return new Map(pk.map(r => [r.AWB, r]));
  } finally { conn.destroy(() => {}); }
}
