import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Image,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import { ExpiriesOverviewCard } from '../components/ExpiriesOverviewCard';
import { ExpirySummaryRow } from '../components/ExpirySummaryRow';
import { DebugHeaderButton } from '../components/DebugDiagnosticsPanel';
import { BellIcon, ChevronRightIcon, PlusIcon } from '../components/Icons';
import { ProviderMark } from '../components/ProviderMark';
import { BRAND_HEADER_ICON } from '../data/assets';
import { useWallet } from '../state/WalletContext';
import { FONT_FAMILY } from '../theme/tokens';
import { sanitizePointsExpiry } from '../utils/dates';
import { formatBalance, getUpcomingExpiries } from '../utils/format';

export function ExpiriesScreen() {
  const insets = useSafeAreaInsets();
  const { palette, accounts, isGuestMode, exitGuestToSignIn, referenceToday, setModal, setActiveTab } =
    useWallet();
  const modeLabel = isGuestMode ? 'GUEST DEMO' : 'PERSONAL';

  const upcomingExpiries = useMemo(
    () => getUpcomingExpiries(accounts, referenceToday),
    [accounts, referenceToday]
  );

  const unknownExpiryAccounts = useMemo(
    () =>
      accounts.filter(
        (acc) =>
          !acc.expiryDate &&
          (!acc.batches || acc.batches.length === 0) &&
          !sanitizePointsExpiry(acc.pointsExpiry)
      ),
    [accounts]
  );

  const [showInfoNote, setShowInfoNote] = useState(false);
  const [containerHeight, setContainerHeight] = useState(0);
  const [overviewHeight, setOverviewHeight] = useState(208);
  const [sheetDetent, setSheetDetent] = useState<'overview' | 'expanded'>('overview');

  const expandedTop = insets.top + 56;
  const overviewCardTop = insets.top + 62;
  const rawOverviewTop = overviewCardTop + overviewHeight + 10;
  const overviewTop =
    containerHeight > 0
      ? Math.min(rawOverviewTop, Math.max(expandedTop + 180, containerHeight - 150))
      : rawOverviewTop;

  const sheetTopAnim = useRef(new Animated.Value(overviewTop)).current;
  const sheetTopRef = useRef(overviewTop);
  const dragStartTopRef = useRef(overviewTop);
  const detentRef = useRef<'overview' | 'expanded'>('overview');
  const boundsRef = useRef({ expandedTop, overviewTop });
  boundsRef.current = { expandedTop, overviewTop };

  useEffect(() => {
    const target = detentRef.current === 'expanded' ? expandedTop : overviewTop;
    sheetTopRef.current = target;
    sheetTopAnim.setValue(target);
  }, [expandedTop, overviewTop, sheetTopAnim]);

  const snapSheetTo = useCallback(
    (detent: 'overview' | 'expanded') => {
      detentRef.current = detent;
      setSheetDetent(detent);
      const { expandedTop: exp, overviewTop: ov } = boundsRef.current;
      const target = detent === 'expanded' ? exp : ov;
      sheetTopRef.current = target;
      Animated.spring(sheetTopAnim, {
        toValue: target,
        useNativeDriver: false,
        damping: 22,
        stiffness: 210,
        mass: 0.9,
      }).start();
    },
    [sheetTopAnim]
  );

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, gesture) => Math.abs(gesture.dy) > 3,
      onPanResponderGrant: () => {
        sheetTopAnim.stopAnimation((val) => {
          sheetTopRef.current = val;
          dragStartTopRef.current = val;
        });
      },
      onPanResponderMove: (_, gesture) => {
        const { expandedTop: exp, overviewTop: ov } = boundsRef.current;
        const next = Math.max(exp - 16, Math.min(ov + 28, dragStartTopRef.current + gesture.dy));
        sheetTopRef.current = next;
        sheetTopAnim.setValue(next);
      },
      onPanResponderRelease: (_, gesture) => {
        const { expandedTop: exp, overviewTop: ov } = boundsRef.current;
        if (Math.abs(gesture.dy) < 6 && Math.abs(gesture.vy) < 0.15) {
          snapSheetTo(detentRef.current === 'overview' ? 'expanded' : 'overview');
          return;
        }
        if (gesture.vy < -0.35) {
          snapSheetTo('expanded');
          return;
        }
        if (gesture.vy > 0.35) {
          snapSheetTo('overview');
          return;
        }
        snapSheetTo(sheetTopRef.current < (exp + ov) / 2 ? 'expanded' : 'overview');
      },
      onPanResponderTerminate: () => {
        const { expandedTop: exp, overviewTop: ov } = boundsRef.current;
        snapSheetTo(sheetTopRef.current < (exp + ov) / 2 ? 'expanded' : 'overview');
      },
    })
  ).current;

  const animRangeEnd = Math.max(expandedTop + 1, overviewTop);
  const overviewOpacity = sheetTopAnim.interpolate({
    inputRange: [expandedTop, expandedTop + (animRangeEnd - expandedTop) * 0.45, animRangeEnd],
    outputRange: [0, 0.4, 1],
    extrapolate: 'clamp',
  });
  const overviewTranslateY = sheetTopAnim.interpolate({
    inputRange: [expandedTop, animRangeEnd],
    outputRange: [18, 0],
    extrapolate: 'clamp',
  });

  const backdropHeight = Math.max(320, overviewTop + 36);

  return (
    <View
      style={[styles.container, { backgroundColor: '#0A1A26' }]}
      onLayout={(e) => setContainerHeight(e.nativeEvent.layout.height)}
    >
      {/* Warm amber-teal Expiries backdrop */}
      <View style={[styles.backdropWrap, { height: backdropHeight }]} pointerEvents="none">
        <LinearGradient
          colors={['#2E1E16', '#162A36', '#0A1A26']}
          locations={[0, 0.55, 1]}
          start={{ x: 0.9, y: 0 }}
          end={{ x: 0.1, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
        <Svg width="100%" height="100%" viewBox="0 0 390 320" preserveAspectRatio="xMidYMid slice">
          <Defs>
            <RadialGradient id="expiryGlow" cx="85%" cy="18%" r="58%">
              <Stop offset="0%" stopColor="#FFB275" stopOpacity="0.28" />
              <Stop offset="100%" stopColor="#FFB275" stopOpacity="0" />
            </RadialGradient>
            <RadialGradient id="expiryGlowLow" cx="12%" cy="85%" r="45%">
              <Stop offset="0%" stopColor="#88F5CE" stopOpacity="0.14" />
              <Stop offset="100%" stopColor="#88F5CE" stopOpacity="0" />
            </RadialGradient>
          </Defs>
          <Rect x={0} y={0} width={390} height={320} fill="url(#expiryGlow)" />
          <Rect x={0} y={0} width={390} height={320} fill="url(#expiryGlowLow)" />
          <Circle cx={335} cy={62} r={96} fill="none" stroke="#FFD0A6" strokeOpacity={0.14} strokeWidth={1.2} />
          <Circle cx={335} cy={62} r={150} fill="none" stroke="#FFD0A6" strokeOpacity={0.08} strokeWidth={1} strokeDasharray="5 5" />
        </Svg>
      </View>

      {/* Fixed Top Bar */}
      <View style={[styles.fixedTopBar, { paddingTop: insets.top }]}>
        <View style={styles.topBarRow}>
          <View style={styles.brandRow}>
            <Image source={BRAND_HEADER_ICON} style={styles.logo} resizeMode="contain" />
            <Text style={styles.brandText}>Expiries</Text>
            {isGuestMode ? (
              <View style={styles.modePill}>
                <Text style={styles.modeText}>{modeLabel}</Text>
              </View>
            ) : null}
          </View>

          <View style={styles.topRightActions}>
            <DebugHeaderButton />
            {!isGuestMode ? (
              <Pressable
                onPress={() => setModal({ type: 'add' })}
                accessibilityRole="button"
                accessibilityLabel="Add account"
                style={({ pressed }) => [styles.addButton, pressed && { opacity: 0.75 }]}
              >
                <PlusIcon color="#FFFFFF" size={18} />
              </Pressable>
            ) : (
              <Pressable
                onPress={exitGuestToSignIn}
                accessibilityRole="button"
                style={({ pressed }) => [pressed && { opacity: 0.75 }]}
              >
                <Text style={styles.signInAction}>Sign in</Text>
              </Pressable>
            )}
          </View>
        </View>
      </View>

      {/* Transparent Overview Card */}
      <Animated.View
        pointerEvents={sheetDetent === 'overview' ? 'auto' : 'none'}
        onLayout={(e) => {
          const h = e.nativeEvent.layout.height;
          if (h > 100 && Math.abs(h - overviewHeight) > 1) {
            setOverviewHeight(h);
          }
        }}
        style={[
          styles.overviewWrap,
          {
            top: overviewCardTop,
            opacity: overviewOpacity,
            transform: [{ translateY: overviewTranslateY }],
          },
        ]}
      >
        <ExpiriesOverviewCard
          upcomingExpiries={upcomingExpiries}
          unknownCount={unknownExpiryAccounts.length}
          onInfoPress={() => setShowInfoNote((v) => !v)}
        />
      </Animated.View>

      {/* Draggable 2-state Sheet */}
      <Animated.View style={[styles.sheet, { backgroundColor: palette.bg, top: sheetTopAnim }]}>
        <View
          {...panResponder.panHandlers}
          accessible
          accessibilityRole="button"
          accessibilityLabel="Drag or tap to expand or collapse expiries sheet"
          style={styles.grabberWrap}
        >
          <View style={[styles.grabber, { backgroundColor: palette.dim }]} />
        </View>

        <ScrollView
          style={styles.sheetScroll}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {showInfoNote && (
            <View
              style={[
                styles.infoBanner,
                { backgroundColor: palette.surface, borderColor: palette.rule },
              ]}
            >
              <Text style={[styles.infoBannerText, { color: palette.dim }]}>
                Estimated INR value at risk using reference partner redemption rates. Actual
                value varies by booking. Month-and-year expiries are excluded from 90D AT RISK
                because their exact day is not provided.
              </Text>
            </View>
          )}

          {/* Upcoming Expiries Panel */}
          <View
            style={[
              styles.panel,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            <View style={styles.panelHeadRow}>
              <Text style={[styles.panelTitle, { color: palette.ink }]}>Upcoming expiries</Text>
              {upcomingExpiries.length > 0 && (
                <Text style={[styles.countText, { color: palette.dim }]}>
                  {upcomingExpiries.length}
                </Text>
              )}
            </View>

            {upcomingExpiries.length === 0 ? (
              <View style={styles.emptyBox}>
                <Text style={[styles.emptyTitle, { color: palette.ink }]}>
                  No expiry dates recorded yet
                </Text>
                <Text style={[styles.emptySub, { color: palette.dim }]}>
                  Add an optional calendar expiry date when editing any account.
                </Text>
              </View>
            ) : (
              upcomingExpiries.map((item, idx) => (
                <Pressable
                  key={item.id}
                  onPress={() => setModal({ type: 'details', accountId: item.accountId })}
                  accessibilityRole="button"
                  accessibilityLabel={`${item.programName}, ${formatBalance(item.amount)} ${item.unit}, open account details`}
                  style={({ pressed }) => [
                    styles.upcomingRowWrap,
                    idx > 0 && { borderTopWidth: 1, borderTopColor: palette.rule },
                    pressed && { opacity: 0.72 },
                  ]}
                >
                  <ExpirySummaryRow
                    item={item}
                    palette={palette}
                    monthYearSubtitle="Month & year"
                    showChevron
                  />
                </Pressable>
              ))
            )}
          </View>

          {/* Unknown expiry dates kept distinct per docs/mobile.md */}
          {unknownExpiryAccounts.length > 0 && (
            <View
              style={[
                styles.panel,
                { backgroundColor: palette.surface, borderColor: palette.border },
              ]}
            >
              <Text style={[styles.panelTitle, { color: palette.ink }]}>Unknown expiry date</Text>
              <Text style={[styles.unknownHint, { color: palette.dim }]}>
                These loyalty accounts have no expiry date set. Tap any loyalty account to inspect or add a date.
              </Text>
              {unknownExpiryAccounts.map((acc, idx) => (
                <Pressable
                  key={acc.id}
                  onPress={() => setModal({ type: 'details', accountId: acc.id })}
                  style={({ pressed }) => [
                    styles.expiryRow,
                    idx > 0 && { borderTopWidth: 1, borderTopColor: palette.rule },
                    pressed && { opacity: 0.72 },
                  ]}
                >
                  <ProviderMark
                    providerId={acc.providerId}
                    programName={acc.programName}
                    size={34}
                  />
                  <View style={styles.expiryCenter}>
                    <Text style={[styles.expiryAmount, { color: palette.ink }]}>
                      {acc.programName}
                    </Text>
                    <Text style={[styles.expiryMeta, { color: palette.dim }]}>
                      {formatBalance(acc.balance)} {acc.unit} · Date not set
                    </Text>
                  </View>
                  <ChevronRightIcon color={palette.dim} size={16} />
                </Pressable>
              ))}
            </View>
          )}

          {/* Manage Reminders CTA */}
          <Pressable
            onPress={() => setActiveTab('profile')}
            accessibilityRole="button"
            accessibilityLabel="Manage reminders"
            style={({ pressed }) => [
              styles.remindersBtn,
              { backgroundColor: palette.tint },
              pressed && { opacity: 0.84 },
            ]}
          >
            <Text style={[styles.remindersText, { color: palette.accent }]}>Manage reminders</Text>
            <BellIcon color={palette.accent} size={17} />
          </Pressable>
        </ScrollView>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  backdropWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    overflow: 'hidden',
  },
  fixedTopBar: {
    zIndex: 4,
  },
  topBarRow: {
    height: 54,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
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
  signInAction: {
    color: '#ADFFDF',
    fontSize: 14,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  overviewWrap: {
    position: 'absolute',
    left: 14,
    right: 14,
    zIndex: 2,
  },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 14,
    zIndex: 3,
    overflow: 'hidden',
  },
  sheetScroll: {
    flex: 1,
  },
  grabberWrap: {
    alignItems: 'center',
    paddingTop: 10,
    paddingBottom: 8,
  },
  grabber: {
    width: 38,
    height: 4.5,
    borderRadius: 4,
    opacity: 0.36,
  },
  scrollContent: {
    paddingTop: 4,
    paddingBottom: 32,
    gap: 14,
  },
  infoBanner: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
  },
  infoBannerText: {
    fontSize: 12.5,
    lineHeight: 18,
  },
  panel: {
    borderRadius: 21,
    borderWidth: 1,
    padding: 16,
    shadowColor: '#0A1C2E',
    shadowOpacity: 0.05,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 4 },
    elevation: 1,
  },
  panelHeadRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  panelTitle: {
    fontSize: 17,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: -0.5,
  },
  countText: {
    fontSize: 13.5,
    fontFamily: FONT_FAMILY.medium,
  },
  upcomingRowWrap: {
    paddingVertical: 12,
  },
  expiryRow: {
    minHeight: 62,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  expiryCenter: {
    flex: 1,
    minWidth: 0,
  },
  expiryAmount: {
    fontSize: 15,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  expiryMeta: {
    fontSize: 12.5,
    marginTop: 2,
  },
  emptyBox: {
    paddingVertical: 12,
    gap: 4,
  },
  emptyTitle: {
    fontSize: 14.5,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  emptySub: {
    fontSize: 13,
    lineHeight: 19,
  },
  unknownHint: {
    fontSize: 12.5,
    lineHeight: 18,
    marginTop: 4,
    marginBottom: 6,
  },
  remindersBtn: {
    height: 48,
    borderRadius: 24,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  remindersText: {
    fontSize: 14.5,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
});
