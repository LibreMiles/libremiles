# LibreMiles Feed: high-level design

Status: consolidated design (merges `docs/feed-design` and `docs/feed-analysis`, 2026-12-19), not approved for implementation. Design only — no code, schema migration or service changes are part of this document set.
Scope: mobile news and offers for miles and points, separate from wallet sync
Companion: [low-level design](feed-low-level-design.md)

## Decision

Use **Inshorts-length briefs in a scrollable list**, with a canonical detail screen when a story needs more context. Do not start with a swipe-only reader or a standalone long-form newsroom. Every item should answer: **What changed? Who is affected? What should I do, and by when?** The title, brief, eligibility caveat and deadline must stand on their own. Users tap for instructions, exceptions and official terms, not to find the catch.

LibreMiles already has a [Feed tab design](mobile.md) and a [fixture-backed guest Feed screen](../apps/mobile/src/screens/FeedScreen.tsx). The signed-in screen in the reviewed baseline is a placeholder. Reuse the route, theme, provider marks and the strongest parts of the existing card/detail design. Do not copy synthetic heroes, sample content or preassigned For You categories into live mode.

## Alternatives

| Option | Best use | Cost or trade-off | Decision |
| --- | --- | --- | --- |
| Full-screen swipe briefs | High-volume casual discovery | Slow to compare deadlines and programs, gesture-only navigation risk, editorial density required; images increase production and rights burden | Not v1 |
| Short articles only | Rules and changes that need context | More writing/review time; each new item costs a tap to understand; browsing a few programs is harder | Use only as optional detail |
| Brief list and optional short article | Quick scan plus enough context for irreversible actions | Requires a structured editorial template and stable story links | Recommended |
| Bare outbound link list | Very cheap first prototype | Little value over newsletters; users still have to read eligibility and dates elsewhere | Use as research input, not the product |

Inshorts’ [own explanation](https://blog.inshorts.com/2015/07/09/news-in-shorts-raises-20m-from-tiger-global/) supports the brief-plus-source pattern; it does not establish that swipe navigation will work for LibreMiles. The product bet is to **reduce the effort of acting on verified miles updates**, not maximize time spent scrolling.

## Product experience

- **Latest** is the default, with restrained filter chips (program, type). Start with program changes, points transfer bonuses, and material earn/redeem changes. Cover a small set of relevant programs based on content supply; Air India Maharaja Club and IndiGo BluChip are sensible pilot sources, not a commitment to launch breadth. Add card/hotel programs only where an editor can reliably verify terms.
- **Brief:** headline, program and type, 40–70 words as a guideline, main eligibility caveat, date/cutoff if known, and source label. Display “targeted” if the publisher says so. Do not suggest you know the reader personally qualifies. An offer with no validated material terms stays in draft.
- **Detail:** approximately 150–300 words when warranted, not a quota. Lead with the change, show before/after where known, list who qualifies, action required, deadline(s), exclusions, and primary source links. A simple item can use the same detail route with only the brief and source. Back restores the filter and scroll position.
- **Example (synthetic):** “Program A: 20% transfer bonus for eligible Card B holders.” Card includes “Register before transferring; only completed transfers qualify.” Details show confirmed registration and transfer cutoffs, time zone, exclusions and actual terms links. If a notice only gives a calendar date, show that date without inventing a cutoff time.
- **For You** is a follow-up, not a v1 gate. Reorder the same public stories locally based on explicit follows and, if approved, a bounded set of local catalog provider IDs from the wallet. Never ask the server to rank using private wallet records. With no relevant providers, use Latest with an explanation. Existing bookmarks, search and notification flows are not part of the first migration or rollout.
- Guests and signed-in readers see the same verified catalog. In an explicitly labelled demo mode, fixtures stay in a separate namespace/cache. Never silently substitute samples for a failed live request.

## System boundaries

```mermaid
flowchart LR
    A[Official program terms and announcements] --> B[Editor creates original brief]
    B --> C[Reviewer verifies facts and links]
    C --> D[Editor publishes in one database transaction]
    D --> E[Shared published catalog and read API]
    E --> F[Mobile Feed and local cache]
    G[Local follows or catalog provider IDs] --> H[Optional ranking on device]
    H --> F
```

Use the existing mobile stack and a shared Supabase/Postgres feed catalog. No dependence on wallet sync rollout, no joins to wallet tables, no loyalty credential handling, no privileged key in a client, and no per-reader content table. Content reads need no user identifier. Editorial write access is separate from wallet identity. No scraping, unreviewed AI publishing, alerts, or external newsroom integration in the pilot. Text and restrained provider marks first; only use original or licensed media if added later.

## Content operations

- Start with official notices (examples: [Maharaja Club updates](https://www.airindia.com/in/en/maharaja-club/updates.html), [official offers](https://www.airindia.com/in/en/maharaja-club/special-offers.html), [IndiGo BluChip partners](https://www.goindigo.in/loyalty/partners.html)). Use third-party coverage for discovery, not as a substitute for missing terms. Link to the exact notice/terms and write original summaries; no copied articles or art. Verify permission before automating ingestion or reusing media.
- Admin creates a draft; a reviewer checks source, amounts, eligibility, deadlines and wording. Publish/correct/withdraw in place so links and IDs are stable. Treat a new promotion period as a distinct story, not an invisible rewrite of a prior offer.
- Separate effective date, signup/registration cutoff, transfer/booking cutoff and travel deadline. Display the primary action deadline on the card, label the others in detail, and check time zone/precision. If a date is ambiguous, don’t fabricate an instant. Keep old stories available via detail where appropriate, but do not market expired offers as active.
- Assign an editorial owner and a backup. Use a two-week manual pilot to determine actual coverage and maintenance effort before promising cadence or adding automation.

## Operating cost and alternatives

Start with a controlled editor workflow and small content volume. For planning only, six items a week at 15 minutes of source verification and writing plus 5 minutes of review each is about **two editorial hours a week**, before corrections. Time the pilot rather than treating this as a staffing estimate. A short-article-only workflow adds drafting and re-review every time terms change. Reserve that work for rule changes where detail prevents a bad decision.

A checked-in static JSON file is a viable prototype if editorial work is very infrequent, but publishing fixes or withdrawals through app releases is a bad fit for time-sensitive offers. A shared Supabase catalog keeps publication independent of app releases. An external CMS or automated syndication can wait until manual review and source maintenance demonstrably exceed available time.

## Delivery and signals

1. **Prototype:** verify card/detail comprehension with synthetic stories in existing UI. Include a targeted offer, a program change, a multi-program transfer, and an expired date-only offer.
2. **Pilot:** manual verification and published-only catalog in a non-production environment, then limited rollout behind a Feed flag. Latest + filters + detail + source links; no new auth requirement.
3. **Expand only if useful:** decide For You, new markets/programs and any user-approved analytics after the pilot. Don’t measure swipe depth as the main success metric.

Suggested pilot gates, not forecasts: at least four of five testers correctly identify the action, eligibility and cutoff for a sample offer; no seeded expired offer looks active; every pilot item has a checked official source; the editor can correct or withdraw an item without app redeploy. Track editorial minutes, correction lag and useful source opens only if approved; don’t log member identifiers, wallet balances, or individual eligibility.

Open decisions: pilot audience and program shortlist, editorial owner/backup, final release cohort, and whether we need any telemetry. See the [low-level design](feed-low-level-design.md) for schema, reads, cache, permissions, tests and rollback.


## Why this feed is different from general news

- **Volume is low.** Miles news that matters to Indian users — transfer
  bonuses, devaluations, expiry-policy changes, card benefit changes,
  award availability notes — is a handful of items per week, not hundreds
  per day. A swipe stack that runs out after four cards feels broken; a
  briefing list of five verified items feels complete.
- **Relevance is personal and knowable on-device.** The app already knows
  which programs the user holds. Matching items to held programs locally
  means the server never learns the user's portfolio — a headline privacy
  property, consistent with the product positioning.
- **Items have deadlines.** Offers end, devaluations take effect. This is
  a set of dated alerts more than news; deadline accuracy and ordering
  matter more than recency alone.
- **Accuracy is trust-critical.** A wrong transfer ratio or end date can
  cost real money/points. Every item needs a source link, a verified
  date and a correction path.
- **Copyright.** Republishing other sites' articles is not an option.
  Short original summaries in our own words with a link to the source are
  the safe and honest format.

## Content supply

Format is the easy part; a sustainable, accurate supply is the feature.
In recommended order:

1. **Curated editorial (launch).** A maintainer writes items from official
   program/bank pages. Original summary, source URL, verified date, end
   date. A few items per week is enough if every item is relevant.
2. **Community contributions.** LibreMiles is open source: contributors
   propose items via GitHub issue/PR template; a maintainer verifies
   against the source before publishing. This distributes monitoring
   work and is a differentiator closed competitors cannot copy easily.
   Contributors never write to the database directly.
3. **Assisted monitoring, human publishing.** Watch official offer pages
   and RSS feeds; an agent/script drafts an item; a human verifies and
   publishes. Never auto-publish scraped or AI-written items.
4. **Not recommended:** scraping/republishing blog content or a general
   news API — wrong licence, wrong relevance, wrong trust model.

## For You: settled position

Latest + filters ship first. For You is **not a v1 gate**, but the design
reserves it as a local reordering of the same public catalog (stable
partition by matching local catalog provider IDs, chronological within
partitions), so it can land in the same or the next release without
server changes. It must never send wallet data to the server, and with
no relevant providers it falls back to Latest with an explanation.
Whether For You should also include programs the user can transfer
*into* (holds HDFC, item about KrisFlyer) depends on transfer-partner
data (issue #12) and is deferred.

## Saved items, search and notifications

- Saved/bookmarked items and search are client features over the fetched
  catalog; saved state stays in the local persisted wallet, scoped per
  user on-device. No server table for saved/read state, so no
  reading-habit data leaves the device.
- Notifications are phase 3 and depend on the expiry-reminder
  infrastructure (issue #9): saving an item with a primary deadline may
  offer a local reminder before it; notification tap deep-links to the
  detail. No push marketing.

## Ads and trust rules

- No tracking SDKs. If ads arrive on the free tier, feed ads must be
  contextual, clearly labelled and capped; the ad-free tier removes
  them. Ads never influence editorial ordering.
- Every item shows source and verified date. Corrections update in place
  with a correction note. Disclaimer copy: offers change; confirm on the
  provider's site before transferring points.
