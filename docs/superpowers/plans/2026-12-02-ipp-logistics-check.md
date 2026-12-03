# IPP and logistics check — 2 Dec 2026

## IPP

In force: the "WH Cost_3PL Vs Snitch › IPP - Targets" sheet, from 1 Apr 2026 (migration 101). Not to be changed. The warehouse-made sheets (Blr, Tauru) are not used to set any norm or rule.

## Logistics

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

## Decide

- B2C CPS: keep all-in (RTO + DTO billed onto forward AWBs: Prozo 264, Delhivery 125) or price forward at the FWD rate and show reverse separately? And price after credit notes (about -6 % in Oct)?
- MP freight: load from the raw tab instead of the filtered Summary (understates 2–7.6 %)?
