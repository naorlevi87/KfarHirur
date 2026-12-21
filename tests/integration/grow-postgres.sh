#!/usr/bin/env bash
# Destructive tests restricted to a disposable local Postgres with no site data.
set -euo pipefail
cd "$(dirname "$0")/../.."
temp=$(mktemp -d)
name="kh-qa-$(openssl rand -hex 8)"
cleanup() {
  docker rm -f "$name" >/dev/null 2>&1 || true
  rm -rf "$temp"
}
trap cleanup EXIT
openssl req -x509 -nodes -newkey rsa:2048 -subj /CN=localhost -days 1 \
  -addext 'subjectAltName=DNS:localhost,IP:127.0.0.1' \
  -keyout "$temp/server.key" -out "$temp/server.crt" 2>/dev/null
export POSTGRES_PASSWORD="$(openssl rand -hex 32)"
docker run --rm -d --name "$name" --tmpfs /var/lib/postgresql/data \
  -p 127.0.0.1::5432 -e POSTGRES_PASSWORD postgres:17-alpine >/dev/null
for i in {1..40}; do
  if docker exec "$name" pg_isready -h 127.0.0.1 -U postgres >/dev/null; then break; fi
  sleep .5
done
docker cp "$temp/server.key" "$name:/tmp/server.key"
docker cp "$temp/server.crt" "$name:/tmp/server.crt"
docker exec "$name" chown postgres /tmp/server.key /tmp/server.crt
docker exec "$name" chmod 600 /tmp/server.key
function qa_database() { docker exec -i "$name" psql -v ON_ERROR_STOP=1 -U postgres -q; }
qa_database <<'SQL'
alter system set ssl_cert_file = '/tmp/server.crt';
alter system set ssl_key_file = '/tmp/server.key';
alter system set ssl = on;
select pg_reload_conf();
create role anon;
create role authenticated;
create role service_role;
create schema extensions;
create extension pgcrypto schema extensions;
-- Disposable stand-in for the Vault interface. Never deployed.
create schema vault;
create table vault.decrypted_secrets(decrypted_secret text, name text primary key);
create function vault.create_secret(text,text) returns void language sql as $$
  insert into vault.decrypted_secrets values ($1,$2)
$$;
SQL
qa_database < supabase/migrations/20261221135903_grow_pending.sql
qa_database < supabase/migrations/20261221142228_grow_writer.sql
qa_database < supabase/migrations/20261221151926_grow_unassigned.sql
qa_database < supabase/migrations/20261221153033_grow_page_review.sql
qa_database < supabase/migrations/20261221180444_grow_settled.sql
qa_database < supabase/migrations/20261221184427_grow_hook_check.sql
qa_database < supabase/migrations/20261221185117_grow_hook_profile.sql
qa_database < supabase/migrations/20261221191254_grow_account_inbox.sql
export QA_WRITER_PASSWORD="$(openssl rand -hex 32)"
echo "alter role anon login password '$QA_WRITER_PASSWORD';" | qa_database
export QA_PORT="$(docker port "$name" 5432/tcp | cut -d: -f2)"
export NODE_EXTRA_CA_CERTS="$temp/server.crt"
echo "create database kh_account_hook_test template postgres;" | qa_database
node tests/integration/afterTransaction.mjs
node tests/integration/grow-postgres.mjs
