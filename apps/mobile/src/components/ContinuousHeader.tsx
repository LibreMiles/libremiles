import React from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { BRAND_HEADER_ICON } from '../data/assets';
import { useWallet } from '../state/WalletContext';
import { FONT_FAMILY } from '../theme/tokens';
import { isDebugModeEnabled } from '../utils/debugLog';
import { DebugHeaderButton } from './DebugDiagnosticsPanel';
import { ChevronLeftIcon, PlusIcon } from './Icons';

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
  const modeLabel = isGuestMode ? 'GUEST DEMO' : 'PERSONAL';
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

      {/* Top Navigation Strip */}
      <View style={styles.topBar}>
        {onBack ? (
          <Pressable
            onPress={onBack}
            accessibilityRole="button"
            accessibilityLabel={backLabel || 'Back'}
            style={({ pressed }) => [styles.backBtn, pressed && { opacity: 0.7 }]}
          >
            <ChevronLeftIcon color="#EDF6FF" size={18} />
            <Text style={styles.backText}>{backLabel || 'Back'}</Text>
          </Pressable>
        ) : (
          <View style={styles.brandRow}>
            <Image source={BRAND_HEADER_ICON} style={styles.logo} resizeMode="contain" />
            <Text style={styles.brandText} numberOfLines={1}>
              {title}
            </Text>
            {isGuestMode ? (
              <View style={styles.modePill}>
                <Text style={styles.modeText}>{modeLabel}</Text>
              </View>
            ) : null}
          </View>
        )}

        {onBack ? (
          rightHeaderSlot ??
          (isGuestMode ? (
            <View style={styles.modePill}>
              <Text style={styles.modeText}>{modeLabel}</Text>
            </View>
          ) : null)
        ) : canShowAdd || isDebugModeEnabled() ? (
          <View style={styles.topRightActions}>
            <DebugHeaderButton />
            {canShowAdd && onAddPress ? (
              <Pressable
                onPress={onAddPress}
                accessibilityRole="button"
                accessibilityLabel="Add account"
                style={({ pressed }) => [styles.addButton, pressed && { opacity: 0.75 }]}
              >
                <PlusIcon color="#FFFFFF" size={18} />
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </View>

      {/* Title / Subtitle Block */}
      {onBack ? (
        <View style={[styles.titleBlock, compactBottom && styles.titleBlockCompact]}>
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
        <View style={[styles.titleBlock, compactBottom && styles.titleBlockCompact]}>
          <View style={styles.titleRow}>
            {subtitle ? <Text style={[styles.subtitle, styles.subtitleFlush]}>{subtitle}</Text> : <View />}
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
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 1,
  },
  logo: {
    width: 34,
    height: 34,
  },
  brandText: {
    color: '#FFFFFF',
    fontSize: 19,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: -0.9,
    flexShrink: 1,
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
  modePill: {
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.42)',
    borderRadius: 7,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  modeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: 0.65,
  },
  topRightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  addButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
    alignItems: 'center',
    justifyContent: 'center',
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
