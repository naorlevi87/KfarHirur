# Permanent campaign counter

The current account event is described in [Grow account hook](grow-account-hook.md).
Its separate receiver excludes the trial by exact transaction tag and does not require a page ID
in the delivery. The report configuration below is inactive and mutually exclusive
with that receiver. Do not use the report setup to activate the account event.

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

## Separate field on the Grow thank-you page

Leave the server-update field empty for now. Do not paste the report route,
a browser return URL, a diagnostic route or an account-wide webhook into it.

- [CreatePaymentLink](https://developers.grow.business/reference/create-payment-link)
  takes notifyUrl. Its [response](https://developers.grow.business/reference/refund-overview-1)
  pairs url and paymentLinkProcessId, and [Update Payment Link](https://developers.grow.business/reference/post_api-light-server-1-0-updatepaymentlink-1)
  also uses the process ID and token. This could establish the link mapping
  from a trusted creation record. It does not establish the semantics of
  either number in the public URL or dashboard.
- The [server notification](https://developers.grow.business/reference/payment-request-callback)
  example has an envelope status, a separate transaction status and code,
  amount, date, transaction ID and process ID. It does not document authentication
  of this form field or a reliable currency binding. ApproveTransaction is a
  receipt acknowledgement. Do not trigger it on an unauthenticated request.
- Require evidence that the dashboard field has a particular delivery
  contract including sender validation, exact URL-to-page mapping, successful
  final ILS amount and original transaction ID, reversal handling, retries
  and acknowledgement rules. Validate a protected signing header if one is
  documented. Never rely on a page name or an ID in a message.
- Do not use a secret URL. [Runtime Logs](https://vercel.com/docs/logs/runtime#request-path)
  include the path. [Log drains](https://vercel.com/docs/drains/reference/logs)
  can include the query string. Application log redaction is insufficient.

## Signed report transport for a separate private operator or job

Use this alternative when the trusted export job cannot hold the website
writer keys. The disabled route /api/grow/page-report is exclusively for this
job. No Grow webhook can be configured against it. It never confirms a charge
to Grow. The signature authenticates the job, not a customer or the authenticity
of a file submitted to the job.

1. Verify the export source and complete the scope and trial binding above.
   Confirm the copied checkout URL and the page in the authenticated account.
   Keep the database unpublished until reconciliation. Configure the site writer
   keys and scope only in production. Do not grant database credentials to
   the external job.
2. Provision an Ed25519 key pair in the protected job. Put only its base64 DER
   SPKI public key in GROW_REPORT_PUBLIC_KEY on the site. Leave it unset to
   disable this transport. Rotate by replacing the public key and redeploying.
   Disable the database gate first if a signing key is compromised.
3. In a controlled process, set KH_REPORT_CHECKOUT, KH_REPORT_ACCOUNT and
   KH_REPORT_PAGE from independently checked configuration. Feed the private
   signing key in PEM through protected file descriptor 3. Run
   node scripts/grow-send-report.mjs with the authenticated projection on stdin.
   Use compact UTF-8 JSON lines with exactly the normalized fields above, one
   final balance per original transaction. No raw exports or untrusted uploads.
   A source-specific adapter must select and normalize the columns before
   signing. The importer never accepts payer fields or provider tokens.
4. The job validates the complete input before the first request (10,000
   rows maximum). It sends one signed record at a time to the fixed origin
   without redirects. The signature covers the exact bytes including purpose,
   checkout, timestamp, account, page, original ID, date, currency, amount,
   status and test flag. The receiver checks the timestamp within 60 seconds
   with 5 seconds of future clock tolerance. Only authenticated projections
   can reach the existing page-bound writer. Retries use the same original
   ID and a fresh signature. A 204 response includes idempotent and excluded
   deliveries. Reconcile totals separately. An interrupted batch may have
   committed a prefix, so retry the same final balances before publishing.
5. Run node --test tests/grow-page-report.test.mjs and the PostgreSQL
   integration test above. Test keys live only in process memory. No
   production signing key, campaign binding or source schedule ships here.
