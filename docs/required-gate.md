# Required gate check

Problem: required checks with trigger-level path filters never report on
PRs that don't touch their paths (e.g. PR #52, workflow-only Dependabot),
so the ruleset blocks merging forever.

Solution: one always-triggering `Required gate` workflow.

- Triggers on every PR (no path filters).
- `changes` job diffs base...head and detects areas:
  mobile (`apps/mobile/`, `Makefile`), design (`design/`),
  handbook (`docs/`, web icons), db (`supabase/`).
  Changes to the gate/area workflow files themselves run that area.
- Relevant areas run via reusable workflows (`workflow_call`);
  irrelevant areas are skipped, so no unnecessary Actions minutes.
- Final `required-gate` job fails if any relevant area failed/cancelled,
  passes otherwise. This is the single check to require in the ruleset.
- CodeQL `Analyze (*)` checks stay required separately: default setup
  cannot be invoked as a reusable workflow.

## Landing steps (workflow files need web UI)

The Muse GitHub App lacks the `workflows` permission, so workflow files
must be created/edited in the GitHub web UI on this PR's branch:

1. Create `.github/workflows/required-gate.yml` with the content supplied
   alongside this PR.
2. In `mobile.yml`, `design.yml`, `deploy-docs.yml`, `partner-sync-ci.yml`:
   add `workflow_call:` under `on:` and remove the `pull_request:` trigger
   (the gate now invokes them on PRs; keeping both would double-run).
   Keep `push:` triggers as-is.
3. Merge after `required-gate` is green on this PR.
4. Update the main ruleset: required checks = `required-gate` +
   CodeQL `Analyze (actions/javascript-typescript/python)` only.
   Remove `check`, `verify`, `build`, `Feed SQL fixture`,
   `Wallet and Feed on local Supabase` from required (they run inside
   the gate when relevant; note feed/supabase checks from PR #50 should
   be added as a `db` area job in the gate when that PR lands).
5. Re-run / update PR #52: gate should report and pass with areas skipped
   except any workflow-file-triggered area.

Antigravity/IntelliJ MCP unavailable to Muse; noted per AGENTS.md.

## Diagram

```mermaid
flowchart TD
  PR[Pull request] --> Gate[Required gate workflow<br/>always triggers]
  Gate --> Detect[Detect changed areas]
  Detect -->|apps/mobile| Mobile[Mobile workflow]
  Detect -->|design| Design[Design workflow]
  Detect -->|docs| Docs[Documentation workflow]
  Detect -->|supabase| DB[Partner sync / DB workflow]
  Detect -->|none| Skip[Skip irrelevant areas]
  Mobile --> Final[Required gate job]
  Design --> Final
  Docs --> Final
  DB --> Final
  Skip --> Final
  Final -->|pass| Merge[Merge allowed<br/>+ CodeQL required]
  Final -->|fail| Block[Merge blocked]
```
