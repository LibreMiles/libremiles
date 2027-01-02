import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Platform,
  Animated,
  Image,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WING_HERO_IMAGE } from '../data/assets';
import { formatInrValue, summarizePortfolioInr } from '../data/valuations';
import { ExpirySummaryRow } from '../components/ExpirySummaryRow';
import { PortfolioOverviewCard } from '../components/PortfolioOverviewCard';
import {
  BadgeCheckIcon,
  FilterIcon,
  InfoIcon,
  PlusIcon,
  SearchIcon,
  TrendingUpIcon,
} from '../components/Icons';
import {
  WalletSyncStatusIcon,
  walletSyncStatusTextColor,
} from '../components/WalletSyncStatusIcon';
import { ProviderMark } from '../components/ProviderMark';
import { floatingTabBarClearance } from '../components/BottomTabBar';
import { RouteMapHero } from '../components/RouteMapHero';
import { TabScreenHeader } from '../components/TabScreenHeader';
import { TierBadge } from '../components/TierBadge';
import {
  type ProviderCatalogEntry,
  unmatchedCatalogProvidersForSearch,
} from '../data/providers';
import {
  manualEntryForProvider,
  supportsManualWallet,
} from '../data/addAccountDirectory';
import { supportsPartnerBrowser } from '../loyalty-accounts/partnerSession';
import { supportsPartnerSetup } from '../loyalty-accounts/registry';
import { useWalletRefreshControl } from '../components/useWalletRefreshControl';
import { useWallet } from '../state/WalletContext';
import { FONT_FAMILY } from '../theme/tokens';
import type { AccountCategory, RewardAccount } from '../types/wallet';
import {
  formatBalance,
  formatPersonalGreeting,
  getWalletSyncStatus,
  getUpcomingExpiries,
} from '../utils/format';
import { formatDisplayDate } from '../utils/dates';
import { needsTextReflow, wrapGroupedNumber } from '../utils/readableText';

type FilterOption = 'all' | AccountCategory;

export function WalletScreen() {
  const insets = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  const reflow = needsTextReflow(fontScale);
  const {
    palette,
    isGuestMode,
    authUser,
    accounts,
    referenceToday,
    setModal,
    setActiveTab,
    exitGuestToSignIn,
  } = useWallet();

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<FilterOption>('all');
  const [showFilters, setShowFilters] = useState(false);
  const [showEstimateNote, setShowEstimateNote] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const hasPartnerObservations = useMemo(
    () =>
      accounts.some(
        (account) =>
          account.source === 'synced' &&
          (account.syncStatus === 'synced' || Boolean(account.lastSyncedAt)),
      ),
    [accounts],
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: Refresh relative sync times immediately when the account bubbles change.
  useEffect(() => {
    setNowMs(Date.now());
    if (!hasPartnerObservations) return;
    const timer = setInterval(() => setNowMs(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, [hasPartnerObservations, accounts]);

  const isFirstRunEmpty = !isGuestMode && accounts.length === 0;
  const refreshControl = useWalletRefreshControl(
    isFirstRunEmpty ? insets.top : undefined,
  );
  const greeting = formatPersonalGreeting(authUser?.fullName);

  const searchTerm = query.trim().toLowerCase();
  const filteredAccounts = useMemo(
    () =>
      accounts.filter((account) => {
        if (filter !== 'all' && account.category !== filter) return false;
        return (
          account.programName.toLowerCase().includes(searchTerm) ||
          account.unit.toLowerCase().includes(searchTerm)
        );
      }),
    [accounts, filter, searchTerm],
  );
  const unmatchedCatalogProviders = useMemo(
    () =>
      isGuestMode
        ? []
        : unmatchedCatalogProvidersForSearch(query, filter, accounts),
    [accounts, filter, isGuestMode, query],
  );

  const nextExpiry = useMemo(
    () => getUpcomingExpiries(accounts, referenceToday)[0] ?? null,
    [accounts, referenceToday],
  );

  const portfolioSummary = useMemo(
    () => summarizePortfolioInr(accounts),
    [accounts],
  );

  const [containerHeight, setContainerHeight] = useState(0);
  const [overviewHeight, setOverviewHeight] = useState(208);
  const [sheetDetent, setSheetDetent] = useState<'overview' | 'expanded'>(
    'overview',
  );

  const expandedTop = insets.top + 58;
  const overviewCardTop = insets.top + 64;
  const rawOverviewTop = overviewCardTop + overviewHeight + 10;
  const overviewCeiling =
    containerHeight > 0
      ? Math.max(expandedTop + 180, containerHeight - 150)
      : undefined;
  const overviewTop = Math.min(
    rawOverviewTop,
    overviewCeiling ?? rawOverviewTop,
  );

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
  const amountOpacity = sheetTopAnim.interpolate({
    inputRange: [
      expandedTop,
      expandedTop + (animRangeEnd - expandedTop) * 0.55,
    ],
    outputRange: [1, 0],
    extrapolate: 'clamp',
  });
  const amountMaxHeight = sheetTopAnim.interpolate({
    inputRange: [expandedTop, animRangeEnd],
    outputRange: [reflow ? 200 * fontScale : 200, 0],
    extrapolate: 'clamp',
  });

  if (isFirstRunEmpty) {
    return (
      <ScrollView
        style={[styles.container, { backgroundColor: palette.surface }]}
        contentContainerStyle={[
          styles.firstRunScroll,
          { paddingBottom: floatingTabBarClearance(insets.bottom) },
        ]}
        refreshControl={refreshControl}
        bounces={Boolean(refreshControl)}
      >
        <View
          style={[
            styles.firstRunHero,
            { minHeight: 356 + insets.top, paddingTop: insets.top },
          ]}
        >
          <Image
            source={WING_HERO_IMAGE}
            style={styles.firstRunImage}
            resizeMode="cover"
          />
          <LinearGradient
            colors={[
              'rgba(5, 27, 49, 0.72)',
              'rgba(13, 37, 41, 0.12)',
              'rgba(6, 28, 50, 0.90)',
              '#061C32',
            ]}
            locations={[0, 0.42, 0.8, 1]}
            style={StyleSheet.absoluteFill}
          />
          <View style={styles.firstRunHeader}>
            <TabScreenHeader
              showAdd={!isGuestMode}
              onAddPress={() => setModal({ type: 'add' })}
            />
          </View>

          <View style={styles.firstRunHeroText}>
            <Text style={styles.firstRunGreeting}>{greeting}</Text>
            <Text style={styles.firstRunTitle}>
              Add your first rewards{'\n'}account
            </Text>
            <Text style={styles.firstRunSubtitle}>
              Keep your miles, points and expiry dates in one place.
            </Text>
          </View>
        </View>

        <View
          style={[styles.firstRunSheet, { backgroundColor: palette.surface }]}
        >
          <Text style={[styles.emptyHeading, { color: palette.ink }]}>
            Your wallet is empty
          </Text>
          <Text style={[styles.emptyBody, { color: palette.dim }]}>
            Choose a rewards program that is ready to set up.
          </Text>

          <View style={styles.emptyActions}>
            <Pressable
              onPress={() => setModal({ type: 'add' })}
              accessibilityRole="button"
              testID="wallet-first-add"
              accessibilityLabel="Add account"
              style={({ pressed }) => [
                styles.emptyPrimaryBtn,
                { backgroundColor: palette.accentButton },
                pressed && { opacity: 0.88 },
              ]}
            >
              <PlusIcon color={palette.accentButtonText} size={18} />
              <Text
                style={[
                  styles.emptyPrimaryText,
                  { color: palette.accentButtonText },
                ]}
              >
                Add account
              </Text>
            </Pressable>
          </View>
        </View>
      </ScrollView>
    );
  }

  const overviewCard = (
    <PortfolioOverviewCard
      totalAccounts={accounts.length}
      summary={portfolioSummary}
      onInfoPress={() => setShowEstimateNote((v) => !v)}
    />
  );
  return (
    <View
      style={[styles.container, { backgroundColor: palette.ocean }]}
      onLayout={(e) => setContainerHeight(e.nativeEvent.layout.height)}
    >
      <RouteMapHero
        topInset={insets.top}
        showAdd={!isGuestMode}
        onAddPress={() => setModal({ type: 'add' })}
      />

      {/* Portfolio Overview Card (shown in default overview state, covered when sheet is pulled up) */}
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
        {reflow && overviewCeiling !== undefined ? (
          <ScrollView
            style={{ maxHeight: overviewCeiling - overviewCardTop - 10 }}
          >
            {overviewCard}
          </ScrollView>
        ) : (
          overviewCard
        )}
      </Animated.View>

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
          testID="wallet-sheet-handle"
          accessibilityLabel="Drag or tap to expand or collapse wallet sheet"
          style={styles.grabberWrap}
        >
          <View style={[styles.grabber, { backgroundColor: palette.dim }]} />
        </View>

        <ScrollView
          style={styles.sheetScroll}
          refreshControl={refreshControl}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: floatingTabBarClearance(insets.bottom) },
          ]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          bounces={Boolean(refreshControl)}
          showsVerticalScrollIndicator={false}
        >
          {isGuestMode && (
            <View
              style={[
                styles.guestBanner,
                { backgroundColor: palette.tint, borderColor: palette.border },
              ]}
            >
              <View style={{ flex: 1 }}>
                <Text
                  testID="wallet-guest-preview"
                  style={[styles.guestBannerTitle, { color: palette.accent }]}
                >
                  Guest preview · Read-only
                </Text>
                <Text style={[styles.guestBannerSub, { color: palette.dim }]}>
                  Today (demo): {formatDisplayDate(referenceToday)}. Sign in to
                  track your own accounts.
                </Text>
              </View>
              <Pressable
                onPress={exitGuestToSignIn}
                accessibilityRole="button"
                accessibilityLabel="Sign in"
                style={[
                  styles.guestSignInPill,
                  { backgroundColor: palette.accentButton },
                ]}
              >
                <Text
                  style={[
                    styles.guestSignInText,
                    { color: palette.accentButtonText },
                  ]}
                >
                  Sign in
                </Text>
              </Pressable>
            </View>
          )}

          {/* Portfolio Summary Header (collapses smoothly when overview card is pulled down) */}
          <Animated.View
            style={{
              opacity: amountOpacity,
              maxHeight: amountMaxHeight,
              overflow: 'hidden',
            }}
            pointerEvents={sheetDetent === 'overview' ? 'none' : 'auto'}
          >
            <View style={styles.amountSection}>
              <View
                style={[
                  styles.amountHeaderRow,
                  reflow && styles.amountHeaderAtLargeType,
                ]}
              >
                <View
                  style={
                    reflow ? styles.amountValueAtLargeType : styles.amountValue
                  }
                >
                  <Pressable
                    onPress={() => setShowEstimateNote((v) => !v)}
                    accessibilityRole="button"
                    accessibilityLabel="Estimated portfolio value info"
                    style={styles.captionRow}
                  >
                    <Text
                      style={[
                        styles.caption,
                        reflow && styles.captionAtLargeType,
                        { color: palette.dim },
                      ]}
                    >
                      Estimated value · {accounts.length}{' '}
                      {accounts.length === 1 ? 'account' : 'accounts'}
                    </Text>
                    <InfoIcon color={palette.dim} size={15} />
                  </Pressable>
                  <Text style={[styles.bigBalance, { color: palette.ink }]}>
                    {portfolioSummary.valuedAccountCount > 0
                      ? reflow
                        ? wrapGroupedNumber(
                            formatInrValue(portfolioSummary.totalInr),
                          )
                        : formatInrValue(portfolioSummary.totalInr)
                      : '—'}
                  </Text>
                </View>

                {portfolioSummary.deltaPercent !== null && (
                  <View style={styles.changeWrap}>
                    <View style={styles.changeRow}>
                      <TrendingUpIcon
                        color={
                          portfolioSummary.deltaInr < 0
                            ? palette.warning
                            : palette.accent
                        }
                        size={16}
                      />
                      <Text
                        style={[
                          styles.changePercent,
                          {
                            color:
                              portfolioSummary.deltaInr < 0
                                ? palette.warning
                                : palette.accent,
                          },
                        ]}
                      >
                        {portfolioSummary.deltaPercent >= 0 ? '+' : ''}
                        {portfolioSummary.deltaPercent.toFixed(1)}%
                      </Text>
                    </View>
                    <Text style={[styles.changePeriod, { color: palette.dim }]}>
                      since first
                    </Text>
                  </View>
                )}
              </View>

              {showEstimateNote && (
                <View
                  style={[
                    styles.infoBanner,
                    {
                      backgroundColor: palette.surface,
                      borderColor: palette.rule,
                    },
                  ]}
                >
                  <Text style={[styles.infoBannerText, { color: palette.dim }]}>
                    Estimated INR value using reference partner redemption rates
                    (actual value varies by booking).
                    {portfolioSummary.unvaluedAccountCount > 0
                      ? ` ${portfolioSummary.unvaluedAccountCount} custom ${
                          portfolioSummary.unvaluedAccountCount === 1
                            ? 'account has'
                            : 'accounts have'
                        } no default rate and ${
                          portfolioSummary.unvaluedAccountCount === 1
                            ? 'is'
                            : 'are'
                        } excluded.`
                      : ''}
                  </Text>
                </View>
              )}
            </View>
          </Animated.View>

          {showEstimateNote && sheetDetent === 'overview' && (
            <View
              style={[
                styles.infoBanner,
                styles.revealedInfoBanner,
                { backgroundColor: palette.surface, borderColor: palette.rule },
              ]}
            >
              <Text style={[styles.infoBannerText, { color: palette.dim }]}>
                Estimated INR value using reference partner redemption rates
                (actual value varies by booking).
                {portfolioSummary.unvaluedAccountCount > 0
                  ? ` ${portfolioSummary.unvaluedAccountCount} custom ${
                      portfolioSummary.unvaluedAccountCount === 1
                        ? 'account has'
                        : 'accounts have'
                    } no default rate and ${
                      portfolioSummary.unvaluedAccountCount === 1 ? 'is' : 'are'
                    } excluded.`
                  : ''}
              </Text>
            </View>
          )}

          {/* Next Expiry Card */}
          <View
            style={[
              styles.card,
              !nextExpiry && styles.cardCompact,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            <Pressable
              onPress={() => setActiveTab('expiries')}
              accessibilityRole="button"
              accessibilityLabel="Next expiry, view all expiries"
              style={({ pressed }) => [
                styles.cardHeader,
                !nextExpiry && styles.cardHeaderCompact,
                pressed && { opacity: 0.72 },
              ]}
            >
              <Text style={[styles.cardTitleSmall, { color: palette.ink }]}>
                Next expiry
              </Text>
              {nextExpiry && nextExpiry.precision === 'day' ? (
                <View style={styles.validatedRow}>
                  <BadgeCheckIcon color={palette.accent} size={15} />
                  <Text
                    style={[styles.validatedText, { color: palette.accent }]}
                  >
                    {nextExpiry.confirmed ? 'Confirmed' : 'Manual date'}
                  </Text>
                </View>
              ) : !nextExpiry ? (
                <Text style={[styles.unknownText, { color: palette.dim }]}>
                  No upcoming expiry
                </Text>
              ) : null}
            </Pressable>

            {nextExpiry ? (
              <ExpirySummaryRow
                item={nextExpiry}
                palette={palette}
                style={styles.nextExpiryRow}
                onViewAccount={() =>
                  setModal({ type: 'details', accountId: nextExpiry.accountId })
                }
              />
            ) : null}
          </View>

          {/* Accounts List Card */}
          <View
            style={[
              styles.card,
              {
                backgroundColor: palette.surface,
                borderColor: palette.border,
                marginTop: 12,
              },
            ]}
          >
            <View style={styles.accountsHeader}>
              <View style={styles.accountsTitleRow}>
                <Text style={[styles.cardTitleLarge, { color: palette.ink }]}>
                  Loyalty accounts
                </Text>
                <Text style={[styles.countText, { color: palette.dim }]}>
                  {filteredAccounts.length + unmatchedCatalogProviders.length}
                </Text>
              </View>

              <Pressable
                onPress={() => setShowFilters((v) => !v)}
                accessibilityRole="button"
                accessibilityLabel="Filter loyalty accounts"
                style={({ pressed }) => [
                  styles.filterBtn,
                  pressed && { opacity: 0.72 },
                ]}
              >
                <FilterIcon color={palette.accent} size={16} />
                <Text style={[styles.filterText, { color: palette.accent }]}>
                  {filter === 'all'
                    ? 'Filter'
                    : filter.charAt(0).toUpperCase() + filter.slice(1)}
                </Text>
              </Pressable>
            </View>

            <View
              style={[
                styles.accountSearch,
                {
                  backgroundColor: palette.surfaceSoft,
                  borderColor: palette.border,
                },
              ]}
            >
              <SearchIcon color={palette.dim} />
              <TextInput
                value={query}
                onChangeText={setQuery}
                accessibilityLabel="Search loyalty accounts"
                placeholder="Search loyalty accounts"
                placeholderTextColor={palette.dim}
                autoCorrect={false}
                returnKeyType="search"
                clearButtonMode="while-editing"
                style={[styles.accountSearchInput, { color: palette.ink }]}
              />
            </View>

            {showFilters && (
              <View style={styles.filterChipsRow}>
                {(['all', 'airline', 'hotel'] as FilterOption[]).map(
                  (option) => {
                    const active = filter === option;
                    const label =
                      option === 'all'
                        ? 'All'
                        : option === 'airline'
                          ? 'Airlines'
                          : 'Hotels';
                    return (
                      <Pressable
                        key={option}
                        onPress={() => setFilter(option)}
                        style={[
                          styles.filterChip,
                          {
                            backgroundColor: active
                              ? palette.tint
                              : palette.surfaceSoft,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.filterChipText,
                            { color: active ? palette.accent : palette.dim },
                          ]}
                        >
                          {label}
                        </Text>
                      </Pressable>
                    );
                  },
                )}
              </View>
            )}

            {filteredAccounts.length === 0 &&
            unmatchedCatalogProviders.length === 0 ? (
              <View
                style={[
                  styles.emptyFilterRow,
                  { borderTopColor: palette.rule },
                ]}
              >
                <Text style={[styles.emptyFilterText, { color: palette.dim }]}>
                  {searchTerm
                    ? 'No loyalty accounts match your search.'
                    : 'No loyalty accounts match this category.'}
                </Text>
              </View>
            ) : (
              <>
                {filteredAccounts.map((account) => (
                  <AccountRow
                    key={account.id}
                    account={account}
                    nowMs={nowMs}
                    onPress={() =>
                      setModal({ type: 'details', accountId: account.id })
                    }
                  />
                ))}
                {unmatchedCatalogProviders.map((provider) => (
                  <CatalogSetupRow
                    key={provider.id}
                    provider={provider}
                    onSetup={(manual) =>
                      setModal(
                        manual
                          ? manualEntryForProvider(provider)
                          : { type: 'add', providerId: provider.id },
                      )
                    }
                  />
                ))}
              </>
            )}
          </View>
        </ScrollView>
      </Animated.View>
    </View>
  );
}

function CatalogSetupRow({
  provider,
  onSetup,
}: {
  provider: ProviderCatalogEntry;
  onSetup: (manual: boolean) => void;
}) {
  const { palette } = useWallet();
  const hasConnect =
    Platform.OS === 'android'
      ? supportsPartnerSetup(provider.id, 'ios') &&
        supportsPartnerBrowser(provider.id)
      : supportsPartnerSetup(provider.id, Platform.OS);
  const manualOnly = supportsManualWallet(Platform.OS) && !hasConnect;
  const canSetup =
    provider.setupAvailability !== 'planned' && (hasConnect || manualOnly);
  return (
    <Pressable
      onPress={canSetup ? () => onSetup(manualOnly) : undefined}
      disabled={!canSetup}
      accessibilityRole="button"
      accessibilityLabel={
        canSetup
          ? `${manualOnly ? 'Add manually:' : 'Set up'} ${provider.programName}`
          : `${provider.programName}, coming soon`
      }
      accessibilityState={{ disabled: !canSetup }}
      style={({ pressed }) => [
        styles.accountRow,
        { borderTopColor: palette.rule },
        pressed && canSetup && { opacity: 0.72 },
      ]}
    >
      <ProviderMark
        providerId={provider.id}
        programName={provider.programName}
        size={36}
      />
      <View style={styles.accountCenter}>
        <Text
          style={[styles.programName, { color: palette.ink }]}
          numberOfLines={1}
        >
          {provider.programName}
        </Text>
        <Text
          style={[styles.statusText, { color: palette.dim }]}
          numberOfLines={1}
        >
          {canSetup ? 'Not in your wallet' : 'Automatic sync coming soon'}
        </Text>
      </View>
      <View
        style={[
          styles.setupPill,
          canSetup
            ? { backgroundColor: palette.tint, borderColor: palette.accent }
            : {
                backgroundColor: palette.warningTint,
                borderColor: palette.warning,
              },
        ]}
      >
        <Text
          style={[
            styles.setupPillText,
            { color: canSetup ? palette.accent : palette.warning },
          ]}
        >
          {canSetup ? (manualOnly ? 'Add manually' : 'Setup') : 'Coming soon'}
        </Text>
      </View>
    </Pressable>
  );
}

function AccountRow({
  account,
  nowMs,
  onPress,
}: {
  account: RewardAccount;
  nowMs: number;
  onPress: () => void;
}) {
  const { palette } = useWallet();
  const reflow = needsTextReflow(useWindowDimensions().fontScale);
  const status = getWalletSyncStatus(account, nowMs);

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      testID="wallet-account-row"
      accessibilityLabel={`${account.programName}${account.membershipTier ? `, ${account.membershipTier}` : ''}, ${status.label}, ${formatBalance(account.balance)} ${account.unit}`}
      style={({ pressed }) => [
        styles.accountRow,
        reflow && styles.accountRowAtLargeType,
        { borderTopColor: palette.rule },
        pressed && { opacity: 0.72 },
      ]}
    >
      <ProviderMark
        providerId={account.providerId}
        programName={account.programName}
        size={36}
      />

      <View
        style={[
          styles.accountCenter,
          reflow && styles.accountCenterAtLargeType,
        ]}
      >
        <Text style={[styles.programName, { color: palette.ink }]}>
          {account.programName}
        </Text>
        <View style={styles.statusTierRow}>
          <View style={styles.statusRow}>
            <WalletSyncStatusIcon kind={status.kind} palette={palette} />
            <Text
              style={[
                styles.statusText,
                {
                  color: walletSyncStatusTextColor(status.kind, palette),
                },
              ]}
            >
              {status.label}
            </Text>
          </View>
          {account.membershipTier?.trim() ? (
            <TierBadge
              providerId={account.providerId}
              tier={account.membershipTier}
              size="sm"
            />
          ) : null}
        </View>
      </View>

      <View style={[styles.balanceCol, reflow && styles.balanceColAtLargeType]}>
        <Text style={[styles.balanceValue, { color: palette.ink }]}>
          {reflow
            ? wrapGroupedNumber(formatBalance(account.balance))
            : formatBalance(account.balance)}
        </Text>
        <Text style={[styles.balanceUnit, { color: palette.dim }]}>
          {account.unit}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 28,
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
  overviewWrap: {
    position: 'absolute',
    left: 14,
    right: 14,
    zIndex: 2,
  },
  revealedInfoBanner: {
    marginTop: 0,
    marginBottom: 10,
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
  amountSection: {
    paddingHorizontal: 6,
    paddingTop: 4,
    paddingBottom: 14,
  },
  amountHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 10,
  },
  amountValue: { flex: 1 },
  amountHeaderAtLargeType: { flexDirection: 'column', alignItems: 'stretch' },
  amountValueAtLargeType: { alignSelf: 'stretch' },
  captionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  caption: {
    fontSize: 13,
    fontFamily: FONT_FAMILY.medium,
    fontWeight: '500',
  },
  captionAtLargeType: { flexShrink: 1 },
  bigBalance: {
    fontSize: 36,
    lineHeight: 42,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: -1.6,
    marginTop: 4,
    fontVariant: ['tabular-nums'],
  },
  bigUnit: {
    fontSize: 18,
    fontFamily: FONT_FAMILY.medium,
    fontWeight: '500',
    letterSpacing: -0.3,
  },
  unitPillsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 10,
  },
  unitPill: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 14,
    borderWidth: 1,
  },
  unitPillValue: {
    fontSize: 20,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: -0.7,
    fontVariant: ['tabular-nums'],
  },
  unitPillLabel: {
    fontSize: 13,
    fontFamily: FONT_FAMILY.medium,
  },
  changeWrap: {
    alignItems: 'flex-end',
    paddingBottom: 4,
  },
  changeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  changePercent: {
    fontSize: 15,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  changePeriod: {
    fontSize: 12,
    fontFamily: FONT_FAMILY.regular,
    marginTop: 1,
  },
  infoBanner: {
    marginTop: 10,
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
  },
  infoBannerText: {
    fontSize: 12.5,
    lineHeight: 18,
    fontFamily: FONT_FAMILY.regular,
  },
  card: {
    borderRadius: 19,
    borderWidth: 1,
    paddingHorizontal: 14,
    shadowColor: '#0A1C2E',
    shadowOpacity: 0.05,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 4 },
    elevation: 1,
  },
  cardHeader: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  cardCompact: {
    paddingBottom: 0,
  },
  cardHeaderCompact: {
    height: 48,
  },
  cardTitleSmall: {
    fontSize: 15.5,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: -0.4,
  },
  validatedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  validatedText: {
    fontSize: 12.5,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  unknownText: {
    fontSize: 12,
    fontFamily: FONT_FAMILY.medium,
  },
  nextExpiryRow: {
    paddingBottom: 14,
  },
  accountsHeader: {
    height: 50,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  accountsTitleRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 7,
  },
  cardTitleLarge: {
    fontSize: 17,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: -0.5,
  },
  countText: {
    fontSize: 14,
    fontFamily: FONT_FAMILY.medium,
  },
  filterBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 36,
    paddingLeft: 8,
  },
  filterText: {
    fontSize: 13.5,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  accountSearch: {
    minHeight: 44,
    borderWidth: 1,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    marginBottom: 12,
  },
  accountSearchInput: {
    flex: 1,
    minHeight: 42,
    fontSize: 14,
    fontFamily: FONT_FAMILY.medium,
  },
  filterChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
    paddingBottom: 12,
  },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
  },
  filterChipText: {
    fontSize: 12.5,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  accountRow: {
    minHeight: 66,
    paddingVertical: 11,
    borderTopWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  accountCenter: {
    flex: 1,
    minWidth: 0,
  },
  accountRowAtLargeType: { flexWrap: 'wrap', alignItems: 'flex-start' },
  accountCenterAtLargeType: { flexBasis: '60%' },
  programName: {
    fontSize: 14.5,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
    letterSpacing: -0.3,
  },
  statusTierRow: {
    marginTop: 3,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 8,
    rowGap: 4,
  },
  statusRow: {
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  statusText: {
    flexShrink: 1,
    fontSize: 12,
    fontFamily: FONT_FAMILY.regular,
  },
  balanceCol: {
    alignItems: 'flex-end',
    flexShrink: 0,
  },
  balanceColAtLargeType: {
    flexBasis: '100%',
    alignItems: 'flex-start',
    paddingLeft: 47,
  },
  balanceValue: {
    fontSize: 16,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: -0.5,
    fontVariant: ['tabular-nums'],
  },
  balanceUnit: {
    fontSize: 12,
    fontFamily: FONT_FAMILY.regular,
    marginTop: 1,
  },
  setupPill: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  setupPillText: {
    fontSize: 13,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  emptyFilterRow: {
    borderTopWidth: 1,
    paddingVertical: 18,
    alignItems: 'center',
  },
  emptyFilterText: {
    fontSize: 13,
  },
  // First-run empty state
  firstRunScroll: {
    flexGrow: 1,
  },
  firstRunHero: {
    position: 'relative',
    justifyContent: 'space-between',
    paddingBottom: 44,
    overflow: 'hidden',
  },
  firstRunImage: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    height: '100%',
  },
  firstRunHeader: {
    zIndex: 2,
  },
  firstRunHeroText: {
    marginTop: 18,
    paddingHorizontal: 20,
    zIndex: 2,
  },
  firstRunGreeting: {
    color: '#A4FFDA',
    fontSize: 15,
    lineHeight: 20,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
    marginBottom: 6,
    textShadowColor: 'rgba(3, 20, 46, 0.45)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  firstRunTitle: {
    color: '#FFFFFF',
    fontSize: 32,
    lineHeight: 36,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: -1.4,
  },
  firstRunSubtitle: {
    color: '#DEEDF7',
    fontSize: 14.5,
    lineHeight: 21,
    marginTop: 10,
    maxWidth: 280,
  },
  firstRunSheet: {
    flex: 1,
    marginTop: -22,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: 21,
    paddingTop: 26,
    paddingBottom: 24,
  },
  emptyHeading: {
    fontSize: 21,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: -0.6,
  },
  emptyBody: {
    fontSize: 14,
    lineHeight: 21,
    marginTop: 10,
  },
  emptyActions: {
    gap: 11,
    marginTop: 22,
  },
  emptyPrimaryBtn: {
    minHeight: 50,
    borderRadius: 15,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
  },
  emptyPrimaryText: {
    fontSize: 14.5,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  guestBanner: {
    marginTop: 6,
    marginBottom: 4,
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  guestBannerTitle: {
    fontSize: 13,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
  },
  guestBannerSub: {
    fontSize: 12,
    lineHeight: 17,
    marginTop: 2,
  },
  guestSignInPill: {
    height: 34,
    paddingHorizontal: 14,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  guestSignInText: {
    fontSize: 13,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
});
