# Rewards across Customers, quotes and the designer

Draft #622 is disabled by default. The companion designer draft is required for customer-facing features. Neither draft activates the program or sends campaigns.

## Staging review

Use a disposable PostgreSQL database and synthetic customers. JT_REWARDS=on initializes the rewards tables, quote eligibility and checkout reservation columns and a trigger during startup. JT_REWARDS_CHRISTMAS=on separately permits JTEES25 during its Chicago date window. Turning flags off stops new rewards activity. Existing discounts and database safeguards remain. Do not drop the ledger to revert a release.

Open Customers and choose the customer by email. The owner can enroll, link an approved business, pause or resume a member’s redemption, review order eligibility and apply quote benefits there. Campaign → Rewards holds the calendar, preview and links to customers with quotes awaiting review. A signed-in designer customer sees their own tier, credit, progress and activity under My Account. Shared members see aggregate activity without order identities. Marketing permission is separate. The hourly job enrolls new quote emails from December 14, 2026 without subscribing them to marketing. Use Customers to verify the business ID and record approval before sharing personal credit and account activity. Existing ledger transfers require that confirmation. Business verification uses the designer directory. The welcome check queries prior paid orders for every listed member and blocks when a lookup fails or reaches the 500-order feed limit. Removed or duplicate businesses cannot receive new owner-applied benefits.

Review the eligibility queue before sending quotes. Exclude wholesale or negotiated low-margin work. Null eligibility earns nothing. An eligible quote routes through rewards instead of legacy partner codes. A quote with optional lines, an existing discount, acceptance, payment, expiry or a card session cannot take a new benefit. Verify the customer's authority before applying their maximum permitted balance or business welcome discount. Reward pricing locks when applied. Cancel and reissue to release an unused reservation. Expiration alone keeps the reservation until the shop cancels it.

The ledger uses the Chicago quote creation day for launch and double campaigns. Delivery order determines tier progression, with the preceding twelve months of eligible completed spend determining each rate. The anniversary day drops out. Balance carries forward. Refunds conservatively reduce eligible goods first. Corrections recompute subsequent tiers. A negative balance offsets future earnings. Full refunds release redeemed credit. Disputes pause earnings until cleared. Review these choices with the owner before launch.

## Verification

Run tests/rewards-policy.test.js and tests/rewards-ledger.test.js with Node. The optional tests/integration/rewards.cjs uses @electric-sql/pglite 0.6.3 installed in a disposable test directory outside the repository. Set NODE_PATH to its node_modules and both feature flags to on for that test process only. The fixture uses an in-memory database and fake totals. It never connects to the shop.

The optional tests/integration/rewards-postgres.cjs runs against a disposable local PostgreSQL instance on 127.0.0.1 port 56228 with database postgres and the local OS username. Set JT_LOCAL_REWARDS_TEST=yes and both feature switches to on in a clean test environment. It creates and removes a randomly named schema. Add --browser for Python Playwright and optionally set JT_TEST_CHROMIUM to a local executable. This exercises extracted server handlers with synthetic quotes, a fake card processor, simulated roles and a local HTML wrapper. It does not start the shop server or verify live staff sign-in.

Campaign preview requires a separately verified marketing list (JT_REWARDS_CONSENT_LIST_ID) to count permission. It excludes blocked, opted-out and previously attempted addresses. The 10,000 monthly ceiling and daily cap use shop campaign rows only. Confirm other provider usage separately. No campaign dispatch is wired here.

Concurrent reservations, price changes during checkout, tax and deposit calculations, disputed payments, and owner controls have isolated tests. Before activation, check actual Cloudflare sign-in, optional items, edits, webhooks and processor behavior in staging.

## Designer handoff

In staging only, enable JT_REWARDS on both services and confirm their existing authenticated connection. The designer adds a nullable jt_rewards_meta field on its orders to save the checkout email, net merchandise cents, timestamp and reservation reference. The shop reads the private order feed hourly. Up to 1,000 new orders and 100 older records are processed per pass. Completion uses the first observation of a completed order. Refunds and cancellations can lag until the next check. Ordinary studio orders default to eligible. Exclude special pricing in Customers before fulfillment. If the metadata column is unavailable, discounted orders stop and ordinary orders can proceed without earning. Verify schema permissions before rollout.

Both checkouts share JTEES25 capacity, rewards credit and the business welcome limit. From January 1, 2027 Chicago time, apply the welcome discount on quotes from Customers. Studio MAIL15 requires a verified, linked member, a qualifying first order and the same reservation. Confirm both services are on the claim-capable version before enabling checkout. Legacy reserve requests are refused.

Unconfirmed reservations expire after five minutes on the next rewards transaction. The studio claims a reservation before saving the discounted order. A confirmed failed insert can release it after a database check. A successful insert with a lost callback is reconciled from order metadata. A crash after claim or an ambiguous database error can leave an unmatched hold. Check the pending count in Customers and verify the designer record before compensating. Never release a claimed hold solely on elapsed time.

The campaign page contains suggested December 14, January 17 and January 29 messages, example welcome, balance and tier notifications, and quarterly ideas. The holiday audience preview excludes accounts with an existing holiday reservation or use across either checkout. These drafts do not schedule or send anything. Check suppression lists and available provider capacity again before any future send.

## Cross-service smoke test

Run tests/integration/rewards-designer.mjs from the backend root against the disposable local PostgreSQL instance above. Use the same clean test environment and enable both test switches and JT_LOCAL_REWARDS_TEST=yes. Point JT_DESIGNER_DIR to the matching designer draft. Supply @php-wasm/node and @php-wasm/universal (both 2.0.15) from a temporary installation through NODE_PATH. No production packages or credentials are required.

The test runs the PHP dashboard and the reward portions of the order writer against an isolated Express route and PostgreSQL. It checks internal authorization, account separation, credit reservation, order completion and a full refund. It replaces the login, MySQL insert, feed transport and payment events with synthetic fixtures. A pass does not verify the deployed services, email delivery or payment processor.

### Owner controls in Customers

The list totals positive available balances once per account after reservations. Negative balances are reported separately through the filter. Tier and balance use the last reconciled order snapshots. Run the normal sweep after upgrading so older snapshots have completion dates. Opening a member refreshes that account. Pending matches include checkout reservations and do not establish whether payment occurred.

To correct a balance, check the account and history, select Add or Deduct, enter dollars and a private reason, and confirm. The change applies to the entire shared account when linked. Corrections change available credit only. To reverse a mistake, enter a compensating adjustment with a reason. A repeated submission of the same form is idempotent. A fresh form creates a separate entry. Do not use a correction to release a pending order. Verify it against the designer first.

History tracks order balance changes from recorded snapshots and owner actions from this upgrade forward. The customer dashboard shows the corrected balance and recent order activity. Private notes stay in Customers.

For a pending order match, enter the Studio order number on the member card. This requests that order from the designer and applies the same validation as scheduled reconciliation. Only a claimed, unbound reservation with matching reference, member, account, net and total can be linked. Missing or mismatched records remain on hold for investigation.

### Personal credit and business transfers

Only transfer with the customer’s agreement. Check the business ID carefully. The transfer is one-way. Previous completed personal orders keep their retail earning rules, including later refund corrections. Their spend does not raise the company tier. The service checks the combined balance and business spend before committing. Negative balances, unresolved online orders, open quote benefits and duplicate holiday uses require review. Never offset an unresolved hold with another credit.

### Hourly notification drafts

From January 2027, a successful hourly reconciliation prepares a welcome draft, a tier upgrade, or a first-of-month reminder for available credit of at least $5. The latest draft for a member is available for the Chicago day only. The owner can check the audience under Campaign → Rewards. Counts exclude paused members and apply confirmed list membership, opt-outs, duplicate suppression and logged daily and monthly capacity. Draft generation never changes consent or contacts the delivery provider. The preview reads provider contacts only when requested. No delivery job is enabled. Check real provider usage before any future send.

### Approved email photography

Place only photos cleared for public email distribution directly in [Approved Email Photos](https://drive.google.com/drive/folders/1EQ_kMN9_oFQ9G4r00SEh3_iX-VbYrnME). JPEG, PNG and WebP files up to 10 MiB qualify. No nested folders or videos. Keep access private. Use a dedicated Google identity with read-only access to that folder and Drive read-only OAuth scope. Provision JT_DRIVE_CLIENT_ID, JT_DRIVE_CLIENT_SECRET and JT_DRIVE_REFRESH_TOKEN in the server secret manager only. No values belong in source, logs or chat.

The owner preview and existing Design Studio photo blocks on request, embroidery and payment confirmations refresh membership before choosing images. The server makes square public JPEG copies through the shop's Cloudinary account. Removing an original stops future selection on the next read. Existing emails and public copies are not recalled. Rotation is per server process and wraps after the available set. The preview consumes each image once within a batch. Missing configuration retains the existing site images. When configured, an empty or unavailable feed omits gallery images. No live rewards campaign is enabled by this change.
