/** Guest demo only. Curated illustrations are authored in this repository; no remote URLs. */
export const FEED_CATEGORIES = [
  'transfers',
  'hotels',
  'cards',
  'guides',
] as const;
export type FeedCategory = (typeof FEED_CATEGORIES)[number];
export interface FeedImage {
  id: string;
  label: string;
  category: FeedCategory;
  color: string;
  glyph:
    | 'plane'
    | 'arrows'
    | 'hotel'
    | 'bed'
    | 'card'
    | 'lounge'
    | 'book'
    | 'route';
}
export const FEED_IMAGES: readonly FeedImage[] = [
  {
    id: 'transfer-plane',
    label: 'Plane',
    category: 'transfers',
    color: '#184F6B',
    glyph: 'plane',
  },
  {
    id: 'transfer-arrows',
    label: 'Transfer arrows',
    category: 'transfers',
    color: '#176A68',
    glyph: 'arrows',
  },
  {
    id: 'hotel-building',
    label: 'Hotel',
    category: 'hotels',
    color: '#A45A43',
    glyph: 'hotel',
  },
  {
    id: 'hotel-stay',
    label: 'Stay',
    category: 'hotels',
    color: '#6B7564',
    glyph: 'bed',
  },
  {
    id: 'card-rewards',
    label: 'Rewards card',
    category: 'cards',
    color: '#842A55',
    glyph: 'card',
  },
  {
    id: 'card-lounge',
    label: 'Lounge',
    category: 'cards',
    color: '#326780',
    glyph: 'lounge',
  },
  {
    id: 'guide-book',
    label: 'Guide',
    category: 'guides',
    color: '#346A72',
    glyph: 'book',
  },
  {
    id: 'guide-route',
    label: 'Route',
    category: 'guides',
    color: '#244870',
    glyph: 'route',
  },
];
export interface FeedMetadata {
  category: FeedCategory;
  tags: readonly string[];
  imageId: string;
}
export const FEED_METADATA: Readonly<Record<string, FeedMetadata>> = {
  'feed-air-india-bonus': {
    category: 'transfers',
    tags: ['transfer bonus', 'air india', 'maharaja club'],
    imageId: 'transfer-plane',
  },
  'feed-qatar-avios': {
    category: 'guides',
    tags: ['avios', 'qatar', 'award travel'],
    imageId: 'guide-route',
  },
  'feed-marriott-weekend': {
    category: 'hotels',
    tags: ['hotel', 'marriott', 'bonvoy', 'weekend'],
    imageId: 'hotel-building',
  },
  'feed-accor-weekend': {
    category: 'hotels',
    tags: ['hotel', 'accor', 'weekend'],
    imageId: 'hotel-stay',
  },
  'feed-krisflyer-bom-sin': {
    category: 'guides',
    tags: ['expiry', 'singapore', 'saver', 'award travel'],
    imageId: 'guide-route',
  },
};
export function imageChoices(category: FeedCategory): readonly FeedImage[] {
  return FEED_IMAGES.filter((image) => image.category === category);
}
/** Invalid or cross-category choices fall back to the first image of the requested category. */
export function resolveFeedImage(
  category: FeedCategory,
  imageId?: string,
): FeedImage {
  const choices = imageChoices(category);
  const selected = choices.find((image) => image.id === imageId);
  if (!choices[0]) throw new Error(`No illustration for ${category}`);
  return selected ?? choices[0];
}
export interface SearchableFeedItem {
  id: string;
  title: string;
  summary: string;
  providerName: string;
  providerId: string;
  tag: string;
  category: 'for-you' | 'latest';
}
const normalize = (value: string) =>
  value
    .normalize('NFKC')
    .toLocaleLowerCase('en-US')
    .replace(/\s+/g, ' ')
    .trim();
/** All search terms must match the local title, summary, provider, category or editorial tags. */
export function filterFeed<T extends SearchableFeedItem>(
  items: readonly T[],
  opts: {
    query: string;
    category?: FeedCategory | 'all';
    view: 'latest' | 'for-you';
  },
): T[] {
  const terms = normalize(opts.query).split(' ').filter(Boolean);
  return items.filter((item) => {
    const meta = FEED_METADATA[item.id];
    const matchesView =
      opts.view === 'latest' ||
      item.category === 'for-you' ||
      item.providerId === 'singapore-airlines' ||
      item.providerId === 'air-india';
    const matchesCategory =
      !opts.category ||
      opts.category === 'all' ||
      meta?.category === opts.category;
    const haystack = normalize(
      [
        item.title,
        item.summary,
        item.providerName,
        item.providerId,
        item.tag,
        meta?.category ?? '',
        ...(meta?.tags ?? []),
      ].join(' '),
    );
    return (
      matchesView &&
      matchesCategory &&
      terms.every((term) => haystack.includes(term))
    );
  });
}
