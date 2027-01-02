import type React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useWallet } from '../state/WalletContext';
import { FONT_FAMILY } from '../theme/tokens';
import { ChevronLeftIcon } from './Icons';
import { TabScreenHeader } from './TabScreenHeader';

interface ContinuousHeaderProps {
  topInset: number;
  title: string;
  subtitle?: string;
  backLabel?: string;
  onBack?: () => void;
  showAdd?: boolean;
  onAddPress?: () => void;
  rightActionLabel?: string;
  onRightActionPress?: () => void;
  rightHeaderSlot?: React.ReactNode;
  compactBottom?: boolean;
  seamlessSheet?: boolean;
}

export function ContinuousHeader({
  topInset,
  title,
  subtitle,
  backLabel,
  onBack,
  showAdd = false,
  onAddPress,
  rightActionLabel,
  onRightActionPress,
  rightHeaderSlot,
  compactBottom = false,
  seamlessSheet = false,
}: ContinuousHeaderProps) {
  const { palette, isGuestMode } = useWallet();
  const canShowAdd = showAdd && !isGuestMode && Boolean(onAddPress);

  return (
    <View style={[styles.container, { paddingTop: topInset }]}>
      <LinearGradient
        colors={
          seamlessSheet
            ? [palette.skyTop, palette.skyBottom]
            : [palette.skyTop, palette.skyBottom, palette.skyBottom, palette.bg]
        }
        locations={seamlessSheet ? [0, 1] : [0, 0.54, 0.78, 1]}
        style={StyleSheet.absoluteFill}
      />

      {onBack ? (
        <View style={styles.topBar}>
          <Pressable
            onPress={onBack}
            accessibilityRole="button"
            accessibilityLabel={backLabel || 'Back'}
            style={({ pressed }) => [
              styles.backBtn,
              pressed && { opacity: 0.7 },
            ]}
          >
            <ChevronLeftIcon color="#EDF6FF" size={18} />
            <Text style={styles.backText}>{backLabel || 'Back'}</Text>
          </Pressable>
          {rightHeaderSlot}
        </View>
      ) : (
        <TabScreenHeader
          title={title}
          showAdd={canShowAdd}
          onAddPress={onAddPress}
        />
      )}

      {/* Title / Subtitle Block */}
      {onBack ? (
        <View
          style={[styles.titleBlock, compactBottom && styles.titleBlockCompact]}
        >
          <View style={styles.titleRow}>
            <Text style={styles.title}>{title}</Text>
            {rightActionLabel && onRightActionPress ? (
              <Pressable
                onPress={onRightActionPress}
                accessibilityRole="button"
                style={({ pressed }) => [pressed && { opacity: 0.75 }]}
              >
                <Text style={styles.rightAction}>{rightActionLabel}</Text>
              </Pressable>
            ) : null}
          </View>
          {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
        </View>
      ) : subtitle || (rightActionLabel && onRightActionPress) ? (
        <View
          style={[styles.titleBlock, compactBottom && styles.titleBlockCompact]}
        >
          <View style={styles.titleRow}>
            {subtitle ? (
              <Text style={[styles.subtitle, styles.subtitleFlush]}>
                {subtitle}
              </Text>
            ) : (
              <View />
            )}
            {rightActionLabel && onRightActionPress ? (
              <Pressable
                onPress={onRightActionPress}
                accessibilityRole="button"
                style={({ pressed }) => [pressed && { opacity: 0.75 }]}
              >
                <Text style={styles.rightAction}>{rightActionLabel}</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      ) : (
        <View style={styles.topLevelSpacer} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    overflow: 'hidden',
  },
  topBar: {
    height: 60,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 44,
    paddingRight: 8,
  },
  backText: {
    color: '#EDF6FF',
    fontSize: 14,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  titleBlock: {
    paddingHorizontal: 18,
    paddingTop: 4,
    paddingBottom: 38,
  },
  titleBlockCompact: {
    paddingBottom: 34,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  title: {
    color: '#FFFFFF',
    fontSize: 30,
    lineHeight: 35,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: -1.3,
    flexShrink: 1,
  },
  rightAction: {
    color: '#ADFFDF',
    fontSize: 14,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  subtitle: {
    color: '#DCF6FA',
    fontSize: 13.5,
    lineHeight: 20,
    fontFamily: FONT_FAMILY.medium,
    fontWeight: '500',
    marginTop: 6,
    maxWidth: 320,
  },
  subtitleFlush: {
    marginTop: 0,
    flex: 1,
  },
  topLevelSpacer: {
    height: 28,
  },
});
