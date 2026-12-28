# The quarterly cost rule

Owner, 2026-12-15: "write a rule to reevaluate ... the cost of things every
quarter so that we can make sure we're staying not only competitive but we're
not losing money".

## The rule

1. Every supplier cost behind our prices is checked again on January 1,
   April 1, July 1 and October 1.
2. A cost within 2% of ours counts as the same. The price stays.
3. If a cost went up more than that, the price goes up enough to keep the same
   markup.
4. If a sale would lose money after the card fee (2.9% + 30 cents), that price
   is fixed first.
5. If a cost went down, we can lower the price to compete or keep the
   difference.
6. If we charge over 10% more than another shop for the same thing, we look at it.
7. Only the owner changes a price. The check never does.

## Who checks what

| Supplier | How its costs are read |
|---|---|
| S&S garments | Every night already (`tools/ssa-sync.js`), and the price follows. The check adds up the quarter's moves. |
| Gooten | By the check itself: every size with an approved price is priced again, read only. |
| Signs365, Anchorfish, SinaLite, store-bought supplies | By a person, on the page. None of them has a price feed we can read. |
| Other shops' prices | By a person, on the page. |

## Where

- Page: Back office, Money, Cost check (`/admin/cost-review`), owner only.
- One email when the check is ready, inside the daily summary, and one reminder
  after 14 days if a supplier was not looked up.
- Code: `tools/lib/cost-review.js`. Off switch: `JT_COST_REVIEW=off`.

## When a cost changed

- **Gooten:** open the product on the Gooten page, press Work out prices, approve.
- **Signs365, Anchorfish, SinaLite, store-bought:** the cost tables are in the
  code, so the new cost and the new prices are one change to
  `signs365-catalog.js` + `signage.js`, `job-costs.js` +
  `reprice-anchorfish-2026.js`, `sinalite-costs.json`, or `party-favors.js`.
