#!/usr/bin/env bash
# Start only a fresh, anonymous local CI fixture. Never link or reuse a developer's database.
set -euo pipefail
[[ $# -gt 0 ]] || { echo 'Usage: with-local-stack.sh command [args...]' >&2; exit 2; }
repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
command -v docker >/dev/null || { echo 'Docker is required (put its CLI on PATH).' >&2; exit 2; }
docker info --format '{{.ServerVersion}}' >/dev/null
scratch="$(mktemp -d "${TMPDIR:-/tmp}/libremiles-db-ci.XXXXXXXX")"
fixture="libremiles_ci_$(basename "$scratch" | cut -d. -f2 | tr '[:upper:]' '[:lower:]')"
# Avoid inherited project selectors; only the absolute fixture workdir is passed to the CLI.
unset SUPABASE_STACK SUPABASE_ACCESS_TOKEN SUPABASE_DB_PASSWORD SUPABASE_PROJECT_ID
sb() { npx --yes supabase@3.8.0 --workdir "$scratch" "$@"; }
started=false
cleanup() {
  rc=$?
  if [[ "$started" = true ]] && ! sb stop --project-id "$fixture" --no-backup >/dev/null 2>&1; then
    echo "Could not stop disposable stack $fixture" >&2
    rc=1
  fi
  rm -rf -- "$scratch"
  exit "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
mkdir "$scratch/supabase"
cp -R "$repo/supabase/migrations" "$scratch/supabase/"
node --input-type=module - "$repo" "$scratch" "$fixture" <<'JS'
import { readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { once } from 'node:events';
const [repo, scratch, fixture] = process.argv.slice(2);
const tracked = await readFile(repo + '/supabase/config.jsonc', 'utf8');
let config = tracked.replace(/("project_id"\s*:\s*)"[^"]+"/, '$1"' + fixture + '"');
if (config === tracked) throw new Error('Cannot isolate Supabase project_id');
const servers = [];
try {
  const ports = new Map();
  for (const port of new Set([...config.matchAll(/\b(?:543\d\d|8083)\b/g)].map(match => match[0]))) {
    const server = createServer().listen(0, '127.0.0.1');
    servers.push(server);
    await once(server, 'listening');
    ports.set(port, server.address().port);
  }
  config = config.replace(/\b(?:543\d\d|8083)\b/g, port => String(ports.get(port)));
  await writeFile(scratch + '/supabase/config.jsonc', config);
  await writeFile(scratch + '/api-port', String(ports.get('54321')));
} finally {
  for (const server of servers) server.close();
}
JS
started=true
if ! sb start -x realtime,storage-api,imgproxy,mailpit,postgres-meta,studio,edge-runtime,logflare,vector,supavisor >"$scratch/start.log" 2>&1; then
  # CLI success output includes local keys. Only show migration and error diagnostics.
  grep -Ei 'error|failed|migration|unhealthy|address already in use' "$scratch/start.log" \
    | grep -Eiv 'key|token|password|postgres(ql)?://' | tail -30 >&2 || true
  exit 1
fi
umask 077
export DB_TEST_PROJECT="$fixture" DB_TEST_WORKDIR="$scratch" DB_TEST_STATUS="$scratch/status.json"
sb status --output-format json > "$DB_TEST_STATUS"
export DISPOSABLE_SUPABASE_URL="http://127.0.0.1:$(cat "$scratch/api-port")"
DISPOSABLE_SUPABASE_PUBLISHABLE_KEY="$(node --input-type=module -e '
  import {readFileSync} from "node:fs";
  const s=JSON.parse(readFileSync(process.env.DB_TEST_STATUS));
  if (s.API_URL !== process.env.DISPOSABLE_SUPABASE_URL) throw new Error("Local API did not match the disposable loopback endpoint");
  const key=s.PUBLISHABLE_KEY ?? s.ANON_KEY;
  if (!key) throw new Error("No local public API key in Supabase status");
  process.stdout.write(key);
')"
export DISPOSABLE_SUPABASE_PUBLISHABLE_KEY
"$@"
