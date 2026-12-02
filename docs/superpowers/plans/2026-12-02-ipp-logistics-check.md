# IPP and logistics check — 2 Dec 2026

Ours = `ipp-updated-2026-11-21` (`src/server/wcm/ops.ts`). Box stages (Unloader, B2B Bagging / Encoding / Dispatch) are shown in boxes, with units (x30) in brackets. Gap % = (sheet − ours) ÷ ours. **bold** = gap over 15 %. "–" = the sheet has no such stage.

## 1. Norms

### South: ours vs Blr sheet (`Latest_Dept_Daily_Summary`, one Target / Head across 26 May – 22 Nov) vs Cost Master `YLK_Processing Costs`

| Stream · stage | Ours | Blr | Cost Master | Gap Blr | Gap CM |
|---|---|---|---|---|---|
| B2C Shopify · Picker | 750 | 750 | 800 | 0 % | 7 % |
| B2C Shopify · Packer | 1000 | 900 | 950 | -10 % | -5 % |
| B2C Shopify · Manifest | 2500 | 2500 | 3500 | 0 % | **40 %** |
| B2C Marketplace · Picker | 750 | 750 | 800 | 0 % | 7 % |
| B2C Marketplace · Packer | 700 | 900 | 800 | **29 %** | 14 % |
| B2C Marketplace · Manifest | 2500 | 2500 | 3300 | 0 % | **32 %** |
| B2C Marketplace · Tagloop | 1200 | 650 | – | **-46 %** | – |
| B2B Retail · Picker | 1000 | 850 | 850 | -15 % | -15 % |
| B2B Retail · Packer | 1600 | 1100 | 1000 | **-31 %** | **-38 %** |
| B2B Retail · Bagging | 100 box (3000) | – | – | – | – |
| B2B Retail · Encoding/Stickering | 300 box (9000) | 1000 | – | **-89 %** | – |
| B2B Retail · Dispatch | 80 box (2400) | 5000 | 2400 (Loader) | **108 %** | 0 % |
| B2B Marketplace · Picker | 1000 | 850 | 850 | -15 % | -15 % |
| B2B Marketplace · Packer | 1600 | 1100 | 900 | **-31 %** | **-44 %** |
| B2B Marketplace · Bagging | 100 box (3000) | – | 2400 (Loader) | – | -20 % |
| B2C Returns Shopify · Receiving | 2000 | 2000 | 2700 | 0 % | **35 %** |
| B2C Returns Shopify · Processing & QC | 250 | 250 | 300 | 0 % | **20 %** |
| B2C Returns Shopify · SPF | 40 | 40 | 80 | 0 % | **100 %** |
| B2C Returns Shopify · WFR/CS escalation | 55 | 40 | – | **-27 %** | – |
| B2C Returns Marketplace · Receiving | 1000 | 2000 (shared Receiver) | 2400 | **100 %** | **140 %** |
| B2C Returns Marketplace · Processing | 250 | 250 | 260 | 0 % | 4 % |
| B2C Returns Marketplace · SPF | 40 | 40 | 60 | 0 % | **50 %** |
| B2B Returns Retail · Receiving | 10000 | – | 2400 | – | **-76 %** |
| B2B Returns Retail · Processing | 4000 | 1500 | 1500 | **-63 %** | **-63 %** |
| B2B Returns Retail · QC+Repack | 550 | 450 | 500 | **-18 %** | -9 % |
| B2B Returns Retail · WPR | 150 | 120 | 100 | **-20 %** | **-33 %** |
| B2B Returns Marketplace · Receiving | 4000 | – | 2400 | – | **-40 %** |
| B2B Returns Marketplace · Processing | 600 | 1500 | 1500 | **150 %** | **150 %** |
| B2B Returns Marketplace · QC+Repack | 600 | 450 | 500 | **-25 %** | **-17 %** |
| Inward · Ratio | 10000 | 2500 | 3000 | **-75 %** | **-70 %** |
| Inward · Putaway | 2700 | 2500 | 2500 | -7 % | -7 % |
| Inward · Unloader | 200 box (6000) | – | 6000 | – | 0 % |
| Inward · Receiving / QC | 30000 / 5000 | – | – | – | – |
| Inventory · CC and Audit | 4000 | 2500 (Auditor) | – | **-38 %** | – |
| Inventory · Consolidation | 1500 | 1500 (Reconcilation, name-matched) | – | 0 % | – |
| Inventory · Mismatch/NF | 200 | – (Wbc 150, last seen 25 Jun) | – | – | – |

Blr sheet has no stream split in forward (B2C Marketplace and Shopify share one line; B2B Retail and Marketplace share one). Blr also carries Inward · Return's Putaway 2500, which we do not have as a stage.

### North: ours vs Tauru `Wh Capacity` (productivity per person) vs Cost Master `TAURU_Processing Costs`

| Stream · stage | Ours | Tauru | Cost Master | Gap Tauru | Gap CM |
|---|---|---|---|---|---|
| B2C Shopify · Picker | 650 | 600 | 600 | -8 % | -8 % |
| B2C Shopify · Packer | 750 | 600 | 650 | **-20 %** | -13 % |
| B2C Shopify · Manifest | 1500 | 2600 | 3000 | **73 %** | **100 %** |
| B2C Marketplace · Picker | 650 | 600 | 600 | -8 % | -8 % |
| B2C Marketplace · Packer | 600 | 600 | 550 | 0 % | -8 % |
| B2C Marketplace · Manifest | 1500 | 2600 | 3000 | **73 %** | **100 %** |
| B2B Retail / Marketplace · Picker | 650 | 850 | 850 | **31 %** | **31 %** |
| B2B Retail / Marketplace · Packer | 2000 | 2000 | 1000 / 900 | 0 % | **-50 % / -55 %** |
| B2B · Bagging | 150 box (4500) | 150 (Gunny Bag, unit not stated) | 2400 (Loader) | 0 % as written | **-47 %** |
| B2C Returns Shopify · Receiving | 1200 | – | 2700 | – | **125 %** |
| B2C Returns Shopify · Processing & QC | 200 | 200 | 300 | 0 % | **50 %** |
| B2C Returns Shopify · SPF | 50 | 50 (Claims) | 100 | 0 % | **100 %** |
| B2C Returns Marketplace · Receiving | 800 | – | 2400 | – | **200 %** |
| B2C Returns Marketplace · Processing | 200 | 200 | 260 | 0 % | **30 %** |
| B2C Returns Marketplace · SPF | 50 | 50 | 100 | 0 % | **100 %** |
| B2B Returns (both) · Processing | 1500 | 1500 | 1500 | 0 % | 0 % |
| B2B Returns (both) · QC+Repack | 500 | 500 | 500 | 0 % | 0 % |
| Inward · Ratio | 2500 | 2500 | 3000 | 0 % | **20 %** |
| Inward · Unloader | 100 box (3000) | 100 (Loading/Unloading, unit not stated) | 6000 | 0 % as written | **100 %** |
| Inward · Putaway (Inventory dept) | 2600 | 2600 | 2500 | 0 % | -4 % |
| Inventory · CC/Audit | 1650 | 1650 | – | 0 % | – |

North ours ≈ Tauru sheet except B2C Manifest, B2C Shopify Packer, B2B Picker. If Tauru's Gunny Bag / Loading figures are pieces, not boxes, our Bagging (4500) and Unloader (3000) are 30x off; confirm unit with North.

## 2. Uplift (on-roll heads for a 100-head floor need)

| Basis | Factor | On-roll heads | vs ours |
|---|---|---|---|
| Ours, 28-day month (28 ÷ 23 × 1.10) | 1.34 | 134 | -9 |
| Ours, 30-day month | 1.43 | 143 | 0 |
| Ours, 31-day month | 1.48 | 148 | +5 |
| Tauru 4 % + 15 % + 6 % = 25 %, as the sheet uses it (presence = active × 0.75, so need ÷ 0.75) | 1.33 | 133 | **-10 (-7 %)** |
| Tauru 25 % added on top of need | 1.25 | 125 | -18 |
| Tauru "Additional" block: 4 % + 15 % + 2 % attrition = 22 % | 1.28 | 128 | -15 |

Ours moves with calendar days; Tauru is flat. Tauru sheet total: 269 active, 201.75 presence (75 %). North on-roll per `Monthly MP-North WH`, latest column: 304.

## 3. Heads vs sheet (Step 2): not done

| Check | Result |
|---|---|
| App DB | PGlite on 5434 and 5435 accept the connection then reset (ECONNRESET). Prod `DATABASE_URL` not touched. |
| `employees_*.csv` | Roster snapshots of 22 Nov (code, department, roll type, active flag), not daily heads. Cannot be used. |
| Attendance in the app | `mp_daily` starts 29 Oct 2026 (per `dayCost.ts`), so May–Nov cannot be compared. Overlap with the Blr sheet is 29 Oct – 22 Nov. |

Method once the DB is up: `select day, func, heads from mp_daily` joined to `mp_site_map` (warehouse = South) and `mp_func_map` (department); map each Blr sub-department to our function by name (Picker, Packer, Manifest, Auditor, Ratio, Putaway …); join on date to Blr "Active Manpower"; list rows where |ours − Blr| ÷ Blr > 15 %. Blr department names are finer than ours, so a name map is needed first.

## 4. Logistics

App B2C CPS = Σ billed (FWD + RTO + DTO) ÷ FWD AWBs. It ties to the bill (RAW = courier tabs = SUMMARY); the gap below is RTO + DTO riding on forward AWBs, not a mismatch. The real gaps: the category CSV (2–6 %), credit notes (−6 %) and the MP rvp Summary (below), from sheet RAW (what `lg_b2c_month` loads and `dayCost.ts` prices shipments at). Bill CPS = the courier tab's FWD row, billed ÷ FWD AWBs. CSV = `courier-category-2026-10.csv`, B2C Shopify, summed over package groups. Nov is not in any file.

| Courier | Month | App CPS | Bill CPS (FWD) | Gap | CSV CPS | CSV vs bill |
|---|---|---|---|---|---|---|
| Blitz | Oct | 112.41 | 100.13 | 12.3 % | 105.78 | 5.6 % |
| Bluedart | Oct | 108.40 | 101.41 | 6.9 % | 106.11 | 4.6 % |
| Delhivery | Oct | 125.04 | 68.20 | 83.3 % | 72.02 | 5.6 % |
| Ekart | Oct | 96.31 | 66.98 | 43.8 % | 68.56 | 2.4 % |
| Prozo | Oct | 264.34 | 95.51 | 176.8 % | 95.51 | 0 % |
| Shadowfax | Oct | 100.84 | 73.09 | 38.0 % | n/a (96 Shopify AWBs) | – |
| Shiprocket | Oct | 97.00 | 88.39 | 9.7 % | n/a (43 AWBs) | – |
| Blitz | Sep | 106.75 | 96.31 | 10.8 % | – | – |
| Bluedart | Sep | 96.50 | 87.31 | 10.5 % | – | – |
| Delhivery | Sep | 126.46 | 64.27 | 96.8 % | – | – |
| Ekart | Sep | 79.05 | 65.18 | 21.3 % | – | – |
| Prozo | Sep | 352.76 | 98.20 | 259.2 % | – | – |
| Shadowfax | Sep | 93.61 | 64.23 | 45.7 % | – | – |
| Shiprocket | Sep | 104.05 | 88.08 | 18.1 % | – | – |

| File control | Result |
|---|---|
| RAW vs courier tabs | All rows agree (the tab-only rows are zero-value) |
| RAW vs SUMMARY, Apr–Oct (AWBs and ₹) | 0.00 % every month |
| Oct all months, all couriers | App-style ₹ ÷ FWD AWBs = 117.7; sheet SUMMARY CPS (÷ all AWBs) = 88.92; post credit notes = 83.58 (-6.0 %). App is pre-credit-note. |
| Prozo Oct | DTO 12,685 AWBs against 6,870 FWD; DTO is 60 % of Prozo ₹, charged onto forward shipments |

### B2B lanes (DATA freight ÷ qty, as the app loads it, vs the sheet's Summary pivot)

| Dispatch category | Month | App ₹/unit | Sheet ₹/unit | Gap |
|---|---|---|---|---|
| Retail B2B | Sep | 7.98 | 7.98 | 0 % |
| Retail B2B | Oct | 12.47 | 12.47 | 0 % |
| Dedicated Lane | Oct | 6.12 | 6.12 | 0 % |
| NSO FTL | Sep / Oct | 10.35 / 19.32 | 10.35 / 19.32 | 0 % |
| NSO PTL | Sep / Oct | 5.78 / 9.03 | 5.78 / 9.03 | 0 % |
| Non Trading & ACC | Sep / Oct | 0.87 / 1.03 | 0.87 / 1.03 | 0 % |
| Q com | Sep / Oct | 10.34 / 11.53 | 10.34 / 11.53 | 0 % |
| All DATA | Oct | 9,577,797 | 9,577,797 | 0 % |

Not a mismatch, but read: Retail B2B ₹/unit +56 % Sep to Oct (LRs 3,838 to 5,560, qty only +11 %). The sheet's first Summary pivot (Oct ₹ 8,486,017) is filtered to some categories; the second (all) matches. BLR Own vehicle adds ₹44,000 (Oct) in the app on top; July own-vehicle freight is 0 on 659 rows.

### B2B & MP rvp costing: app (Summary tab) vs raw tab

| Partner | Months | Gap |
|---|---|---|
| Bluedart, Mudita, Movemate | Apr–Oct | 0 % |
| MP Movemate / Ekart (₹ pre-GST) | Apr | raw 1,303,802 vs Summary 1,246,207: **4.6 %** |
| | May | 1,180,477 vs 1,164,315: 1.4 % |
| | Jun | 794,925 vs 763,057: **4.2 %** |
| | Jul | 548,127 vs 509,556: **7.6 %** |
| | Aug | 1,263,527 vs 1,231,065: **2.6 %** |
| | Sep | 2,298,711 vs 2,253,775: 2.0 % |
| | Oct | 475,318 vs 465,836: 2.0 % |

The app reads the Summary, which has fewer LRs than the raw tab (Oct 35 vs 38, Sep 115 vs 128). The Summary pivot is filtered, so MP freight is understated.

## 5. Decide

- Uplift: move North (and South?) from days ÷ 23 × 1.10 (143 per 100 in a 30-day month) to Tauru's flat 25 % (133)? Lowers ideal heads ~7 % at both sites; one rule for both is simpler.
- North norms: B2C Manifest 1500 (ours) vs 2600 (Tauru) / 3000 (CM), and B2B Picker 650 vs 850. Adopt the sheet? Manifest alone is a 42 % cut in North manifest heads. Also confirm whether Tauru's Gunny Bag 150 and Loading 100 are boxes.
- South norms: B2B Packer 1600 vs Blr 1100, Inward Ratio 10000 vs 2500 / 3000, B2B Returns Retail Processing 4000 vs 1500. Keep, or bring to the floor's actual?
- B2C CPS: keep all-in (RTO + DTO billed onto forward AWBs: Prozo 264, Delhivery 125) or price forward at the FWD rate and show reverse separately? And price after credit notes (about -6 % in Oct)?
- MP freight: load from the raw tab instead of the filtered Summary (understates 2–7.6 %)?
