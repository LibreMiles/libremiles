# Auto-patch via PR

Workflow content ready at workspace/proactivity/libremiles-auto-patch-pr-workflow.yml — must be pasted into .github/workflows/auto-patch-release.yml via GitHub web UI on this branch (App lacks workflows permission, 403 verified).

Setup: secret RELEASE_BOT_TOKEN (contents+PR write, repo only; GITHUB_TOKEN PRs don't trigger checks), enable Allow auto-merge, restore ruleset Require PR + required checks.
