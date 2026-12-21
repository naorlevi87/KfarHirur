# Grow account event for the fundraising page

Source: **update after transaction**, account subscription, JSON.
Exact destination: https://www.kfarhirur.com/api/grow/after-transaction

This release is disabled. It changes no Grow settings. It cannot charge or
approve a payment. Neither the thank-you page nor the old capture is used.
Never put credentials or identifiers in a URL, chat, ticket or log.

## What must be verified before enabling

1. The provider-generated webhookKey is a UUID identifying this subscription.
   It is not authorization. Confirm independently that identifyParam is
   merchant-only and sent unchanged in the server POST. It must never appear
   in public links, receipts, redirects, payer-accessible pages or responses,
   browser traffic to the payer, analytics or accessible logs. A description
   of its identification purpose is not a confidentiality guarantee. Seek a
   documented guarantee or equivalent evidence. A non-secret marker in a
   provider-supported non-charging test can check transmission and truncation.
   One negative observation cannot establish confidentiality.
2. Require evidence that only final approved ILS charges can match this
   exact event shape. In particular distinguish a failed, cancelled, test or
   refunded transaction even when its amount is positive. Confirm the source
   provides an original, stable, case-sensitive transactionCode per charge.
   If another operation produces identical fields, keep the receiver closed.
3. The merchant-controlled name גיוס המונים must be unique, reserved for
   this campaign and not editable by a payer. Use paymentSource Payment Links
   and paymentType רגיל. No page ID is expected in this account event.
4. Require flat JSON, original paymentDate DD/MM/YY and paymentSum as a
   positive decimal string with at most two fractional digits. Duplicate
   keys or unexpected fields are ignored without writing. Check the allowlist
   against field names only. Confirm that Grow accepts an empty 200 and
   understand retries for 503. Do not enable request logging.
5. Privately identify the trial by its original transactionCode, not an
   approval code or payment date. A wrong identifier cannot be corrected by
   editing the immutable campaign row. Verify its provenance before setup.

[Grow's merchant guide](https://grow.business/api-developers/) describes
completion of transactions. [Webhook examples](https://developers.grow.business/docs/webhooks)
and [field mapping](https://developers.grow.business/docs/webhook-field-mapping)
do not establish parameter secrecy or success-only semantics. The positive
amount in the [refund API example](https://developers.grow.business/reference/response)
is a different interface. Do not infer the hook's refund format from it.

## Private setup after verification

Use a private provisioning process. Never print values, pass them in a
command line or expose them in build logs. All digests below are lower-case
hex SHA-256 of UTF-8 bytes, without a trailing newline.

- GROW_HOOK_UUID_SHA256 hashes the canonical lowercase, hyphenated webhookKey UUID.
- GROW_HOOK_IDENTIFY_SHA256 hashes identifyParam exactly, without trimming
  or changing its case. Generate this independent credential with a secure
  random generator after the privacy check. Prefer 32 random bytes encoded
  as 64 hex characters. Also supported are 16 random bytes as 32 hex
  characters or 32 bytes as 43 unpadded base64url characters. A UUID
  without hyphens is not a substitute. Do not reuse internal keys.
- Store only these two digests as sensitive Vercel production variables.
  Keep the existing internal matching and writer keys unchanged. Set
  GROW_HOOK_PARAM_PRIVATE=confirmed only after verifying confidentiality.
  GROW_AFTER_TRANSACTION=approved-ils-v2 attests to the verified charge
  semantics. Do not set either on the basis of the event's name alone.
  Keep GROW_HOOK_START_DAY, GROW_HOOK_KEY_SHA256, GROW_PENDING_INGEST,
  GROW_DIAGNOSTIC_WINDOW, GROW_REPORT_PUBLIC_KEY and GROW_VERIFIED_SCOPE unset.
- Run scripts/grow-hook-scope.sql privately once with bound parameters.
  Bind the exact trial transactionCode digest (preserve leading zeros and
  case in the original before hashing) and the approved full checkout from
  src/data/fundraising/checkout.js. The digest is sensitive. Use a protected
  connection with parameter logging disabled. Never put the code or its
  digest in query text. No trial value belongs in Vercel. Require one
  inserted campaign row. Both gates remain false. The database stores
  only a keyed tag for the exclusion. No date cutoff is applied. Never
  rebind a pre-existing ledger. The internal scope labels grow-account-hook
  and joz-crowdfunding-v2 do not depend on a credential or subscription UUID.
- Deploy approved production settings. Enable campaign.enabled privately
  with published false, then activate the confirmed subscription in Grow.
  Verify the first eligible legitimate settlement and the exclusion privately
  before publishing the total. An empty 200 also covers ignored notifications,
  so it is not verification. Do not create test payments.
- Changed or duplicate deliveries cannot increase the original balance.
  Matching the UUID and parameter authenticates a bearer over HTTPS. It
  does not digitally sign the payload. Rotate a disclosed credential after
  disabling the receiver. The ledger identity remains stable during rotation.
  The hook ignores identifiable refunds and unknown operations. Without
  original-charge attribution and final net balances, it cannot deduct refunds
  automatically. Pause publication until discrepancies are resolved.
- To stop, set published and enabled false together, disable the subscription,
  remove activation settings and redeploy. Verify 404 and a hidden counter.

## Local verification

Run node --test tests/grow-after-transaction.test.mjs and
bash tests/integration/grow-postgres.sh with synthetic credentials. The
latter exercises HTTP and the signed database function on a disposable
PostgreSQL clone, including duplicate retries, the trial, same-day real
one-shekel donations and earlier transactions.
