#!/bin/sh
# Isolated Supabase CLI bootstrap for partner sync-status checks.
# Allocates its own workdir and a unique project ID. Does not touch milesapp.
set -eu

root=$(CDPATH= cd -- "$(dirname "$0")/../.." && pwd)

if [ -n "${PARTNER_SYNC_ISO_DIR:-}" ]; then
  echo "Refusing caller-supplied PARTNER_SYNC_ISO_DIR; the script allocates its own workdir." >&2
  exit 1
fi

suffix=$(python3 -c 'import secrets; print(secrets.token_hex(4))')
project_id="libremiles-sync-iso-${suffix}"
api_port=${PARTNER_SYNC_API_PORT:-56321}
db_port=${PARTNER_SYNC_DB_PORT:-56322}
shadow_port=${PARTNER_SYNC_SHADOW_PORT:-56320}
studio_port=${PARTNER_SYNC_STUDIO_PORT:-56323}
smtp_port=${PARTNER_SYNC_SMTP_PORT:-56324}
analytics_port=${PARTNER_SYNC_ANALYTICS_PORT:-56327}
pooler_port=${PARTNER_SYNC_POOLER_PORT:-56329}
inspector_port=${PARTNER_SYNC_INSPECTOR_PORT:-18083}

if [ "$api_port" = "54321" ] || [ "$db_port" = "54322" ] || [ "$project_id" = "milesapp" ]; then
  echo "Refusing to reuse the existing milesapp project ID or ports." >&2
  exit 1
fi

if docker ps -a --format '{{.Names}}' | grep -qx "supabase_db_${project_id}"; then
  echo "Refusing to reuse an existing isolated project ID ${project_id}." >&2
  exit 1
fi

# Keep the isolated workdir off /tmp. On macOS, /tmp is a symlink to
# /private/tmp, and the Edge Runtime can fail to resolve the function entrypoint.
iso_root=${PARTNER_SYNC_ISO_ROOT:-"$HOME/.cache/libremiles-sync-iso"}
mkdir -p "$iso_root"
workdir=$(mktemp -d "$iso_root/project.XXXXXX")
allocated_workdir=$workdir

cleanup() {
  if [ -n "${allocated_workdir:-}" ] && [ "$workdir" = "$allocated_workdir" ]; then
    if [ -f "$workdir/supabase/config.jsonc" ] || [ -f "$workdir/supabase/config.toml" ]; then
      npx --yes supabase@3.8.0 --workdir "$workdir" stop --project-id "$project_id" --no-backup >/dev/null 2>&1 || true
    fi
    if [ "${PARTNER_SYNC_KEEP_ISO:-}" != "1" ]; then
      rm -rf "$allocated_workdir"
    fi
  fi
}
trap cleanup EXIT

# Copy only the Supabase project files needed for a fresh CLI start.
tar -C "$root" -cf - supabase/config.jsonc supabase/migrations supabase/functions \
  | tar -C "$workdir" -xf -

python3 - "$workdir/supabase/config.jsonc" "$project_id" "$api_port" "$db_port" \
  "$shadow_port" "$studio_port" "$smtp_port" "$analytics_port" "$pooler_port" "$inspector_port" <<'PY'
import pathlib, sys
path = pathlib.Path(sys.argv[1])
text = path.read_text()
replacements = {
    '"project_id": "milesapp"': f'"project_id": "{sys.argv[2]}"',
    '"port": 54321': f'"port": {sys.argv[3]}',
    '"port": 54322': f'"port": {sys.argv[4]}',
    '"shadow_port": 54320': f'"shadow_port": {sys.argv[5]}',
    '"port": 54323': f'"port": {sys.argv[6]}',
    '"port": 54324': f'"port": {sys.argv[7]}',
    '"port": 54327': f'"port": {sys.argv[8]}',
    '"port": 54329': f'"port": {sys.argv[9]}',
    '"inspector_port": 8083': f'"inspector_port": {sys.argv[10]}',
}
for old, new in replacements.items():
    if old not in text:
        raise SystemExit(f'missing config token: {old}')
    text = text.replace(old, new, 1)
path.write_text(text)
PY

# Confirm the existing stack is still the original project before starting.
if docker ps --format '{{.Names}}' | grep -qx 'supabase_db_milesapp'; then
  echo "Existing milesapp database container is present and will not be modified."
fi

npx --yes supabase@3.8.0 --workdir "$workdir" start --exclude studio,imgproxy,logflare,vector

db_container="supabase_db_${project_id}"
docker exec "$db_container" psql -U postgres -d postgres -v ON_ERROR_STOP=1 -c \
  "select current_user, current_setting('is_superuser') as is_superuser;"
docker exec "$db_container" psql -U postgres -d postgres -v ON_ERROR_STOP=1 -c \
  "select extname from pg_extension where extname = 'pg_cron';"
docker exec -i "$db_container" psql -U postgres -d postgres -v ON_ERROR_STOP=1 \
  < "$root/supabase/tests/partner-sync-status.sql"
docker exec -i "$db_container" psql -U postgres -d postgres -v ON_ERROR_STOP=1 \
  < "$root/supabase/tests/partner-monitor-evidence.sql"

# Concurrent reporters must not push the shared 600/min cap over the limit.
docker exec -i "$db_container" psql -U postgres -d postgres -v ON_ERROR_STOP=1 <<'SQL'
insert into auth.users (id)
select ('83500000-0000-4000-8000-00000000000' || n)::uuid
from pg_catalog.generate_series(1, 8) n;
insert into libremiles_private.sync_events (partner, outcome, app_version, created_at)
select 'virgin-atlantic', 'success', '0.1.3', pg_catalog.clock_timestamp()
from pg_catalog.generate_series(1, 599);
SQL

quota_pids=""
n=1
while [ "$n" -le 8 ]; do
  docker exec -i "$db_container" psql -U postgres -d postgres -v ON_ERROR_STOP=1 <<SQL >/dev/null 2>&1 &
set role authenticated;
select pg_catalog.set_config(
  'request.jwt.claims',
  '{"sub":"83500000-0000-4000-8000-00000000000${n}","is_anonymous":false}',
  false
);
select public.sync_event_ingest_v1('marriott', 'success', null, 'save', '0.1.3');
SQL
  quota_pids="$quota_pids $!"
  n=$((n + 1))
done
for pid in $quota_pids; do
  wait "$pid" || true
done

recent_events=$(docker exec "$db_container" psql -U postgres -d postgres -Atc \
  "select count(*) from libremiles_private.sync_events where created_at > pg_catalog.now() - interval '1 minute';")
if [ "$recent_events" -gt 600 ]; then
  echo "Concurrent ingest exceeded the shared 600/min cap: ${recent_events} events." >&2
  exit 1
fi
if [ "$recent_events" -lt 600 ]; then
  echo "Shared 600/min cap regression did not fill the remaining slot: ${recent_events} events." >&2
  exit 1
fi

docker exec -i "$db_container" psql -U postgres -d postgres -v ON_ERROR_STOP=1 <<'SQL'
delete from libremiles_private.sync_account_votes
where partner in ('marriott', 'virgin-atlantic');
delete from libremiles_private.sync_events
where partner in ('marriott', 'virgin-atlantic');
delete from auth.users
where id::text like '83500000-0000-4000-8000-00000000000%';
SQL


jobs=$(docker exec "$db_container" psql -U postgres -d postgres -Atc \
  "select count(*) from cron.job where jobname in ('libremiles-sync-events-prune','libremiles-partner-sync-monitor') and active;")
if [ "$jobs" != "2" ]; then
  echo "Expected both partner sync Cron jobs after isolated CLI startup, found ${jobs}." >&2
  exit 1
fi

# Existing stack must still be the original project.
if docker ps --format '{{.Names}}' | grep -qx 'supabase_db_milesapp'; then
  echo "Existing milesapp database container is still running."
fi

index=$(curl -sS "http://127.0.0.1:${api_port}/functions/v1/partner-sync-monitor?view=html")
html=$(curl -sS "http://127.0.0.1:${api_port}/functions/v1/partner-sync-monitor?partner=air-india&view=html")
json=$(curl -sS "http://127.0.0.1:${api_port}/functions/v1/partner-sync-monitor?partner=air-india")
infra=$(curl -sS "http://127.0.0.1:${api_port}/functions/v1/partner-sync-monitor?scope=infrastructure")
printf '%s' "$index" | grep -q 'href="?partner=air-india&view=html"'
printf '%s' "$html" | grep -q '24-hour success rate:'
printf '%s' "$html" | grep -q 'Last successful sync:'
printf '%s' "$json" | grep -q '"partner_ok":null'
printf '%s' "$json" | grep -q '"alert_ready":false'
printf '%s' "$infra" | grep -q '"infrastructure":"ok"'

# Real Edge/REST check: a single unrelated stale snapshot is infrastructure
# loss, not a success/failure verdict for that partner or a healthy pipeline.
docker exec "$db_container" psql -Xq -U postgres -d postgres -v ON_ERROR_STOP=1 -c \
  "select cron.alter_job(jobid, active := false) from cron.job where jobname = 'libremiles-partner-sync-monitor';
   update libremiles_private.partner_sync_monitor set checked_at = now() - interval '16 minutes' where partner = 'marriott';"
infra_status=$(curl -sS -o "$workdir/infra-response.json" -w '%{http_code}' \
  "http://127.0.0.1:${api_port}/functions/v1/partner-sync-monitor?scope=infrastructure")
partner_status=$(curl -sS -o "$workdir/partner-response.json" -w '%{http_code}' \
  "http://127.0.0.1:${api_port}/functions/v1/partner-sync-monitor?partner=marriott")
test "$infra_status" = "503"
test "$partner_status" = "503"
grep -q '"infrastructure":"unavailable"' "$workdir/infra-response.json"
grep -q '"partner_ok":null' "$workdir/partner-response.json"
grep -q '"alert_ready":false' "$workdir/partner-response.json"
echo "Public edge support: sparse data is Unknown; a stale snapshot returns HTTP 503 without a partner verdict."

# Verify the production preflight against the disposable local stack.
npx --yes supabase@3.8.0 --workdir "$workdir" db query --agent=no --read-only --output-format json \
  --file "$root/supabase/scripts/check-partner-sync-upgrade.sql" \
  | node "$root/supabase/scripts/assert-partner-sync-preflight.mjs"

# Simulate only the old column signature and roll the fixture back.
legacy_result=$({
  printf '%s\n' 'begin;' 'alter table libremiles_private.sync_events add column reporter_id uuid;'
  cat "$root/supabase/scripts/check-partner-sync-upgrade.sql"
  printf '%s\n' 'rollback;'
} | docker exec -i "$db_container" psql -XqAt -U postgres -d postgres -v ON_ERROR_STOP=1)
test "$legacy_result" = "legacy_preview"

echo "Isolated Supabase CLI bootstrap scheduled both partner sync Cron jobs."
