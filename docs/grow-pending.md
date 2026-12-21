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

The migration creates a private schema with RLS and an initially NOLOGIN role.
The role can execute enqueue only in that schema. No client table grants.
Keep the writer separate from service_role and the database owner.

Before live activation, check the actual page's schema, event identifiers,
success response and retry semantics. Establish a trusted independent source
for missed deliveries and refunds. Arrange capacity monitoring, retention and
manual reconciliation. For a known transaction from that source, derive the
transaction tag in a trusted server process with transactionTag and the same
private key, then compare candidates privately. Never use customer data in CLI
arguments or publish the key. Guard the key across deployments and retention.

Server-only configuration is GROW_INBOX_DATABASE_URL (dedicated kh_grow_ingest
Postgres login with certificate verification, no query options) and
GROW_MATCH_KEY (32 random bytes encoded as lowercase hex). Use a secret manager.
No VITE_ variables. Before enabling, verify TLS, the restricted role and a
synthetic commit/retry in the intended environment. The production switch is
GROW_PENDING_INGEST=pending-v1. Never combine with GROW_DIAGNOSTIC_WINDOW.

To disable, remove the switch and redeploy. Verify disabled GET, rejected
POST and no new rows. Disable writer login and close its sessions if required.
Keep pending records intact for review. Do not leave a live provider pointing
at a disabled receiver without an independent recovery path.
