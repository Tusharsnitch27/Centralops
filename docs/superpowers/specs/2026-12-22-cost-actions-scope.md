# Cost actions across teams: scope

Status: proposal. Nothing here is built: no tables, notifications or edits to the tracking doc.

## Purpose

Some avoidable costs start in one team and are paid in another. A small store order is decided by Merchandising, packed by dispatch and billed to Logistics. This workflow joins those three facts into one item, names one owner for the next step and records the cost avoided only after a bill confirms it.

First case: store orders under 25 pieces that ship in one box and are billed at the carrier's minimum charge.

## A candidate is not a cost

Three separate checks, in order. Each has its own source and can be true, false or not known.

| Check | Question | Source | Confirmed by |
|---|---|---|---|
| 1. Order | Was the order under 25 pieces? | Store orders | System |
| 2. Shipment | Did it leave alone, in one box? | Warehouse LR | Dispatch |
| 3. Bill | Was the carrier's minimum charged? | LR on the carrier's bill, with the rate card in force | Logistics |

- Under 25 pieces makes an item a **candidate**. It shows no ₹.
- Checks 1 and 2 true makes it **likely**. It still shows no ₹, because the bill has not arrived.
- All three true makes it **confirmed**. The ₹ is the billed freight less what the same pieces would have cost in the store's next scheduled shipment.
- Any false check closes the item with that reason. A missing LR or bill leaves it open as "not known", never ₹0.

## Item

| Field | Meaning |
|---|---|
| Event ID | `small-order:<store order ID>`. The order is the event, because the decision is made there |
| Links | Order ID, LR numbers, bill month and row, each blank until matched |
| Site, store, order date, pieces, boxes | Facts copied from the sources with the time they were read |
| Status | Candidate, Likely, Confirmed, Action agreed, Verified, Closed |
| Owner | One person for the current step |
| Due date | Set by the current step |
| Agreed action | One of: hold for the next scheduled day, combine with another order, raise the minimum, accept as an exception |
| Baseline | Small one-box orders per 100 store orders and freight per piece, over the 8 weeks before the action |
| Cost avoided | Blank until Verified |
| Evidence | Links to the LR and bill rows, and who confirmed them |

## Matching and duplicates

- One item per order. Rereading a source updates that item.
- An order split over several LRs is still one item. It passes check 2 only if every LR is a single box.
- Several orders on one LR are one shipment. Each order keeps its item, all fail check 2 as "shipped together", and none carries the freight.
- A bill row is the pair carrier + LR and can support one item only. A corrected bill replaces the earlier amount.
- An LR that matches two orders or two bill rows goes to "needs matching" and shows no ₹.
- A cancelled order closes its item. If it had already shipped, it stays open.
- Freight counted here is also in Logistics cost. It is shown as an avoidable part of that cost and never added to it.

## Exceptions

These close without action and stay out of the count: new store openings, recalls and quality holds, launches with an approved date, customer orders fulfilled from store stock, and accessories sent on their own fixture schedule. Merchandising can add an exception with a reason and an end date.

## Who does what

| Step | Owner | Due | If late |
|---|---|---|---|
| Confirm the shipment | B2B dispatch lead for the site | 2 working days after dispatch | Site operations head after 2 more days |
| Confirm the charge | Logistics | 5 working days after the month's bill is loaded | Logistics head after 5 more days |
| Decide the action | Merchandising | 5 working days after the charge is confirmed | Merchandising head after 5 more days, then the monthly cost review |
| Verify the result | Central Ops | After the first full billed month with the action in place | Listed in the monthly cost review |

- Work is grouped by store and week, so Merchandising gets one decision instead of one per order.
- Nobody is notified about a candidate or a likely item. The first message is at Confirmed, as one weekly summary per owner.
- A disputed fact goes back to the team that confirmed it. The clock stops while it is disputed.
- Production, which owns inward issues, is not involved. These orders belong to Merchandising.

## Where it shows

- Cost Control › Logistics: one quiet line, "Small orders to review: 12", counting confirmed store-weeks with no agreed action. It is hidden at zero.
- The line opens an exception inbox filtered by site and dates. Columns: store, week, orders, step, owner, due.
- Opening a row shows its orders with the three checks and their evidence.
- No new Cost Control tab, tile or chart.

## Worked row (made-up figures)

| | |
|---|---|
| Event ID | `small-order:SO-10482` |
| Order | 12 pieces for Store A, placed Tuesday. The store's scheduled day is Thursday |
| Check 1 | True. 12 is under 25 |
| Check 2 | True. LR 700123 from South, 1 box, no other order on it. Confirmed by dispatch on Wednesday |
| Status after check 2 | Likely, no ₹ |
| Check 3 | True. The bill shows ₹400 for LR 700123. The carrier's minimum for that lane is ₹400 |
| Comparison | Thursday's shipment was billed at ₹5 per piece, so 12 pieces would have cost ₹60 |
| Confirmed avoidable cost | ₹400 − ₹60 = ₹340 |
| Action | Merchandising agrees to hold orders under 25 pieces for the store's next scheduled day |
| Baseline | 6 small one-box orders per 100 store orders over the 8 weeks before |
| Result | Next billed month: 2 per 100 on 300 orders. 4 fewer per 100 is 12 orders avoided. At ₹340 each, ₹4,080 verified |

If the bill had shown ₹60, check 3 would be false and the item would close with no cost.

## Acceptance test

Load a fixture with ten orders and check the outcome of each:

1. 12 pieces, one LR, one box, billed at the minimum: Confirmed, with ₹.
2. 12 pieces, one box, billed below the minimum: Closed, no ₹.
3. 12 pieces, one box, bill not loaded: Likely, no ₹.
4. 12 pieces, no LR found: Candidate, "not known".
5. 25 pieces: no item.
6. Two 12-piece orders on one LR: two items, both "shipped together", no ₹.
7. 20 pieces over two single-box LRs, both at the minimum: one item, ₹ from both LRs.
8. One LR on two bill rows: "needs matching", no ₹.
9. New store opening: Closed as an exception, not in the count.
10. Order cancelled before dispatch: Closed.

Then load the same fixture again. The item count, statuses and ₹ must not change. Only items 1 and 7 can trigger a message. The confirmed ₹ must equal the matching bill rows less the comparison cost, to the paisa.

## Decide before building

- Whether 25 pieces is right for accessories as well as apparel.
- Whether the order ID is on the warehouse LR for every store order. If not, matching needs store, date and pieces, and more items will need matching by hand.
- Where minimum charges are kept. Check 3 needs each carrier's minimum by lane and date.
