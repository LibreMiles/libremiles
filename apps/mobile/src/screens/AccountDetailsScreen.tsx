import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { requireOptionalNativeModule } from 'expo';
import {
  ActivityIndicator,
  Animated,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Defs, Line, LinearGradient as SvgLinearGradient, Path, Stop } from 'react-native-svg';
import { ContinuousHeader } from '../components/ContinuousHeader';
import { PortfolioOverviewCard } from '../components/PortfolioOverviewCard';
import { RouteMapBackdrop } from '../components/RouteMapHero';
import {
  BadgeCheckIcon,
  ChevronLeftIcon,
  ClockIcon,
  EditIcon,
  ExpiriesTabIcon,
  LinkIcon,
  RefreshIcon,
  TrashIcon,
} from '../components/Icons';
import { ProviderMark } from '../components/ProviderMark';
import { TierBadge, TierBadgeIcon } from '../components/TierBadge';
import { openPartnerPortalInAppBrowser } from '../integrations/browserTransport';
import { AirIndiaBrowserPilot, airIndiaBrowserPilotEnabled } from '../integrations/air-india/AirIndiaBrowserPilot';
import {
  getPartnerIntegration,
  getProviderAutoSyncStatus,
  resolvePartnerTierBadge,
} from '../integrations/registry';
import {
  formatInrValue,
  getPartnerInrRate,
  PARTNER_INR_VALUATIONS,
  summarizePortfolioInr,
} from '../data/valuations';
import { useWallet } from '../state/WalletContext';
import { FONT_FAMILY } from '../theme/tokens';
import { formatDisplayDate, formatMonthYearExpiry, getMonthChip, parseSyncTimestamp } from '../utils/dates';
import { formatBalance } from '../utils/format';

interface AccountDetailsScreenProps {
  accountId: string;
  onClose: () => void;
}

const airIndiaSession = requireOptionalNativeModule<{ clear(): Promise<boolean> }>('AirIndiaSession');

export function AccountDetailsScreen({ accountId, onClose }: AccountDetailsScreenProps) {
  const insets = useSafeAreaInsets();
  const {
    palette,
    resolvedTheme,
    accounts,
    authUser,
    settings,
    sessionKind,
    isGuestMode,
    exitGuestToSignIn,
    removePersonalAccount,
    setModal,
  } = useWallet();
  const [browserBusy, setBrowserBusy] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const [removalError, setRemovalError] = useState<string | null>(null);
  const [pilotUserId, setPilotUserId] = useState<string | null>(null);
  const [showValuationNote, setShowValuationNote] = useState(false);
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
  const compactHeaderOpacity = sheetTopAnim.interpolate({
    inputRange: [expandedTop, expandedTop + (animRangeEnd - expandedTop) * 0.55],
    outputRange: [1, 0],
    extrapolate: 'clamp',
  });
  const compactHeaderMaxHeight = sheetTopAnim.interpolate({
    inputRange: [expandedTop, animRangeEnd],
    outputRange: [96, 0],
    extrapolate: 'clamp',
  });
  const [browserNotice, setBrowserNotice] = useState<{
    isError: boolean;
    text: string;
  } | null>(null);

  const mountedRef = useRef(true);
  const sessionSnapshotRef = useRef({
    sessionKind,
    userId: authUser?.id ?? null,
    accounts,
  });
  sessionSnapshotRef.current = {
    sessionKind,
    userId: authUser?.id ?? null,
    accounts,
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const account = accounts.find((a) => a.id === accountId);
  const partnerSummary = useMemo(
    () => summarizePortfolioInr(account ? [account] : []),
    [account]
  );
  const canSyncAirIndia = airIndiaBrowserPilotEnabled && sessionKind === 'authenticated' &&
    account?.providerId === 'air-india' && account.source === 'synced' && authUser;
  const partnerIntegration = account ? getPartnerIntegration(account.providerId) : undefined;
  const canCheckOfficialPortal =
    !isGuestMode &&
    sessionKind === 'authenticated' &&
    Boolean(authUser?.id) &&
    account?.source === 'manual' &&
    Boolean(partnerIntegration);

  const handleOpenOfficialPortal = async () => {
    const capturedUserId = authUser?.id ?? null;
    if (!account || !canCheckOfficialPortal || !capturedUserId || browserBusy) return;
    setBrowserBusy(true);
    setBrowserNotice(null);
    try {
      const result = await openPartnerPortalInAppBrowser(account.providerId, sessionKind);
      const current = sessionSnapshotRef.current;
      if (
        !mountedRef.current ||
        current.sessionKind !== 'authenticated' ||
        current.userId !== capturedUserId
      ) {
        return;
      }

      setBrowserNotice({ isError: !result.ok, text: result.message });
    } finally {
      if (mountedRef.current) {
        setBrowserBusy(false);
      }
    }
  };

  if (canSyncAirIndia && pilotUserId === canSyncAirIndia.id) {
    return (
      <AirIndiaBrowserPilot
        accountId={accountId}
        ownerId={pilotUserId}
        onClose={() => setPilotUserId(null)}
        onSynced={() => setPilotUserId(null)}
      />
    );
  }

  if (!account) {
    return (
      <View style={[styles.container, { backgroundColor: palette.bg }]}>
        <ContinuousHeader
          topInset={insets.top}
          title="Account details"
          backLabel="Back"
          onBack={onClose}
        />
        <View style={styles.missingWrap}>
          <Text style={[styles.missingText, { color: palette.dim }]}>
            This account is no longer in the active wallet.
          </Text>
        </View>
      </View>
    );
  }

  const recordedHistory =
    account.historyEntries && account.historyEntries.length > 0
      ? account.historyEntries.map((entry) => entry.balance)
      : (account.history ?? [account.balance]);
  const fallbackLatestDate = parseSyncTimestamp(account.lastSyncedAt ?? account.updatedAt)?.isoDate ?? null;
  const historyRows = (
    account.historyEntries && account.historyEntries.length > 0
      ? account.historyEntries.map((entry) => ({ balance: entry.balance, date: entry.date as string | null }))
      : recordedHistory.map((balance, idx) => ({
          balance,
          date: idx === recordedHistory.length - 1 ? fallbackLatestDate : null,
        }))
  )
    .map((row, idx, arr) => ({
      ...row,
      prevBalance: idx > 0 ? arr[idx - 1]!.balance : null,
    }))
    .reverse();
  const removeSyncedAccount = async () => {
    if (removing || account.source !== 'synced' || !authUser) return;
    setRemoving(true);
    setRemovalError(null);
    try {
      if (account.providerId === 'air-india') {
        if (!airIndiaSession) {
          setRemovalError('Open the latest installed LibreMiles app to clear your Air India session.');
          return;
        }
        if (!await airIndiaSession.clear()) throw new Error('Session still active');
      }
      const current = sessionSnapshotRef.current;
      if (!mountedRef.current || current.userId !== authUser.id ||
          !current.accounts.some(entry => entry.id === account.id && entry.source === 'synced')) return;
      removePersonalAccount(account.id);
      onClose();
    } catch {
      setRemovalError('Couldn’t clear the browser session. Your account is still in the wallet. Please retry.');
    } finally {
      if (mountedRef.current) setRemoving(false);
    }
  };
  const hasTrend = recordedHistory.length >= 2;
  const minVal = Math.min(...recordedHistory);
  const maxVal = Math.max(...recordedHistory);
  const isFlat = maxVal === minVal;
  const range = Math.max(1, maxVal - minVal);

  const points =
    recordedHistory.length >= 2
      ? recordedHistory.map((val, idx) => {
          const x = 6 + (idx / (recordedHistory.length - 1)) * 308;
          const y = isFlat ? 43 : 74 - ((val - minVal) / range) * 62;
          return { x, y };
        })
      : [{ x: 160, y: 43 }];

  const linePath =
    recordedHistory.length >= 2
      ? points.map((pt, idx) => `${idx === 0 ? 'M' : 'L'}${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`).join(' ')
      : 'M6 43 L314 43';
  const areaPath = `${linePath} L314 88 L6 88 Z`;

  const batches =
    account.batches && account.batches.length > 0
      ? account.batches
      : account.expiryDate
        ? [
            {
              id: 'manual-whole',
              amount: account.balance,
              unit: account.unit,
              date: account.expiryDate,
              confirmed: account.expiryConfirmed,
            },
          ]
        : [];

  const isCustomProgram = account.providerId === 'custom';
  const partnerInrRate = getPartnerInrRate(account.providerId);
  const partnerValuationBasis =
    account.providerId !== 'custom' ? PARTNER_INR_VALUATIONS[account.providerId]?.basis : null;
  const isConnectedAirIndia =
    account.providerId === 'air-india' &&
    (account.source === 'synced' || account.source === 'demo');
  const pointsExpiryMonthYear =
    account.pointsExpiry
      ? formatMonthYearExpiry(account.pointsExpiry.month, account.pointsExpiry.year)
      : '';
  const parsedSyncTime = isConnectedAirIndia
    ? parseSyncTimestamp(account.lastSyncedAt ?? account.updatedAt)
    : null;
  const updatedLabel = parsedSyncTime ? formatDisplayDate(parsedSyncTime.isoDate) : null;
  const tierBadge = isConnectedAirIndia
    ? resolvePartnerTierBadge(account.providerId, account.membershipTier, resolvedTheme)
    : null;
  const providerSyncStatus =
    !isGuestMode && account.source === 'manual' && !isCustomProgram
      ? getProviderAutoSyncStatus(account.providerId)
      : null;

  return (
    <>
    <View
      style={[styles.container, { backgroundColor: palette.ocean }]}
      onLayout={(e) => setContainerHeight(e.nativeEvent.layout.height)}
    >
      {/* Top Ocean/Map Backdrop & Back/Sync Header */}
      <LinearGradient
        colors={[palette.ocean, palette.ocean]}
        style={[styles.heroBackdrop, { height: Math.max(300, overviewTop + 28) }]}
      />
      <RouteMapBackdrop topInset={insets.top} height={Math.max(300, overviewTop + 28)} />

      <View style={[styles.fixedTopBar, { paddingTop: insets.top }]}>
        <View style={styles.topBarRow}>
          <Pressable
            onPress={onClose}
            accessibilityRole="button"
            accessibilityLabel="Back"
            style={({ pressed }) => [styles.backBtn, pressed && { opacity: 0.7 }]}
          >
            <ChevronLeftIcon color="#EDF6FF" size={18} />
            <Text style={styles.backText}>Back</Text>
          </Pressable>

          {canSyncAirIndia ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Sync now"
              onPress={() => setPilotUserId(canSyncAirIndia.id)}
              style={({ pressed }) => [styles.headerSyncBtn, pressed && { opacity: 0.78 }]}
            >
              <RefreshIcon color="#FFFFFF" size={14} />
              <Text style={styles.headerSyncText}>Sync now</Text>
            </Pressable>
          ) : (
            <View style={styles.modePill}>
              <Text style={styles.modeText}>{isGuestMode ? 'GUEST DEMO' : 'PERSONAL'}</Text>
            </View>
          )}
        </View>
      </View>

      {/* Partner Overview Card (visible in default overview state, covered when pulled up) */}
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
        <PortfolioOverviewCard
          isGuestMode={isGuestMode}
          totalAccounts={1}
          summary={partnerSummary}
          hideBalances={settings.hideBalances}
          onInfoPress={() => setShowValuationNote((v) => !v)}
          eyebrowLabel={account.programName.toUpperCase()}
          badgeText={`${formatBalance(account.balance, settings.hideBalances)} ${account.unit}`}
          thirdStat={{
            label: 'AVG. RATE',
            value:
              partnerInrRate !== null
                ? `₹${partnerInrRate.toFixed(2)} / ${account.unit}`
                : 'No rate',
          }}
        />
      </Animated.View>

      {/* Draggable 2-state Sheet */}
      <Animated.View style={[styles.sheet, { backgroundColor: palette.bg, top: sheetTopAnim }]}>
        <View
          {...panResponder.panHandlers}
          accessible
          accessibilityRole="button"
          accessibilityLabel="Drag or tap to expand or collapse account details"
          style={styles.grabberWrap}
        >
          <View style={[styles.grabber, { backgroundColor: palette.dim }]} />
        </View>

        <ScrollView
          style={styles.sheetScroll}
          contentContainerStyle={{ paddingBottom: Math.max(32, insets.bottom + 24) }}
          showsVerticalScrollIndicator={false}
        >
          {/* Compact Partner Summary Header (appears smoothly when sheet is pulled up) */}
          <Animated.View
            pointerEvents={sheetDetent === 'overview' ? 'none' : 'auto'}
            style={{
              opacity: compactHeaderOpacity,
              maxHeight: compactHeaderMaxHeight,
              overflow: 'hidden',
            }}
          >
            <View style={[styles.compactPartnerRow, { backgroundColor: palette.surface, borderColor: palette.border }]}>
              <ProviderMark
                providerId={account.providerId}
                programName={account.programName}
                size={38}
              />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[styles.compactPartnerName, { color: palette.ink }]} numberOfLines={1}>
                  {account.programName}
                </Text>
                <Text style={[styles.compactPartnerMeta, { color: palette.dim }]} numberOfLines={1}>
                  {account.statusText}
                  {updatedLabel ? ` · ${updatedLabel}` : ''}
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={[styles.compactPartnerBalance, { color: palette.ink }]}>
                  {formatBalance(account.balance, settings.hideBalances)} {account.unit}
                </Text>
                {partnerInrRate !== null && (
                  <Text style={[styles.compactPartnerInr, { color: palette.accent }]}>
                    {formatInrValue(account.balance * partnerInrRate, settings.hideBalances)} est.
                  </Text>
                )}
              </View>
            </View>
          </Animated.View>

          {showValuationNote && (
            <View
              style={[
                styles.browserNoticeBox,
                { backgroundColor: palette.surface, borderColor: palette.rule },
              ]}
            >
              <Text style={[styles.browserNoticeText, { color: palette.dim }]}>
                {partnerValuationBasis
                  ? `Estimated using ${partnerValuationBasis}. Actual redemption value varies by booking.`
                  : 'Custom programs do not have a default INR valuation rate.'}
              </Text>
            </View>
          )}

          <View style={styles.sheetBody}>

        {isConnectedAirIndia && (
          <>
            {/* Points Expiry (Month & Year) */}
            <View
              style={[
                styles.panel,
                { backgroundColor: palette.surface, borderColor: palette.border },
              ]}
            >
              <View style={styles.detailCardHeader}>
                <Text style={[styles.panelTitle, styles.detailCardTitle, { color: palette.ink }]}>
                  Points expiry
                </Text>
                <View
                  style={[
                    styles.statusPill,
                    {
                      backgroundColor:
                        account.pointsExpiry && pointsExpiryMonthYear
                          ? palette.tint
                          : palette.surfaceSoft,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.statusPillText,
                      {
                        color:
                          account.pointsExpiry && pointsExpiryMonthYear
                            ? palette.accent
                            : palette.dim,
                      },
                    ]}
                  >
                    {account.pointsExpiry && pointsExpiryMonthYear ? 'Month & year' : 'Unavailable'}
                  </Text>
                </View>
              </View>

              {account.pointsExpiry && pointsExpiryMonthYear ? (
                <View style={styles.detailBody}>
                  <View
                    accessible
                    accessibilityLabel={`Points expiry, ${formatBalance(account.pointsExpiry.amount, settings.hideBalances)} ${account.unit}, ${pointsExpiryMonthYear}`}
                    style={styles.detailRow}
                  >
                    <View style={[styles.symbolTile, { backgroundColor: palette.tint }]}>
                      <ExpiriesTabIcon color={palette.accent} size={18} />
                    </View>
                    <View style={styles.detailTextCol}>
                      <Text style={[styles.detailValue, { color: palette.ink }]}>
                        {formatBalance(account.pointsExpiry.amount, settings.hideBalances)}{' '}
                        {account.unit}
                      </Text>
                      <Text style={[styles.detailSub, { color: palette.accent }]}>
                        {pointsExpiryMonthYear}
                      </Text>
                    </View>
                  </View>
                  <Text style={[styles.unknownSub, { color: palette.dim }]}>
                    Expiring amount shown by Air India by month and year. Exact day is not
                    provided, and this amount may differ from your total balance.
                  </Text>
                </View>
              ) : (
                <View style={styles.detailRow}>
                  <View style={[styles.symbolTile, { backgroundColor: palette.surfaceSoft }]}>
                    <ExpiriesTabIcon color={palette.dim} size={18} />
                  </View>
                  <View style={styles.detailTextCol}>
                    <Text style={[styles.unknownTitle, { color: palette.ink }]}>
                      No expiry details available
                    </Text>
                    <Text style={[styles.unknownSub, { color: palette.dim }]}>
                      Air India’s Points page didn’t show an expiring points amount and month/year
                      during your last sync.
                    </Text>
                  </View>
                </View>
              )}
            </View>

            {/* Current Membership Tier */}
            <View
              style={[
                styles.panel,
                { backgroundColor: palette.surface, borderColor: palette.border },
              ]}
            >
              <View style={styles.detailCardHeader}>
                <Text style={[styles.panelTitle, styles.detailCardTitle, { color: palette.ink }]}>
                  Membership tier
                </Text>
                {tierBadge ? (
                  <TierBadge providerId={account.providerId} tier={account.membershipTier} size="md" />
                ) : (
                  <View style={[styles.statusPill, { backgroundColor: palette.surfaceSoft }]}>
                    <Text style={[styles.statusPillText, { color: palette.dim }]}>Unavailable</Text>
                  </View>
                )}
              </View>

              {tierBadge ? (
                <View style={styles.detailRow}>
                  <View
                    style={[
                      styles.symbolTile,
                      { backgroundColor: tierBadge.colors?.bg ?? palette.tint },
                    ]}
                  >
                    <TierBadgeIcon
                      icon={tierBadge.icon}
                      color={tierBadge.colors?.text ?? palette.accent}
                      size={18}
                    />
                  </View>
                  <View style={styles.detailTextCol}>
                    <Text style={[styles.detailValue, { color: palette.ink }]}>
                      {tierBadge.label}
                    </Text>
                    <Text style={[styles.detailSub, { color: palette.dim }]}>
                      Current Maharaja Club tier
                    </Text>
                  </View>
                </View>
              ) : (
                <View style={styles.detailRow}>
                  <View style={[styles.symbolTile, { backgroundColor: palette.surfaceSoft }]}>
                    <BadgeCheckIcon color={palette.dim} size={18} />
                  </View>
                  <View style={styles.detailTextCol}>
                    <Text style={[styles.unknownTitle, { color: palette.ink }]}>
                      Tier unavailable
                    </Text>
                    <Text style={[styles.unknownSub, { color: palette.dim }]}>
                      Air India didn’t display an explicit current tier on Account Summary or Tier
                      Status during your last sync.
                    </Text>
                  </View>
                </View>
              )}
            </View>
          </>
        )}

        {/* Provider Status / Official Action / Quiet Edit Fallback */}
        {!isGuestMode && account.source === 'manual' && (
          <View
            style={[
              styles.statusCard,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            <View style={styles.statusPillRow}>
              <View
                style={[
                  styles.statusPill,
                  {
                    backgroundColor: providerSyncStatus?.supported
                      ? palette.tint
                      : palette.surfaceSoft,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.statusPillText,
                    {
                      color: providerSyncStatus?.supported ? palette.accent : palette.dim,
                    },
                  ]}
                >
                  {providerSyncStatus ? providerSyncStatus.label : 'Custom program'}
                </Text>
              </View>
              {!providerSyncStatus?.supported ? (
                <Text style={[styles.statusInlineNote, { color: palette.dim }]}>
                  Saved locally
                </Text>
              ) : null}
            </View>

            {canCheckOfficialPortal && partnerIntegration ? (
              <>
                <Text style={[styles.statusBody, { color: palette.dim }]}>
                  {partnerIntegration.loginEntry.accountInstructions}
                </Text>

                {browserNotice ? (
                  <View
                    accessibilityLiveRegion="polite"
                    style={[
                      styles.browserNoticeBox,
                      {
                        backgroundColor: browserNotice.isError
                          ? palette.warningTint
                          : palette.surfaceSoft,
                        borderColor: palette.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.browserNoticeText,
                        { color: browserNotice.isError ? palette.warning : palette.dim },
                      ]}
                    >
                      {browserNotice.text}
                    </Text>
                  </View>
                ) : null}

                <Pressable
                  onPress={() => {
                    void handleOpenOfficialPortal();
                  }}
                  disabled={browserBusy}
                  accessibilityRole="button"
                  accessibilityLabel={`Open ${account.programName} website`}
                  accessibilityState={{ disabled: browserBusy, busy: browserBusy }}
                  style={({ pressed }) => [
                    styles.primaryPortalBtn,
                    { backgroundColor: palette.accentButton },
                    browserBusy && { opacity: 0.65 },
                    !browserBusy && pressed && { opacity: 0.88 },
                  ]}
                >
                  {browserBusy ? (
                    <ActivityIndicator size="small" color={palette.accentButtonText} />
                  ) : (
                    <LinkIcon color={palette.accentButtonText} size={17} />
                  )}
                  <Text style={[styles.primaryPortalBtnText, { color: palette.accentButtonText }]}>
                    {browserBusy ? 'Opening website…' : 'Open official website'}
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => setModal({ type: 'manual', accountId: account.id })}
                  accessibilityRole="button"
                  accessibilityLabel="Edit or delete saved balance"
                  style={({ pressed }) => [
                    styles.quietEditBtn,
                    { borderColor: palette.rule, backgroundColor: palette.surfaceSoft },
                    pressed && { opacity: 0.78 },
                  ]}
                >
                  <EditIcon color={palette.ink} size={15} />
                  <Text style={[styles.quietEditText, { color: palette.ink }]}>
                    Edit saved balance
                  </Text>
                </Pressable>
              </>
            ) : (
              <>
                <Text style={[styles.statusBody, { color: palette.dim }]}>
                  {isCustomProgram
                    ? 'Stored on this device. Update the balance, optional expiry date, or remove this account anytime.'
                    : 'You can update or remove this saved balance anytime.'}
                </Text>

                <Pressable
                  onPress={() => setModal({ type: 'manual', accountId: account.id })}
                  accessibilityRole="button"
                  accessibilityLabel="Edit or delete saved balance"
                  style={({ pressed }) => [
                    styles.quietEditBtn,
                    { borderColor: palette.rule, backgroundColor: palette.surfaceSoft },
                    pressed && { opacity: 0.78 },
                  ]}
                >
                  <EditIcon color={palette.ink} size={15} />
                  <Text style={[styles.quietEditText, { color: palette.ink }]}>
                    Edit balance
                  </Text>
                </Pressable>
              </>
            )}
          </View>
        )}
        {isGuestMode && (
          <View
            style={[
              styles.guestNoticeCard,
              { backgroundColor: palette.tint, borderColor: palette.border },
            ]}
          >
            <Text style={[styles.guestNoticeTitle, { color: palette.accent }]}>
              Read-only guest preview
            </Text>
            <Text style={[styles.guestNoticeSub, { color: palette.dim }]}>
              Sample accounts cannot be edited or copied. Sign in with Google to save your own
              balances.
            </Text>
            <Pressable
              onPress={exitGuestToSignIn}
              accessibilityRole="button"
              accessibilityLabel="Sign in"
              style={({ pressed }) => [
                styles.primaryPortalBtn,
                { backgroundColor: palette.accentButton, marginTop: 4 },
                pressed && { opacity: 0.88 },
              ]}
            >
              <Text style={[styles.primaryPortalBtnText, { color: palette.accentButtonText }]}>
                Back to sign-in
              </Text>
            </Pressable>
          </View>
        )}

        {/* Balance History */}
        <View
          style={[
            styles.panel,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <View style={styles.detailCardHeader}>
            <Text style={[styles.panelTitle, styles.detailCardTitle, { color: palette.ink }]}>
              Balance history
            </Text>
            <Text style={[styles.historyCount, { color: palette.dim }]}>
              {historyRows.length}
            </Text>
          </View>
          <View
            accessible
            accessibilityLabel={
              hasTrend
                ? `Balance history from ${formatBalance(recordedHistory[0]!, settings.hideBalances)} to ${formatBalance(recordedHistory[recordedHistory.length - 1]!, settings.hideBalances)} ${account.unit}`
                : `Balance history ${formatBalance(recordedHistory[0]!, settings.hideBalances)} ${account.unit}`
            }
          >
            <Svg viewBox="0 0 320 92" width="100%" height={112} style={styles.spark}>
              <Defs>
                <SvgLinearGradient id="sparkFill" x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0%" stopColor={palette.accent} stopOpacity="0.22" />
                  <Stop offset="100%" stopColor={palette.accent} stopOpacity="0.02" />
                </SvgLinearGradient>
              </Defs>
              <Line x1="6" y1="74" x2="314" y2="74" stroke={palette.dim} strokeOpacity="0.22" strokeDasharray="4 4" />
              <Line x1="6" y1="42" x2="314" y2="42" stroke={palette.dim} strokeOpacity="0.22" strokeDasharray="4 4" />
              <Line x1="6" y1="12" x2="314" y2="12" stroke={palette.dim} strokeOpacity="0.22" strokeDasharray="4 4" />
              <Path d={areaPath} fill="url(#sparkFill)" />
              <Path d={linePath} fill="none" stroke={palette.accent} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
              {points.map((pt, idx) => (
                <Circle
                  key={idx}
                  cx={pt.x}
                  cy={pt.y}
                  r={idx === points.length - 1 ? 4.5 : 3.5}
                  fill={palette.accent}
                  stroke={palette.surface}
                  strokeWidth={1.5}
                />
              ))}
            </Svg>
          </View>
          {account.source === 'demo' ? (
            <View style={styles.spreadRow}>
              <Text style={[styles.spreadLabel, { color: palette.dim }]}>Jun</Text>
              <Text style={[styles.spreadLabel, { color: palette.dim }]}>Sep</Text>
              <Text style={[styles.spreadLabel, { color: palette.dim }]}>Dec</Text>
            </View>
          ) : (
            <View style={styles.spreadRow}>
              <Text style={[styles.spreadLabel, { color: palette.dim }]}>
                {historyRows[historyRows.length - 1]?.date
                  ? formatDisplayDate(historyRows[historyRows.length - 1]!.date!)
                  : 'Initial'}
              </Text>
              {hasTrend && historyRows[0]?.date ? (
                <Text style={[styles.spreadLabel, { color: palette.dim }]}>
                  {formatDisplayDate(historyRows[0]!.date!)}
                </Text>
              ) : (
                <Text style={[styles.spreadLabel, { color: palette.dim }]}>Current</Text>
              )}
            </View>
          )}

          <View style={styles.historyListAfterSpark}>
            {historyRows.map((row, idx) => {
              const chip = row.date ? getMonthChip(row.date) : null;
              const delta = row.prevBalance !== null ? row.balance - row.prevBalance : null;
              const deltaLabel =
                delta === null
                  ? 'Initial'
                  : settings.hideBalances
                    ? '••••'
                    : delta > 0
                      ? `+${formatBalance(delta)}`
                      : delta < 0
                        ? `-${formatBalance(Math.abs(delta))}`
                        : 'No change';
              const deltaColor =
                delta === null
                  ? palette.dim
                  : delta > 0
                    ? palette.accent
                    : delta < 0
                      ? palette.warning
                      : palette.dim;
              return (
                <View
                  key={`${row.date ?? 'prior'}-${idx}-${row.balance}`}
                  style={[
                    styles.historyRow,
                    idx > 0 && { borderTopWidth: 1, borderTopColor: palette.rule },
                  ]}
                >
                  <View style={[styles.historyDateChip, { backgroundColor: palette.bg }]}>
                    <Text style={[styles.historyDateMonth, { color: palette.accent }]}>
                      {chip ? chip.monthUpper : '---'}
                    </Text>
                    <Text style={[styles.historyDateDay, { color: palette.ink }]}>
                      {chip ? chip.day : '--'}
                    </Text>
                  </View>

                  <View style={styles.historyInfo}>
                    <Text style={[styles.historyAmount, { color: palette.ink }]}>
                      {formatBalance(row.balance, settings.hideBalances)} {account.unit}
                    </Text>
                    <Text style={[styles.historyDateText, { color: palette.dim }]}>
                      {row.date ? formatDisplayDate(row.date) : 'Recorded earlier'}
                    </Text>
                  </View>

                  <View style={styles.historyRight}>
                    <Text style={[styles.historyDelta, { color: deltaColor }]}>
                      {deltaLabel}
                    </Text>
                    <Text style={[styles.historyRightSub, { color: palette.dim }]}>
                      {delta === null ? 'Starting' : delta === 0 ? 'Unchanged' : account.unit}
                    </Text>
                  </View>
                </View>
              );
            })}
          </View>
        </View>

        {/* Expiry Batches */}
        {(!isConnectedAirIndia || batches.length > 0) && (
        <View
          style={[
            styles.panel,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <Text style={[styles.panelTitle, { color: palette.ink }]}>Expiry batches</Text>

          {batches.length === 0 ? (
            <View style={styles.unknownBox}>
              <Text style={[styles.unknownTitle, { color: palette.ink }]}>No expiry date set</Text>
              <Text style={[styles.unknownSub, { color: palette.dim }]}>
                An unknown expiry date is kept distinct from a confirmed expiry date.
              </Text>
            </View>
          ) : (
            batches.map((batch, idx) => (
              <View
                key={batch.id}
                style={[
                  styles.batchRow,
                  idx > 0 && { borderTopWidth: 1, borderTopColor: palette.rule },
                ]}
              >
                <View style={[styles.symbolTile, { backgroundColor: palette.tint }]}>
                  {idx < 2 ? (
                    <ExpiriesTabIcon color={palette.accent} size={18} />
                  ) : (
                    <ClockIcon color={palette.accent} size={18} />
                  )}
                </View>

                <View style={{ flex: 1 }}>
                  <Text style={[styles.batchDate, { color: palette.ink }]}>
                    {formatDisplayDate(batch.date)}
                  </Text>
                  <Text style={[styles.batchMeta, { color: palette.dim }]}>
                    {batch.confirmed ? 'Confirmed' : 'Manual calendar date'}
                  </Text>
                </View>

                <Text style={[styles.batchAmount, { color: palette.ink }]}>
                  {formatBalance(batch.amount, settings.hideBalances)} {batch.unit}
                </Text>
              </View>
            ))
          )}
        </View>
        )}
        {sessionKind === 'authenticated' && authUser && account.source === 'synced' && (
          <View style={[styles.statusCard, { backgroundColor: palette.surface, borderColor: palette.border }]}>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setRemovalError(null);
                setRemovingId(account.id);
              }}
              style={({ pressed }) => [
                styles.quietEditBtn,
                { borderColor: palette.rule },
                pressed && { opacity: 0.78 },
              ]}
            >
              <TrashIcon color={palette.warning} size={16} />
              <Text style={[styles.quietEditText, { color: palette.warning }]}>Remove account</Text>
            </Pressable>
          </View>
        )}
          </View>
        </ScrollView>
      </Animated.View>
    </View>

    <Modal
      visible={Boolean(removingId)}
      transparent
      animationType="fade"
      onRequestClose={() => {
        if (removing) return;
        setRemovingId(null);
        setRemovalError(null);
      }}
    >
      <View style={styles.modalBackdrop}>
        <View
          style={[
            styles.confirmCard,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <Text accessibilityRole="header" style={[styles.panelTitle, { color: palette.ink }]}>
            Remove {account.programName}?
          </Text>
          <Text style={[styles.statusBody, { color: palette.dim }]}>
            {account.providerId === 'air-india'
              ? 'This clears your Air India sign-in, balance and history from LibreMiles on this device. Your membership and points stay with Air India.'
              : 'This removes the balance and history from LibreMiles on this device. Your membership and points stay with the provider.'}
          </Text>
          {removalError ? (
            <Text accessibilityRole="alert" style={[styles.confirmError, { color: palette.warning }]}>
              {removalError}
            </Text>
          ) : null}
          <View style={styles.confirmActions}>
            <Pressable
              accessibilityRole="button"
              disabled={removing}
              onPress={() => {
                setRemovingId(null);
                setRemovalError(null);
              }}
              style={({ pressed }) => [
                styles.confirmBtn,
                { borderColor: palette.rule, backgroundColor: palette.surfaceSoft },
                pressed && { opacity: 0.78 },
              ]}
            >
              <Text style={[styles.quietEditText, { color: palette.ink }]}>Cancel</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={removing}
              onPress={removeSyncedAccount}
              style={({ pressed }) => [
                styles.confirmBtn,
                { borderColor: palette.warning, backgroundColor: palette.warningTint },
                removing && { opacity: 0.65 },
                !removing && pressed && { opacity: 0.82 },
              ]}
            >
              <Text style={[styles.quietEditText, { color: palette.warning }]}>
                {removing ? 'Removing…' : 'Remove'}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  body: {
    paddingHorizontal: 18,
    marginTop: -20,
    gap: 14,
  },
  heroBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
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
  compactPartnerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    padding: 13,
    borderRadius: 18,
    borderWidth: 1,
    marginBottom: 12,
  },
  compactPartnerName: {
    fontSize: 15,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  compactPartnerMeta: {
    fontSize: 12,
    marginTop: 2,
  },
  compactPartnerBalance: {
    fontSize: 14,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  compactPartnerInr: {
    fontSize: 11.5,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
    marginTop: 1,
    fontVariant: ['tabular-nums'],
  },
  sheetBody: {
    gap: 14,
    paddingTop: 4,
  },
  missingWrap: {
    padding: 24,
  },
  missingText: {
    fontSize: 14,
  },
  ticket: {
    borderRadius: 23,
    padding: 22,
    gap: 10,
  },
  ticketEyebrow: {
    color: '#B8DCE0',
    fontSize: 12.5,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
    letterSpacing: 0.2,
    marginTop: 2,
  },
  ticketBalance: {
    color: '#FFFFFF',
    fontSize: 31,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: -1.3,
    fontVariant: ['tabular-nums'],
  },
  ticketMeta: {
    color: '#D7E8EC',
    fontSize: 13.5,
    fontFamily: FONT_FAMILY.medium,
  },
  ticketValuationRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    paddingTop: 12,
    marginTop: 4,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.14)',
  },
  ticketValuationRight: {
    alignItems: 'flex-end',
  },
  ticketValuationLabel: {
    color: '#9CC7CD',
    fontSize: 10,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: 0.7,
    marginBottom: 2,
  },
  ticketValuationValue: {
    color: '#88F5CE',
    fontSize: 17,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  ticketValuationRate: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  detailCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 12,
  },
  detailCardTitle: {
    marginBottom: 0,
  },
  detailBody: {
    gap: 10,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  detailTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  detailValue: {
    fontSize: 18,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: -0.5,
    fontVariant: ['tabular-nums'],
  },
  detailSub: {
    fontSize: 13.5,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  statusCard: {
    borderRadius: 21,
    borderWidth: 1,
    padding: 16,
    gap: 10,
  },
  statusPillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  statusPill: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  statusPillText: {
    fontSize: 12,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  statusInlineNote: {
    fontSize: 12.5,
    fontFamily: FONT_FAMILY.regular,
  },
  statusBody: {
    fontSize: 13,
    lineHeight: 19,
  },
  browserNoticeBox: {
    borderRadius: 13,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  browserNoticeText: {
    fontSize: 12.5,
    lineHeight: 18,
    fontFamily: FONT_FAMILY.medium,
  },
  primaryPortalBtn: {
    minHeight: 48,
    borderRadius: 24,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 18,
    marginTop: 2,
  },
  primaryPortalBtnText: {
    fontSize: 14.5,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  quietEditBtn: {
    minHeight: 44,
    borderRadius: 22,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingHorizontal: 14,
  },
  quietEditText: {
    fontSize: 13.5,
    fontFamily: FONT_FAMILY.medium,
    fontWeight: '500',
  },
  panel: {
    borderRadius: 21,
    borderWidth: 1,
    padding: 16,
  },
  panelTitle: {
    fontSize: 17,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: -0.5,
    marginBottom: 10,
  },
  spark: {
    width: '100%',
    height: 112,
  },
  spreadRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  spreadLabel: {
    fontSize: 12.5,
    fontFamily: FONT_FAMILY.medium,
  },
  batchRow: {
    minHeight: 58,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  symbolTile: {
    width: 34,
    height: 34,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  batchDate: {
    fontSize: 14,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  batchMeta: {
    fontSize: 12,
    marginTop: 2,
  },
  batchAmount: {
    fontSize: 14,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  unknownBox: {
    paddingVertical: 6,
    gap: 4,
  },
  unknownTitle: {
    fontSize: 14,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  unknownSub: {
    fontSize: 13,
    lineHeight: 19,
  },
  guestNoticeCard: {
    borderRadius: 21,
    borderWidth: 1,
    padding: 16,
    gap: 8,
  },
  guestNoticeTitle: {
    fontSize: 14.5,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
  },
  guestNoticeSub: {
    fontSize: 13,
    lineHeight: 19,
  },
  headerSyncBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.3)',
  },
  headerSyncText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(4, 15, 28, 0.56)',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  confirmCard: {
    borderRadius: 22,
    borderWidth: 1,
    padding: 20,
    gap: 12,
  },
  confirmError: {
    fontSize: 13,
    lineHeight: 18,
  },
  confirmActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  confirmBtn: {
    flex: 1,
    height: 44,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  historyCount: {
    fontSize: 13.5,
    fontFamily: FONT_FAMILY.medium,
  },
  historyList: {
    marginTop: 4,
  },
  historyListAfterSpark: {
    marginTop: 10,
  },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingVertical: 11,
  },
  historyDateChip: {
    width: 46,
    borderRadius: 13,
    paddingTop: 6,
    paddingBottom: 6,
    alignItems: 'center',
  },
  historyDateMonth: {
    fontSize: 10,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: 0.7,
  },
  historyDateDay: {
    fontSize: 21,
    lineHeight: 24,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: -0.8,
    fontVariant: ['tabular-nums'],
  },
  historyInfo: {
    flex: 1,
    minWidth: 0,
  },
  historyAmount: {
    fontSize: 16,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: -0.4,
    fontVariant: ['tabular-nums'],
  },
  historyDateText: {
    fontSize: 12.5,
    fontFamily: FONT_FAMILY.regular,
    marginTop: 2,
  },
  historyRight: {
    alignItems: 'flex-end',
  },
  historyDelta: {
    fontSize: 12.5,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  historyRightSub: {
    fontSize: 12,
    fontFamily: FONT_FAMILY.regular,
    marginTop: 2,
  },
});
