# Rewards on shop quotes

Draft #622 is disabled by default. No live activation, outbound campaign, payment request or designer change is part of this draft.

## Staging review

Use a disposable PostgreSQL database and synthetic customers. JT_REWARDS=on initializes the rewards tables, quote eligibility and checkout reservation columns and a trigger during startup. JT_REWARDS_CHRISTMAS=on separately permits JTEES25 during its Chicago date window. Turning flags off stops new rewards activity. Existing discounts and database safeguards remain. Do not drop the ledger to revert a release.

Open Campaign → Rewards as the owner. Account lookup uses the quote email. The hourly job enrolls new quote emails from December 14, 2026 without subscribing them to marketing. Check the business ID and link each approved member before their first entry. A member with past benefits or ledger history needs manual review. Business verification uses the designer directory. The welcome check queries prior paid orders for every listed member and blocks when a lookup fails or reaches the 500-order feed limit. Removed or duplicate businesses cannot receive new owner-applied benefits.

Review the eligibility queue before sending quotes. Exclude wholesale or negotiated low-margin work. Null eligibility earns nothing. An eligible quote routes through rewards instead of legacy partner codes. A quote with optional lines, an existing discount, acceptance, payment, expiry or a card session cannot take a new benefit. Verify the customer's authority before applying their maximum permitted balance or business welcome discount. Reward pricing locks when applied. Cancel and reissue to release an unused reservation. Expiration alone keeps the reservation until the shop cancels it.

The ledger uses the Chicago quote creation day for launch and double campaigns. Delivery order determines tier progression, with the preceding twelve months of eligible completed spend determining each rate. The anniversary day drops out. Balance carries forward. Refunds conservatively reduce eligible goods first. Corrections recompute subsequent tiers. A negative balance offsets future earnings. Full refunds release redeemed credit. Disputes pause earnings until cleared. Review these choices with the owner before launch.

## Verification

Run tests/rewards-policy.test.js and tests/rewards-ledger.test.js with Node. The optional tests/integration/rewards.cjs uses @electric-sql/pglite 0.6.3 installed in a disposable test directory outside the repository. Set NODE_PATH to its node_modules and both feature flags to on for that test process only. The fixture uses an in-memory database and fake totals. It never connects to the shop.

The optional tests/integration/rewards-postgres.cjs runs against a disposable local PostgreSQL instance on 127.0.0.1 port 56228 with database postgres and the local OS username. Set JT_LOCAL_REWARDS_TEST=yes and both feature switches to on in a clean test environment. It creates and removes a randomly named schema. Add --browser for Python Playwright and optionally set JT_TEST_CHROMIUM to a local executable. This exercises extracted server handlers with synthetic quotes, a fake card processor, simulated roles and a local HTML wrapper. It does not start the shop server or verify live staff sign-in.

Campaign preview requires a separately verified marketing list (JT_REWARDS_CONSENT_LIST_ID) to count permission. It excludes blocked, opted-out and previously attempted addresses. The 10,000 monthly ceiling and daily cap use shop campaign rows only. Confirm other provider usage separately. No campaign dispatch is wired here.

Concurrent reservations, price changes during checkout, tax and deposit calculations, disputed payments, and owner controls have isolated tests. Before activation, check actual Cloudflare sign-in, optional items, edits, webhooks and processor behavior in staging. Verify shared limits with designer checkout before advertising a cross-channel offer. Designer order history currently informs the welcome check only. The feed lacks a reliable eligible subtotal and shared promo reservations. Studio purchases do not earn or redeem through this ledger.
