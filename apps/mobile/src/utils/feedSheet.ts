export type FeedDetent = 'raised' | 'lowered';

export function nextFeedDetent(
  top: number,
  velocity: number,
  bounds: { raised: number; lowered: number },
): FeedDetent {
  if (velocity < -0.35) return 'raised';
  if (velocity > 0.35) return 'lowered';
  return top < (bounds.raised + bounds.lowered) / 2 ? 'raised' : 'lowered';
}
