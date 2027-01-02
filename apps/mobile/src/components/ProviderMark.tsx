import { Image, StyleSheet, Text, View } from 'react-native';
import { PROVIDER_ICONS, PROVIDER_MARK_PADDED } from '../data/assets';
import type { ProviderId } from '../types/wallet';

interface ProviderMarkProps {
  providerId: ProviderId;
  programName?: string;
  size?: number;
}

export function ProviderMark({
  providerId,
  programName = '',
  size = 36,
}: ProviderMarkProps) {
  const borderRadius = Math.round(size * 0.28);

  if (providerId === 'custom') {
    const initials =
      programName
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((part) => part[0]?.toUpperCase() ?? '')
        .join('') || 'LM';

    return (
      <View
        style={[
          styles.customTile,
          {
            width: size,
            height: size,
            borderRadius,
          },
        ]}
      >
        <Text
          style={[
            styles.customText,
            { fontSize: Math.max(11, Math.round(size * 0.36)) },
          ]}
        >
          {initials}
        </Text>
      </View>
    );
  }

  const padded = Boolean(PROVIDER_MARK_PADDED[providerId]);
  const padding = padded ? Math.round(size * 0.16) : 0;

  return (
    <View
      style={[
        styles.wrapper,
        {
          width: size,
          height: size,
          borderRadius,
          padding,
        },
      ]}
    >
      <Image
        source={PROVIDER_ICONS[providerId]}
        style={[styles.image, !padded && { borderRadius }]}
        resizeMode="contain"
        accessibilityIgnoresInvertColors
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    backgroundColor: '#FFFFFF',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(18, 46, 69, 0.12)',
  },
  image: {
    width: '100%',
    height: '100%',
  },
  customTile: {
    backgroundColor: '#113D37',
    borderWidth: 1,
    borderColor: 'rgba(119, 241, 202, 0.28)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  customText: {
    color: '#9AF5D4',
    fontWeight: '700',
    letterSpacing: -0.3,
  },
});
