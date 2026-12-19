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
