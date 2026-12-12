# Rewards on shop quotes

Draft #622 is disabled by default. No live activation, outbound campaign, payment request or designer change is part of this draft.

## Staging review

Use a disposable PostgreSQL database and synthetic customers. JT_REWARDS=on initializes the rewards tables, the quote eligibility column and a trigger during startup. JT_REWARDS_CHRISTMAS=on separately permits JTEES25 during its Chicago date window. Turning flags off stops new rewards activity. Existing discounts and database safeguards remain. Do not drop the ledger to revert a release.

Open Campaign → Rewards as the owner. Account lookup uses the quote email. The hourly job enrolls new quote emails from December 14, 2026 without subscribing them to marketing. Check the business ID and link each approved member before their first entry. A member with past benefits or ledger history needs manual review. Business verification uses the designer directory. Removed or duplicate businesses cannot receive new owner-applied benefits.

Review the eligibility queue before sending quotes. Exclude wholesale or negotiated low-margin work. Null eligibility earns nothing. An eligible quote routes through rewards instead of legacy partner codes. A quote with optional lines, an existing discount, acceptance, payment, expiry or a card session cannot take a new benefit. Verify the customer's authority before applying their maximum permitted balance or business welcome discount. Reward pricing locks when applied. Cancel and reissue to release an unused reservation. Expiration alone keeps the reservation until the shop cancels it.

The ledger uses the Chicago quote creation day for launch and double campaigns. Delivery order determines tier progression, with the preceding twelve months of eligible completed spend determining each rate. The anniversary day drops out. Balance carries forward. Refunds conservatively reduce eligible goods first. Corrections recompute subsequent tiers. A negative balance offsets future earnings. Full refunds release redeemed credit. Disputes pause earnings until cleared. Review these choices with the owner before launch.

## Verification

Run tests/rewards-policy.test.js and tests/rewards-ledger.test.js with Node. The optional tests/integration/rewards.cjs uses @electric-sql/pglite 0.6.3 installed in a disposable test directory outside the repository. Set NODE_PATH to its node_modules and both feature flags to on for that test process only. The fixture uses an in-memory database and fake totals. It never connects to the shop.

Before activation, test concurrent requests against PostgreSQL, browser access for owners and denied staff, optional lines, quote edits, payment session races, actual tax and deposit recalculation, disputes and refund reconciliation. Confirm a live partner directory membership cannot spend another business's funds. Verify the integration with the designer checkout and its own discount records before advertising a shared offer across both checkouts. The backend ledger currently counts shop quotes only. Studio purchases and uses are not synchronized. The recipient preview counts potential contacts only. Confirm consent, current suppressions and the remaining monthly send allowance separately. No campaign dispatch is wired here.
