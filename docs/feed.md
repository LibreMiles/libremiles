# Feed feature analysis — miles news for LibreMiles

Status: analysis for discussion, 2026-12-19. Tracks issue #17
("Real feed: transfer bonuses and devaluation alerts matched to held
programs"). Written so any contributor or agent picking up the feed can see
the options considered, the recommendation, and the open decisions without
re-deriving them.

## Where the feed stands today

- `FeedScreen.tsx` (~830 lines) already implements Latest / For You tabs,
  search, saved items and an article view, matching the design references
  (`design/stitch/{light,dark}-mobile-feed-*.html`: latest, for-you, article,
  search, saved, notifications).
- Content is five hard-coded fixtures in `src/data/fixtures.ts`
  (`FEED_ITEMS`), each labelled as a local example. No network fetch.
- `FeedItem` (`src/types/wallet.ts`) has: `id`, `title`, `summary`,
  `body[]`, `providerId`, `providerName`, `tag`, `timeLabel`,
  `category: 'for-you' | 'latest'`, `artType`, and optional `cardLabel`,
  `endsLabel`, `transferNote`. Saved state is `savedFeedIds` in the
  persisted wallet.
- The handoff (`docs/mobile.md`) says: "Use fixtures for previewing
  articles, saved offers and alert destinations. Establish content sources,
  permission handling and date rules before sending real alerts." This
  document is that content-source and format analysis.

## The question

Two candidate formats for miles/points news:

1. **Inshorts-style cards** — one story per full-screen card, ~60 words,
   swipe vertically through a stack.
2. **Short news articles** — a scrollable list of headlines/summaries;
   tapping opens a short article (a few paragraphs) in the app.

## What makes this feed different from general news

- **Volume is low.** Miles news that matters to Indian users — transfer
  bonuses, devaluations, expiry-policy changes, card benefit changes,
  award availability notes — is a handful of items per week, not hundreds
  per day. Inshorts works because supply is effectively infinite; a card
  stack that runs out after four swipes feels broken.
- **Relevance is personal and knowable on-device.** The app already knows
  which programs the user holds. "20% transfer bonus HDFC → Maharaja Club"
  is only news if you hold HDFC points or Maharaja miles. Matching can
  happen locally, so the server never learns the user's portfolio — this
  fits the privacy-first positioning and should be a headline feature.
- **Items have deadlines.** Offers end on a date; devaluations take effect
  on a date. The feed is closer to a set of dated alerts than to news.
  Expiry of the item itself, countdowns and "ends soon" ordering matter
  more than recency alone.
- **Accuracy is trust-critical.** A wrong transfer ratio or end date can
  cost a user real money/points. Every item needs a source link, a
  verified date, and a correction path. This argues for curated,
  human-reviewed content over automated aggregation at launch.
- **Copyright.** Republishing other sites' articles (blogs, news) is not
  an option. Short original summaries in our own words with a link to the
  source are the safe and honest format — which both candidate formats
  support.

## Option A — Inshorts-style card stack

Pros:

- Familiar to Indian users; very low reading effort; swipe is engaging.
- 60-word constraint forces clarity; each card is self-contained.
- Works well for a daily "catch up in 2 minutes" habit.

Cons:

- Needs high item volume to not feel empty; miles news cannot supply it
  without padding with low-value content.
- Full-screen cards hide context: no scanning, no comparing, search and
  saved views become second-class.
- Deadline/action items (register by X, transfer before Y) need detail a
  60-word card squeezes out; the tap-through article has to exist anyway.
- Gesture-heavy UI is more work to make accessible (screen reader, large
  text) than a list.

## Option B — Short articles in a list (current UI direction)

Pros:

- Already built: list, search, saved, article view and design references
  exist. Shipping real content is mostly a data problem, not a UI rebuild.
- Scannable; users see everything relevant in seconds and open only what
  applies to them.
- Handles low volume gracefully — five good items look like a briefing,
  not an empty stack.
- Article body can carry the details that matter: eligibility, caps,
  registration steps, source link, verified date.

Cons:

- Less habit-forming than a swipe stack; no infinite scroll dopamine.
- List can feel static if publishing cadence is slow (mitigated by
  For You matching and deadline ordering).

## Recommendation — hybrid: briefing list + card-style summaries

Keep Option B's list/article structure, and borrow Inshorts' discipline
for the summary layer:

- Every item gets a **≤60-word summary** written to stand alone (the card
  text), shown in the list and at the top of the article.
- The article body stays short: 2–4 short paragraphs plus structured
  facts (provider, tag, ends date, transfer note) and a **source link**
  with "verified on <date>".
- **For You** = items whose `providerId` matches a program in the user's
  wallet, computed on-device. **Latest** = everything, ordered by
  deadline urgency then recency. Saved items with approaching end dates
  can notify (depends on issue #9 notifications).
- Revisit a swipe-card mode only if publishing volume grows enough
  (sustained >10 quality items/day), which is unlikely in this niche.

## Content supply — the real problem

Format is the easy part; a sustainable, accurate supply of items is the
feature. Options, in recommended order:

1. **Curated editorial (launch).** A maintainer (initially Ashish) writes
   items from official program pages, bank offer pages and reputable
   blogs. Each item: original summary, source URL, verified date, end
   date. A few items per week is enough if every item is relevant.
2. **Community contributions via pull request.** Because LibreMiles is
   open source, feed items can live as data files in the repo (see
   delivery below); contributors propose items by PR, maintainers verify
   against the source before merging. This is a differentiator no closed
   competitor can copy easily, and it distributes the monitoring work.
3. **Assisted monitoring, human publishing.** Watch official offer pages
   and RSS feeds for changes; an agent or script drafts an item; a human
   verifies and publishes. Never auto-publish scraped or AI-written items
   without review — accuracy and copyright both require the human gate.
4. **Not recommended:** scraping/republishing blog content, or a general
   news API. Wrong licence, wrong relevance, wrong trust model.

## Delivery and data model

Two delivery options:

- **Static JSON in the repo, served from CDN** (e.g. `feed.json` on the
  website/static hosting, versioned). Pros: no backend, no user data,
  PR-based contributions, cacheable, works with the open-source model.
  Cons: update latency is deploy latency (fine at this cadence); no
  per-user targeting (not needed — matching is on-device).
- **Supabase table + RLS read-only.** Pros: publish without a deploy,
  easier scheduling/expiry. Cons: another moving part; must be careful
  that reads carry no user identity beyond what is necessary.

Recommendation: start with static JSON; move to Supabase only if
publishing cadence or scheduling needs outgrow it.

`FeedItem` changes needed for real content:

- Replace `timeLabel`/`endsLabel` strings with real dates:
  `publishedAt`, `endsAt?`, `verifiedAt` (ISO dates; format in UI).
- Add `sourceUrl`, `sourceName`.
- Add `providerIds: ProviderId[]` (an item can concern two programs,
  e.g. HDFC → Maharaja Club) — For You matches any.
- Add `kind: 'transfer-bonus' | 'devaluation' | 'offer' | 'policy' |
  'card-benefit' | 'award-note'` instead of free-text `tag` (keep `tag`
  as display label if needed).
- Keep `artType` artwork; no hotlinked third-party images.
- Client caches the last fetched feed; offline shows cached items with a
  "last updated" note. Expired items (`endsAt` in the past) drop out of
  Latest automatically but stay in Saved with an "ended" state.

## Privacy, ads and trust rules

- For You matching is computed on-device from the local wallet; the feed
  fetch is identical for every user. No portfolio data leaves the device.
- No tracking SDKs. If ads arrive (free tier), feed ads must be
  contextual and clearly labelled, consistent with the ad-free model.
- Every item shows its source and verified date. Corrections update the
  item and note the change. A short disclaimer: offers change; confirm
  on the provider's site before transferring points.
- Notifications only for saved items approaching their end date, and only
  with the permission flow from issue #9.

## Phased plan

1. **Phase 1 — real content, existing UI.** Static `feed.json`, updated
   `FeedItem` model, fetch + cache, on-device For You matching, deadline
   ordering, source/verified display, fixtures removed from production.
   Editorial: maintainer-written items, PR contributions welcome.
2. **Phase 2 — contribution and monitoring.** Item template + contributor
   guide, source-watch list, draft-assist tooling with human publish gate.
3. **Phase 3 — engagement.** Saved-offer deadline notifications (with
   #9), weekly digest, possibly a card-swipe reading mode if volume
   justifies it.

## Open decisions for Ashish

- Confirm the hybrid format (list + 60-word summaries) vs pure card stack.
- Publishing owner and cadence: who writes items weekly at launch?
- Static JSON vs Supabase for delivery.
- Whether For You should also include programs the user does not hold but
  can transfer into (e.g. holds HDFC, item is about KrisFlyer) — needs
  the transfer-partner data from issue #12.
- Language: English only at launch, or Hindi summaries later?

---

# High-level design (HLD)

## Goals and non-goals

Goals:

- Give users a trustworthy, low-effort briefing on miles/points changes
  that affect programs they hold: transfer bonuses, devaluations, offer
  deadlines, policy changes, card benefit changes.
- Personalise without collecting personal data: relevance matching runs
  on-device against the local wallet.
- Keep editorial cost sustainable for a small/open-source team: a few
  verified items per week beat a high-volume automated stream.
- Make every item actionable and checkable: source link, verified date,
  end date, structured facts.

Non-goals (at least for phase 1):

- General travel news, flight deals, or award-space search.
- Automated scraping/republishing of third-party articles.
- Social features (comments, likes, follows), algorithmic engagement
  ranking, or push-notification spam.
- Server-side personalisation or reading analytics tied to identity.

## System context

```text
Official program/bank pages ─┐
Reputable blogs / RSS ───────┼─> Editorial process (human-verified)
Community PRs ───────────────┘        │
                                      v
                          feed items as data (JSON in repo)
                                      │
                          CI validation (schema, dates, links)
                                      │
                          Static hosting / CDN (feed.json)
                                      │
        ┌─────────────────────────────┼─────────────────────────────┐
        v                             v                             v
  Mobile app fetch+cache      Website (later)             Other clients
        │
        v
  On-device matching vs local wallet -> For You / Latest / Saved
```

Key properties:

- The feed payload is identical for every user; personalisation is a
  client-side join between feed items and wallet accounts.
- Publishing is a data change, not an app release. App releases only
  change rendering, matching or schema version.
- The system degrades gracefully: offline or fetch failure shows the
  last cached feed with a "last updated" indicator; an empty feed shows
  an honest empty state, never fixture content in production.

## Components

1. **Editorial pipeline** — source watch list, item drafting (human or
   agent-assisted), verification against source, PR review, merge.
2. **Feed data + validation** — versioned JSON schema; CI checks required
   fields, date sanity (endsAt >= publishedAt), provider IDs exist in the
   catalog, summary length, source URL present and reachable-format.
3. **Distribution** — static `feed.json` on CDN with cache headers and
   ETag; app fetches on Feed tab open / pull-to-refresh, throttled.
4. **Client feed module** — fetch, cache, schema-version handling,
   matching, ordering, search, saved state, article rendering.
5. **Notifications (phase 3)** — local notifications for saved items
   nearing `endsAt`, reusing the reminder infrastructure of issue #9.

## Alternatives considered

- **Supabase table instead of static JSON:** easier scheduling, but adds
  a runtime dependency and identity-adjacent reads. Deferred until
  cadence demands it; schema below is designed to move unchanged.
- **Third-party news API:** poor relevance to Indian loyalty programs,
  licensing constraints, cost. Rejected.
- **Fully automated AI aggregation:** accuracy and copyright risk;
  rejected for publishing, allowed for drafting with human verification.
- **Inshorts card stack as primary UI:** rejected for low item volume
  (see analysis above); summary discipline retained.

## Risks and mitigations

- **Stale/wrong offer data** -> verified date on every item, end-date
  auto-expiry from Latest, correction process, disclaimer copy.
- **Editorial burnout** -> low cadence is acceptable by design;
  community PRs; assisted monitoring.
- **Copyright complaints** -> original summaries only, source links, no
  copied images/text.
- **Feed becomes ad vehicle** -> ads contextual, labelled, capped;
  ad-free tier removes them; no tracking SDKs (consistent with product
  positioning).
- **Schema drift breaking old app versions** -> versioned payload,
  additive changes only within a version, client ignores unknown fields.

# Low-level design (LLD)

## Data model

Payload envelope:

```json
{
  "schemaVersion": 1,
  "generatedAt": "2026-12-19T12:00:00Z",
  "items": [ /* FeedItemV1[] */ ]
}
```

`FeedItemV1` (evolves today's `FeedItem` in `src/types/wallet.ts`):

```ts
type FeedKind =
  | 'transfer-bonus' | 'devaluation' | 'offer'
  | 'policy' | 'card-benefit' | 'award-note';

interface FeedItemV1 {
  id: string;                 // stable slug, e.g. '2026-12-hdfc-maharaja-20'
  kind: FeedKind;
  title: string;              // <= 80 chars
  summary: string;            // <= 60 words, stands alone
  body: string[];             // 2-4 short paragraphs, original wording
  providerIds: ProviderId[];  // 1..n, catalog IDs only
  providerName: string;       // display name for primary provider
  tag: string;                // display label, e.g. 'Transfer bonus'
  publishedAt: string;        // ISO date
  endsAt?: string;            // ISO date, offer/policy effective end
  verifiedAt: string;         // ISO date last checked against source
  sourceUrl: string;          // official page preferred
  sourceName: string;
  artType: 'wing' | 'card-pink' | 'card-blue' | 'hotel' | 'route';
  cardLabel?: string;
  transferNote?: string;      // e.g. '10,000 pts -> 12,000 miles'
  correctionNote?: string;    // set when an item is corrected
}
```

Migration from current fixtures: `timeLabel`/`endsLabel` strings are
replaced by `publishedAt`/`endsAt` and formatted in UI; `category` is
removed (For You is computed, not stored); `providerId` becomes
`providerIds[]`.

## Client module layout

```text
apps/mobile/src/feed/
  feedTypes.ts        FeedItemV1, payload envelope, schema version
  feedClient.ts       fetch with timeout, ETag/If-None-Match, throttle
  feedCache.ts        AsyncStorage cache: payload + fetchedAt
  feedMatching.ts     pure: items + wallet providerIds -> For You set
  feedOrdering.ts     pure: deadline urgency, then recency
  feedSearch.ts       pure: title/summary/provider/tag matching
  __tests__/          unit tests for matching, ordering, expiry, search
```

Screens keep using `FeedScreen.tsx`; it consumes a `useFeed()` hook
exposing `{ items, forYou, saved, status: 'fresh'|'cached'|'offline'|
'error', lastUpdatedAt, refresh() }`. Saved state stays in the persisted
wallet (`savedFeedIds`) so it survives per-user scoping.

## Matching and ordering rules (pure, tested)

- For You: item matches if any `providerIds` entry is in the set of
  provider IDs from the user's personal accounts. Guest mode matches
  against the sample portfolio and is labelled as sample-based.
- Latest ordering: items with `endsAt` within 14 days first (soonest
  first), then by `publishedAt` descending.
- Expired items (`endsAt` < today, local date): excluded from Latest and
  For You; retained in Saved with an "Ended" state.
- Search: case-insensitive substring over title, summary, providerName
  and tag; searches all non-expired items plus saved.
- Dates are calendar dates in the user's local timezone for display;
  comparisons use date-only arithmetic consistent with existing
  `src/utils/dates.ts` conventions (no invented days for month/year
  precision).

## Fetch, cache and failure behaviour

- Fetch on first Feed tab open per app session and on pull-to-refresh;
  minimum 15 minutes between automatic fetches.
- Timeout 8s; on failure, serve cache and mark status `cached`/`offline`.
- Cache stores the raw payload plus `fetchedAt`; a payload with a higher
  `schemaVersion` than the app understands is ignored (keep old cache)
  rather than crashing.
- Unknown fields are ignored; items failing validation (missing title,
  bad dates, unknown provider) are dropped individually, never fatal.
- No auth header, no user identifier, no wallet data in the request.

## Editorial workflow (repo-side)

- Items live in `feed/feed.json` (or `apps/website/feed.json` if served
  with the site) with a JSON schema beside it.
- Contributor guide section: how to propose an item (template with all
  required fields), verification checklist (open source link, confirm
  dates/ratios/eligibility, write original summary), review SLA.
- CI job validates schema, summary word count, date sanity, provider IDs
  against the catalog, and duplicate IDs.
- Corrections: edit the item, bump `verifiedAt`, add `correctionNote`;
  never silently change a ratio or end date.

## Notifications (phase 3, depends on issue #9)

- Saving an item with `endsAt` offers a reminder 3 days and 1 day before
  the end date, 09:00 local, using the same local-notification planner
  as expiry reminders.
- Notification tap deep-links to the article; ended items cancel pending
  reminders.

## Testing

- Unit: matching (held/not-held/multi-provider), ordering (deadline vs
  recency), expiry boundaries (today, tomorrow, month/year), search,
  payload validation dropping bad items, schema-version guard.
- Fixture payloads in tests only; production build must not bundle
  `FEED_ITEMS` fixtures.
- Manual: offline first launch, offline with cache, pull-to-refresh,
  guest vs signed-in For You, saved item ending, large text/screen
  reader on list and article, both themes vs design references.

## Rollout

1. Land schema + client module behind existing Feed UI; ship with a
   small set of real, verified items.
2. Publish contributor guide; announce item PRs as a contribution path.
3. Add saved-offer reminders after issue #9 lands.
4. Reassess Supabase delivery and card-swipe mode only with real usage
   and volume data.

## Decisions still open

See "Open decisions for Ashish" in the analysis above. Implementation
should not start phase 1 until format and delivery (static JSON vs
Supabase) are confirmed.

# Supabase design for the feed

This section supersedes the "static JSON first" recommendation above:
the feed will be served from Supabase, alongside the existing wallet
tables, so publishing does not need a website deploy and scheduling /
archiving are first-class. The client design (on-device matching,
caching, ordering) is unchanged; only the transport changes.

## Table: `public.feed_items`

Schema design only — no migration is included in this change. When
implementation starts, this becomes
`supabase/migrations/<timestamp>_feed_items.sql` following the existing
migration conventions. Indicative DDL:

```sql
create table public.feed_items (
  id text primary key,              -- stable slug
  kind text not null,               -- transfer-bonus|devaluation|offer|policy|card-benefit|award-note
  title text not null,
  summary text not null,            -- <= 60 words, stands alone
  body jsonb not null,              -- array of 1-8 paragraph strings
  provider_ids text[] not null,     -- catalog ProviderIds only
  provider_name text not null,
  tag text not null,
  published_at date not null,
  ends_at date,                     -- >= published_at
  verified_at date not null,
  source_url text not null,         -- https only
  source_name text not null,
  art_type text not null default 'route',
  card_label text,
  transfer_note text,
  correction_note text,
  status text not null default 'draft',  -- draft|published|archived
  schema_version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()  -- trigger-maintained
);
-- indexes: (published_at desc), (ends_at), GIN(provider_ids),
-- all partial on status = 'published'
-- RLS: enable; revoke all from public/anon/authenticated;
-- grant select to anon, authenticated;
-- policy: select using (status = 'published'); no client write policies
```

Columns mirror `FeedItemV1` one-to-one: `id` (stable slug, primary key),
`kind`, `title`, `summary`, `body` (jsonb array of paragraph strings),
`provider_ids` (text array, catalog IDs only), `provider_name`, `tag`,
`published_at`, `ends_at`, `verified_at`, `source_url`, `source_name`,
`art_type`, `card_label`, `transfer_note`, `correction_note`,
`status` (`draft | published | archived`), `schema_version`,
`created_at`, `updated_at` (trigger-maintained).

Integrity is enforced in the database, not just the client: check
constraints on kind/art_type/status enums, title/summary length,
provider IDs being a subset of the catalog, `ends_at >= published_at`,
`source_url` being HTTPS, and body being a 1–8 element JSON array.
Indexes: published items by `published_at desc`, by `ends_at`, and a GIN
index on `provider_ids` (for future server-side filtering if ever
needed; phase 1 matching stays on-device).

## Access model (RLS)

- Row Level Security enabled; all privileges revoked from `public`,
  `anon` and `authenticated`, then `SELECT` granted back to `anon` and
  `authenticated`.
- One policy: `feed_items_public_read_published` — clients may read rows
  where `status = 'published'` only. Drafts and archived items are
  invisible to clients, including signed-in users.
- No INSERT/UPDATE/DELETE policies for client roles. Publishing happens
  outside the app: Supabase dashboard/SQL editor, or a maintainer script
  using the service-role key from a trusted environment. The
  service-role key must never ship in the app or website.
- Because reads are public and identical for everyone, the app can fetch
  the feed before sign-in (guest mode included) and the request carries
  no user identity or wallet data. This preserves the privacy property
  that the server cannot learn a user's portfolio from feed traffic.

## Client query

```ts
const { data, error } = await supabase
  .from('feed_items')
  .select('*')
  .eq('status', 'published')          // belt and braces; RLS enforces it
  .order('published_at', { ascending: false })
  .limit(100);
```

- Map snake_case rows to `FeedItemV1` in `feedClient.ts`; validate and
  drop malformed rows individually (defence in depth behind DB checks).
- Cache the mapped payload with `fetchedAt` exactly as designed above;
  offline/failure serves cache. Throttle automatic fetches to 15 min.
- Volume is tiny (a few items/week, each <2 KB), so fetching the latest
  100 published items whole is fine; no pagination needed in phase 1.
  Revisit with cursor pagination only if the archive grows large.

## Publishing workflow

1. Draft item (maintainer or agent-assisted) with source link.
2. Verify against the source: dates, ratios, eligibility.
3. Insert as `draft`, review in dashboard, flip to `published` with
   `published_at`/`verified_at` set.
4. Corrections: update the row, set `correction_note`, bump
   `verified_at`; `updated_at` trigger records the change. Clients pick
   it up on next fetch; cached copies refresh within the throttle window.
5. Expiry: clients hide items past `ends_at` from Latest/For You
   automatically; maintainers periodically flip old items to `archived`
   to keep the published set small. Optional `pg_cron` job can archive
   items 90 days after `ends_at` — add only if manual archiving lapses.

Community contributions: contributors propose items as GitHub issues or
PRs against a template; a maintainer verifies and inserts. Direct
community writes to the table are not planned.

## What is deliberately not in Supabase

- **Saved items / read state:** stays in the local persisted wallet
  (`savedFeedIds`), scoped per user on-device. No server table, so no
  reading-habit data leaves the device. Revisit only for cross-device
  sync of saved items, as an explicit opt-in.
- **Analytics:** no per-user read tracking. If aggregate counts are ever
  needed, they must be anonymous counters, not event logs tied to users.
- **Images:** `art_type` artwork ships in the app; no Storage bucket, no
  hotlinked third-party images. If item images arrive later, use a
  public Storage bucket with maintainer-only writes and original/
  licensed artwork only.
- **Realtime:** not needed at this cadence; fetch-on-open is enough.

## Environments and rollout

- Apply the migration locally first (`supabase db reset` / local stack),
  seed 3–5 real verified items as drafts, verify RLS with anon and
  authenticated keys (drafts invisible, writes rejected).
- Then apply to the hosted project (Mumbai, `ap-south-1`, consistent
  with the wallet backend decision) and publish the seed items.
- Ship client fetch behind the existing Feed UI; keep fixtures only in
  tests. Rollback is flipping items to `archived` — the app shows its
  empty state, no release needed.

## Supabase services: what we use and what we don't

| Service | Use for feed? | Why |
| --- | --- | --- |
| Postgres | Yes | `feed_items` table, constraints, indexes |
| Row Level Security | Yes | Public read of published rows; drafts hidden; no client writes |
| Data API (PostgREST) | Yes | App reads via supabase-js `.from('feed_items')` |
| Auth | Not for feed reads | Feed is public; guest mode works. Existing Google auth remains for the wallet only |
| Edge Functions | No (phase 1) | No server logic needed; revisit for publish validation or digest generation |
| Realtime | No | Cadence is weekly; fetch-on-open is enough |
| Storage | No | Artwork ships in-app; no item images, no hotlinking |
| pg_cron | Optional later | Auto-archive items 90 days after `ends_at` if manual archiving lapses |
| pgmq / queues | No | Nothing asynchronous in phase 1 |
| Vector / AI features | No | Matching is a provider-ID join on-device |

Region: same hosted project as the wallet (Mumbai, `ap-south-1`).
Cost impact: negligible — one small table, public reads, tiny payloads;
well within existing plan limits.
