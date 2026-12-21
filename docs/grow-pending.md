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

The two migrations keep the writer role NOLOGIN and use a dedicated signed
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

## Separate unassigned queue for the PaymentLinks dashboard format

The page-bound flow above remains strict. The alternative unassigned flow has
its own mutually exclusive database switch, signed RPC audience, table, tag
domain and operator query. Both switches default to off. The unassigned
parser accepts the documented nested PaymentLinks JSON with a transaction
number, a process number, payment day and decimal sum. A conflicting explicit
page is rejected. Missing page information is never inferred, even if the
process ID happens to equal the target page. No queue row has a page column.

Only HMAC tags for transaction plus day and sum, optional authorization
reference plus day and sum, and event version are retained with receipt time.
The bounded queue holds at most 500 unreviewed rows. A committed equivalent
retry is acknowledged even at capacity. No automatic deletion or promotion
occurs. Review capacity and retention before use. The signed request is from
our application to storage. It does not prove who sent the original JSON.

For the one-shekel case independently filter the Grow report by the verified
fixed page, ILS amount, payment date, and final non-reversed payment status.
Check the time and insist on one unique ledger record. The [field guide](https://developers.grow.business/reference/server-response-1)
defines asmachta as the card company approval reference. Confirm the ledger
field refers to the same code before comparing, preserving any leading zeros.
Use scripts/grow-unassigned-review.sql privately with bound parameters.
A reference-only candidate requires manual review. A conflict, missing row,
repeated reference or multiple versions must never be treated as a match.
An authorization reference is not a transaction ID. Even a unique match does
not authenticate a callback. The query never modifies data or the counter.
