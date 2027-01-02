import {
  feedKeyboardInset,
  feedSheetSpring,
  nextFeedDetent,
} from '../utils/feedSheet';

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FEED_CATEGORIES,
  FEED_IMAGES,
  FEED_METADATA,
  filterFeed,
  imageChoices,
  resolveFeedImage,
} from '../data/feedCatalog';
import { FEED_ITEMS } from '../data/fixtures';
import { needsTextReflow, wrapGroupedNumber } from '../utils/readableText';

test('search matches featured, summary, tag and program regardless of case', () => {
  const find = (query: string) =>
    filterFeed(FEED_ITEMS, { query, view: 'latest' }).map((x) => x.id);
  assert.ok(find('maharaja club').includes('feed-air-india-bonus')); // featured and tag
  assert.ok(find('participating properties').includes('feed-marriott-weekend')); // summary
  assert.ok(find('SINGAPORE').includes('feed-krisflyer-bom-sin')); // provider
  assert.ok(find('  AVIOS ').includes('feed-qatar-avios'));
  assert.deepEqual(find('unlikely no results'), []);
});
test('view, query and category are combined, not short-circuited', () => {
  assert.deepEqual(
    filterFeed(FEED_ITEMS, { query: 'avios', view: 'for-you' }),
    [],
  );
  assert.deepEqual(
    filterFeed(FEED_ITEMS, {
      query: 'maharaja',
      category: 'hotels',
      view: 'latest',
    }),
    [],
  );
  assert.deepEqual(
    filterFeed(FEED_ITEMS, {
      query: 'maharaja',
      category: 'transfers',
      view: 'for-you',
    }).map((x) => x.id),
    ['feed-air-india-bonus'],
  );
});
test('each story has a curated image, at least two per category, and deterministic fallback', () => {
  assert.equal(new Set(FEED_IMAGES.map((x) => x.id)).size, FEED_IMAGES.length);
  for (const category of FEED_CATEGORIES)
    assert.ok(imageChoices(category).length >= 2);
  for (const story of FEED_ITEMS) {
    const meta = FEED_METADATA[story.id];
    assert.ok(meta);
    assert.equal(
      resolveFeedImage(meta.category, meta.imageId).id,
      meta.imageId,
    );
  }
  assert.equal(
    resolveFeedImage('hotels', 'transfer-plane').id,
    imageChoices('hotels')[0]?.id,
  );
  assert.equal(
    resolveFeedImage('cards', 'missing').id,
    imageChoices('cards')[0]?.id,
  );
});

test('sheet drag snaps by direction for flicks and by midpoint for slow releases', () => {
  const bounds = { raised: 150, lowered: 420 };
  assert.equal(nextFeedDetent(350, -0.65, bounds), 'raised');
  assert.equal(nextFeedDetent(200, 0.65, bounds), 'lowered');
  assert.equal(nextFeedDetent(220, -0.05, bounds), 'raised');
  assert.equal(nextFeedDetent(340, 0.05, bounds), 'lowered');
});

test('sheet snap carries velocity only toward the selected stop and never overshoots it', () => {
  assert.equal(feedSheetSpring(104, 250, -0.45).velocity, -450);
  assert.equal(feedSheetSpring(373, 200, 0.6).velocity, 600);
  assert.equal(feedSheetSpring(104, 250, 0.3).velocity, 0);
  assert.equal(feedSheetSpring(104, 104, -2).velocity, 0);
  assert.equal(feedSheetSpring(104, 250, NaN).velocity, 0);
  assert.equal(feedSheetSpring(104, 250, -8).velocity, -1200);
  assert.equal(feedSheetSpring(104, 108, -2).velocity, -80);
  const spring = feedSheetSpring(104, 250);
  assert.equal(spring.toValue, 104);
  assert.equal(spring.damping ** 2, 4 * spring.mass * spring.stiffness);
  assert.equal(spring.overshootClamping, true);
});

test('keyboard inset follows overlap but ignores hidden and cross-fade frames', () => {
  assert.equal(feedKeyboardInset(874, 572, 302), 302);
  assert.equal(feedKeyboardInset(874, 812, 96), 62);
  assert.equal(feedKeyboardInset(874, 874, 302), 0);
  assert.equal(feedKeyboardInset(874, 0, 0), 0);
  assert.equal(feedKeyboardInset(874, NaN, 302), 0);
});

test('large-text reflow keeps standard sizes and adds break opportunities without losing grouped digits', () => {
  assert.equal(needsTextReflow(1), false);
  assert.equal(needsTextReflow(2.8), true);
  assert.equal(wrapGroupedNumber('₹3,12,100'), '₹3,\u200B12,\u200B100');
  assert.equal(wrapGroupedNumber('0'), '0');
});
