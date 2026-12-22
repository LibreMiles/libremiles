# Agent-assisted Feed drafts

The repository skill drafts from an official public URL. It can submit a **private** row, not schedule or publish it. It is not an in-app link autofill feature.

## Set up the target

Apply the Feed migrations to a local or approved staging project. Create a separate non-anonymous Supabase Auth user for the agent (do not use a human editor's user). A project administrator can allowlist that exact Auth UUID:

```sql
insert into libremiles_feed.draft_submitters (user_id, enabled)
values ('<dedicated-agent-auth-uuid>'::uuid, true)
on conflict (user_id) do update set enabled = excluded.enabled;
```

The UUID must already exist in Auth. Keep credentials out of the repository. Sign in as the dedicated user and inject its short-lived **access token** (not password or refresh token) as `LIBREMILES_FEED_AGENT_ACCESS_TOKEN`. Set `LIBREMILES_FEED_PUBLISHABLE_KEY` and `LIBREMILES_FEED_SUBMIT_URL` to the intended project's public key and API origin. On local Docker an anon JWT can stand in for the publishable key. Revoke submission by setting `enabled = false`; do not delete the row as part of routine revocation. A user listed as a submitter cannot act as an editor, even if also mistakenly listed in `editors`.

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

Topics: `transfers`, `hotels`, `cards`, `guides`. Choose 1–8 supported wallet program IDs. Optional `details` (up to 6,000 chars) and `image_id` (an approved catalog ID) may be omitted. Title ≤160, summary ≤600, source name ≤120, source URL ≤2,048, and up to 12 lowercase slug tags. For a known exact deadline use `deadline_at` with offset and `deadline_zone` (e.g. `Asia/Kolkata`) instead of `deadline_on`; omit all deadline fields if unknown. Story keys are unique; reuse a key to identify the same story, not a new submission. No `published_at`, verification status, actor ID, or revision accepted from the agent.

```sh
node .agents/skills/libremiles-feed-drafting/scripts/submit-draft.mjs draft.json
# Only after confirming the target and authorization:
node .agents/skills/libremiles-feed-drafting/scripts/submit-draft.mjs draft.json --submit
```

A format check never sends a request. A successful submit returns ID and revision 1. On duplicate or uncertain delivery, check the queue rather than changing the key or retrying automatically. Authorization is database-enforced; a disabled submitter cannot submit using an existing token. The submitter cannot list drafts, modify stories, approve, or read audit rows. The public Feed projection is unchanged.

## Review

Open **Profile → Feed editor** (in Settings on builds that still have a separate Settings screen), refresh the review queue, and open the draft. Check the official source. If needed, choose **Edit draft → Save new private revision**. Editing clears the previous preview/source confirmation. Preview and verify the new revision, then **Approve and publish**. The server refuses stale approvals. Creation, edits, and approval are audited with the exact actor and revision.
