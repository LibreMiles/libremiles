# Kanban sync

Board: https://github.com/orgs/LibreMiles/projects/1

```mermaid
flowchart TD
  Event[Issue / PR / review event] --> Sync[Kanban sync workflow]
  Daily[Daily reconciliation] --> Sync
  Sync --> Rules{Status rules}
  Rules -->|merged / closed issue| Done
  Rules -->|closed unmerged PR| Archive
  Rules -->|open ready PR + linked issue| InReview[In review]
  Rules -->|draft PR / assigned / changes requested| InProgress[In progress]
  Rules -->|status:ready / reopened| Ready
  Rules -->|other open issue| Backlog
```

## Setup (one-time, required)

`GITHUB_TOKEN` cannot access organization Projects. Create either:

1. Preferred: GitHub App installed on LibreMiles with organization
   **Projects: read and write**; mint its token in the workflow, or
2. Fine-grained PAT owned by LibreMiles with organization
   **Projects: read and write** and minimal repo read access.

Store it as repository secret **`PROJECT_TOKEN`**
(Settings → Secrets and variables → Actions). Never commit it.
Until the secret exists the workflow fails with a clear message;
run `DRY_RUN=1 node .github/scripts/project-sync.mjs` locally to preview.

## Conventions

- Feature PRs reference their issue: `Closes #N` / `Fixes #N`, or
  `Refs #N` when the PR should not close it. Linked issues follow the PR.
- Starting work: assign the issue or add `status:in-progress`.
- Specified/next issues: `status:ready`. Draft PR = in progress;
  ready-for-review PR = in review.
- Do not manually move cards to Done unless complete (auto-close is on).

## Board settings to enable manually

Code changes requested → In progress; Code review approved → In review;
Item reopened → Ready; Auto-archive Done after 2 weeks; remove Backlog
WIP limit. Current corrections: PR #50/#54 In review; #34/#39/#18 In progress.

## Auto-update PR branches

`.github/workflows/update-pr-branches.yml` ("PRs - auto-update branches
from main") runs on every push to `main` (i.e. after a PR merges) and
merges `main` into every open, non-draft PR branch from this repository
via the GitHub update-branch API, so PRs do not go stale against the
required-checks / up-to-date policy. Fork and draft PRs are skipped;
branches that conflict (or are already up to date) are skipped and
listed in the job summary for manual resolution.

It prefers the `PROJECT_TOKEN` secret when configured, because merges
made with the default `GITHUB_TOKEN` do not trigger `pull_request`
workflows, so required checks would not re-run on the updated branch.
