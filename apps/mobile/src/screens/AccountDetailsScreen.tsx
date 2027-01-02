import {
  EmiratesBrowserPilot,
  emiratesBrowserPilotEnabled,
} from '../loyalty-accounts/emirates/EmiratesBrowserPilot';
import {
  BritishAirwaysBrowserPilot,
  britishAirwaysBrowserPilotEnabled,
} from '../loyalty-accounts/british-airways/BritishAirwaysBrowserPilot';
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  Animated,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAndroidBack } from '../components/useAndroidBack';
import { ContinuousHeader } from '../components/ContinuousHeader';
import { ExpirySummaryRow } from '../components/ExpirySummaryRow';
import {
  getPartnerBackdropBaseColor,
  PartnerHeroBackdrop,
} from '../components/PartnerHeroBackdrop';
import { PortfolioOverviewCard } from '../components/PortfolioOverviewCard';
import {
  ArrowRightIcon,
  BadgeCheckIcon,
  ChevronDownIcon,
  CheckCircleIcon,
  ChevronLeftIcon,
  ExpiriesTabIcon,
  InfoIcon,
  LinkIcon,
  RefreshIcon,
  TrashIcon,
  TrendingDownIcon,
  TrendingUpIcon,
} from '../components/Icons';
import { PartnerTierInfoModal } from '../components/PartnerTierInfoModal';
import { ProviderMark } from '../components/ProviderMark';
import { TierBadge } from '../components/TierBadge';
import { PartnerSyncStatusLine } from '../components/PartnerSyncStatusLine';
import { openPartnerPortalInAppBrowser } from '../loyalty-accounts/browserTransport';
import {
  AccorBrowserPilot,
  accorBrowserPilotEnabled,
} from '../loyalty-accounts/accor/AccorBrowserPilot';
import {
  AirIndiaBrowserPilot,
  airIndiaBrowserPilotEnabled,
} from '../loyalty-accounts/air-india/AirIndiaBrowserPilot';
import {
  IndiGoBrowserPilot,
  indigoBrowserPilotEnabled,
} from '../loyalty-accounts/indigo/IndiGoBrowserPilot';
import {
  MarriottBrowserPilot,
  marriottBrowserPilotEnabled,
} from '../loyalty-accounts/marriott/MarriottBrowserPilot';
import {
  KrisFlyerBrowserPilot,
  krisflyerBrowserPilotEnabled,
} from '../loyalty-accounts/singapore-airlines/KrisFlyerBrowserPilot';
import {
  QatarBrowserPilot,
  qatarBrowserPilotEnabled,
} from '../loyalty-accounts/qatar-airways/QatarBrowserPilot';
import {
  VirginAtlanticBrowserPilot,
  virginAtlanticBrowserPilotEnabled,
} from '../loyalty-accounts/virgin-atlantic/VirginAtlanticBrowserPilot';
import { clearOwnedPartnerStores } from '../loyalty-accounts/partnerSession';
import {
  getPartnerIntegration,
  getProviderAutoSyncStatus,
  resolvePartnerTierBadge,
} from '../loyalty-accounts/registry';
import {
  getPartnerInrRate,
  PARTNER_INR_VALUATIONS,
  type PortfolioInrSummary,
} from '../data/valuations';
import type { PartnerSyncAttempt } from '../observability/syncStatusEmit';
import { useWalletRefreshControl } from '../components/useWalletRefreshControl';
import { useWallet } from '../state/WalletContext';
import { supportsManualWallet } from '../data/addAccountDirectory';
import { DEMO_WALLET_NOW_MS } from '../data/fixtures';
import { FONT_FAMILY, type ThemePalette } from '../theme/tokens';
import {
  daysBetweenCalendarDates,
  formatDisplayDate,
  formatHistoryTimestamp,
  formatMonthYearExpiry,
  formatRelativeSyncTime,
  getMonthChip,
  parseSyncTimestamp,
} from '../utils/dates';
import {
  formatBalance,
  formatHistoryChange,
  formatWalletAccountStatus,
  type HistoryChangeDisplay,
  type NextExpiryItem,
  sortHistoryEntries,
  undatedPartnerExpiryLabel,
} from '../utils/format';
import {
  CLOUD_COPY_LEGACY_NOTICE,
  CLOUD_COPY_VIEW_ONLY_NOTICE,
  WALLET_REMOVAL_NOTICE,
} from '../utils/walletMessages';
import { canLinkPartnerMembershipOnThisDevice } from '../loyalty-accounts/partnerMembershipLink';
import { needsTextReflow } from '../utils/readableText';

type HistoryRow = {
  balance: number;
  date: string | null;
  syncedAt: string | null;
  prevBalance: number | null;
};

interface AccountDetailsScreenProps {
  accountId: string;
  onClose: () => void;
}

export function AccountDetailsScreen({
  accountId,
  onClose,
}: AccountDetailsScreenProps) {
  const insets = useSafeAreaInsets();
  const historyReflow = needsTextReflow(useWindowDimensions().fontScale);
  const {
    palette,
    resolvedTheme,
    accounts,
    referenceToday,
    authUser,
    sessionKind,
    isGuestMode,
    exitGuestToSignIn,
    removePersonalAccount,
    disconnectPartnerOnThisDevice,
    setModal,
    beginPartnerSyncAttempt,
  } = useWallet();
  const refreshControl = useWalletRefreshControl();
  const [historySelection, setHistorySelection] = useState<{
    accountId: string;
    row: HistoryRow;
  } | null>(null);
  const selectedHistoryRow =
    historySelection?.accountId === accountId ? historySelection.row : null;
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  const [browserBusy, setBrowserBusy] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const [removalError, setRemovalError] = useState<string | null>(null);
  const [disconnectingId, setDisconnectingId] = useState<string | null>(null);
  const [disconnecting, setDisconnecting] = useState(false);
  const [disconnectError, setDisconnectError] = useState<string | null>(null);
  const [pilotSession, setPilotSession] = useState<{
    userId: string;
    attempt?: PartnerSyncAttempt;
  } | null>(null);
  const [showValuationNote, setShowValuationNote] = useState(false);
  const [showTierInfo, setShowTierInfo] = useState(false);
  const [containerHeight, setContainerHeight] = useState(0);
  const [overviewHeight, setOverviewHeight] = useState(208);
  const [sheetDetent, setSheetDetent] = useState<'overview' | 'expanded'>(
    'overview',
  );

  const expandedTop = insets.top + 56;
  const overviewCardTop = insets.top + 62;
  const rawOverviewTop = overviewCardTop + overviewHeight + 10;
  const overviewTop =
    containerHeight > 0
      ? Math.min(
          rawOverviewTop,
          Math.max(expandedTop + 180, containerHeight - 150),
        )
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
    [sheetTopAnim],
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
        const next = Math.max(
          exp - 16,
          Math.min(ov + 28, dragStartTopRef.current + gesture.dy),
        );
        sheetTopRef.current = next;
        sheetTopAnim.setValue(next);
      },
      onPanResponderRelease: (_, gesture) => {
        const { expandedTop: exp, overviewTop: ov } = boundsRef.current;
        if (Math.abs(gesture.dy) < 6 && Math.abs(gesture.vy) < 0.15) {
          snapSheetTo(
            detentRef.current === 'overview' ? 'expanded' : 'overview',
          );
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
        snapSheetTo(
          sheetTopRef.current < (exp + ov) / 2 ? 'expanded' : 'overview',
        );
      },
      onPanResponderTerminate: () => {
        const { expandedTop: exp, overviewTop: ov } = boundsRef.current;
        snapSheetTo(
          sheetTopRef.current < (exp + ov) / 2 ? 'expanded' : 'overview',
        );
      },
    }),
  ).current;

  const animRangeEnd = Math.max(expandedTop + 1, overviewTop);
  const overviewOpacity = sheetTopAnim.interpolate({
    inputRange: [
      expandedTop,
      expandedTop + (animRangeEnd - expandedTop) * 0.45,
      animRangeEnd,
    ],
    outputRange: [0, 0.4, 1],
    extrapolate: 'clamp',
  });
  const overviewTranslateY = sheetTopAnim.interpolate({
    inputRange: [expandedTop, animRangeEnd],
    outputRange: [18, 0],
    extrapolate: 'clamp',
  });
  const compactHeaderOpacity = sheetTopAnim.interpolate({
    inputRange: [
      expandedTop,
      expandedTop + (animRangeEnd - expandedTop) * 0.55,
    ],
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
  const partnerSummary = useMemo<PortfolioInrSummary>(() => {
    if (!account) {
      return {
        totalInr: 0,
        valuedAccountCount: 0,
        unvaluedAccountCount: 0,
        historyPoints: [],
        lowInr: 0,
        highInr: 0,
        deltaInr: 0,
        deltaPercent: null,
        firstDate: null,
        lastDate: null,
      };
    }
    const points =
      account.historyEntries && account.historyEntries.length > 0
        ? sortHistoryEntries(account.historyEntries).map((entry) => ({
            valueInr: entry.balance,
            date: entry.date,
          }))
        : (account.history && account.history.length > 0
            ? account.history
            : [account.balance]
          ).map((balance) => ({ valueInr: balance, date: null }));
    const values = points.map((pt) => pt.valueInr);
    const lowInr = Math.min(...values);
    const highInr = Math.max(...values);
    const firstVal = values[0]!;
    const lastVal = values[values.length - 1]!;
    const deltaInr = lastVal - firstVal;
    const deltaPercent =
      points.length >= 2 && firstVal > 0 ? (deltaInr / firstVal) * 100 : null;
    return {
      totalInr: account.balance,
      valuedAccountCount: 1,
      unvaluedAccountCount: 0,
      historyPoints: points,
      lowInr,
      highInr,
      deltaInr,
      deltaPercent,
      firstDate: points[0]?.date ?? null,
      lastDate: points[points.length - 1]?.date ?? null,
    };
  }, [account]);
  const partnerIntegration = account
    ? getPartnerIntegration(account.providerId)
    : undefined;
  const isSyncedPartner =
    account?.source === 'synced' && Boolean(partnerIntegration);
  const isRestoredPartnerCopy = isSyncedPartner && !account?.syncMemberKey;
  const canLinkOnThisDevice = Boolean(
    account &&
      authUser?.id &&
      canLinkPartnerMembershipOnThisDevice(account, authUser.id),
  );
  const partnerSyncUser =
    sessionKind === 'authenticated' &&
    isSyncedPartner &&
    (!isRestoredPartnerCopy || canLinkOnThisDevice)
      ? authUser
      : null;
  const canSyncAirIndia =
    airIndiaBrowserPilotEnabled &&
    account?.providerId === 'air-india' &&
    partnerSyncUser;
  const canSyncIndiGo =
    indigoBrowserPilotEnabled &&
    account?.providerId === 'indigo' &&
    partnerSyncUser;
  const canSyncAccor =
    accorBrowserPilotEnabled &&
    account?.providerId === 'accor' &&
    partnerSyncUser;
  const canSyncMarriott =
    marriottBrowserPilotEnabled &&
    account?.providerId === 'marriott' &&
    partnerSyncUser;
  const canSyncKrisFlyer =
    krisflyerBrowserPilotEnabled &&
    account?.providerId === 'singapore-airlines' &&
    partnerSyncUser;
  const canSyncQatar =
    qatarBrowserPilotEnabled &&
    account?.providerId === 'qatar-airways' &&
    partnerSyncUser;
  const canSyncVirginAtlantic =
    virginAtlanticBrowserPilotEnabled &&
    account?.providerId === 'virgin-atlantic' &&
    partnerSyncUser;
  const canSyncEmirates =
    emiratesBrowserPilotEnabled &&
    account?.providerId === 'emirates' &&
    partnerSyncUser;
  const canSyncBritishAirways =
    britishAirwaysBrowserPilotEnabled &&
    account?.providerId === 'british-airways' &&
    partnerSyncUser;
  const activeSyncUser =
    canSyncAirIndia ||
    canSyncIndiGo ||
    canSyncAccor ||
    canSyncMarriott ||
    canSyncKrisFlyer ||
    canSyncQatar ||
    canSyncVirginAtlantic ||
    canSyncEmirates ||
    canSyncBritishAirways ||
    null;
  const partnerOpen = Boolean(
    activeSyncUser && pilotSession?.userId === activeSyncUser.id,
  );
  useAndroidBack(
    !partnerOpen && !removingId && !showTierInfo && !selectedHistoryRow,
    onClose,
  );
  const canCheckOfficialPortal =
    !isGuestMode &&
    sessionKind === 'authenticated' &&
    Boolean(authUser?.id) &&
    account?.source === 'manual' &&
    Boolean(partnerIntegration);

  const handleOpenOfficialPortal = async () => {
    const capturedUserId = authUser?.id ?? null;
    if (!account || !canCheckOfficialPortal || !capturedUserId || browserBusy)
      return;
    setBrowserBusy(true);
    setBrowserNotice(null);
    try {
      const result = await openPartnerPortalInAppBrowser(
        account.providerId,
        sessionKind,
      );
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

  if (
    canSyncAirIndia &&
    pilotSession &&
    pilotSession.userId === canSyncAirIndia.id
  ) {
    return (
      <AirIndiaBrowserPilot
        accountId={accountId}
        ownerId={pilotSession.userId}
        syncAttempt={pilotSession.attempt}
        onClose={() => setPilotSession(null)}
        onSynced={() => setPilotSession(null)}
      />
    );
  }
  if (
    canSyncIndiGo &&
    pilotSession &&
    pilotSession.userId === canSyncIndiGo.id
  ) {
    return (
      <IndiGoBrowserPilot
        accountId={accountId}
        ownerId={pilotSession.userId}
        syncAttempt={pilotSession.attempt}
        onClose={() => setPilotSession(null)}
        onSynced={() => setPilotSession(null)}
      />
    );
  }
  if (canSyncAccor && pilotSession && pilotSession.userId === canSyncAccor.id) {
    return (
      <AccorBrowserPilot
        accountId={accountId}
        ownerId={pilotSession.userId}
        syncAttempt={pilotSession.attempt}
        onClose={() => setPilotSession(null)}
        onSynced={() => setPilotSession(null)}
      />
    );
  }
  if (
    canSyncMarriott &&
    pilotSession &&
    pilotSession.userId === canSyncMarriott.id
  ) {
    return (
      <MarriottBrowserPilot
        accountId={accountId}
        ownerId={pilotSession.userId}
        syncAttempt={pilotSession.attempt}
        onClose={() => setPilotSession(null)}
        onSynced={() => setPilotSession(null)}
      />
    );
  }
  if (
    canSyncKrisFlyer &&
    pilotSession &&
    pilotSession.userId === canSyncKrisFlyer.id
  ) {
    return (
      <KrisFlyerBrowserPilot
        accountId={accountId}
        ownerId={pilotSession.userId}
        syncAttempt={pilotSession.attempt}
        onClose={() => setPilotSession(null)}
        onSynced={() => setPilotSession(null)}
      />
    );
  }
  if (canSyncQatar && pilotSession && pilotSession.userId === canSyncQatar.id) {
    return (
      <QatarBrowserPilot
        accountId={accountId}
        ownerId={pilotSession.userId}
        syncAttempt={pilotSession.attempt}
        onClose={() => setPilotSession(null)}
        onSynced={() => setPilotSession(null)}
      />
    );
  }
  if (
    canSyncVirginAtlantic &&
    pilotSession &&
    pilotSession.userId === canSyncVirginAtlantic.id
  ) {
    return (
      <VirginAtlanticBrowserPilot
        accountId={accountId}
        ownerId={pilotSession.userId}
        syncAttempt={pilotSession.attempt}
        onClose={() => setPilotSession(null)}
        onSynced={() => setPilotSession(null)}
      />
    );
  }
  if (
    canSyncEmirates &&
    pilotSession &&
    pilotSession.userId === canSyncEmirates.id
  ) {
    return (
      <EmiratesBrowserPilot
        accountId={accountId}
        ownerId={pilotSession.userId}
        syncAttempt={pilotSession.attempt}
        onClose={() => setPilotSession(null)}
        onSynced={() => setPilotSession(null)}
      />
    );
  }
  if (
    canSyncBritishAirways &&
    pilotSession &&
    pilotSession.userId === canSyncBritishAirways.id
  ) {
    return (
      <BritishAirwaysBrowserPilot
        accountId={accountId}
        ownerId={pilotSession.userId}
        syncAttempt={pilotSession.attempt}
        onClose={() => setPilotSession(null)}
        onSynced={() => setPilotSession(null)}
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
      ? sortHistoryEntries(account.historyEntries).map((entry) => entry.balance)
      : (account.history ?? [account.balance]);
  const fallbackLatestDate =
    parseSyncTimestamp(account.lastSyncedAt ?? account.updatedAt)?.isoDate ??
    null;
  const historyRows = (
    account.historyEntries && account.historyEntries.length > 0
      ? sortHistoryEntries(account.historyEntries).map((entry) => ({
          balance: entry.balance,
          date: entry.date as string | null,
          syncedAt: entry.syncedAt ?? null,
        }))
      : recordedHistory.map((balance, idx) => ({
          balance,
          date: idx === recordedHistory.length - 1 ? fallbackLatestDate : null,
          syncedAt:
            idx === recordedHistory.length - 1
              ? (account.lastSyncedAt ?? account.updatedAt)
              : null,
        }))
  )
    .map((row, idx, arr) => ({
      ...row,
      prevBalance: idx > 0 ? arr[idx - 1]!.balance : null,
    }))
    .reverse();
  const historyDates = historyRows.map(
    (row) =>
      parseSyncTimestamp(row.syncedAt)?.isoDate ??
      parseSyncTimestamp(row.date)?.isoDate ??
      null,
  );
  const historyYears = historyDates.map((date) => date?.slice(0, 4));
  const selectedHistoryChange = selectedHistoryRow
    ? formatHistoryChange(
        selectedHistoryRow.balance,
        selectedHistoryRow.prevBalance,
      )
    : null;
  const selectedHistoryTone = selectedHistoryChange
    ? historyToneColors(selectedHistoryChange, palette)
    : null;
  const isSamplePartner =
    isGuestMode && account.source === 'demo' && Boolean(partnerIntegration);
  const hasPartnerHistory = isSyncedPartner || isSamplePartner;
  const historyNowMs = isSamplePartner ? DEMO_WALLET_NOW_MS : nowMs;
  const selectedHistoryTime = selectedHistoryRow
    ? historyRelativeTime(selectedHistoryRow, hasPartnerHistory, historyNowMs)
    : null;
  const canRemoveAccount =
    sessionKind === 'authenticated' &&
    Boolean(authUser) &&
    (account.source === 'manual' || account.source === 'synced');
  const unlinksOnRemoval = isSyncedPartner;
  const canDisconnectOnThisDevice = Boolean(
    isSyncedPartner &&
      account.syncMemberKey &&
      account.membershipEnrolled === true &&
      authUser,
  );
  const clearThisDevicePartnerSession = async () => {
    if (!account || !authUser) return false;
    if (
      account.source === 'synced' &&
      (account.providerId === 'air-india' ||
        account.providerId === 'indigo' ||
        account.providerId === 'accor' ||
        account.providerId === 'marriott' ||
        account.providerId === 'singapore-airlines' ||
        account.providerId === 'qatar-airways' ||
        account.providerId === 'virgin-atlantic' ||
        account.providerId === 'emirates' ||
        account.providerId === 'british-airways')
    ) {
      const providerLabel =
        account.providerId === 'indigo'
          ? 'IndiGo'
          : account.providerId === 'accor'
            ? 'ALL Accor'
            : account.providerId === 'marriott'
              ? 'Marriott Bonvoy'
              : account.providerId === 'singapore-airlines'
                ? 'Singapore KrisFlyer'
                : account.providerId === 'qatar-airways'
                  ? 'Qatar Privilege Club'
                  : account.providerId === 'virgin-atlantic'
                    ? 'Virgin Atlantic Flying Club'
                    : account.providerId === 'emirates'
                      ? 'Emirates Skywards'
                      : account.providerId === 'british-airways'
                        ? 'British Airways Club'
                        : 'Air India';
      const clearResult = await clearOwnedPartnerStores(
        authUser.id,
        account.providerId,
      );
      if (clearResult === 'unavailable') {
        setRemovalError(
          `Open the latest installed LibreMiles app to clear your ${providerLabel} session.`,
        );
        setDisconnectError(
          `Open the latest installed LibreMiles app to clear your ${providerLabel} session.`,
        );
        return false;
      }
      if (clearResult !== 'cleared') throw new Error('Session still active');
    }
    return true;
  };
  const disconnectThisDevice = async () => {
    if (disconnecting || !canDisconnectOnThisDevice || !authUser || !account)
      return;
    setDisconnecting(true);
    setDisconnectError(null);
    try {
      if (!(await clearThisDevicePartnerSession())) return;
      const current = sessionSnapshotRef.current;
      if (
        !mountedRef.current ||
        current.sessionKind !== 'authenticated' ||
        current.userId !== authUser.id ||
        !current.accounts.some(
          (entry) => entry.id === account.id && entry.source === account.source,
        )
      )
        return;
      if (!disconnectPartnerOnThisDevice(authUser.id, account.id)) return;
      setDisconnectingId(null);
    } catch {
      setDisconnectError(
        'Couldn’t clear the browser session. This device is still linked. Please retry.',
      );
    } finally {
      if (mountedRef.current) setDisconnecting(false);
    }
  };
  const removeAccount = async () => {
    if (removing || !canRemoveAccount || !authUser) return;
    setRemoving(true);
    setRemovalError(null);
    try {
      if (
        account.source === 'synced' &&
        (account.providerId === 'air-india' ||
          account.providerId === 'indigo' ||
          account.providerId === 'accor' ||
          account.providerId === 'marriott' ||
          account.providerId === 'singapore-airlines' ||
          account.providerId === 'qatar-airways' ||
          account.providerId === 'virgin-atlantic' ||
          account.providerId === 'emirates' ||
          account.providerId === 'british-airways')
      ) {
        const providerLabel =
          account.providerId === 'indigo'
            ? 'IndiGo'
            : account.providerId === 'accor'
              ? 'ALL Accor'
              : account.providerId === 'marriott'
                ? 'Marriott Bonvoy'
                : account.providerId === 'singapore-airlines'
                  ? 'Singapore KrisFlyer'
                  : account.providerId === 'qatar-airways'
                    ? 'Qatar Privilege Club'
                    : account.providerId === 'virgin-atlantic'
                      ? 'Virgin Atlantic Flying Club'
                      : account.providerId === 'emirates'
                        ? 'Emirates Skywards'
                        : account.providerId === 'british-airways'
                          ? 'British Airways Club'
                          : 'Air India';
        const clearResult = await clearOwnedPartnerStores(
          authUser.id,
          account.providerId,
        );
        if (clearResult === 'unavailable') {
          setRemovalError(
            `Open the latest installed LibreMiles app to clear your ${providerLabel} session.`,
          );
          return;
        }
        if (clearResult !== 'cleared') throw new Error('Session still active');
      }
      const current = sessionSnapshotRef.current;
      if (
        !mountedRef.current ||
        current.sessionKind !== 'authenticated' ||
        current.userId !== authUser.id ||
        !current.accounts.some(
          (entry) => entry.id === account.id && entry.source === account.source,
        )
      )
        return;
      if (!removePersonalAccount(authUser.id, account.id, account.source))
        return;
      onClose();
    } catch {
      setRemovalError(
        account.source === 'synced'
          ? 'Couldn’t clear the browser session. Your account is still in the wallet. Please retry.'
          : 'Couldn’t remove the account. Please retry.',
      );
    } finally {
      if (mountedRef.current) setRemoving(false);
    }
  };
  const partnerExactExpiryDate =
    (account.source === 'synced' || isSamplePartner) &&
    (account.providerId === 'qatar-airways' ||
      account.providerId === 'british-airways')
      ? account.expiryDate
      : null;
  const batches =
    account.batches && account.batches.length > 0
      ? account.batches
      : account.expiryDate && !partnerExactExpiryDate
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
    account.providerId !== 'custom'
      ? PARTNER_INR_VALUATIONS[account.providerId]?.basis
      : null;
  const isConnectedAirIndia =
    account.providerId === 'air-india' &&
    (account.source === 'synced' || account.source === 'demo');
  const isConnectedIndiGo =
    account.providerId === 'indigo' &&
    (account.source === 'synced' || account.source === 'demo');
  const isConnectedAccor =
    account.providerId === 'accor' &&
    (account.source === 'synced' || account.source === 'demo');
  const isConnectedMarriott =
    account.providerId === 'marriott' &&
    (account.source === 'synced' || account.source === 'demo');
  const isConnectedKrisFlyer =
    account.providerId === 'singapore-airlines' &&
    (account.source === 'synced' || account.source === 'demo');
  const isConnectedQatar =
    account.providerId === 'qatar-airways' &&
    (account.source === 'synced' || account.source === 'demo');
  const isConnectedVirginAtlantic =
    account.providerId === 'virgin-atlantic' &&
    (account.source === 'synced' || account.source === 'demo');
  const isConnectedEmirates =
    account.providerId === 'emirates' && account.source === 'synced';
  const isConnectedBritishAirways =
    account.providerId === 'british-airways' && account.source === 'synced';
  const isConnectedPartner =
    isConnectedAirIndia ||
    isConnectedIndiGo ||
    isConnectedAccor ||
    isConnectedMarriott ||
    isConnectedKrisFlyer ||
    isConnectedQatar ||
    isConnectedVirginAtlantic ||
    isConnectedEmirates ||
    isConnectedBritishAirways;
  const pointsExpiryMonthYear = account.pointsExpiry
    ? formatMonthYearExpiry(
        account.pointsExpiry.month,
        account.pointsExpiry.year,
      )
    : '';
  const parsedSyncTime = isConnectedPartner
    ? parseSyncTimestamp(account.lastSyncedAt ?? account.updatedAt)
    : null;
  const updatedLabel = parsedSyncTime
    ? formatDisplayDate(parsedSyncTime.isoDate)
    : null;
  const tierBadge = isConnectedPartner
    ? resolvePartnerTierBadge(
        account.providerId,
        account.membershipTier,
        resolvedTheme,
      )
    : null;
  const providerSyncStatus =
    !supportsManualWallet(Platform.OS) &&
    !isGuestMode &&
    account.source === 'manual' &&
    !isCustomProgram
      ? getProviderAutoSyncStatus(account.providerId)
      : null;

  return (
    <>
      <View
        style={[
          styles.container,
          { backgroundColor: getPartnerBackdropBaseColor(account.providerId) },
        ]}
        onLayout={(e) => setContainerHeight(e.nativeEvent.layout.height)}
      >
        {/* Partner-specific themed backdrop */}
        <PartnerHeroBackdrop
          providerId={account.providerId}
          height={Math.max(320, overviewTop + 36)}
        />

        <View style={[styles.fixedTopBar, { paddingTop: insets.top }]}>
          <View style={styles.topBarRow}>
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Back"
              style={({ pressed }) => [
                styles.backBtn,
                pressed && { opacity: 0.7 },
              ]}
            >
              <ChevronLeftIcon color="#EDF6FF" size={18} />
              <Text style={styles.backText}>Back</Text>
            </Pressable>

            {activeSyncUser || isSamplePartner ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Sync now"
                onPress={() =>
                  activeSyncUser
                    ? setPilotSession({
                        userId: activeSyncUser.id,
                        attempt: beginPartnerSyncAttempt(activeSyncUser.id),
                      })
                    : exitGuestToSignIn()
                }
                style={({ pressed }) => [
                  styles.headerSyncBtn,
                  pressed && { opacity: 0.78 },
                ]}
              >
                <RefreshIcon color="#FFFFFF" size={14} />
                <Text style={styles.headerSyncText}>Sync now</Text>
              </Pressable>
            ) : null}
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
            totalAccounts={1}
            summary={partnerSummary}
            onInfoPress={() => setShowValuationNote((v) => !v)}
            eyebrowLabel={account.programName.toUpperCase()}
            displayMode="units"
            unitLabel={account.unit}
            badgeText={
              tierBadge ? tierBadge.label : account.category.toUpperCase()
            }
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
        <Animated.View
          style={[
            styles.sheet,
            { backgroundColor: palette.bg, top: sheetTopAnim },
          ]}
        >
          <View
            {...panResponder.panHandlers}
            accessible
            accessibilityRole="button"
            testID="details-sheet-handle"
            accessibilityLabel="Drag or tap to expand or collapse account details"
            style={styles.grabberWrap}
          >
            <View style={[styles.grabber, { backgroundColor: palette.dim }]} />
          </View>

          <ScrollView
            style={styles.sheetScroll}
            refreshControl={refreshControl}
            contentContainerStyle={{
              paddingBottom: Math.max(32, insets.bottom + 24),
            }}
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
              <View
                style={[
                  styles.compactPartnerRow,
                  {
                    backgroundColor: palette.surface,
                    borderColor: palette.border,
                  },
                ]}
              >
                <ProviderMark
                  providerId={account.providerId}
                  programName={account.programName}
                  size={38}
                />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text
                    style={[styles.compactPartnerName, { color: palette.ink }]}
                    numberOfLines={1}
                  >
                    {account.programName}
                  </Text>
                  <Text
                    style={[styles.compactPartnerMeta, { color: palette.dim }]}
                    numberOfLines={1}
                  >
                    {hasPartnerHistory
                      ? formatWalletAccountStatus(account, historyNowMs)
                      : `${account.statusText}${updatedLabel ? ` · ${updatedLabel}` : ''}`}
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text
                    style={[
                      styles.compactPartnerBalance,
                      { color: palette.ink },
                    ]}
                  >
                    {formatBalance(account.balance)} {account.unit}
                  </Text>
                </View>
              </View>
            </Animated.View>

            {showValuationNote && (
              <View
                style={[
                  styles.browserNoticeBox,
                  {
                    backgroundColor: palette.surface,
                    borderColor: palette.rule,
                  },
                ]}
              >
                <Text
                  style={[styles.browserNoticeText, { color: palette.dim }]}
                >
                  {partnerValuationBasis
                    ? `Estimated using ${partnerValuationBasis}. Actual redemption value varies by booking.`
                    : 'Custom programs do not have a default INR valuation rate.'}
                </Text>
              </View>
            )}

            <View style={styles.sheetBody}>
              <PartnerSyncStatusLine
                key={account.providerId}
                providerId={account.providerId}
              />
              {isRestoredPartnerCopy && !activeSyncUser && (
                <Text style={[styles.statusBody, { color: palette.dim }]}>
                  {account.membershipEnrolled
                    ? CLOUD_COPY_VIEW_ONLY_NOTICE
                    : CLOUD_COPY_LEGACY_NOTICE}
                </Text>
              )}

              {isConnectedPartner && (
                <>
                  {/* Points expiry */}
                  <View
                    style={[
                      styles.panel,
                      {
                        backgroundColor: palette.surface,
                        borderColor: palette.border,
                      },
                    ]}
                  >
                    <View style={styles.detailCardHeader}>
                      <Text
                        style={[
                          styles.panelTitle,
                          styles.detailCardTitle,
                          { color: palette.ink },
                        ]}
                      >
                        Points expiry
                      </Text>
                      {!partnerExactExpiryDate &&
                        !(account.pointsExpiry && pointsExpiryMonthYear) && (
                          <View
                            style={[
                              styles.statusPill,
                              {
                                backgroundColor:
                                  isConnectedIndiGo || isConnectedVirginAtlantic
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
                                    isConnectedIndiGo ||
                                    isConnectedVirginAtlantic
                                      ? palette.accent
                                      : palette.dim,
                                },
                              ]}
                            >
                              {undatedPartnerExpiryLabel(account) ??
                                'Unavailable'}
                            </Text>
                          </View>
                        )}
                    </View>

                    {partnerExactExpiryDate ? (
                      <ExpirySummaryRow
                        item={{
                          precision: 'day',
                          id: `${account.id}:points-expiry`,
                          accountId: account.id,
                          programName: account.programName,
                          providerId: account.providerId,
                          amount: account.balance,
                          unit: account.unit,
                          date: partnerExactExpiryDate,
                          confirmed: account.expiryConfirmed,
                          isManual: false,
                          totalAccountBalance: account.balance,
                          daysLeft: daysBetweenCalendarDates(
                            referenceToday,
                            partnerExactExpiryDate,
                          ),
                        }}
                        palette={palette}
                      />
                    ) : account.pointsExpiry && pointsExpiryMonthYear ? (
                      <ExpirySummaryRow
                        item={
                          {
                            precision: 'month-year',
                            id: `${account.id}:points-expiry`,
                            accountId: account.id,
                            programName: account.programName,
                            providerId: account.providerId,
                            amount: account.pointsExpiry.amount,
                            unit: account.unit,
                            month: account.pointsExpiry.month,
                            year: account.pointsExpiry.year,
                            confirmed:
                              account.source === 'synced' || isSamplePartner,
                            isManual: false,
                            totalAccountBalance: account.balance,
                            daysLeft: null,
                          } satisfies NextExpiryItem
                        }
                        palette={palette}
                      />
                    ) : isConnectedIndiGo ? (
                      <View style={styles.detailRow}>
                        <View
                          style={[
                            styles.symbolTile,
                            { backgroundColor: palette.tint },
                          ]}
                        >
                          <ExpiriesTabIcon color={palette.accent} size={18} />
                        </View>
                        <View style={styles.detailTextCol}>
                          <Text
                            style={[styles.unknownSub, { color: palette.dim }]}
                          >
                            Valid for life with at least one earn or redeem
                            every 24 months.
                          </Text>
                        </View>
                      </View>
                    ) : isConnectedVirginAtlantic ? (
                      <View style={styles.detailRow}>
                        <View
                          style={[
                            styles.symbolTile,
                            { backgroundColor: palette.tint },
                          ]}
                        >
                          <ExpiriesTabIcon color={palette.accent} size={18} />
                        </View>
                        <View style={styles.detailTextCol}>
                          <Text
                            style={[styles.unknownSub, { color: palette.dim }]}
                          >
                            Virgin Points never expire.
                          </Text>
                        </View>
                      </View>
                    ) : (
                      <View style={styles.detailRow}>
                        <View
                          style={[
                            styles.symbolTile,
                            { backgroundColor: palette.surfaceSoft },
                          ]}
                        >
                          <ExpiriesTabIcon color={palette.dim} size={18} />
                        </View>
                        <View style={styles.detailTextCol}>
                          <Text
                            style={[
                              styles.unknownTitle,
                              { color: palette.ink },
                            ]}
                          >
                            No expiry details available
                          </Text>
                          <Text
                            style={[styles.unknownSub, { color: palette.dim }]}
                          >
                            {isConnectedKrisFlyer
                              ? 'Singapore KrisFlyer did not show an expiring miles amount and month/year during your last sync.'
                              : isConnectedQatar
                                ? 'Qatar Privilege Club did not show an expiring Avios amount and month/year during your last sync.'
                                : isConnectedBritishAirways
                                  ? 'British Airways Club did not show an Avios expiry date during your last sync.'
                                  : isConnectedMarriott
                                    ? 'Marriott Bonvoy did not show an expiring Points amount and month/year during your last sync.'
                                    : isConnectedAccor
                                      ? 'ALL Accor did not show an expiring Reward points amount and month/year during your last sync.'
                                      : isConnectedEmirates
                                        ? 'Emirates Skywards did not show a Miles expiry date during your last sync.'
                                        : 'Air India’s Points page didn’t show an expiring points amount and month/year during your last sync.'}
                          </Text>
                        </View>
                      </View>
                    )}
                  </View>

                  {/* Membership (ID above Tier) */}
                  <View
                    style={[
                      styles.panel,
                      {
                        backgroundColor: palette.surface,
                        borderColor: palette.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.panelTitle,
                        styles.detailCardTitle,
                        { color: palette.ink },
                      ]}
                    >
                      Membership
                    </Text>

                    {/* Row 1: Membership ID */}
                    <View style={styles.membershipRow}>
                      <View
                        style={[
                          styles.membershipIconTile,
                          { backgroundColor: palette.tint },
                        ]}
                      >
                        <LinkIcon color={palette.accent} size={17} />
                      </View>
                      <View style={styles.detailTextCol}>
                        <Text
                          style={[
                            styles.membershipLabel,
                            { color: palette.ink },
                          ]}
                        >
                          Membership ID
                        </Text>
                        <Text
                          style={[styles.membershipSub, { color: palette.dim }]}
                        >
                          {isConnectedKrisFlyer
                            ? 'KrisFlyer number'
                            : isConnectedQatar
                              ? 'Privilege Club number'
                              : isConnectedVirginAtlantic
                                ? 'Flying Club number'
                                : isConnectedMarriott
                                  ? 'Marriott Bonvoy member number'
                                  : isConnectedIndiGo
                                    ? 'IndiGo BluChip ID'
                                    : isConnectedAccor
                                      ? 'ALL Accor member number'
                                      : isConnectedEmirates
                                        ? 'Skywards membership number'
                                        : isConnectedBritishAirways
                                          ? 'British Airways Club membership number'
                                          : 'Maharaja Club member number'}
                        </Text>
                      </View>
                      {account.membershipId ? (
                        <View
                          style={[
                            styles.memberIdChip,
                            {
                              backgroundColor: palette.surfaceSoft,
                              borderColor: palette.border,
                            },
                          ]}
                        >
                          <Text
                            selectable={!isGuestMode}
                            style={[
                              styles.memberIdText,
                              {
                                color: palette.ink,
                                letterSpacing: 0.6,
                              },
                            ]}
                          >
                            {account.membershipId}
                          </Text>
                        </View>
                      ) : (
                        <View
                          style={[
                            styles.statusPill,
                            { backgroundColor: palette.surfaceSoft },
                          ]}
                        >
                          <Text
                            style={[
                              styles.statusPillText,
                              { color: palette.dim },
                            ]}
                          >
                            Unavailable
                          </Text>
                        </View>
                      )}
                    </View>

                    <View
                      style={[
                        styles.membershipDivider,
                        { backgroundColor: palette.border },
                      ]}
                    />

                    {/* Row 2: Membership tier */}
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Show ${account.programName} tiers and partner info`}
                      onPress={() => setShowTierInfo(true)}
                      style={({ pressed }) => [
                        styles.membershipRow,
                        pressed && { opacity: 0.78 },
                      ]}
                    >
                      <View
                        style={[
                          styles.membershipIconTile,
                          { backgroundColor: palette.surfaceSoft },
                        ]}
                      >
                        <BadgeCheckIcon
                          color={tierBadge ? palette.ink : palette.dim}
                          size={17}
                        />
                      </View>
                      <View style={styles.detailTextCol}>
                        <View style={styles.membershipLabelRow}>
                          <Text
                            style={[
                              styles.membershipLabel,
                              { color: palette.ink },
                            ]}
                          >
                            Membership tier
                          </Text>
                          <View style={styles.tierInfoBtn}>
                            <InfoIcon color={palette.dim} size={16} />
                          </View>
                        </View>
                        <Text
                          style={[styles.membershipSub, { color: palette.dim }]}
                        >
                          {tierBadge
                            ? isConnectedKrisFlyer
                              ? 'Current KrisFlyer tier'
                              : isConnectedQatar
                                ? 'Current Privilege Club tier'
                                : isConnectedVirginAtlantic
                                  ? 'Current Flying Club tier'
                                  : isConnectedMarriott
                                    ? 'Current Marriott Bonvoy tier'
                                    : isConnectedIndiGo
                                      ? 'Current IndiGo BluChip tier'
                                      : isConnectedAccor
                                        ? 'Current ALL Accor tier'
                                        : isConnectedEmirates
                                          ? 'Current Skywards tier'
                                          : isConnectedBritishAirways
                                            ? 'Current British Airways Club tier'
                                            : 'Current Maharaja Club tier'
                            : 'Not shown on last sync'}
                        </Text>
                      </View>
                      {tierBadge ? (
                        <TierBadge
                          providerId={account.providerId}
                          tier={account.membershipTier}
                          size="md"
                        />
                      ) : (
                        <View
                          style={[
                            styles.statusPill,
                            { backgroundColor: palette.surfaceSoft },
                          ]}
                        >
                          <Text
                            style={[
                              styles.statusPillText,
                              { color: palette.dim },
                            ]}
                          >
                            Unavailable
                          </Text>
                        </View>
                      )}
                    </Pressable>
                  </View>
                </>
              )}

              {/* Provider Status / Official Action / Quiet Edit Fallback */}
              {!isGuestMode && account.source === 'manual' && (
                <View
                  style={[
                    styles.statusCard,
                    {
                      backgroundColor: palette.surface,
                      borderColor: palette.border,
                    },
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
                            color: providerSyncStatus?.supported
                              ? palette.accent
                              : palette.dim,
                          },
                        ]}
                      >
                        {supportsManualWallet(Platform.OS)
                          ? 'Manual tracking'
                          : providerSyncStatus
                            ? providerSyncStatus.label
                            : 'Custom program'}
                      </Text>
                    </View>
                    {!supportsManualWallet(Platform.OS) &&
                    !providerSyncStatus?.supported ? (
                      <Text
                        style={[
                          styles.statusInlineNote,
                          { color: palette.dim },
                        ]}
                      >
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
                              {
                                color: browserNotice.isError
                                  ? palette.warning
                                  : palette.dim,
                              },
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
                        accessibilityState={{
                          disabled: browserBusy,
                          busy: browserBusy,
                        }}
                        style={({ pressed }) => [
                          styles.primaryPortalBtn,
                          { backgroundColor: palette.accentButton },
                          browserBusy && { opacity: 0.65 },
                          !browserBusy && pressed && { opacity: 0.88 },
                        ]}
                      >
                        {browserBusy ? (
                          <ActivityIndicator
                            size="small"
                            color={palette.accentButtonText}
                          />
                        ) : (
                          <LinkIcon
                            color={palette.accentButtonText}
                            size={17}
                          />
                        )}
                        <Text
                          style={[
                            styles.primaryPortalBtnText,
                            { color: palette.accentButtonText },
                          ]}
                        >
                          {browserBusy
                            ? 'Opening website…'
                            : 'Open official website'}
                        </Text>
                      </Pressable>
                    </>
                  ) : !supportsManualWallet(Platform.OS) ? (
                    <Text style={[styles.statusBody, { color: palette.dim }]}>
                      {isCustomProgram
                        ? 'Stored on this device. You can remove this account anytime.'
                        : 'You can remove this saved account anytime.'}
                    </Text>
                  ) : null}
                  {supportsManualWallet(Platform.OS) && (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Edit balance and expiry"
                      testID="account-edit-manual"
                      onPress={() =>
                        setModal({ type: 'manual', accountId: account.id })
                      }
                      style={({ pressed }) => [
                        styles.quietEditBtn,
                        { borderColor: palette.rule },
                        pressed && { opacity: 0.78 },
                      ]}
                    >
                      <Text
                        style={[
                          styles.quietEditText,
                          { color: palette.accent },
                        ]}
                      >
                        Edit balance and expiry
                      </Text>
                    </Pressable>
                  )}
                </View>
              )}
              {isGuestMode && (
                <View
                  style={[
                    styles.guestNoticeCard,
                    {
                      backgroundColor: palette.tint,
                      borderColor: palette.border,
                    },
                  ]}
                >
                  <Text
                    style={[styles.guestNoticeTitle, { color: palette.accent }]}
                  >
                    Read-only guest preview
                  </Text>
                  <Text style={[styles.guestNoticeSub, { color: palette.dim }]}>
                    Sample accounts cannot be edited or copied. Sign in with
                    Google to save your own balances.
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
                    <Text
                      style={[
                        styles.primaryPortalBtnText,
                        { color: palette.accentButtonText },
                      ]}
                    >
                      Back to sign-in
                    </Text>
                  </Pressable>
                </View>
              )}

              {/* Balance History */}
              <View
                style={[
                  styles.panel,
                  {
                    backgroundColor: palette.surface,
                    borderColor: palette.border,
                  },
                ]}
              >
                <View style={styles.detailCardHeader}>
                  <Text
                    style={[
                      styles.panelTitle,
                      styles.detailCardTitle,
                      { color: palette.ink },
                    ]}
                  >
                    Balance history
                  </Text>
                  <Text style={[styles.historyCount, { color: palette.dim }]}>
                    {historyRows.length}
                  </Text>
                </View>
                <View style={styles.historyList}>
                  {historyRows.map((row, idx) => {
                    const date = historyDates[idx];
                    const year = historyYears[idx];
                    const showYear = year && year !== historyYears[idx - 1];
                    const monthColor = year
                      ? palette.historyYearMonthColors[
                          Number(year) % palette.historyYearMonthColors.length
                        ]
                      : palette.dim;
                    const chip = date ? getMonthChip(date) : null;
                    const { label: timeLabel, isSyncedEntry } =
                      historyRelativeTime(row, hasPartnerHistory, historyNowMs);
                    const change = formatHistoryChange(
                      row.balance,
                      row.prevBalance,
                    );
                    const changeLabel = [change.primary, change.secondary]
                      .filter(Boolean)
                      .join(' ');
                    return (
                      <React.Fragment
                        key={`${row.syncedAt ?? row.date ?? 'prior'}-${idx}-${row.balance}`}
                      >
                        {showYear && (
                          <Text
                            accessibilityRole="header"
                            style={[styles.historyYear, { color: palette.dim }]}
                          >
                            {year}
                          </Text>
                        )}
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`${formatBalance(row.balance)} ${account.unit}, ${timeLabel}, ${changeLabel}`}
                          accessibilityHint="Shows the balance history entry details"
                          onPress={() =>
                            setHistorySelection({ accountId, row })
                          }
                          style={({ pressed }) => [
                            styles.historyRow,
                            idx > 0 &&
                              !showYear && {
                                borderTopWidth: 1,
                                borderTopColor: palette.rule,
                              },
                            pressed && { opacity: 0.72 },
                          ]}
                        >
                          <View
                            style={[
                              styles.historyDateChip,
                              { backgroundColor: palette.bg },
                            ]}
                          >
                            <Text
                              style={[
                                styles.historyDateMonth,
                                { color: monthColor },
                              ]}
                            >
                              {chip ? chip.monthUpper : '---'}
                            </Text>
                            <Text
                              style={[
                                styles.historyDateDay,
                                { color: palette.ink },
                              ]}
                            >
                              {chip ? chip.day : '--'}
                            </Text>
                          </View>

                          <View style={styles.historyInfo}>
                            <Text
                              style={[
                                styles.historyAmount,
                                { color: palette.ink },
                              ]}
                            >
                              {formatBalance(row.balance)} {account.unit}
                            </Text>
                            <View style={styles.historyTiming}>
                              {isSyncedEntry && (
                                <CheckCircleIcon
                                  color={palette.accent}
                                  size={13}
                                />
                              )}
                              <Text
                                style={[
                                  styles.historyDateText,
                                  { color: palette.dim },
                                ]}
                              >
                                {timeLabel}
                              </Text>
                            </View>
                          </View>

                          <HistoryChangePill
                            change={change}
                            palette={palette}
                          />
                        </Pressable>
                      </React.Fragment>
                    );
                  })}
                </View>
              </View>

              {/* Expiry Batches */}
              {(!isConnectedPartner || batches.length > 0) && (
                <View
                  style={[
                    styles.panel,
                    {
                      backgroundColor: palette.surface,
                      borderColor: palette.border,
                    },
                  ]}
                >
                  <Text style={[styles.panelTitle, { color: palette.ink }]}>
                    Expiry batches
                  </Text>

                  {batches.length === 0 &&
                  account.source === 'manual' &&
                  account.pointsExpiry &&
                  pointsExpiryMonthYear ? (
                    <ExpirySummaryRow
                      item={{
                        precision: 'month-year',
                        id: `${account.id}:points-expiry`,
                        accountId: account.id,
                        programName: account.programName,
                        providerId: account.providerId,
                        unit: account.unit,
                        ...account.pointsExpiry,
                        confirmed: account.expiryConfirmed,
                        isManual: true,
                        totalAccountBalance: account.balance,
                        daysLeft: null,
                      }}
                      palette={palette}
                    />
                  ) : batches.length === 0 ? (
                    <View style={styles.unknownBox}>
                      <Text
                        style={[styles.unknownTitle, { color: palette.ink }]}
                      >
                        No expiry date set
                      </Text>
                      <Text style={[styles.unknownSub, { color: palette.dim }]}>
                        An unknown expiry date is kept distinct from a confirmed
                        expiry date.
                      </Text>
                    </View>
                  ) : (
                    batches.map((batch, idx) => (
                      <View
                        key={batch.id}
                        style={[
                          styles.expirySummaryWrap,
                          idx > 0 && {
                            borderTopWidth: 1,
                            borderTopColor: palette.rule,
                          },
                        ]}
                      >
                        <ExpirySummaryRow
                          item={
                            {
                              precision: 'day',
                              id: `${account.id}:${batch.id}`,
                              accountId: account.id,
                              programName: account.programName,
                              providerId: account.providerId,
                              amount: batch.amount,
                              unit: batch.unit,
                              date: batch.date,
                              confirmed: batch.confirmed,
                              isManual: account.source === 'manual',
                              totalAccountBalance: account.balance,
                              daysLeft: daysBetweenCalendarDates(
                                referenceToday,
                                batch.date,
                              ),
                            } satisfies NextExpiryItem
                          }
                          palette={palette}
                        />
                      </View>
                    ))
                  )}
                </View>
              )}
              {canDisconnectOnThisDevice && (
                <View
                  style={[
                    styles.statusCard,
                    {
                      backgroundColor: palette.surface,
                      borderColor: palette.border,
                    },
                  ]}
                >
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      setDisconnectError(null);
                      setDisconnectingId(account.id);
                    }}
                    style={({ pressed }) => [
                      styles.quietEditBtn,
                      { borderColor: palette.rule },
                      pressed && { opacity: 0.78 },
                    ]}
                  >
                    <Text
                      style={[styles.quietEditText, { color: palette.ink }]}
                    >
                      Disconnect on this device
                    </Text>
                  </Pressable>
                </View>
              )}
              {canRemoveAccount && (
                <View
                  style={[
                    styles.statusCard,
                    {
                      backgroundColor: palette.surface,
                      borderColor: palette.border,
                    },
                  ]}
                >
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
                    <Text
                      style={[styles.quietEditText, { color: palette.warning }]}
                    >
                      {unlinksOnRemoval
                        ? 'Unlink and remove account'
                        : 'Remove account'}
                    </Text>
                  </Pressable>
                </View>
              )}
            </View>
          </ScrollView>
        </Animated.View>
      </View>

      <PartnerTierInfoModal
        visible={showTierInfo}
        providerId={account.providerId}
        programName={account.programName}
        currentTier={account.membershipTier}
        onClose={() => setShowTierInfo(false)}
      />

      {selectedHistoryRow &&
        selectedHistoryChange &&
        selectedHistoryTone &&
        selectedHistoryTime && (
          <Modal
            transparent
            animationType="fade"
            onRequestClose={() => setHistorySelection(null)}
          >
            <View style={styles.modalBackdrop}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Dismiss balance history entry"
                onPress={() => setHistorySelection(null)}
                style={StyleSheet.absoluteFill}
              />
              <View
                accessibilityViewIsModal
                testID="balance-history-dialog"
                style={[
                  styles.confirmCard,
                  styles.historyDialogCard,
                  {
                    backgroundColor: palette.surface,
                    borderColor: palette.border,
                  },
                ]}
              >
                <ScrollView contentContainerStyle={styles.historyDialogBody}>
                  <View style={styles.historyDialogHeader}>
                    <ProviderMark
                      providerId={account.providerId}
                      programName={account.programName}
                      size={42}
                    />
                    <View style={styles.historyInfo}>
                      <Text
                        accessibilityRole="header"
                        accessibilityLabel={`Balance history entry, ${account.programName}`}
                        style={[styles.panelTitle, { color: palette.ink }]}
                      >
                        {account.programName}
                      </Text>
                      <Text
                        style={[styles.historyDateText, { color: palette.dim }]}
                      >
                        {historyAbsoluteTime(selectedHistoryRow)}
                      </Text>
                      <View style={styles.historyTiming}>
                        {selectedHistoryTime.isSyncedEntry && (
                          <CheckCircleIcon color={palette.accent} size={13} />
                        )}
                        <Text
                          style={[
                            styles.historyDateText,
                            { color: palette.dim },
                          ]}
                        >
                          {selectedHistoryTime.label}
                        </Text>
                      </View>
                    </View>
                  </View>

                  <View
                    style={[
                      styles.historyComparison,
                      historyReflow && styles.historyComparisonStack,
                    ]}
                  >
                    {selectedHistoryRow.prevBalance !== null && (
                      <>
                        <HistoryBalanceTile
                          label="Previous balance"
                          balance={selectedHistoryRow.prevBalance}
                          unit={account.unit}
                          fill={palette.surfaceSoft}
                          color={palette.ink}
                          palette={palette}
                          reflow={historyReflow}
                        />
                        {historyReflow ? (
                          <ChevronDownIcon
                            color={selectedHistoryTone.color}
                            size={18}
                          />
                        ) : (
                          <ArrowRightIcon
                            color={selectedHistoryTone.color}
                            size={18}
                          />
                        )}
                      </>
                    )}
                    <HistoryBalanceTile
                      label={
                        selectedHistoryRow.prevBalance === null
                          ? 'Recorded balance'
                          : 'New balance'
                      }
                      balance={selectedHistoryRow.balance}
                      unit={account.unit}
                      fill={selectedHistoryTone.fill}
                      color={
                        selectedHistoryChange.tone === 'up' ||
                        selectedHistoryChange.tone === 'down'
                          ? selectedHistoryTone.color
                          : palette.ink
                      }
                      palette={palette}
                      reflow={historyReflow}
                    />
                  </View>
                  <View style={styles.historyDialogChange}>
                    <HistoryChangePill
                      change={selectedHistoryChange}
                      palette={palette}
                      split
                    />
                  </View>
                </ScrollView>
                <View style={styles.confirmActions}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setHistorySelection(null)}
                    style={[
                      styles.confirmBtn,
                      {
                        borderColor: palette.rule,
                        backgroundColor: palette.surfaceSoft,
                      },
                    ]}
                  >
                    <Text
                      style={[styles.quietEditText, { color: palette.ink }]}
                    >
                      Done
                    </Text>
                  </Pressable>
                </View>
              </View>
            </View>
          </Modal>
        )}

      <Modal
        visible={Boolean(disconnectingId)}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (disconnecting) return;
          setDisconnectingId(null);
          setDisconnectError(null);
        }}
      >
        <View style={styles.modalBackdrop}>
          <View
            style={[
              styles.confirmCard,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            <Text
              accessibilityRole="header"
              style={[styles.panelTitle, { color: palette.ink }]}
            >
              Disconnect {account.programName} on this device?
            </Text>
            <Text style={[styles.statusBody, { color: palette.dim }]}>
              This clears the saved partner sign-in on this device and keeps the
              Wallet row view-only here. It does not remove the account from
              other signed-in devices.
            </Text>
            {disconnectError ? (
              <Text
                accessibilityRole="alert"
                style={[styles.confirmError, { color: palette.warning }]}
              >
                {disconnectError}
              </Text>
            ) : null}
            <View style={styles.confirmActions}>
              <Pressable
                accessibilityRole="button"
                disabled={disconnecting}
                onPress={() => {
                  setDisconnectingId(null);
                  setDisconnectError(null);
                }}
                style={({ pressed }) => [
                  styles.confirmBtn,
                  {
                    borderColor: palette.rule,
                    backgroundColor: palette.surfaceSoft,
                  },
                  pressed && { opacity: 0.78 },
                ]}
              >
                <Text style={[styles.quietEditText, { color: palette.ink }]}>
                  Cancel
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={disconnecting}
                onPress={disconnectThisDevice}
                style={({ pressed }) => [
                  styles.confirmBtn,
                  {
                    borderColor: palette.rule,
                    backgroundColor: palette.surfaceSoft,
                  },
                  disconnecting && { opacity: 0.65 },
                  !disconnecting && pressed && { opacity: 0.82 },
                ]}
              >
                <Text style={[styles.quietEditText, { color: palette.ink }]}>
                  {disconnecting ? 'Disconnecting…' : 'Disconnect this device'}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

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
            <Text
              accessibilityRole="header"
              style={[styles.panelTitle, { color: palette.ink }]}
            >
              {unlinksOnRemoval ? 'Unlink and remove' : 'Remove'}{' '}
              {account.programName}?
            </Text>
            <Text style={[styles.statusBody, { color: palette.dim }]}>
              {WALLET_REMOVAL_NOTICE}
            </Text>
            {(unlinksOnRemoval || !isCustomProgram) && (
              <Text style={[styles.statusBody, { color: palette.dim }]}>
                {unlinksOnRemoval
                  ? 'This also clears the saved partner sign-in in LibreMiles on this device. '
                  : ''}
                Your loyalty membership and points stay with the provider.
              </Text>
            )}
            {unlinksOnRemoval && Platform.OS === 'android' ? (
              <Text style={[styles.statusBody, { color: palette.dim }]}>
                This sign-in stops working immediately. If Android keeps the old
                browser data in memory, LibreMiles removes it the next time you
                restart the app.
              </Text>
            ) : null}
            {removalError ? (
              <Text
                accessibilityRole="alert"
                style={[styles.confirmError, { color: palette.warning }]}
              >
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
                  {
                    borderColor: palette.rule,
                    backgroundColor: palette.surfaceSoft,
                  },
                  pressed && { opacity: 0.78 },
                ]}
              >
                <Text style={[styles.quietEditText, { color: palette.ink }]}>
                  Cancel
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={removing}
                onPress={removeAccount}
                style={({ pressed }) => [
                  styles.confirmBtn,
                  {
                    borderColor: palette.warning,
                    backgroundColor: palette.warningTint,
                  },
                  removing && { opacity: 0.65 },
                  !removing && pressed && { opacity: 0.82 },
                ]}
              >
                <Text
                  style={[styles.quietEditText, { color: palette.warning }]}
                >
                  {removing
                    ? 'Removing…'
                    : unlinksOnRemoval
                      ? 'Unlink and remove'
                      : 'Remove'}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
}

function historyRelativeTime(
  row: HistoryRow,
  syncedAccount: boolean,
  nowMs: number,
) {
  const relativeTime = formatRelativeSyncTime(row.syncedAt ?? row.date, nowMs);
  const isSyncedEntry = syncedAccount && relativeTime !== null;
  const label =
    (isSyncedEntry
      ? relativeTime
      : relativeTime?.replace(/^Synced /, 'Recorded ')) ?? 'Recorded earlier';
  return { label, isSyncedEntry };
}

function historyAbsoluteTime(row: HistoryRow): string {
  const timestamp = parseSyncTimestamp(row.syncedAt ?? row.date);
  if (timestamp?.kind === 'timestamp' && row.syncedAt) {
    return formatHistoryTimestamp(row.syncedAt);
  }
  return timestamp
    ? `${formatDisplayDate(timestamp.isoDate)} · Time not recorded`
    : 'Date and time unavailable';
}

function historyToneColors(
  change: HistoryChangeDisplay,
  palette: ThemePalette,
) {
  if (change.tone === 'up')
    return { color: palette.accent, fill: palette.tint };
  if (change.tone === 'down')
    return { color: palette.warning, fill: palette.warningTint };
  return { color: palette.dim, fill: palette.surfaceSoft };
}

function HistoryChangePill({
  change,
  palette,
  split = false,
}: {
  change: HistoryChangeDisplay;
  palette: ThemePalette;
  split?: boolean;
}) {
  const { color, fill } = historyToneColors(change, palette);
  const stacked = change.tone === 'first' || change.tone === 'flat';
  const label = [change.primary, change.secondary].filter(Boolean).join(' ');
  const singlePill = split && stacked;
  const amountPill = (
    <View
      accessible
      accessibilityLabel={split && !singlePill ? change.primary : label}
      style={[styles.historyPill, { backgroundColor: fill }]}
    >
      {change.tone === 'up' && <TrendingUpIcon color={color} size={13} />}
      {change.tone === 'down' && <TrendingDownIcon color={color} size={13} />}
      {split ? (
        <Text style={[styles.historyDelta, { color }]}>
          {singlePill ? label : change.primary}
        </Text>
      ) : (
        <View
          style={[
            styles.historyPillText,
            stacked && styles.historyPillTextCentered,
          ]}
        >
          <Text
            style={[
              styles.historyDelta,
              stacked && styles.historyPillLabelCentered,
              { color },
            ]}
          >
            {change.primary}
          </Text>
          {change.secondary && (
            <Text
              style={[
                styles.historyRightSub,
                stacked && styles.historyPillLabelCentered,
                { color },
              ]}
            >
              {change.secondary}
            </Text>
          )}
        </View>
      )}
    </View>
  );

  if (!split || singlePill || !change.secondary) return amountPill;
  return (
    <View style={styles.historySplitPills}>
      {amountPill}
      <View
        accessible
        accessibilityLabel={change.secondary}
        style={[styles.historyPill, { backgroundColor: fill }]}
      >
        <Text style={[styles.historyDelta, { color }]}>{change.secondary}</Text>
      </View>
    </View>
  );
}

function HistoryBalanceTile({
  label,
  balance,
  unit,
  fill,
  color,
  palette,
  reflow,
}: {
  label: string;
  balance: number;
  unit: string;
  fill: string;
  color: string;
  palette: ThemePalette;
  reflow: boolean;
}) {
  const amount = formatBalance(balance);
  return (
    <View
      accessible
      accessibilityLabel={`${label}, ${amount} ${unit}`}
      style={[
        styles.historyBalanceTile,
        reflow && styles.historyBalanceTileStack,
        { backgroundColor: fill },
      ]}
    >
      <Text style={[styles.historyBalanceCaption, { color: palette.dim }]}>
        {label}
      </Text>
      <Text
        adjustsFontSizeToFit={!reflow}
        minimumFontScale={0.7}
        numberOfLines={reflow ? undefined : 1}
        style={[styles.historyBalanceValue, { color }]}
      >
        {amount}
      </Text>
      <Text style={[styles.historyBalanceCaption, { color: palette.dim }]}>
        {unit}
      </Text>
    </View>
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
  historyDialogCard: {
    maxHeight: '82%',
  },
  historyDialogBody: {
    gap: 16,
  },
  historyDialogHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  historyComparison: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  historyComparisonStack: {
    flexDirection: 'column',
  },
  historyBalanceTile: {
    flex: 1,
    minWidth: 0,
    alignSelf: 'stretch',
    justifyContent: 'center',
    borderRadius: 16,
    padding: 10,
    gap: 3,
  },
  historyBalanceTileStack: {
    flex: 0,
  },
  historyBalanceCaption: {
    fontFamily: FONT_FAMILY.medium,
    fontSize: 12,
  },
  historyBalanceValue: {
    fontFamily: FONT_FAMILY.bold,
    fontSize: 23,
    letterSpacing: -0.6,
    fontVariant: ['tabular-nums'],
  },
  historyDialogChange: {
    alignItems: 'center',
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
  tierSingleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  expirySummaryWrap: {
    paddingVertical: 10,
  },
  historyList: {
    marginTop: 4,
  },
  historyListAfterSpark: {
    marginTop: 10,
  },
  historyYear: {
    fontSize: 13,
    fontFamily: FONT_FAMILY.bold,
    paddingTop: 8,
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
  historyTiming: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 2,
  },
  historyDateText: {
    flexShrink: 1,
    fontSize: 12.5,
    fontFamily: FONT_FAMILY.regular,
  },
  historyPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 6,
    flexShrink: 0,
  },
  historySplitPills: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
  },
  historyPillText: {
    alignItems: 'flex-end',
  },
  historyPillTextCentered: {
    alignItems: 'center',
  },
  historyPillLabelCentered: {
    textAlign: 'center',
  },
  historyDelta: {
    fontSize: 14,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  historyRightSub: {
    fontSize: 12,
    fontFamily: FONT_FAMILY.regular,
    marginTop: 1,
  },
  membershipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 6,
  },
  membershipIconTile: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  membershipLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  membershipLabel: {
    fontSize: 15,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
    letterSpacing: -0.2,
  },
  tierInfoBtn: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  membershipSub: {
    fontSize: 12.5,
    fontFamily: FONT_FAMILY.regular,
    marginTop: 2,
  },
  membershipDivider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: 8,
    marginLeft: 48,
  },
  memberIdChip: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  memberIdText: {
    fontSize: 13.5,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
});
