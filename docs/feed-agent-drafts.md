# Feed Reporter drafts

Give a public discovery URL directly to the [drafting skill](../.agents/skills/libremiles-feed-drafting/SKILL.md). The Reporter verifies official public evidence and submits an original private brief directly to **Profile → Feed editor → Review queue**. If verification fails, the Reporter explains why without submitting. Only an Editor can revise or publish the draft.

## Configure the accounts

Apply the [Feed migrations](local-testing.md#database-migrations). Use separate Supabase Auth users: the human **Editor** and a dedicated **Reporter**. Neither role is granted based on email. An administrator can allowlist the two Auth UUIDs:

```sql
insert into libremiles_feed.editors (user_id, enabled)
values ('<editor-auth-uuid>'::uuid, true)
on conflict (user_id) do update set enabled = excluded.enabled;

insert into libremiles_feed.reporters (user_id, enabled)
values ('<reporter-auth-uuid>'::uuid, true)
on conflict (user_id) do update set enabled = excluded.enabled;
```

Set `LIBREMILES_FEED_SUBMIT_URL` to the intended Supabase API origin and `LIBREMILES_FEED_PUBLISHABLE_KEY` to its publishable key (local Docker can use its anon key). Inject the Reporter's short-lived access token as `LIBREMILES_FEED_AGENT_ACCESS_TOKEN`. Keep credentials outside the repo. Disable the Reporter row to revoke access; keep the disabled row so an accidentally dual-listed user stays excluded from editorial actions.

## Submit a private draft

After verifying the official source and writing the brief, run from the repository root:

```sh
node .agents/skills/libremiles-feed-drafting/scripts/submit-draft.mjs validate draft.json
node .agents/skills/libremiles-feed-drafting/scripts/submit-draft.mjs submit draft.json
```

Validation is offline. The database rejects duplicate story keys. For an uncertain submission, ask the Editor to check for the draft before retrying. Do not create a new key to bypass a duplicate.

## Draft contract

Example below uses fictional data. Do not submit it to a real audience.

```json
{
  "story_key": "example-2026-12-transfer-update",
  "topic": "transfers",
  "provider_ids": ["air-india", "hdfc"],
  "title": "Example transfer update",
  "summary": "A short original explanation of the change, eligibility and next step.",
  "source_name": "Official partner announcement",
  "source_url": "https://example.com/transfer-terms",
  "tags": ["transfer-bonus"],
  "deadline_kind": "transfer",
  "deadline_on": "2026-12-31"
}
```

Topics: `transfers`, `hotels`, `cards`, `guides`. Choose 1–8 supported wallet program IDs. Optional `details` (up to 6,000 chars) and `image_id` (an approved catalog ID) may be omitted. Title ≤160, summary ≤600, source name ≤120, source URL ≤2,048, and up to 12 lowercase slug tags. For a known exact deadline use `deadline_at` with offset and `deadline_zone` (e.g. `Asia/Kolkata`) instead of `deadline_on`; omit all deadline fields if unknown. Use one unique story key per story. Publication, verification, actor, and revision fields are set by the editorial backend.

## Review

Open **Profile → Feed editor → Review queue**, refresh, and open the draft. Check the official source. If needed, use **Edit draft → Save new private revision**. Preview and confirm the current revision, then **Approve and publish**. The server refuses stale approvals and audits creation, edits and approval with the exact actor and revision. A Reporter’s draft stays private until the editor completes approval. For an independent human-authored story, use **New source-linked draft** in the same queue.

## Local verification

Use the [database and Expo browser checks](feed-publish-backend.md#release-checklist). Both load the baseline and the direct Reporter migration. The database test checks draft visibility, reporter-only access, duplicate story keys, audit rollback, and editor-only revision and publication. The browser smoke shows the Reporter brief in the sole Review queue.
