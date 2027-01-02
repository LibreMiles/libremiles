#!/usr/bin/env bash
# Disposable membership-link checks. Never run against a developer database.
set -euo pipefail
project="${DB_TEST_PROJECT:?Use supabase/tests/with-local-stack.sh}"
[[ "$project" =~ ^libremiles_ci_[a-z0-9]{8}$ ]] || {
  echo 'Refusing a non-disposable database project.' >&2
  exit 2
}
db_container="supabase_db_${project}"
docker exec -i "$db_container" psql -U postgres -d postgres -v ON_ERROR_STOP=1 \
  < "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/wallet-membership-link.sql"
bash "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/wallet-membership-link-concurrent.sh" "$db_container"
