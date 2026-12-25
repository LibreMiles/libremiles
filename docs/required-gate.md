# Required gate check

Problem: required checks with trigger-level path filters never report on
PRs that don't touch their paths (e.g. PR #52, workflow-only Dependabot),
so the ruleset blocks merging forever.

Solution: one always-triggering `Required gate` workflow.

- Triggers on every PR and merge-queue revision (no workflow-level path filters).
- `changes` job diffs base...head and detects areas:
  mobile (`apps/mobile/`, `Makefile`), design (`design/`),
  handbook (`docs/`, web icons), db (`supabase/`, `Makefile`).
  Changes to the gate/area workflow files themselves run that area.
- Relevant areas run via reusable workflows (`workflow_call`);
  irrelevant areas are skipped, so no unnecessary Actions minutes.
- The db area runs both Partner sync contracts and Database CI (the embedded Feed SQL fixture and disposable Wallet/Feed Supabase contract and upgrade suite).
- Final `All required checks passed` job fails if any relevant area failed/cancelled,
  passes otherwise. This is the single check to require in the ruleset.
- CodeQL `Analyze (*)` checks stay required separately: default setup
  cannot be invoked as a reusable workflow.

## Required checks

The ruleset uses one aggregate check for the reusable jobs. Do not require the individual path-selected jobs unconditionally or an unrelated PR may wait for checks that did not run. CodeQL reports separately. Android smoke is not a pull-request or merge-queue check. It runs nightly, on demand, and separately on the exact merged release commit before the release workflow creates a tag or draft.

## Diagram

```mermaid
flowchart TD
  PR[Pull request or merge queue] --> Gate[Required gate workflow<br/>always triggers]
  Gate --> Detect[Detect changed areas]
  Detect -->|apps/mobile| Mobile[Mobile workflow]
  Detect -->|design| Design[Design workflow]
  Detect -->|docs| Docs[Documentation workflow]
  Detect -->|supabase| DB[Partner sync + Wallet/Feed DB workflows]
  Detect -->|none| Skip[Skip irrelevant areas]
  Mobile --> Final[Required gate job]
  Design --> Final
  Docs --> Final
  DB --> Final
  Skip --> Final
  Final -->|pass| Merge[Merge allowed<br/>+ CodeQL required]
  Final -->|fail| Block[Merge blocked]
```
