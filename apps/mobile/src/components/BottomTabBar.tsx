import type React from 'react';
import { useEffect, useState } from 'react';
import {
  AccessibilityInfo,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from 'react-native';
import { BlurView } from 'expo-blur';
import {
  GlassView,
  isGlassEffectAPIAvailable,
  isLiquidGlassAvailable,
} from 'expo-glass-effect';
import { useWallet } from '../state/WalletContext';
import { FONT_FAMILY } from '../theme/tokens';
import type { TabRoute } from '../types/wallet';
import { ExpiriesTabIcon, FeedTabIcon, WalletTabIcon } from './Icons';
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
  if (
    typeof window === 'undefined' ||
    typeof window.matchMedia !== 'function'
  ) {
    return false;
  }
  return window.matchMedia('(prefers-reduced-transparency: reduce)').matches;
}

function useReduceTransparency() {
  const [reduceTransparency, setReduceTransparency] = useState(
    Platform.OS === 'web' ? readWebReduceTransparency() : Platform.OS === 'ios',
  );

  useEffect(() => {
    let active = true;
    const subscriptions: Array<{ remove: () => void }> = [];

    if (Platform.OS === 'web') {
      setReduceTransparency(readWebReduceTransparency());
      if (
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function'
      ) {
        const media = window.matchMedia(
          '(prefers-reduced-transparency: reduce)',
        );
        const onChange = (event: MediaQueryListEvent) => {
          if (active) setReduceTransparency(event.matches);
        };
        media.addEventListener('change', onChange);
        subscriptions.push({
          remove: () => media.removeEventListener('change', onChange),
        });
      }
    } else if (
      Platform.OS === 'ios' &&
      typeof AccessibilityInfo.isReduceTransparencyEnabled === 'function'
    ) {
      let receivedChange = false;
      AccessibilityInfo.isReduceTransparencyEnabled()
        .then((enabled) => {
          if (active && !receivedChange) setReduceTransparency(enabled);
        })
        .catch(() => {});

      try {
        subscriptions.push(
          AccessibilityInfo.addEventListener(
            'reduceTransparencyChanged',
            (enabled) => {
              receivedChange = true;
              if (active) setReduceTransparency(enabled);
            },
          ),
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
  const { activeTab, setActiveTab } = useWallet();
  return (
    <FloatingTabBar
      items={TABS}
      activeKey={activeTab}
      onSelect={setActiveTab}
      bottomInset={bottomInset}
      renderIcon={(key, color, active) => {
        switch (key) {
          case 'wallet':
            return <WalletTabIcon color={color} size={22} />;
          case 'feed':
            return <FeedTabIcon color={color} size={22} />;
          case 'expiries':
            return <ExpiriesTabIcon color={color} size={22} />;
          case 'profile':
            return <ProfileAvatar variant="tab" size={26} selected={active} />;
        }
      }}
    />
  );
}

type FloatingTabBarProps<Key extends string> = {
  items: readonly { key: Key; label: string }[];
  activeKey: Key;
  onSelect: (key: Key) => void;
  bottomInset: number;
  renderIcon: (key: Key, color: string, active: boolean) => React.ReactNode;
  label?: string;
  disabled?: boolean;
};

export function FloatingTabBar<Key extends string>({
  items,
  activeKey,
  onSelect,
  bottomInset,
  renderIcon,
  label,
  disabled = false,
}: FloatingTabBarProps<Key>) {
  const { palette } = useWallet();
  const isDark = palette.mode === 'dark';
  const reduceTransparency = useReduceTransparency();
  const useLiquidGlass = canUseLiquidGlass() && !reduceTransparency;

  const tabs = items.map((tab) => {
    const active = activeKey === tab.key;
    const color = active ? palette.accent : palette.dim;

    return (
      <Pressable
        key={tab.key}
        onPress={() => onSelect(tab.key)}
        disabled={disabled}
        accessibilityRole="tab"
        testID={`navigation-${tab.key}`}
        accessibilityLabel={tab.label}
        accessibilityState={{ selected: active, disabled }}
        aria-selected={active}
        style={({ pressed }) => [styles.tab, pressed && { opacity: 0.72 }]}
      >
        <View style={styles.iconSlot} accessible={false}>
          {renderIcon(tab.key, color, active)}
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
          <View
            accessibilityRole="tablist"
            accessibilityLabel={label}
            style={styles.barInner}
          >
            {tabs}
          </View>
        </View>
      ) : reduceTransparency || Platform.OS === 'android' ? (
        <View
          accessibilityRole="tablist"
          accessibilityLabel={label}
          style={[
            styles.solidBar,
            {
              backgroundColor: palette.surface,
              borderColor: palette.rule,
            },
          ]}
        >
          {tabs}
        </View>
      ) : Platform.OS === 'web' ? (
        <View
          accessibilityRole="tablist"
          accessibilityLabel={label}
          style={[
            styles.webBar,
            {
              backgroundColor: isDark
                ? 'rgba(16, 26, 38, 0.22)'
                : 'rgba(255, 255, 255, 0.28)',
              borderColor: isDark
                ? 'rgba(255, 255, 255, 0.16)'
                : 'rgba(255, 255, 255, 0.55)',
            },
          ]}
        >
          {tabs}
        </View>
      ) : (
        <View style={styles.blurBar}>
          <BlurView
            intensity={isDark ? 42 : 56}
            tint={
              isDark
                ? 'systemUltraThinMaterialDark'
                : 'systemUltraThinMaterialLight'
            }
            pointerEvents="none"
            style={StyleSheet.absoluteFill}
          />
          <View
            accessibilityRole="tablist"
            accessibilityLabel={label}
            style={styles.barInner}
          >
            {tabs}
          </View>
        </View>
      )}
    </View>
  );
}

const webGlass =
  Platform.OS === 'web'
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
