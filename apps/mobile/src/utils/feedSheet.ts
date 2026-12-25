export type FeedDetent = 'raised' | 'lowered';

const MASS = 0.9;
const STIFFNESS = 360;
const FREQUENCY = Math.sqrt(STIFFNESS / MASS);

export function feedSheetSpring(toValue: number, fromValue: number, gestureVelocity = 0) {
  const remaining = toValue - fromValue;
  // PanResponder reports points/ms; the spring expects points/s. Carry only
  // motion towards the chosen stop, and cap it so a short release cannot overshoot.
  const towardsTarget = Number.isFinite(gestureVelocity)
    ? Math.max(0, gestureVelocity * 1000 * Math.sign(remaining))
    : 0;
  return {
    toValue,
    velocity: Math.sign(remaining) * Math.min(towardsTarget, Math.abs(remaining) * FREQUENCY, 1200) || 0,
    stiffness: STIFFNESS,
    damping: 2 * Math.sqrt(STIFFNESS * MASS),
    mass: MASS,
    overshootClamping: true,
    restDisplacementThreshold: 0.2,
    restSpeedThreshold: 3,
    isInteraction: false,
    useNativeDriver: false, // The sheet's layout still uses its existing top/bottom anchors.
  };
}

export function nextFeedDetent(
  top: number,
  velocity: number,
  bounds: { raised: number; lowered: number },
): FeedDetent {
  if (velocity < -0.35) return 'raised';
  if (velocity > 0.35) return 'lowered';
  return top < (bounds.raised + bounds.lowered) / 2 ? 'raised' : 'lowered';
}
