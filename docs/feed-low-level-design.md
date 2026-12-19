# LibreMiles Feed: low-level design

Status: consolidated implementation contract (merges `docs/feed-design` and `docs/feed-analysis`, 2026-12-19). Design only — this document does not create a schema, endpoint or migration, and no code changes accompany it.
Read with the [high-level design](feed-design.md).

## 1. Baseline and integration points

- [FeedScreen.tsx](../apps/mobile/src/screens/FeedScreen.tsx) already has Latest/For You concepts, demo list/detail and a signed-in placeholder. Replace the live placeholder via a new data source, not a new app tab. Separate demo fixtures from live records before adopting a common presentation component.
- [wallet.ts](../apps/mobile/src/types/wallet.ts) defines a fixture-shaped `FeedItem` with display strings and one provider. Introduce independent feed DTO/domain types; derive time labels and use multiple program tags. Do not overload wallet sync types or change existing bookmark persistence on this branch.
- [providers.ts](../apps/mobile/src/data/providers.ts) is the current mobile catalog reference. Use stable IDs such as `air-india` and `indigo`; never store wallet `account_id`, member ID or user ID as program tags. Do not tag `custom` as a real program; allow cross-program stories.

Proposed modules, names subject to repository conventions:

| Unit | Responsibility |
| --- | --- |
| `src/features/feed/feedTypes.ts` | Discriminated types, runtime DTO checks, date/source/ID validation |
| `src/features/feed/feedRepository.ts` | Anonymous public reads, conditional cache refresh, request cancellation, cache migrations |
| `src/features/feed/feedSelectors.ts` | Offer state, filters and optional local ranking using injectable clock |
| `src/features/feed/useFeed.ts` | Request state, page merging, dedupe and retry |
| `src/features/feed/components/*` | Brief, detail, filters, empty/stale/error states |
| `src/screens/FeedScreen.tsx` | Integrate the existing tab with the new hook; keep app navigation |

UI consumes the domain model, not raw database columns. Factor source-link validation and offer state as pure, separately testable functions.

## 2. Data model and invariants

Use standard PostgreSQL UUIDs, server revision and audit timestamps. Status and type can be text with CHECK constraints for small evolvable sets. All fields are proposals and should be proven by isolated migration and policy tests before implementation ships.

| Relation | Fields and constraints |
| --- | --- |
| `feed_items` | `id uuid PK`, `story_key text unique not null` (normalized editorial identity, scoped to the actual promotion/program change), `type` (program_change / transfer_bonus / earn_offer / redeem_offer), `status` (draft / scheduled / published / archived / withdrawn), `title`, `summary`, `details jsonb` (optional typed blocks, no HTML), `eligibility_label`, `targeted boolean`, `primary_source_name`, `primary_source_url` (HTTPS), `source_verified_at timestamptz`, `publication_locale` (initially en-IN unless product chooses otherwise), `effective_date date null`, `published_at timestamptz null`, `updated_at timestamptz`, `revision bigint`, and optional `correction_note`. Enforce nonblank summary/source before publication, valid state transitions in editorial write path, and server-controlled revision/timestamps. |
| `feed_providers` | Stable `provider_id text PK`, `label text`, optional type; seed from the mobile catalog with fixture tests guarding parity. Keep an unknown-ID presentation fallback for older clients and no inline logo URL override. |
| `feed_item_providers` | Composite PK `(item_id, provider_id)` with FKs, index `(provider_id, item_id)`. Match with EXISTS/set membership so multi-program rows never duplicate list items. |
| `feed_item_deadlines` | `id uuid PK`, `item_id FK`, `kind` (registration / transfer / booking / travel / other), `label`, `precision` (date / instant), either `local_date date` or `cutoff_at timestamptz`, optional original `source_zone text` plus `is_primary`. CHECK enforces exactly one time shape; unique partial index for one primary deadline per item. No row means no verified deadline. |
| `feed_editorial_events` | Unexposed to mobile: item ID, actor identity or controlled release identity, action, revision, server timestamp and short rationale. Never store loyalty/user wallet information. |

Typed detail blocks: `paragraph`, `bullets`, `before_after`, `steps`, `source_link`; cap each string/list and the total body length. Render as native text/components, not remote HTML or injected WebView code. Suggested starting envelopes: headline 120 characters, summary at most 600 characters, body at most 12 blocks and 8 KB encoded; 40–70 words remains editorial guidance, not an arbitrary database truncation. Editorial lint catches overly long cards rather than dropping qualifiers.

```mermaid
erDiagram
    FEED_ITEMS ||--o{ FEED_ITEM_PROVIDERS : tagged_with
    FEED_PROVIDERS ||--o{ FEED_ITEM_PROVIDERS : classifies
    FEED_ITEMS ||--o{ FEED_ITEM_DEADLINES : has
    FEED_ITEMS ||--o{ FEED_EDITORIAL_EVENTS : audited_by
```

**Lifecycle.** Draft is private. Scheduled is private until a controlled publish transition at/after its scheduled instant; scheduling can be deferred in the manual pilot. Published is eligible for Latest when not expired. Archive removes it from Latest but leaves eligible existing details readable with an Archived/Expired banner. Withdrawn is never readable; hide the payload and show a generic unavailable state. Publish/update/withdraw happen in a single transaction with provider/deadline updates and audit record. Compare expected revision for corrections; on conflict, reload and edit; do not overwrite blindly. Keep the first publication time stable across ordinary corrections to avoid resurfacing duplicates.

**Deadline semantics.** Display explicitly stated exact cutoffs in the source zone with an unambiguous label. A date-only deadline stays a date. If official terms establish an inclusive date and market zone, use the next local day only for the internal “no longer active” boundary, not as a customer-facing cutoff. When inclusivity/zone is unknown, show the date as published, no countdown or “still active” promise, and require editorial archival rather than inventing an expiry. Preserve registration/deadline distinctions. Use the same pure domain logic for mobile badges, and cover matching server visibility with shared fixtures; moving to a stored derived archival instant is acceptable if its source and recomputation are explicit.

## 3. Public reads, access and editor writes

Choose a small read surface: versioned Supabase read functions with explicit column projections and **security invoker** behavior. Mobile accesses the same endpoints in guest and signed-in modes without sending wallet context or requiring a user JWT on these public reads. A public publishable key is not an editor credential. Public roles have the minimal underlying SELECT grants necessary for an invoker and must also pass RLS; exclude editorial-only columns/tables and explicitly configure API exposure/grants. Document expected direct Data API visibility as well as the projections. Do not use definer privileges to make a read work.

| Operation | Contract |
| --- | --- |
| `feed_list_v1` | Input: limit (default 20; clamp 1–50), optional catalog program and type filters, optional opaque cursor (validate it and bind it to normalized filters). Output: item briefs, visible provider labels, source label/link, primary deadline, revision and next cursor. Include server time or a server freshness timestamp. Exclude archived, withdrawn, future and confirmed-expired items. |
| `feed_detail_v1` | Input: public item UUID. Output: the readable brief plus detail blocks, labelled deadline list, and correction notice if applicable. Read published/archived content only. Unknown, draft, future or withdrawn returns the same not-found result; no private-state leak. |
| Editorial CLI/admin (not exposed to mobile) | Validate a reviewed item, normalized identifiers, provider relationships, temporal fields and approved link domains; transact with the expected revision and record an editorial event. For initial low volume, use a restricted operator workflow with review rather than build an admin UI. |

RLS: `anon` / `authenticated` may read rows in the public window only (published or previously published archived and not future); children are readable only via a readable parent. Restrict column grants to reader-safe data or isolate editorial-only fields physically; test direct table, join and function reads. Revoke public write privileges and unused function execution. Content editors use a distinct, verified, least-privilege role; ordinary signed-in users are not editors. No device-side service credentials; not even in test fixtures. See [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security) and [API security](https://supabase.com/docs/guides/api/securing-your-api).

Illustrative list envelope (IDs and dates are synthetic; not a fixture to publish):

```json
{
  "serverTime": "2027-01-05T08:00:00Z",
  "nextCursor": null,
  "items": [{
    "id": "018f2b76-99bb-7e16-a4b5-6e79550901cf",
    "revision": 2,
    "type": "transfer_bonus",
    "title": "Example transfer offer",
    "summary": "Registration is required before transferring.",
    "targeted": true,
    "eligibilityLabel": "Selected cardholders",
    "providers": [{ "id": "indigo", "label": "IndiGo BluChip" }],
    "publishedAt": "2027-01-04T08:00:00Z",
    "primaryDeadline": {
      "kind": "transfer",
      "precision": "date",
      "localDate": "2027-01-12",
      "sourceZone": null
    },
    "source": { "label": "Official offer terms", "url": "https://example.com/terms" }
  }]
}
```

A date-only value here is not a UTC timestamp. If revision is serialized as a JSON number, enforce a safe numeric bound or encode as a decimal string. Never tie a cursor or public story ID to a user.

Keyset order: `(published_at DESC, id DESC)`, with an upper bound captured on the first page so newer inserts appear after a deliberate refresh, not midway through pagination. Query rows strictly below the last tuple; request `limit + 1` to decide if another page exists. An archived/withdrawn row may disappear between calls; UI dedupes by ID and replaces only with equal/newer revision. Use a partial Latest index over published rows ordered by `(published_at DESC, id DESC)`, and add type index only after plans/size justify it. Do not use a moving-time expression in a partial-index predicate. Verify behavior and query plans with realistic fixtures. Use normal bounded polling/foreground refresh, no Realtime subscription at launch.

## 4. Mobile fetch, cache and display

- First open or foreground: render valid cache if available, then refresh if older than the proposed 15-minute soft TTL or via pull-to-refresh. On a filter change, cancel/ignore old request generations, reset cursor and preserve the previous view only while its matching cache exists. Reconnect triggers a refresh; drag to retry never blocks Wallet. Retry transient failures with bounded exponential backoff; do not retry invalid input silently.
- Persist a bounded cache in existing storage infrastructure: version, source mode (demo/live), locale, normalized filter context, newest server time, fetched-at, up to 100 latest briefs overall and a small LRU of details (proposed 20). Never persist a wallet owner ID in this cache; no wallet object, private data or joined records. Compute publication/expiry labels again on read. Keep optional For You inputs local and scoped to the current mode/profile, dropping them on account switch.
- Offline: fresh enough content remains visible with “Last checked”; after a proposed 24-hour hard TTL, offer content can no longer display an active call to action until verified again. Detected expiry overrides stale cache immediately. Online withdrawal/not-found evicts the cached detail, removes the item from active list state if present, and shows unavailable. An offline client cannot know about withdrawals made after its last check; display stale status and never promise current terms. Refresh open detail on foreground, not only on navigation.
- Source links: validate an explicit HTTPS URL with no user info and a verified current host; show the source name and open via the existing safe external-link flow. Links go to terms, not automatically to a provider login, WebView script or a transfer action. An invalid link yields no CTA and a useful fallback rather than rendering arbitrary markup.
- UI states: loading without cache, ready, empty catalog, no filter matches, cached/offline, error/retry, and unavailable detail. A virtualized standard scroll list supports screen readers, dynamic text, light/dark and consistent back/scroll restoration. Keep deadline and targeting text independent of color.
- Owner-scoped bookmark and wallet settings behavior is not changed. For You, if approved later, starts as stable partition of the fetched bounded set by matching local catalog IDs, then chronological order within each partition; label it as a limited view, don’t redesign server pagination around private data.

## 5. Verification and rollout

| Layer | Required checks |
| --- | --- |
| Unit | DTO rejects bad URL, state, type and temporal data; no local-time midnight invented; date-only and exact deadlines across zones/DST; expired vs unknown states; filter/pagination ordering and duplicate provider tags; fixture/live separation. |
| Database/API | Anonymous and signed-in readers see same public catalog; deny draft, future, withdrawn and direct ordinary writes; child reads cannot bypass parent restriction; exact cutoff and archived-detail behavior; cursor tie, inserts between pages and filter mismatch; editor correction is atomic, compare-and-set prevents stale edits, unknown IDs reveal no private status. |
| App | Guest and signed-in modes open same live Feed; offline cache and hard TTL; delayed response after filter change; background/foreground and retry; remove withdrawn items on confirmed refresh; correct and expired badges; official source links; accessibility and return-to-list behavior. Verify requests, cache and logs never carry wallet payloads, owner or member identifiers. |
| Editorial | Draft → publish → correct → archive/withdraw on staging using synthetic articles; invalid source/date blocked; editorial review checklist covers targeting and exceptions, and can operate without an app release. |

Proposed release gate: tests on isolated Supabase/staging and two mobile platform builds, proof of editor withdrawal/recovery, narrow feature flag cohort, and no change to wallet auth/sync/bookmarks. Gate off remote feed on older builds or on incident; preserve Wallet, suppress live actions until the feed recovers, and do not fall back to unlabeled demo content. Retain stable IDs and the read contract while repairing/rolling back editor or data issues; do not drop tables as the first rollback action.

Operational indicators: API success/error and p95 latency, empty-feed rate, time since editorial verification, and correction/withdrawal lag. Aggregate only with approval, avoid user IDs, raw query content, source-click identity and wallet data. Keep suggested TTL/cache sizes configurable and tune after observation rather than promise an SLA.


## 6. Supabase services: what we use and what we don't

| Service | Use for feed? | Why |
| --- | --- | --- |
| Postgres | Yes | Feed catalog tables, constraints, indexes |
| Row Level Security | Yes | Public read of published window; drafts/withdrawn hidden; no client writes |
| Data API (PostgREST) / RPC | Yes | Versioned read functions (`feed_list_v1`, `feed_detail_v1`), security invoker |
| Auth | Not for feed reads | Feed is public; guest mode works. Existing Google auth remains for the wallet only |
| Edge Functions | No (phase 1) | No server logic needed; revisit for publish validation or digest generation |
| Realtime | No | Weekly cadence; fetch-on-open / pull-to-refresh is enough |
| Storage | No | Artwork ships in-app; no item images, no hotlinking |
| pg_cron | Optional later | Auto-archive long-ended items if manual archiving lapses |
| pgmq / queues | No | Nothing asynchronous in phase 1 |
| Vector / AI features | No | Matching is a provider-ID join on-device |

Region: same hosted project as the wallet (Mumbai, `ap-south-1`).
Cost impact: negligible — small tables, public reads, tiny payloads.

Schema shape (design only; indicative, to become a migration at
implementation time following existing migration conventions): the
normalised model in section 2 — `feed_items`, `feed_providers`,
`feed_item_providers`, `feed_item_deadlines`, `feed_editorial_events` —
is the settled design. A single denormalised table with provider arrays
was considered and rejected: deadline precision/kinds, lifecycle states
and editorial audit do not fit honestly in one row, and retrofitting
normalisation later would break stable IDs.

## 7. Decisions settled in consolidation

- **Format:** Inshorts-length briefs in a scrollable list + optional
  short-article detail. No swipe-only reader in v1.
- **Schema:** normalised tables (section 2), UUID + `story_key`,
  typed detail blocks, revision compare-and-set.
- **Read path:** versioned RPC read functions with cursor pagination,
  not direct table selects from the client.
- **For You:** local reordering only, not a v1 gate, no server ranking.
- **Delivery:** Supabase catalog (not static JSON), so corrections and
  withdrawals publish without an app/website deploy.
- **Saved/read state:** on-device only; no server table.

## 8. Open decisions

- Pilot audience and program shortlist; editorial owner and backup.
- Final release cohort and feature-flag plan.
- Whether any telemetry is approved, and its exact aggregate shape.
- Transfer-into matching for For You (depends on issue #12 data).
- Language: English (en-IN) at launch; Hindi summaries later or not.
- Saved-offer reminder timing once issue #9 lands.
