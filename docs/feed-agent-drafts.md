# Feed Source inbox and agent drafts

Editors can paste a public discovery URL in **Profile → Feed editor → Source inbox**. The [source inbox skill](../.agents/skills/libremiles-source-inbox/SKILL.md) queues the same link for Reporters. The [drafting skill](../.agents/skills/libremiles-feed-drafting/SKILL.md) claims a candidate, researches official public evidence, and submits an original private brief to **Review queue** or records a short reason in the inbox. The skills run when invoked.

The inbox shows **Queued**, **Processing**, **In review**, **Needs attention**, or **Published**. Use **Refresh statuses** after a worker run. Published status comes from the linked story's publication timestamp. The discovery URL stays in the private inbox. The draft keeps the verified original source separately. Links deduplicate globally after normalizing the host and empty root path and removing the fragment. Path and query are preserved.

A lease lasts 15 minutes. A worker can recover the same active claim by repeating the claim command. An expired claim becomes available again, up to three attempts total. After the third expiry the inbox displays **Needs attention** with a reason. An explicit failure also lands in **Needs attention**. An editor can follow up through the manual draft flow once the facts are verified. Re-submitting a URL returns a duplicate receipt and preserves its existing outcome.

## Configure the accounts

Apply the Wallet and Feed baselines to a fresh project. Use two separate Supabase Auth accounts:

| Account | Permissions |
| --- | --- |
| **Editor** | Queue and claim sources, create and revise drafts, see the full inbox and review queue, and approve the exact revision for publication. Editors can paste links and create drafts directly in **Profile → Feed editor**. |
| **Reporter** | Queue a source, claim a candidate, and create a private draft or record a reason for editor attention. Publication, editor review, and revision of submitted drafts are editor actions. |

A project administrator can allowlist the two Auth UUIDs:

```sql
insert into libremiles_feed.editors (user_id, enabled)
values ('<editor-auth-uuid>'::uuid, true)
on conflict (user_id) do update set enabled = excluded.enabled;

insert into libremiles_feed.reporters (user_id, enabled)
values ('<reporter-auth-uuid>'::uuid, true)
on conflict (user_id) do update set enabled = excluded.enabled;
```

Use the same Reporter account for both skills. Set `LIBREMILES_FEED_SUBMIT_URL` to the intended Supabase API origin and `LIBREMILES_FEED_PUBLISHABLE_KEY` to its publishable key. Local Docker can use its anon JWT in place of the publishable key. Inject the Reporter’s short-lived access token as `LIBREMILES_FEED_AGENT_ACCESS_TOKEN`. Keep credentials outside the repository.

A claim token is bound to the Auth user who claimed the source. Set that account’s allowlist row to disabled to revoke access even for an existing session. Retain disabled Reporter rows so an accidentally dual-listed identity stays excluded from Editor actions.

## Run the skills

From the repository root, use the Reporter identity to queue a source:

```sh
node .agents/skills/libremiles-source-inbox/scripts/submit-source.mjs '<discovery-url>'
```

Use the same Reporter identity to claim the next link. The receipt contains the source ID, the claim token and its expiry. Check the official source as described in the skill, then run the matching outcome command:

```sh
node .agents/skills/libremiles-feed-drafting/scripts/submit-draft.mjs claim
node .agents/skills/libremiles-feed-drafting/scripts/submit-draft.mjs validate draft.json
node .agents/skills/libremiles-feed-drafting/scripts/submit-draft.mjs submit '<id>' '<claim_token>' draft.json
node .agents/skills/libremiles-feed-drafting/scripts/submit-draft.mjs fail '<id>' '<claim_token>' 'Official terms could not be verified.'
```

Validation is offline. Repeat the same command with the same claim and input after an uncertain receipt. The server returns the original draft ID on a successful handoff retry. If a different candidate or a human draft already uses the same story key, record a conflict for the editor. If a lease expires, make a new claim and work on the candidate it returns.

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

Run the [Expo web editor smoke](../apps/mobile/scripts/test-feed-publish-web.md) for the Profile entry point and the inbox. The isolated database check uses the same temporary PGlite installation and tests role separation, lease recovery, duplicate and stale requests, atomic draft creation, and visibility.

```sh
node supabase/tests/feed-source-inbox-local.mjs /path/to/@electric-sql/pglite/dist/index.js
```
