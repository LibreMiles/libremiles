#!/usr/bin/env bash
# Put each attempt's failure classification and JUnit failure line in the
# Actions step summary, so a red job names its cause without an artifact
# download.
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_TEMP:-}" == /* && -d "$RUNNER_TEMP" ]] || {
  echo 'Android smoke summaries require an ephemeral GitHub Actions runner.' >&2; exit 2;
}
summary="${GITHUB_STEP_SUMMARY:?Missing Actions step summary}"
evidence="$RUNNER_TEMP/libremiles-native-smoke"
shopt -s nullglob
attempts=("$evidence"/*/attempt-*)
if (( ${#attempts[@]} == 0 )); then
  echo 'No Android smoke attempt recorded evidence.' >> "$summary"
  exit 0
fi
{
  printf '## Android smoke attempts\n\n'
  for dir in "${attempts[@]}"; do
    label="${dir#"$evidence"/}"
    printf '### %s\n\n' "$label"
    if [[ -f "$dir/failure-classification.txt" ]]; then
      printf '**Classification:** '
      tr -d '\000-\010\013-\037\177' < "$dir/failure-classification.txt"
      printf '\n\n'
    else
      printf '**Classification:** no failure recorded.\n\n'
    fi
    while IFS= read -r line; do
      printf '```\n%s\n```\n\n' "$line"
    done < <(find "$dir" -type f -name junit-failure.txt -print0 | sort -z | xargs -0 -r cat)
  done
} >> "$summary"
