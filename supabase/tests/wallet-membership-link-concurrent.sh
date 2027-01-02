#!/usr/bin/env bash
# Concurrent enroll checks against a disposable migrated database only.
set -euo pipefail
db_container="${1:?database container is required}"
owner='84500000-0000-4000-8000-000000000021'
account='84500000-0000-4000-8000-000000000031'
hash_a="$(printf 'a%.0s' {1..64})"
hash_b="$(printf 'b%.0s' {1..64})"

psql() {
  docker exec -i "$db_container" psql -U postgres -d postgres -v ON_ERROR_STOP=1 "$@"
}

psql <<SQL
insert into auth.users (id) values ('${owner}')
on conflict (id) do nothing;
select pg_catalog.set_config('request.jwt.claims', '{"sub":"${owner}","role":"authenticated"}', false);
select pg_catalog.set_config('request.jwt.claim.sub', '${owner}', false);
select public.wallet_write_account(
  '${owner}',
  0,
  jsonb_build_object(
    'id', '${account}',
    'account_name', 'British Airways Club',
    'provider', 'british-airways',
    'category', 'airline',
    'unit', 'Avios',
    'balance', 12345,
    'source', 'synced',
    'last_partner_sync_at', '2026-12-25T08:00:00.000Z'
  ),
  '[]'::jsonb,
  '[]'::jsonb
);
SQL

enroll() {
  local hash="$1"
  docker exec -i "$db_container" psql -U postgres -d postgres -v ON_ERROR_STOP=1 <<SQL
select pg_catalog.set_config('request.jwt.claims', '{"sub":"${owner}","role":"authenticated"}', false);
select pg_catalog.set_config('request.jwt.claim.sub', '${owner}', false);
select public.wallet_enroll_membership('${owner}', '${account}', 'british-airways', '${hash}', '2026-12-25T08:00:00.000Z');
SQL
}

set +e
enroll "$hash_a" >/tmp/enroll-a.out 2>/tmp/enroll-a.err &
pid_a=$!
enroll "$hash_b" >/tmp/enroll-b.out 2>/tmp/enroll-b.err &
pid_b=$!
wait "$pid_a"
status_a=$?
wait "$pid_b"
status_b=$?
set -e

if [[ "$status_a" -eq 0 && "$status_b" -eq 0 ]]; then
  echo 'Concurrent enroll accepted two different membership hashes.' >&2
  exit 1
fi
if [[ "$status_a" -ne 0 && "$status_b" -ne 0 ]]; then
  echo 'Concurrent enroll rejected both membership hashes.' >&2
  exit 1
fi

stored="$(docker exec "$db_container" psql -U postgres -d postgres -Atc \
  "select identity_hash from libremiles_private.wallet_membership_identity where owner_id = '${owner}' and account_id = '${account}'")"
if [[ "$stored" == "$hash_a" || "$stored" == "$hash_b" || ! "$stored" =~ ^[a-f0-9]{64}$ ]]; then
  echo 'Concurrent enroll stored a client membership key or an invalid verifier.' >&2
  exit 1
fi

winner="$hash_a"
loser="$hash_b"
if docker exec -i "$db_container" psql -U postgres -d postgres -v ON_ERROR_STOP=1 <<SQL | grep -q '"matched": true'
select pg_catalog.set_config('request.jwt.claims', '{"sub":"${owner}","role":"authenticated"}', false);
select pg_catalog.set_config('request.jwt.claim.sub', '${owner}', false);
select public.wallet_match_membership('${owner}', '${account}', 'british-airways', '${hash_b}');
SQL
then
  winner="$hash_b"
  loser="$hash_a"
fi
if enroll "$loser" >/tmp/enroll-loser.out 2>/tmp/enroll-loser.err; then
  echo 'Retrying the losing membership hash was accepted.' >&2
  exit 1
fi

# Two concurrent enrolls of the winning hash must both succeed and keep that hash.
set +e
enroll "$winner" >/tmp/enroll-same-a.out 2>/tmp/enroll-same-a.err &
pid_same_a=$!
enroll "$winner" >/tmp/enroll-same-b.out 2>/tmp/enroll-same-b.err &
pid_same_b=$!
wait "$pid_same_a"
status_same_a=$?
wait "$pid_same_b"
status_same_b=$?
set -e
if [[ "$status_same_a" -ne 0 || "$status_same_b" -ne 0 ]]; then
  echo 'Concurrent enroll of the same membership hash was rejected.' >&2
  exit 1
fi
stored_again="$(docker exec "$db_container" psql -U postgres -d postgres -Atc \
  "select identity_hash from libremiles_private.wallet_membership_identity where owner_id = '${owner}' and account_id = '${account}'")"
if [[ "$stored_again" != "$stored" ]]; then
  echo 'Concurrent same-hash enroll changed the stored identity hash.' >&2
  exit 1
fi

echo 'concurrent membership enrollment kept one hash'
