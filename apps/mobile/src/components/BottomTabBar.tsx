import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useWallet } from '../state/WalletContext';
import { FONT_FAMILY } from '../theme/tokens';
import { TabRoute } from '../types/wallet';
import {
  AccountsTabIcon,
  ExpiriesTabIcon,
  FeedTabIcon,
  SettingsTabIcon,
  WalletTabIcon,
} from './Icons';

interface BottomTabBarProps {
  bottomInset: number;
}

const TABS: { key: TabRoute; label: string }[] = [
  { key: 'wallet', label: 'Wallet' },
  { key: 'accounts', label: 'Accounts' },
  { key: 'feed', label: 'Feed' },
  { key: 'expiries', label: 'Expiries' },
  { key: 'settings', label: 'Settings' },
];

export function BottomTabBar({ bottomInset }: BottomTabBarProps) {
  const { activeTab, setActiveTab, palette } = useWallet();

  return (
    <View
      accessibilityRole="tablist"
      style={[
        styles.bar,
        {
          backgroundColor: palette.navBg,
          borderTopColor: palette.rule,
          paddingBottom: Math.max(10, bottomInset),
        },
      ]}
    >
      {TABS.map((tab) => {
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
            {tab.key === 'wallet' && <WalletTabIcon color={color} size={22} />}
            {tab.key === 'accounts' && <AccountsTabIcon color={color} size={22} />}
            {tab.key === 'feed' && <FeedTabIcon color={color} size={22} />}
            {tab.key === 'expiries' && <ExpiriesTabIcon color={color} size={22} />}
            {tab.key === 'settings' && <SettingsTabIcon color={color} size={22} />}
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
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    borderTopWidth: 1,
    paddingTop: 8,
    paddingHorizontal: 4,
    minHeight: 70,
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    minHeight: 48,
  },
  label: {
    fontSize: 11,
    letterSpacing: 0,
  },
});
