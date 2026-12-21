# Pending Grow deliveries

This is an unverified inbox for page 3228720. Nothing here changes the counter,
publishes support, approves a transaction with Grow, or provides a public read API.
Leave ingestion disabled until delivery and reconciliation have been verified.

## Boundaries

- Only POST on the exact www fundraising route can enter the pending writer.
  Require a single explicit paymentLinkId and a positive decimal transactionId.
  No fallback to a process ID. Neither the page number nor signature labels
  authenticate the sender.
- The 16 KiB parser accepts JSON, URL-encoded forms and text multipart. It
  rejects ambiguous IDs. Never log payloads, connection strings or exceptions.
- One private row holds the page, server timestamp, two keyed tags, known field
  names and a signature-header presence bit. No raw transaction number, amount,
  token, payer or card information is persisted. Tags are pseudonymous.
- The transaction tag groups candidates for a known transaction. The event tag
  also covers selected transaction facts (see identityFields in schema.js).
  Replays of equivalent facts collapse. Different statuses or amounts remain
  separate candidates. Identical partial refunds cannot be distinguished
  without a stable provider event identifier. Never count rows as payments.
- HTTP 200 means a candidate or its equivalent committed locally. It is not
  evidence of payment or a provider-specific acknowledgement. At capacity
  (5,000 rows), or on write failure, new deliveries get 503. Up to 60 requests
  per minute per instance. These limits do not guarantee provider retries.

## Verification

Run `node --test tests/*.test.mjs` and `bash tests/integration/grow-postgres.sh`.
The latter requires Docker, OpenSSL and Node. It starts disposable PostgreSQL 17
with TLS on loopback, applies the migration and invokes the actual HTTP handler.
It never uses the website database or Grow account.

## Deployment gates

The migrations keep the writer role NOLOGIN and use a dedicated signed
capability for the deployment. The public RPC is security invoker. Its private
gateway verifies the HMAC, audience, time (60 seconds), operation and page
before allowing a write. The browser key alone cannot authorize ingestion.
These signatures authenticate Vercel to the inbox only. They do not identify
Grow or verify any payment. The inbox can never read customer records.

Supabase Vault holds kh_grow_writer_v1 and kh_grow_match_v1. Their counterparts
are GROW_WRITER_KEY and GROW_MATCH_KEY (Vercel sensitive, production only).
Never put these keys in the browser, log them, or use a service role key.
Rotate the writer key in both locations together. Retain the matching key
across deployments and for the life of the pending records. Operators can
match a known transaction in a trusted server process using transactionTag.

The readiness check creates its own fixed-schema example on the server,
signs it and exercises insertion and duplicate detection within a subtransaction.
Both are rolled back before updating the separate last_synthetic_check timestamp
in kh_grow_private.writer_control. No real payment or HTTP request body is used.
The integration test uses disposable local stand-ins for Vault and PostgREST.

Before enabling, verify the actual callback fields, retry contract, stable
event IDs, reconciliation, retention and capacity monitoring. No counting.
Both the private allow_pending flag and production GROW_PENDING_INGEST=pending-v1
must be explicitly enabled. Keep GROW_DIAGNOSTIC_WINDOW unset. No privileged
DB login or connection string is needed.

To disable, set allow_pending to false first, remove the deployment switch and
redeploy. Verify disabled GET, rejected POST and no new rows. Retain pending
records for review. Coordinate any disconnection with the sender to avoid
missing notifications.

## Checking one ILS 1 trial against independent evidence

The [new-system PaymentLinks example](https://developers.grow.business/docs/webhooks)
has an outer status and data.status, plus data.transactionId and
data.paymentLinkProcessId. It contains no explicit paymentLinkId. The process
ID alone cannot establish the origin page. The example therefore fails closed
(422) even if its process ID happens to equal 3228720. An explicit page binding
or confirmed equivalent is needed before enabling this receiver.

[Firewall addresses](https://developers.grow.business/reference/ip-address)
are not a signed payload. [ApproveTransaction](https://developers.grow.business/reference/payment-request-callback)
is documented for CreatePaymentLink. Do not infer an acknowledgement contract
for a manually configured page or send that call on this basis.

An operator must first independently open the [Grow transactions ledger](https://grow.business/transaction-refund/)
and confirm the actual page, transaction ID, one shekel in ILS, payment time,
final paid state and absence of reversal. Do not infer these from a callback,
a redirect, an authorization number, or a transaction total alone. If the
page or matching ID cannot be established, leave the item unresolved.

For that single trial, scripts/grow-review.sql is a read-only operator query.
Run it in a trusted parameterized session with bind-value logging disabled.
Do not put real identifiers in shell history, chat, query text or logs.
It uses Vault in the database and returns only a match category and delivery
times. Compare times against the trial and inspect any ambiguity manually.
Even a single candidate only links a ledger ID to a received report. It
does not verify the callback's contents, status or sender. No public lookup,
automatic verification, approval or counting is performed.

## Hash-only review for the fixed page

The review flow and legacy pending flow are mutually exclusive and disabled.
The review flow requires exactly one explicit paymentLinkId of 3228720. The
documented page-less PaymentLinks sample is rejected, even if the process
number happens to equal the page number. The old unassigned-v1 setting is
disabled. The internal table name unassigned reflects that unverified claims
are never assigned to a campaign or counted. Only keyed tags for transaction,
card approval (if present) and event version plus a receipt time are retained.
The day and amount are inputs to the tags. No plaintext payment details persist.
At capacity (500 rows), only already committed duplicate deliveries succeed.

The deployment check runs scripts/grow-check-page-review.mjs in the production
build, with both writers disabled. Its only input is synthetic. The gateway
checks the signed page, recomputes the example approval tag with Vault, inserts,
checks, and rolls back the row before updating last_page_review_check. No HTTP
diagnostic endpoint or provider account is involved.

For the ILS 1 trial, independently filter the Grow report by the confirmed
fixed page, amount, currency, payment day and final non-reversed paid status.
Check the time and require one unique ledger row. The [field guide](https://developers.grow.business/reference/server-response-1)
defines asmachta as the card issuer approval. Use the **מספר אישור אשראי**
field. The separate **מספר אסמכתא** field is a different value.
Run scripts/grow-unassigned-review.sql in a private parameterized session.
Bind the second argument as JSON text with only the exact card approval key
and its original string value, including any leading zeroes. Never copy the
entire ledger row. A missing code, contradictory identifiers, ambiguity or
missing delivery leaves the case unresolved. Even a unique approval candidate
requires manual review and does not establish sender identity.

Do not activate page-review-v2 or its database gate allow_unassigned without
evidence that Grow supplies a fixed page identifier for this callback.
