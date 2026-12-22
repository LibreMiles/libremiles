import React, { useEffect, useState } from 'react';
import {
  AccessibilityInfo,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import { BlurView } from 'expo-blur';
import {
  GlassView,
  isGlassEffectAPIAvailable,
  isLiquidGlassAvailable,
} from 'expo-glass-effect';
import { useWallet } from '../state/WalletContext';
import { FONT_FAMILY } from '../theme/tokens';
import { TabRoute } from '../types/wallet';
import {
  ExpiriesTabIcon,
  FeedTabIcon,
  WalletTabIcon,
} from './Icons';
import { ProfileAvatar } from './HeaderProfileButton';

interface BottomTabBarProps {
  bottomInset: number;
}

const TABS: { key: TabRoute; label: string }[] = [
  { key: 'wallet', label: 'Wallet' },
  { key: 'feed', label: 'Feed' },
  { key: 'expiries', label: 'Expiries' },
  { key: 'profile', label: 'Profile' },
];

export const FLOATING_TAB_BAR_HEIGHT = 64;

export function floatingTabBarClearance(bottomInset: number) {
  return FLOATING_TAB_BAR_HEIGHT + 20 + Math.max(10, bottomInset);
}

function canUseLiquidGlass() {
  if (Platform.OS !== 'ios') return false;
  try {
    return isGlassEffectAPIAvailable() && isLiquidGlassAvailable();
  } catch {
    return false;
  }
}

function readWebReduceTransparency() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-transparency: reduce)').matches;
}

function useReduceTransparency() {
  const [reduceTransparency, setReduceTransparency] = useState(
    Platform.OS === 'web' ? readWebReduceTransparency() : false
  );

  useEffect(() => {
    let active = true;
    const subscriptions: Array<{ remove: () => void }> = [];

    if (Platform.OS === 'web') {
      setReduceTransparency(readWebReduceTransparency());
      if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
        const media = window.matchMedia('(prefers-reduced-transparency: reduce)');
        const onChange = (event: MediaQueryListEvent) => {
          if (active) setReduceTransparency(event.matches);
        };
        media.addEventListener('change', onChange);
        subscriptions.push({
          remove: () => media.removeEventListener('change', onChange),
        });
      }
    } else if (typeof AccessibilityInfo.isReduceTransparencyEnabled === 'function') {
      AccessibilityInfo.isReduceTransparencyEnabled()
        .then((enabled) => {
          if (active) setReduceTransparency(enabled);
        })
        .catch(() => {});

      try {
        subscriptions.push(
          AccessibilityInfo.addEventListener(
            'reduceTransparencyChanged',
            setReduceTransparency
          )
        );
      } catch {
        // Older runtimes may not emit this event.
      }
    }

    return () => {
      active = false;
      subscriptions.forEach((subscription) => subscription.remove());
    };
  }, []);

  return reduceTransparency;
}

export function BottomTabBar({ bottomInset }: BottomTabBarProps) {
  const { activeTab, setActiveTab, palette } = useWallet();
  const isDark = palette.mode === 'dark';
  const reduceTransparency = useReduceTransparency();
  const useLiquidGlass = canUseLiquidGlass() && !reduceTransparency;

  const tabs = TABS.map((tab) => {
    const active = activeTab === tab.key;
    const color = active ? palette.accent : palette.dim;

    return (
      <Pressable
        key={tab.key}
        onPress={() => setActiveTab(tab.key)}
        accessibilityRole="tab"
        accessibilityLabel={tab.label}
        accessibilityState={{ selected: active }}
        style={({ pressed }) => [styles.tab, pressed && { opacity: 0.72 }]}
      >
        <View style={styles.iconSlot} accessible={false}>
          {tab.key === 'wallet' && <WalletTabIcon color={color} size={22} />}
          {tab.key === 'feed' && <FeedTabIcon color={color} size={22} />}
          {tab.key === 'expiries' && <ExpiriesTabIcon color={color} size={22} />}
          {tab.key === 'profile' && <ProfileAvatar variant="tab" size={26} selected={active} />}
        </View>
        <Text
          numberOfLines={1}
          style={[
            styles.label,
            {
              color,
              fontFamily: active ? FONT_FAMILY.bold : FONT_FAMILY.medium,
              fontWeight: active ? '700' : '500',
            },
          ]}
        >
          {tab.label}
        </Text>
      </Pressable>
    );
  });

  return (
    <View
      pointerEvents="box-none"
      style={[styles.dock, { paddingBottom: Math.max(10, bottomInset) }]}
    >
      {useLiquidGlass ? (
        <View style={styles.glassBar}>
          <GlassView
            glassEffectStyle="regular"
            colorScheme={isDark ? 'dark' : 'light'}
            isInteractive
            pointerEvents="none"
            style={StyleSheet.absoluteFill}
          />
          <View accessibilityRole="tablist" style={styles.barInner}>
            {tabs}
          </View>
        </View>
      ) : reduceTransparency ? (
        <View
          accessibilityRole="tablist"
          style={[
            styles.solidBar,
            {
              backgroundColor: palette.navBg,
              borderColor: palette.rule,
            },
          ]}
        >
          {tabs}
        </View>
      ) : Platform.OS === 'web' ? (
        <View
          accessibilityRole="tablist"
          style={[
            styles.webBar,
            {
              backgroundColor: isDark ? 'rgba(16, 26, 38, 0.22)' : 'rgba(255, 255, 255, 0.28)',
              borderColor: isDark ? 'rgba(255, 255, 255, 0.16)' : 'rgba(255, 255, 255, 0.55)',
            },
          ]}
        >
          {tabs}
        </View>
      ) : (
        <View style={styles.blurBar}>
          <BlurView
            intensity={isDark ? 42 : 56}
            tint={isDark ? 'systemUltraThinMaterialDark' : 'systemUltraThinMaterialLight'}
            pointerEvents="none"
            style={StyleSheet.absoluteFill}
          />
          <View accessibilityRole="tablist" style={styles.barInner}>
            {tabs}
          </View>
        </View>
      )}
    </View>
  );
}

const webGlass = Platform.OS === 'web'
  ? ({
      backdropFilter: 'blur(28px) saturate(180%)',
      WebkitBackdropFilter: 'blur(28px) saturate(180%)',
    } as ViewStyle)
  : null;

const styles = StyleSheet.create({
  dock: {
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  glassBar: {
    height: FLOATING_TAB_BAR_HEIGHT,
    borderRadius: 32,
    overflow: 'hidden',
  },
  blurBar: {
    height: FLOATING_TAB_BAR_HEIGHT,
    borderRadius: 32,
    overflow: 'hidden',
  },
  webBar: {
    minHeight: FLOATING_TAB_BAR_HEIGHT,
    borderRadius: 32,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
    ...(webGlass ?? {}),
  },
  solidBar: {
    minHeight: FLOATING_TAB_BAR_HEIGHT,
    borderRadius: 32,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
  },
  barInner: {
    flex: 1,
    height: FLOATING_TAB_BAR_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    minHeight: 48,
  },
  iconSlot: {
    height: 26,
    justifyContent: 'center',
    alignItems: 'center',
  },
  label: {
    fontSize: 11,
    letterSpacing: 0,
  },
});
