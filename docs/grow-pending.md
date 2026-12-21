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
