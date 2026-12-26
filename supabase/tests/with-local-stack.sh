#!/usr/bin/env bash
# Start only a fresh, anonymous local CI fixture. Never link or reuse a developer's database.
set -euo pipefail
usage() { echo 'Usage: with-local-stack.sh [--ci-prepare|--ci-resume|--ci-resume-keep|--ci-cleanup] command [args...]' >&2; exit 2; }
phase=local
keep=false
case "${1:-}" in
  --ci-prepare|--ci-resume|--ci-cleanup) phase="${1#--ci-}"; shift ;;
  # Leave the stack running for a later step in the same job; --ci-cleanup stops it.
  --ci-resume-keep) phase=resume; keep=true; shift ;;
  --*) usage ;;
esac
if [[ "$phase" == cleanup ]]; then [[ $# == 0 ]] || usage; else [[ $# -gt 0 ]] || usage; fi
repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
umask 077
state=
scratch=
if [[ "$phase" != local ]]; then
  [[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_TEMP:-}" == /* && -d "$RUNNER_TEMP" ]] || {
    echo 'Split fixture phases require an ephemeral GitHub Actions runner.' >&2; exit 2;
  }
  runner_tmp="$(cd "$RUNNER_TEMP" && pwd -P)"
  state="$runner_tmp/libremiles-android-db.state"
  if [[ "$phase" != prepare ]]; then
    if [[ ! -e "$state" && ! -L "$state" && "$phase" == cleanup ]]; then exit 0; fi
    [[ -f "$state" && ! -L "$state" ]] || { echo 'No registered Android CI fixture.' >&2; exit 2; }
    fixture_dir="$(cat "$state")"
    [[ "$fixture_dir" =~ ^libremiles-db-ci\.[A-Za-z0-9]{8}$ ]] || {
      echo 'Refusing an invalid Android CI fixture directory.' >&2; exit 2;
    }
    scratch="$runner_tmp/$fixture_dir"
    [[ -d "$scratch" && ! -L "$scratch" && -f "$scratch/ci-commit" && ! -L "$scratch/ci-commit" ]] \
      && [[ "$(cat "$scratch/ci-commit")" == "$(git -C "$repo" rev-parse HEAD)" ]] || {
      echo 'Refusing an unknown Android CI fixture.' >&2; exit 2;
    }
  fi
fi
command -v docker >/dev/null || { echo 'Docker is required (put its CLI on PATH).' >&2; exit 2; }
docker info --format '{{.ServerVersion}}' >/dev/null
if [[ -z "$scratch" ]]; then
  if [[ "$phase" == prepare ]]; then
    scratch="$(mktemp -d "$runner_tmp/libremiles-db-ci.XXXXXXXX")"
    if ! (set -o noclobber; basename "$scratch" > "$state"); then
      rmdir "$scratch"
      echo 'Refusing to replace an existing Android CI fixture.' >&2; exit 2
    fi
    git -C "$repo" rev-parse HEAD > "$scratch/ci-commit"
  else
    scratch="$(mktemp -d "${TMPDIR:-/tmp}/libremiles-db-ci.XXXXXXXX")"
  fi
fi
fixture="libremiles_ci_$(basename "$scratch" | cut -d. -f2 | tr '[:upper:]' '[:lower:]')"
# Avoid inherited project selectors; only the absolute fixture workdir is passed to the CLI.
unset SUPABASE_STACK SUPABASE_ACCESS_TOKEN SUPABASE_DB_PASSWORD SUPABASE_PROJECT_ID
sb() { npx --yes supabase@3.8.0 --workdir "$scratch" "$@"; }
started=false
prepared=false
cleanup() {
  rc=$?
  if [[ "$phase" == prepare && "$prepared" == true && "$rc" == 0 ]]; then exit 0; fi
  if [[ "$keep" == true ]]; then exit "$rc"; fi
  if [[ "$started" == true ]] && ! sb stop --project-id "$fixture" --no-backup >/dev/null 2>&1; then
    echo "Could not stop disposable stack $fixture" >&2
    # Keep the CI state for the always-run cleanup step to try again.
    if [[ -n "$state" ]]; then exit 1; fi
    rc=1
  fi
  rm -rf -- "$scratch"
  if [[ -n "$state" ]]; then rm -f -- "$state"; fi
  exit "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
if [[ "$phase" == resume || "$phase" == cleanup ]]; then
  started=true
  if [[ "$phase" == cleanup ]]; then exit 0; fi
  [[ -f "$scratch/prepared" ]] || { echo 'Android CI fixture preparation did not finish.' >&2; exit 2; }
else
  mkdir "$scratch/supabase"
  cp -R "$repo/supabase/migrations" "$scratch/supabase/"
  excluded=realtime,storage-api,imgproxy,mailpit,postgres-meta,studio,logflare,vector,supavisor
  if [[ "${DB_TEST_INCLUDE_EDGE:-0}" == 1 && "$phase" == local ]]; then
    # Opt in only for a dedicated disposable Edge integration test; Android
    # and the ordinary database suite keep the existing lightweight fixture.
    cp -R "$repo/supabase/functions" "$scratch/supabase/"
  else
    excluded+=",edge-runtime"
  fi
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
  if ! sb start -x "$excluded" >"$scratch/start.log" 2>&1; then
    # CLI success output includes local keys. Only show migration and error diagnostics.
    grep -Ei 'error|failed|migration|unhealthy|address already in use' "$scratch/start.log" \
      | grep -Eiv 'key|token|password|postgres(ql)?://' | tail -30 >&2 || true
    exit 1
  fi
fi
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
if [[ "$phase" == prepare ]]; then
  : > "$scratch/prepared"
  prepared=true
fi
