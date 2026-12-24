# Feed publish slice: local verification and editorial access

This slice is intentionally small: an allowlisted signed-in human creates a draft, verifies the official source and approves the exact draft revision. Only then does the curated story appear to readers. It does not ingest sites, edit drafts, notify readers, or join or send Wallet data. The dev sample is synthetic and is never seeded by the migration. Never approve it on shared or production environments.

## Release checklist

### Validate the branch locally

1. From the intended checkout, run `make mobile-typecheck`, `make mobile-test-unit`, and the isolated database test below. Run the [Expo web smoke](../apps/mobile/scripts/test-feed-publish-web.md) for editor, two readers with different wallets, and guest. The web smoke uses synthetic Auth and is not a substitute for testing the actual API.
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

Record the app revision, environment, device/OS, identities used (without credentials), and pass/fail results. No rollout until the staging gate passes. Before any public launch, implement and verify a server-side withdrawal path, with an audit entry and a procedure to handle an incorrect publication. Published archiving is follow-up editor work; Saved/offline support, reminders, contributor submissions and automated ingestion are outside this slice.

## PR #30 validation tracker

Use this list for [PR #30](https://github.com/LibreMiles/libremiles/pull/30). A bundle is not a device test, and the local Chrome fixture is not hosted Supabase. Update the row when the environment and result are known.

| Status | Check | Evidence or next action |
| --- | --- | --- |
| Done | Resolve conflicts with `main` | Kept the upstream operations/architecture links and the Feed and partner guides. |
| Done | Mobile typecheck, unit tests and exact Feed migration | 129 mobile tests, including all seven partner unlink/replace fixtures; isolated PostgreSQL-compatible migration tests passed. |
| Done | iOS, Android and web bundle exports | All three exported on the merged candidate; Android UI still needs a device check if included in the rollout. |
| Done | Local web publishing and recovery | Synthetic editor, two signed-in readers and guest; draft isolation, matching, search/inline filters, outage and retry, no reader token or cookies. |
| Done | Website and guest design gallery | Six local routes, Community QR asset, eight guest screenshots and their standalone pages. Slack invite acceptance not tested. |
| Done on prior PR head | Native guest Feed in light and dark | iPhone 17 simulator: article, search and inline filters, sheet gesture and For You. No physical-device or VoiceOver claim. |
| Pending | GitHub Mobile and Design on latest PR head | Check the [PR checks](https://github.com/LibreMiles/libremiles/pull/30/checks) before merge. |
| Blocked | Physical iPhone against a separate staging project | No dedicated staging project or preview branch was available. In an approved pilot, run real sign-in, sign-out/switch/relaunch, editor/reader/guest parity, role revocation, reconnect and request privacy. Never substitute production. |
| Open | Accessibility and Android UI | Verify VoiceOver and larger text on iOS; do an Android device/emulator smoke if Android is shipping. |
| Open before public launch | Audited server-side story withdrawal | Verify a withdrawn story is no longer served to guests, readers, or older app versions. A client-side change does not withdraw it. |

## Runnable database test (no Docker or Supabase project)

From the repository root, run:

```sh
make db-test
```

[Database CI](https://github.com/LibreMiles/libremiles/blob/main/.github/workflows/database-ci.yml) runs the same command on every PR as the `Feed SQL fixture` check. The command installs the locked test-only dependency and requires no Supabase CLI, Docker, or hosted configuration.

The runner applies the exact Feed baseline to a fresh in-memory PostgreSQL via PGlite, with a minimal model of Supabase roles and the verified request claims PostgREST supplies. It verifies draft isolation, two distinct authenticated readers and the anonymous reader before and after publication, role revocation, input validation, stale/repeated approvals, future-publication filtering, and rollback if audit insertion fails. It does **not** test a running Auth or PostgREST service, a device login, or concurrent sessions.

## Full stack smoke test (disposable local Supabase only)

Run `make db-test-integration` for automated real local Auth and PostgREST checks. The steps below are useful when reproducing the flow manually or with the app.

Use the [Supabase local CLI](https://supabase.com/docs/guides/local-development) and Docker to create a fresh disposable local instance. Never link it to a hosted project or run migration commands with `--linked`. Copy the checked-in migrations from `supabase/migrations/` into the disposable project's migrations before starting it. Verify `supabase status` shows a loopback URL for the API and database. If using the mobile dev sign-in shortcut, use a fresh app install or a separate simulator to avoid mixing a cached hosted project session with this local environment.

1. In local Studio, create three confirmed, disposable Auth users: one editor and two readers. Use fresh test-only email/password credentials and keep them out of source control. For an iOS app smoke test, the existing local-only dev sign-in shortcut can create the app's test user; use that user's UUID for the editor if testing the editing UI. Use local sandbox test sign-ins for the two readers.
2. In **local** Studio's SQL Editor only, copy the editor UID from Authentication → Users and grant role membership. Do not grant the internal database executor role to users.

   ```sql
   insert into libremiles_feed.editors (user_id)
   values ('REPLACE_WITH_LOCAL_TEST_AUTH_USER_UUID'::uuid)
   on conflict (user_id) do update set enabled = true;
   ```

3. For the app or an RPC smoke client, use only the local URL and local public publishable/anon key from `supabase status` (enable the local auth shortcut only for the dev build). Do not put secret or service-role keys in the app or use existing hosted credentials for this test.
4. As the editor, create a clearly synthetic story with the provider ID `air-india` and the literal sample source `https://example.com/synthetic-feed-test`. Confirm that a guest and both readers cannot see that draft or use the editorial RPCs. Approve the listed revision as the editor and refresh each reader. Latest must now show the same story for everyone. In the app, only the signed-in reader whose local wallet holds a matching program should receive it in For You.
5. Disable the role with `update libremiles_feed.editors set enabled = false where user_id = 'REPLACE_WITH_LOCAL_TEST_AUTH_USER_UUID'::uuid;`. Confirm the editor loses draft and approve access without refreshing their Auth token. This does not unpublish the already reviewed story.

## RPC contract

| RPC | Access | Contract |
| --- | --- | --- |
| `feed_list_published_v1(p_locale = 'en-IN', p_limit = 50)` | Anonymous or signed in | Returns only the public story fields, newest publication first with stable ID tie-break; limit clamped to 1–100. No private editorial state or Wallet inputs. |
| `feed_is_editor_v1()` | Signed in | Returns whether the caller's verified Auth UID is actively allowlisted. UI gating is for convenience; the remaining RPCs perform their own check. |
| `feed_list_drafts_v1(p_limit = 25)` | Allowlisted only | Returns pending drafts with story key and revision, limit clamped to 1–100. |
| `feed_create_draft_v1(...)` | Allowlisted only | Creates a draft and audit entry in the same transaction. Required: `p_story_key`, `p_topic`, `p_provider_ids`, `p_title`, `p_summary`, `p_source_name`, `p_source_url`. Returns a one-row draft array. |
| `feed_approve_draft_v1(p_id, p_expected_revision)` | Allowlisted only | Human attests the source; records verification time, publication and audit transactionally. Returns a one-row public story array. Rejects stale revisions and repeat approval. |

Deadline precision: all deadline fields absent, or one typed date-only deadline, or one typed instant paired with its IANA time zone. Never infer a time for a date-only deadline. Publication time is recorded by the database, not sent by the app. URL syntax is constrained; the editor, not the database, verifies the source and rights to publish. Example artwork IDs select assets from the local catalog. Later correction, rejection, archive and withdrawal require explicit new lifecycle transitions, not direct database mutations.

## Agent submission

See [Feed Reporter drafts](feed-agent-drafts.md) for direct Reporter submission and human review.
