import test from 'node:test';
import assert from 'node:assert/strict';
import { FEED_CATEGORIES, FEED_IMAGES, FEED_METADATA, filterFeed, imageChoices, resolveFeedImage } from '../data/feedCatalog';
import { FEED_ITEMS } from '../data/fixtures';

test('search matches featured, summary, tag and program regardless of case', () => {
  const find = (query: string) => filterFeed(FEED_ITEMS, { query, view: 'latest' }).map(x => x.id);
  assert.ok(find('maharaja club').includes('feed-hdfc-ai')); // featured and tag
  assert.ok(find('participating properties').includes('feed-marriott-weekend')); // summary
  assert.ok(find('SINGAPORE').includes('feed-krisflyer-bom-sin')); // provider
  assert.ok(find('  EDGE   MILES ').includes('feed-axis-edge'));
  assert.deepEqual(find('unlikely no results'), []);
});
test('view, query and category are combined, not short-circuited', () => {
  assert.deepEqual(filterFeed(FEED_ITEMS, { query:'edge', view:'for-you' }), []);
  assert.deepEqual(filterFeed(FEED_ITEMS, { query:'infinia', category:'hotels', view:'latest' }), []);
  assert.deepEqual(filterFeed(FEED_ITEMS, { query:'infinia', category:'transfers', view:'for-you' }).map(x => x.id), ['feed-hdfc-ai']);
});
test('each story has a curated image, at least two per category, and deterministic fallback', () => {
  assert.equal(new Set(FEED_IMAGES.map(x => x.id)).size, FEED_IMAGES.length);
  for (const category of FEED_CATEGORIES) assert.ok(imageChoices(category).length >= 2);
  for (const story of FEED_ITEMS) {
    const meta = FEED_METADATA[story.id]; assert.ok(meta);
    assert.equal(resolveFeedImage(meta.category, meta.imageId).id, meta.imageId);
  }
  assert.equal(resolveFeedImage('hotels', 'transfer-plane').id, imageChoices('hotels')[0]?.id);
  assert.equal(resolveFeedImage('cards', 'missing').id, imageChoices('cards')[0]?.id);
});
