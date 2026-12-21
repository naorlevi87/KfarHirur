# Permanent campaign counter

The approved donation URL is in src/data/fundraising/checkout.js. Its suffix
decodes to 3228817. The earlier report identified 3228720. The identifiers
have no verified equivalence. Never derive a page ID from the checkout URL.
The existing fundraising POST endpoint stays off. Neither its inbox nor the
old test delivery feeds the counter.

## Source and activation

1. Match the full copied checkout URL to the authenticated Grow account,
   stable reporting page and original transaction identifier namespace.
   Confirm that the source exposes settled ILS balances and cumulative final
   reversals for that page. Review the excluded trial's original ID in that
   same namespace privately. A page name, public ID, webhookKey field,
   process ID or unauthenticated sender cannot authorize a write.
2. A trusted job must read a page-filtered, authenticated final report. No
   provider-specific export adapter, schedule or signature scheme is assumed.
   [Grow documents specific payment links](https://developers.grow.business/docs/webhooks)
   but the published example does not establish sender verification and a
   fixed page binding. [Transaction inquiries](https://developers.grow.business/reference/transaction-inquiry-overview)
   are for exceptions. Never send every notification to that API.
3. In the protected job compute bindingFor(GROW_MATCH_KEY, account, page,
   checkout) and settledId(GROW_MATCH_KEY, binding, trialTransaction) from
   server/grow/settlement.js. Never print the inputs, outputs or request
   bodies. Pass the binding as GROW_VERIFIED_SCOPE and insert one private
   campaign configuration with bound parameters (binding, checkout,
   trial_tag). Keys use the existing production writer and matching key
   pair. Keep both older ingestion modes off. No configuration row ships.
4. Enable campaign.enabled privately only after source verification. Keep
   published false during reconciliation. The protected job can invoke
   reconcileReport(env, rows) or pipe normalized JSON lines into
   node scripts/grow-settle.mjs. Only a controlled job with authenticated
   input can run this importer. Never pipe a raw webhook or file uploaded
   by a visitor to it. The internal MAC proves which writer authorized the
   operation. It cannot authenticate the provider.
5. Reconcile against the same page's final total after excluding the test.
   Then set published true. Disable publication immediately on reconciliation
   failure or a stale source. To stop writes too, set both flags false in
   one update. No binding, empty ledger, failed read or checkout mismatch
   means no displayed figure. An actual zero balance after refunds is valid.

## Normalized input

Each record must contain exactly account, page and transaction as stable
strings, date as the original local YYYY-MM-DD, currency as ILS, test as
false, netAgorot as an integer and state as paid, partial-refund or reversed.
Reject sandbox records and account-wide data upstream. Preserve leading
zeroes. Use original payment IDs and dates even for full reversals, which
carry a zero balance. Partial refunds carry the remaining positive amount,
never a delta. A higher balance, changed date or different paid amount
requires manual review. No deletion of missing payments is inferred.
Writes commit individually. A non-complete job stops at the first error.
Reprocessing an already accepted report is idempotent.

Only the keyed transaction identifier, net agorot and original day persist
per payment. No donor count is inferred. The public aggregate is read on
page load, on return to the tab and every minute while visible.

Run bash tests/integration/grow-postgres.sh against disposable local Postgres.
Do not test with real cards or the production ledger.
