# Grow account event for the fundraising page

Preferred source: **update after transaction**, the account subscription.
Exact destination: https://www.kfarhirur.com/api/grow/after-transaction

The receiver ships disabled. It does not change Grow settings, initiate charges,
call ApproveTransaction, use the thank-you page or read a previous capture.
The URL contains no credential. No transaction or page number belongs in it.

## Conditions for enabling this event

Confirm all of the following in the merchant account before activation.

1. Grow supports a fresh, confidential, independently generated random
   webhookKey dedicated to this subscription, and sends it in the JSON body.
   Require at least 128 bits from a cryptographic random source. Prefer 32
   random bytes in hex. Accepted text forms are 32 or 64 hex characters, or
   43 unpadded base64url characters encoding 32 bytes. Format checks alone
   cannot establish entropy. A short code, an ID, a public field or the key
   from the earlier logging test fails this prerequisite. Never paste a key,
   hash or payload into chat, a URL, source control, a shell argument or logs.
   No application logs, tracing of request data or raw capture are needed.
2. The subscription using that key emits approved, final, regular ILS charges
   only, or conclusively marks all other events differently. Confirm the
   original payment date, stable case-sensitive transactionCode across retries,
   and that failed charges, test events, reversals and positive refund
   notifications cannot have the same shape. If the subscription cannot
   distinguish them, keep it disabled. paymentType alone is not payment status.
3. The exact paymentDesc גיוס המונים is merchant-controlled, unique to the
   campaign and inaccessible to payers. Keep the name reserved. The exact
   source is Payment Links and paymentType is רגיל. identifyParam must be
   present as a scalar or null and is discarded. Confirm it is not needed
   to distinguish another operation. Never use it to authenticate an event.
4. Confirm a flat JSON POST with the eight fields above including paymentSum
   (decimal string, up to two fractional digits) and paymentDate (DD/MM/YY).
   Compare field names only against server/grow/afterTransaction.js. Duplicate
   keys and unrecognized fields fail closed. Confirm Grow accepts empty HTTP
   200 responses and its retry policy for 503. If extra fields occur, review
   their semantics before updating the allowlist. Never enable raw logging.
5. Choose the first eligible day in Asia/Jerusalem strictly after the last
   trial day. All earlier payment days are excluded even when delivered late.
   This skips real payments on excluded days too. It does not ban future
   one-shekel contributions. Use original payment dates, not receipt times.

The [Grow examples](https://developers.grow.business/docs/webhooks) do not
establish these guarantees. [transactionType](https://developers.grow.business/docs/webhook-field-mapping)
identifies the payment method. The shared secret authenticates a bearer over
HTTPS. It is not a provider signature over the message. If disclosed, disable
the subscription and receiver and rotate the credential before resuming.

## Setup after verification

- In a trusted private provisioning flow hash the exact UTF-8 webhookKey
  bytes with SHA-256 (no trailing newline). Transfer only its lower-case hex
  digest directly to sensitive production variable GROW_HOOK_KEY_SHA256.
  The application never needs the raw credential at rest. Do not reuse
  GROW_MATCH_KEY or GROW_WRITER_KEY. Rotation does not change ledger identity.
- GROW_HOOK_START_DAY is the chosen YYYY-MM-DD. GROW_AFTER_TRANSACTION must
  be approved-ils-v1 only after the preceding evidence checks. This is an
  operator attestation, not a value to read from a request. Production only.
  Keep GROW_PENDING_INGEST, GROW_DIAGNOSTIC_WINDOW, GROW_REPORT_PUBLIC_KEY
  and GROW_VERIFIED_SCOPE unset. The existing internal writer and Supabase
  environment variables remain unchanged.
- In a privileged private SQL session run scripts/grow-hook-scope.sql once
  with the first day and the exact approved checkout from
  src/data/fundraising/checkout.js as bound parameters. Require one inserted
  configuration row. No secrets are returned. The internal labels
  grow-account-hook and joz-crowdfunding-YYYY-MM-DD bind the approved URL
  and cutoff to one immutable ledger. They are not Grow page IDs. Never
  rebind an existing ledger. Keep both previous database inputs disabled.
- Deploy the production settings. Enable only campaign.enabled in
  kh_grow_private.campaign, initially with published false. Configure the
  verified account subscription at the exact URL. Check the first legitimate
  settlement privately against the campaign before setting published true.
  Do not create a payment for verification. No setup step runs on deployment.
- A new transaction stores its keyed identifier, original day and net agorot.
  Replays and conflicting amounts never increase an existing transaction.
  Unknown and unrelated deliveries, refunds and cancellations are dropped.
  This hook cannot automatically subtract refunds without verified original
  IDs and final net balances. Pause publication until discrepancies are
  resolved. No donor count is derived from transactions.
- To stop, set published and enabled false in the database, disable the
  subscription, then remove the activation setting and redeploy. Verify
  404 on the receiver and a hidden counter. Preserve the scope on rotation.

## Local verification

Run node --test tests/grow-after-transaction.test.mjs and
bash tests/integration/grow-postgres.sh. The second test uses a separate
disposable local PostgreSQL clone and synthetic credentials. It exercises
the actual HTTP handler and signed database function with concurrent retries.
