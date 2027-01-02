import { StyleSheet, Text, View } from 'react-native';
import { resolvePartnerTierBadge } from '../loyalty-accounts/registry';
import type { PartnerTierIconKind } from '../loyalty-accounts/types';
import { useWallet } from '../state/WalletContext';
import { FONT_FAMILY } from '../theme/tokens';
import type { ProviderId } from '../types/wallet';
import {
  BadgeCheckIcon,
  TierCrownIcon,
  TierDiamondIcon,
  TierStarIcon,
  TierWingIcon,
} from './Icons';

export function TierBadgeIcon({
  icon,
  color,
  size,
}: {
  icon: PartnerTierIconKind;
  color: string;
  size: number;
}) {
  switch (icon) {
    case 'feather-wing':
      return <TierWingIcon color={color} size={size} />;
    case 'crest-star':
      return <TierStarIcon color={color} size={size} />;
    case 'crown-crest':
      return <TierCrownIcon color={color} size={size} />;
    case 'diamond-crest':
      return <TierDiamondIcon color={color} size={size} />;
    case 'badge-check':
    default:
      return <BadgeCheckIcon color={color} size={size} />;
  }
}

interface TierBadgeProps {
  providerId: ProviderId;
  tier?: string | null;
  size?: 'sm' | 'md';
}

export function TierBadge({ providerId, tier, size = 'sm' }: TierBadgeProps) {
  const { palette, resolvedTheme } = useWallet();
  const badge = resolvePartnerTierBadge(providerId, tier, resolvedTheme);
  if (!badge) return null;

  const colors = badge.colors ?? {
    bg: palette.tint,
    text: palette.accent,
    border: palette.border,
  };
  const isSmall = size === 'sm';

  return (
    <View
      accessible
      accessibilityLabel={`Membership tier ${badge.label}`}
      style={[
        styles.pill,
        isSmall ? styles.pillSm : styles.pillMd,
        {
          backgroundColor: colors.bg,
          borderColor: colors.border,
        },
      ]}
    >
      <TierBadgeIcon
        icon={badge.icon}
        color={colors.text}
        size={isSmall ? 11.5 : 13}
      />
      <Text
        style={[
          styles.label,
          isSmall ? styles.labelSm : styles.labelMd,
          { color: colors.text },
        ]}
        numberOfLines={1}
      >
        {badge.label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 999,
    borderWidth: 1,
    flexShrink: 0,
  },
  pillSm: {
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 2.5,
  },
  pillMd: {
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  label: {
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  labelSm: {
    fontSize: 11,
  },
  labelMd: {
    fontSize: 12,
  },
});
