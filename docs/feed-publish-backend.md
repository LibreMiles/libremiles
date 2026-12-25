# Feed publishing and verification

**Implemented** in this checkout. Staging and physical-device rollout remain open. An allowlisted Editor creates or revises a private draft, verifies the official source, and approves the exact revision. A Reporter can submit a private draft and cannot publish. Readers see only the published catalog.

```mermaid
flowchart LR
    Anon["Anonymous reader"] --> List["feed_list_published_v1"]
    Reporter["Allowlisted Reporter"] --> Submit["feed_submit_reporter_draft_v1"]
    Editor["Allowlisted Editor"] --> Drafts["Create, revise, reject, approve, correct"]
    Submit --> Private["Private stories"]
    Drafts --> Private
    Drafts -->|Approve exact revision| List
    List --> Public["Public Feed fields only"]
    classDef public stroke-width:1.5px
    classDef private stroke-width:1.5px
    class Anon,List,Public public
    class Submit,Private private
```

The migrations never seed sample stories. Never approve synthetic fixtures on shared or production environments. Automated ingestion, reader notifications, and Wallet joins are outside this path.

## Release checklist

### Validate the branch locally

1. From the intended checkout, run `make mobile-typecheck`, `make mobile-test-unit`, and the isolated database test below. Run the [Expo web smoke](#expo-web-smoke) for editor, two readers with different wallets, and guest. The web smoke uses synthetic Auth and is not a substitute for testing the actual API.
2. Run the full stack smoke below against disposable loopback Supabase. Use the [iOS simulator workflow](../.agents/skills/libremiles-ios-simulator/SKILL.md) and walk **Profile → Feed editor → new draft → preview → confirm source → approve**, then **Explore as guest → Feed → Read public feed**. The guest demo is intentionally separate from the curated catalog. Validate search and inline filters with the sheet raised and lowered.
3. Check that the editor entry is absent for non-editors or if the role check fails. If the backend is unavailable, check that the curated view shows an error and can retry; it must not silently fall back to demo content. Wallet should still open normally.

### Pilot on a physical iPhone against staging

Use a separately authorized non-production project and a staging build. Check migration history and use the normal reviewed migration path; never link to or migrate production as part of this check. Apply the checked-in migrations to fresh staging and allowlist only the intended test editor. Keep the local-dev sign-in shortcut off on hosted environments. Use approved staging accounts and staging-only content in a confirmed private test environment.

| Case | Pass condition |
| --- | --- |
| Editor and guest | One source-verified draft previews correctly, is invisible to guests and readers before approval, and appears in Latest only after approval. |
| Two signed-in readers | Both see the same Latest; only the matching wallet sees the story in For You. Test real app sign-in and relaunch. |
| Authorization and privacy | Readers cannot use editor actions. Role revocation blocks further edits/approvals with the existing session. Public catalog requests contain no user bearer, wallet identifiers, balances, or search terms. |
| Recovery and presentation | Test offline → reconnect, retry, and return to Wallet; guest demo stays visibly labeled. Verify the published detail, source link, and deadline in both themes. |

Record the app revision, environment, device/OS, identities used (without credentials), and pass/fail results. No rollout until the staging gate passes.

**Planned before public launch:** an audited server-side withdrawal path. Published archiving, Saved/offline support, reminders, and automated ingestion are also outside the current implementation.

## Earlier PR #30 validation log

[PR #30](https://github.com/LibreMiles/libremiles/pull/30) recorded local Feed checks. Those rows are historical evidence for that merge, not a live status board for this branch. Remaining open items from that log: physical iPhone against a separate staging project, VoiceOver and larger text, Android UI if shipping, and audited story withdrawal.

## Runnable database test (no Docker or Supabase project)

From the repository root, run:

```sh
make db-test
```

[Database CI](../.github/workflows/database-ci.yml) runs the same command as the `Feed SQL fixture` check on relevant pull requests and merge-queue revisions through the [required gate](required-gate.md), and on pushes to `main`. The command installs the locked test-only dependency and requires no Supabase CLI, Docker, or hosted configuration.

The runner applies the exact Feed baseline to a fresh in-memory PostgreSQL via PGlite, with a minimal model of Supabase roles and the verified request claims PostgREST supplies. It verifies draft isolation, Reporter submission, Editor revise/reject/correct, two distinct authenticated readers and the anonymous reader before and after publication, role revocation, input validation, stale/repeated approvals, future-publication filtering, and rollback if audit insertion fails. It does **not** test a running Auth or PostgREST service, a device login, or concurrent sessions.

## Expo web smoke

This optional Expo web smoke drives the App at a phone viewport with synthetic Auth and an in-memory Feed database. From `apps/mobile`, after installing locked dependencies and the temporary Playwright / PGlite tools:

```sh
EXPO_NO_DOTENV=1 EXPO_NO_TELEMETRY=1 EXPO_PUBLIC_ENABLE_LOCAL_DEV_AUTH=true EXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:55721 EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_local_fixture_only ./node_modules/.bin/expo export --platform web --output-dir /tmp/libremiles-feed-test-web
node scripts/test-feed-publish-web.mjs /tmp/libremiles-feed-test-web /path/to/playwright/index.mjs /path/to/@electric-sql/pglite/dist/index.js
```

This is not a native simulator test, or a test of GoTrue, PostgREST, or production keys. The companion script lives at [`apps/mobile/scripts/test-feed-publish-web.mjs`](../apps/mobile/scripts/test-feed-publish-web.mjs).

## Full stack smoke test (disposable local Supabase only)

Run `make db-test-integration` to apply the complete migration history to a disposable local Supabase instance. The full-history check exercises real Auth and PostgREST: Reporter submission and invalid input, denial for non-Editors, stale approval, rejection, published correction, audit rollback, public projection, and Editor revocation. The PGlite test above additionally checks the original Feed baseline in isolation. Use the steps below to reproduce the flow manually or with the app.

Use the [Supabase local CLI](https://supabase.com/docs/guides/local-development) and Docker to create a fresh disposable local instance. Never link it to a hosted project or run migration commands with `--linked`. Copy the checked-in migrations from `supabase/migrations/` into the disposable project's migrations before starting it. Verify `supabase status` shows a loopback URL for the API and database. If using the mobile dev sign-in shortcut, use a fresh app install or a separate simulator to avoid mixing a cached hosted project session with this local environment.

1. In local Studio, create three confirmed, disposable Auth users: one editor and two readers. Use fresh test-only email/password credentials and keep them out of source control. For an iOS app smoke test, the existing local-only dev sign-in shortcut can create the app's test user; use that user's UUID for the editor if testing the editing UI.
2. In **local** Studio's SQL Editor only, copy the editor UID from Authentication → Users and grant role membership. Do not grant the internal database executor role to users.

   ```sql
   insert into libremiles_feed.editors (user_id, enabled)
   values ('REPLACE_WITH_LOCAL_TEST_AUTH_USER_UUID'::uuid, true)
   on conflict (user_id) do update set enabled = true;
   ```

3. For the app or an RPC smoke client, use only the local URL and local public publishable/anon key from `supabase status`. Enable the local auth shortcut only for the dev build. Do not put secret or service-role keys in the app or use existing hosted credentials for this test.
4. As the editor, create a clearly synthetic story with the provider ID `air-india` and the literal sample source `https://example.com/synthetic-feed-test`. Confirm that a guest and both readers cannot see that draft or use the editorial RPCs. Approve the listed revision as the editor and refresh each reader. Latest must now show the same story for everyone. In the app, only the signed-in reader whose local wallet holds a matching program should receive it in For You.
5. Disable the role with `update libremiles_feed.editors set enabled = false where user_id = 'REPLACE_WITH_LOCAL_TEST_AUTH_USER_UUID'::uuid;`. Confirm the editor loses draft and approve access without refreshing their Auth token. This does not unpublish the already reviewed story.

## RPC contract

| RPC | Access | Contract |
| --- | --- | --- |
| `feed_list_published_v1(p_locale = 'en-IN', p_limit = 50)` | Anonymous or signed in | Public story fields only, newest publication first with stable ID tie-break; limit clamped to 1–100. No private editorial state or Wallet inputs. |
| `feed_is_editor_v1()` | Signed in | Whether the caller's verified Auth UID is an active Editor. UI gating is for convenience; the remaining RPCs perform their own check. |
| `feed_list_drafts_v1(p_limit = 25)` | Editor | Pending drafts with story key and revision; limit clamped to 1–100. |
| `feed_create_draft_v1(...)` | Editor | Creates a draft and audit entry in one transaction. Required: `p_story_key`, `p_topic`, `p_provider_ids`, `p_title`, `p_summary`, `p_source_name`, `p_source_url`. Optional details, tags, image, locale, and deadline fields have defaults. |
| `feed_revise_draft_v1(...)` | Editor | Saves a new private revision. Stale revisions are rejected. |
| `feed_approve_draft_v1(p_id, p_expected_revision)` | Editor | Human attests the source; records verification time, publication, and audit transactionally. Rejects stale revisions and repeat approval. |
| `feed_reject_draft_v1(p_id, p_expected_revision, p_reason)` | Editor | Removes a private draft from the queue and keeps the audit reason. |
| `feed_list_editor_published_v1(...)` | Editor | Lists live stories for correction. |
| `feed_correct_published_v1(...)` | Editor | Publishes an audited correction of a live story. |
| `feed_submit_reporter_draft_v1(...)` | Reporter | Creates a private revision-1 draft. Cannot list, edit, or publish. |

Deadline precision: all deadline fields absent, or one typed date-only deadline, or one typed instant paired with its IANA time zone. Never infer a time for a date-only deadline. Publication time is recorded by the database, not sent by the app. URL syntax is constrained; the editor, not the database, verifies the source and rights to publish. Catalog image IDs select local illustrations. Later correction, rejection, archive, and withdrawal require explicit lifecycle transitions, not direct database mutations.

Source: [`feed_baseline.sql`](../supabase/migrations/20261222215742_feed_baseline.sql), [`feedTransport.ts`](../apps/mobile/src/data/feedTransport.ts), [`feed-publish-local.mjs`](../supabase/tests/feed-publish-local.mjs).

## Agent submission

See [Feed Reporter drafts](feed-agent-drafts.md) for direct Reporter submission and human review.
