import type React from 'react';
import { useMemo } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { BRAND_HEADER_ICON } from '../data/assets';
import { useWallet } from '../state/WalletContext';
import { FONT_FAMILY } from '../theme/tokens';
import { getUpcomingExpiries } from '../utils/format';
import { isDebugModeEnabled } from '../utils/debugLog';
import { DebugHeaderButton } from './DebugDiagnosticsPanel';
import { BellIcon, PlusIcon } from './Icons';

interface TabScreenHeaderProps {
  title?: string;
  showAdd?: boolean;
  onAddPress?: () => void;
  extraRight?: React.ReactNode;
}

export function TabScreenHeader({
  title = 'LibreMiles',
  showAdd = true,
  onAddPress,
  extraRight,
}: TabScreenHeaderProps) {
  const {
    accounts,
    exitGuestToSignIn,
    isGuestMode,
    referenceToday,
    setActiveTab,
    setModal,
  } = useWallet();

  const upcomingCount = useMemo(
    () => getUpcomingExpiries(accounts, referenceToday).length,
    [accounts, referenceToday],
  );
  const canShowAdd = showAdd && !isGuestMode;
  const handleAdd = onAddPress ?? (() => setModal({ type: 'add' }));

  return (
    <View style={styles.bar}>
      <View style={styles.side}>
        {canShowAdd ? (
          <Pressable
            onPress={handleAdd}
            accessibilityRole="button"
            accessibilityLabel="Add account"
            style={({ pressed }) => [
              styles.circleBtn,
              pressed && { opacity: 0.75 },
            ]}
          >
            <PlusIcon color="#FFFFFF" size={18} />
          </Pressable>
        ) : isGuestMode ? (
          <Pressable
            onPress={exitGuestToSignIn}
            accessibilityRole="button"
            accessibilityLabel="Sign in"
            style={({ pressed }) => [pressed && { opacity: 0.75 }]}
          >
            <Text style={styles.signInAction}>Sign in</Text>
          </Pressable>
        ) : (
          <View style={styles.circleBtnPlaceholder} />
        )}
      </View>

      <View pointerEvents="none" style={styles.brandCenter}>
        <Image
          source={BRAND_HEADER_ICON}
          style={styles.logo}
          resizeMode="contain"
        />
        <Text style={styles.brandText} numberOfLines={1}>
          {title}
        </Text>
      </View>

      <View style={[styles.side, styles.sideRight]}>
        {isDebugModeEnabled() ? <DebugHeaderButton /> : null}
        {extraRight}
        <Pressable
          onPress={() => setActiveTab('expiries')}
          accessibilityRole="button"
          accessibilityLabel={
            upcomingCount > 0
              ? `Notifications, ${upcomingCount} upcoming ${upcomingCount === 1 ? 'expiry' : 'expiries'}`
              : 'Notifications'
          }
          style={({ pressed }) => [
            styles.circleBtn,
            pressed && { opacity: 0.75 },
          ]}
        >
          <BellIcon color="#FFFFFF" size={18} />
          {upcomingCount > 0 ? (
            <View style={styles.badge}>
              <Text style={styles.badgeText}>
                {upcomingCount > 9 ? '9+' : String(upcomingCount)}
              </Text>
            </View>
          ) : null}
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    height: 56,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  side: {
    minWidth: 56,
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
  },
  sideRight: {
    justifyContent: 'flex-end',
    gap: 8,
  },
  brandCenter: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  logo: {
    width: 30,
    height: 30,
    flexShrink: 0,
  },
  brandText: {
    color: '#FFFFFF',
    fontSize: 17,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: -0.7,
    flexShrink: 1,
  },
  circleBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  circleBtnPlaceholder: {
    width: 36,
    height: 36,
  },
  signInAction: {
    color: '#ADFFDF',
    fontSize: 14,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  badge: {
    position: 'absolute',
    top: -3,
    right: -3,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    paddingHorizontal: 4,
    backgroundColor: '#E24B4A',
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
  },
});
