import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Image,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { floatingTabBarClearance } from '../components/BottomTabBar';
import { WalletPrivacyModal } from '../components/WalletPrivacyModal';
import { DeletionRecoveryNotice } from '../components/DeletionRecoveryNotice';
import { AccountDeletionModal } from '../components/AccountDeletionModal';
import { LegacyPartnerSignOutModal } from '../components/LegacyPartnerSignOutModal';
import { canClearLegacyPartnerSignIns } from '../loyalty-accounts/partnerSession';
import type { AccountDeletionIntent } from '../auth/accountDeletion';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, {
  Circle,
  Defs,
  RadialGradient,
  Rect,
  Stop,
} from 'react-native-svg';
import { ProfileAvatar } from '../components/HeaderProfileButton';
import { TabScreenHeader } from '../components/TabScreenHeader';
import { APP_VERSION_LABEL } from '../utils/appVersion';
import { formatLastSyncedToCloud, isDebugModeEnabled } from '../utils/debugLog';
import {
  BellIcon,
  ChevronRightIcon,
  CompassIcon,
  MailIcon,
  MoonIcon,
  ShieldCheckIcon,
  SunIcon,
} from '../components/Icons';
import { GOOGLE_MARK_ICON } from '../data/assets';
import { liveConnection } from '../data/feedConnection';
import { useWalletRefreshControl } from '../components/useWalletRefreshControl';
import { useWallet } from '../state/WalletContext';
import { FONT_FAMILY } from '../theme/tokens';
import type { ThemePreference } from '../types/wallet';

interface ProfileScreenProps {
  onOpenFeedEditor: () => void;
}

export function ProfileScreen({ onOpenFeedEditor }: ProfileScreenProps) {
  const insets = useSafeAreaInsets();
  const {
    palette,
    resolvedTheme,
    themePreference,
    setThemePreference,
    settings,
    updateSettings,
    isGuestMode,
    exitGuestToSignIn,
    authUser,
    authBusy,
    authError,
    clearAuthError,
    signInWithGoogle,
    signOutGoogle,
    beginAccountDeletion,
    cloudSync,
  } = useWallet();
  const refreshControl = useWalletRefreshControl();
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [legacySignOutOwner, setLegacySignOutOwner] = useState<string | null>(
    null,
  );
  const [deletionIntent, setDeletionIntent] =
    useState<AccountDeletionIntent | null>(null);
  const [deletionOpenError, setDeletionOpenError] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const owner = !isGuestMode ? authUser?.id : undefined;
  const [editorOwner, setEditorOwner] = useState<string | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: Discard a pending sign-out selection whenever the authenticated owner changes.
  useEffect(() => {
    setLegacySignOutOwner(null);
  }, [owner]);

  useEffect(() => {
    let active = true;
    setEditorOwner(null);
    if (owner) {
      Promise.resolve()
        .then(() => liveConnection(owner).isEditor())
        .then((ok) => {
          if (active && ok) setEditorOwner(owner);
        })
        .catch(() => {
          /* Fail closed: Profile and Wallet continue to work. */
        });
    }
    return () => {
      active = false;
    };
  }, [owner]);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const [containerHeight, setContainerHeight] = useState(0);
  const [overviewHeight, setOverviewHeight] = useState(84);
  const [sheetDetent, setSheetDetent] = useState<'overview' | 'expanded'>(
    'overview',
  );

  const expandedTop = insets.top + 56;
  const overviewCardTop = insets.top + 64;
  const rawOverviewTop = overviewCardTop + overviewHeight + 12;
  const overviewTop =
    containerHeight > 0
      ? Math.min(
          rawOverviewTop,
          Math.max(expandedTop + 140, containerHeight - 180),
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
    outputRange: [16, 0],
    extrapolate: 'clamp',
  });

  const backdropHeight = Math.max(260, overviewTop + 36);
  const displayName =
    !isGuestMode && authUser
      ? authUser.fullName || authUser.email || 'Google account'
      : 'Guest session';
  const displaySub =
    !isGuestMode && authUser
      ? authUser.fullName && authUser.email
        ? authUser.email
        : 'Signed in via Google'
      : 'Read-only sample wallet';

  return (
    <View
      style={[styles.container, { backgroundColor: '#0A1926' }]}
      onLayout={(e) => setContainerHeight(e.nativeEvent.layout.height)}
    >
      {/* Cool slate-teal Profile backdrop */}
      <View
        style={[styles.backdropWrap, { height: backdropHeight }]}
        pointerEvents="none"
      >
        <LinearGradient
          colors={['#1C3B4E', '#112738', '#0A1926']}
          locations={[0, 0.56, 1]}
          start={{ x: 0.1, y: 0 }}
          end={{ x: 0.9, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
        <Svg
          width="100%"
          height="100%"
          viewBox="0 0 390 260"
          preserveAspectRatio="xMidYMid slice"
        >
          <Defs>
            <RadialGradient id="profileGlow" cx="86%" cy="22%" r="58%">
              <Stop offset="0%" stopColor="#88F5CE" stopOpacity="0.22" />
              <Stop offset="100%" stopColor="#88F5CE" stopOpacity="0" />
            </RadialGradient>
            <RadialGradient id="profileGlowLow" cx="14%" cy="88%" r="48%">
              <Stop offset="0%" stopColor="#6EC2E6" stopOpacity="0.16" />
              <Stop offset="100%" stopColor="#6EC2E6" stopOpacity="0" />
            </RadialGradient>
          </Defs>
          <Rect x={0} y={0} width={390} height={260} fill="url(#profileGlow)" />
          <Rect
            x={0}
            y={0}
            width={390}
            height={260}
            fill="url(#profileGlowLow)"
          />
          <Circle
            cx={332}
            cy={58}
            r={90}
            fill="none"
            stroke="#B7E4F5"
            strokeOpacity={0.12}
            strokeWidth={1.2}
          />
          <Circle
            cx={332}
            cy={58}
            r={144}
            fill="none"
            stroke="#B7E4F5"
            strokeOpacity={0.07}
            strokeWidth={1}
            strokeDasharray="5 5"
          />
        </Svg>
      </View>

      {/* Fixed Top Bar */}
      <View style={[styles.fixedTopBar, { paddingTop: insets.top }]}>
        <TabScreenHeader title="Profile" showAdd={!isGuestMode} />
      </View>

      {/* Transparent Profile Overview */}
      <Animated.View
        pointerEvents={sheetDetent === 'overview' ? 'auto' : 'none'}
        onLayout={(e) => {
          const h = e.nativeEvent.layout.height;
          if (h > 80 && Math.abs(h - overviewHeight) > 1) {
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
        <View style={styles.overviewCard}>
          <View style={styles.heroIdentityRow}>
            <ProfileAvatar variant="header" size={50} />
            <View style={styles.heroIdentityText}>
              <Text style={styles.heroName} numberOfLines={1}>
                {displayName}
              </Text>
              <Text style={styles.heroSub} numberOfLines={1}>
                {displaySub}
              </Text>
              {!isGuestMode &&
              authUser &&
              isDebugModeEnabled() &&
              cloudSync.lastError ? (
                <Text
                  style={[styles.heroSyncStatus, styles.heroSyncError]}
                  numberOfLines={1}
                >
                  {cloudSync.lastErrorCode
                    ? `Cloud sync error (${cloudSync.lastErrorCode})`
                    : 'Cloud sync error'}
                </Text>
              ) : null}
            </View>
            <View style={styles.providerPill}>
              <Text style={styles.providerPillText} numberOfLines={2}>
                {isGuestMode
                  ? 'Guest'
                  : cloudSync.syncing
                    ? 'Syncing…'
                    : compactCloudSyncLabel(cloudSync.lastSyncedAt, nowMs)}
              </Text>
            </View>
          </View>
        </View>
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
          testID="profile-sheet-handle"
          accessibilityLabel="Drag or tap to expand or collapse profile sheet"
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
          showsVerticalScrollIndicator={false}
        >
          {/* Guest Sign-In Prompt (signed-in identity is already shown above) */}
          {isGuestMode || !authUser ? (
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
                Guest preview
              </Text>
              <View style={styles.guestBody}>
                <Text style={[styles.modeExplain, { color: palette.dim }]}>
                  You are browsing isolated, read-only sample accounts. Sign in
                  with Google to save and manage your personal balances.
                </Text>
                <Pressable
                  onPress={() => {
                    void signInWithGoogle();
                  }}
                  disabled={authBusy}
                  accessibilityRole="button"
                  accessibilityLabel="Continue with Google"
                  accessibilityState={{ disabled: authBusy, busy: authBusy }}
                  style={({ pressed }) => [
                    styles.googleBtn,
                    authBusy && { opacity: 0.72 },
                    !authBusy &&
                      pressed && {
                        opacity: 0.88,
                        transform: [{ scale: 0.99 }],
                      },
                  ]}
                >
                  {authBusy ? (
                    <ActivityIndicator size="small" color="#1F1F1F" />
                  ) : (
                    <Image
                      source={GOOGLE_MARK_ICON}
                      style={styles.googleIcon}
                      resizeMode="contain"
                    />
                  )}
                  <Text style={styles.googleBtnText}>
                    {authBusy
                      ? 'Signing in with Google…'
                      : 'Continue with Google'}
                  </Text>
                </Pressable>

                <Pressable
                  onPress={exitGuestToSignIn}
                  accessibilityRole="button"
                  accessibilityLabel="Back to sign-in screen"
                  style={({ pressed }) => [
                    styles.backToSignInBtn,
                    {
                      backgroundColor: palette.tint,
                      borderColor: palette.border,
                    },
                    pressed && { opacity: 0.82 },
                  ]}
                >
                  <CompassIcon color={palette.accent} size={17} />
                  <Text
                    style={[styles.backToSignInText, { color: palette.accent }]}
                  >
                    Back to sign-in screen
                  </Text>
                </Pressable>
              </View>

              {authError ? (
                <View
                  style={[
                    styles.authErrorBox,
                    { backgroundColor: palette.warningTint },
                  ]}
                >
                  <Text
                    style={[styles.authErrorText, { color: palette.warning }]}
                  >
                    {authError}
                  </Text>
                  <Pressable
                    onPress={clearAuthError}
                    accessibilityRole="button"
                    accessibilityLabel="Dismiss sign-in error"
                  >
                    <Text
                      style={[
                        styles.authErrorDismiss,
                        { color: palette.warning },
                      ]}
                    >
                      Dismiss
                    </Text>
                  </Pressable>
                </View>
              ) : null}
            </View>
          ) : authError ? (
            <View
              style={[
                styles.authErrorBox,
                { backgroundColor: palette.warningTint },
              ]}
            >
              <Text style={[styles.authErrorText, { color: palette.warning }]}>
                {authError}
              </Text>
              <Pressable
                onPress={clearAuthError}
                accessibilityRole="button"
                accessibilityLabel="Dismiss sign-in error"
              >
                <Text
                  style={[styles.authErrorDismiss, { color: palette.warning }]}
                >
                  Dismiss
                </Text>
              </Pressable>
            </View>
          ) : null}

          {/* Appearance */}
          <View
            style={[
              styles.panel,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            <Text style={[styles.panelTitle, { color: palette.ink }]}>
              Appearance
            </Text>

            <View style={styles.itemRow}>
              <View
                style={[styles.symbolTile, { backgroundColor: palette.tint }]}
              >
                {resolvedTheme === 'dark' ? (
                  <MoonIcon color={palette.accent} size={19} />
                ) : (
                  <SunIcon color={palette.accent} size={19} />
                )}
              </View>
              <View style={styles.itemCenter}>
                <Text style={[styles.itemTitle, { color: palette.ink }]}>
                  Theme
                </Text>
                <Text
                  testID="profile-resolved-theme"
                  style={[styles.itemSub, { color: palette.dim }]}
                >
                  Currently using {resolvedTheme} theme
                </Text>
              </View>
            </View>

            <View
              style={[styles.themePillsRow, { borderTopColor: palette.rule }]}
            >
              {(['light', 'dark', 'system'] as ThemePreference[]).map(
                (pref) => {
                  const active = themePreference === pref;
                  return (
                    <Pressable
                      key={pref}
                      onPress={() => setThemePreference(pref)}
                      testID={`profile-theme-${pref}`}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: active }}
                      style={[
                        styles.themePill,
                        {
                          backgroundColor: active
                            ? palette.tint
                            : palette.surfaceSoft,
                          borderColor: active ? palette.accent : palette.rule,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.themePillText,
                          { color: active ? palette.accent : palette.dim },
                        ]}
                      >
                        {pref.charAt(0).toUpperCase() + pref.slice(1)}
                      </Text>
                    </Pressable>
                  );
                },
              )}
            </View>
          </View>

          {!isGuestMode && (
            <>
              {/* Notifications */}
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
                  Notifications
                </Text>

                <View style={styles.itemRow}>
                  <View
                    style={[
                      styles.symbolTile,
                      { backgroundColor: palette.tint },
                    ]}
                  >
                    <BellIcon color={palette.accent} size={18} />
                  </View>
                  <View style={styles.itemCenter}>
                    <Text style={[styles.itemTitle, { color: palette.ink }]}>
                      Expiry reminders
                    </Text>
                    <Text style={[styles.itemSub, { color: palette.dim }]}>
                      30, 14 and 3 days before expiry
                    </Text>
                  </View>
                  <ToggleSwitch
                    value={settings.expiryReminders}
                    onToggle={() =>
                      updateSettings({
                        expiryReminders: !settings.expiryReminders,
                      })
                    }
                    label="Expiry reminders"
                  />
                </View>

                <View
                  style={[
                    styles.itemRow,
                    { borderTopWidth: 1, borderTopColor: palette.rule },
                  ]}
                >
                  <View
                    style={[
                      styles.symbolTile,
                      { backgroundColor: palette.tint },
                    ]}
                  >
                    <MailIcon color={palette.accent} size={18} />
                  </View>
                  <View style={styles.itemCenter}>
                    <Text style={[styles.itemTitle, { color: palette.ink }]}>
                      Monthly summary
                    </Text>
                    <Text style={[styles.itemSub, { color: palette.dim }]}>
                      Email me my rewards activity
                    </Text>
                  </View>
                  <ToggleSwitch
                    value={settings.monthlySummary}
                    onToggle={() =>
                      updateSettings({
                        monthlySummary: !settings.monthlySummary,
                      })
                    }
                    label="Monthly summary"
                  />
                </View>
              </View>

              {owner && editorOwner === owner ? (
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
                    Editorial
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Feed editor"
                    onPress={onOpenFeedEditor}
                    style={styles.itemRow}
                  >
                    <View style={styles.itemCenter}>
                      <Text style={[styles.itemTitle, { color: palette.ink }]}>
                        Feed editor
                      </Text>
                      <Text style={[styles.itemSub, { color: palette.dim }]}>
                        Create, review and publish source-linked stories
                      </Text>
                    </View>
                    <ChevronRightIcon color={palette.dim} size={16} />
                  </Pressable>
                </View>
              ) : null}

              {/* Privacy */}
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
                  Privacy
                </Text>

                <Pressable
                  onPress={() => setPrivacyOpen(true)}
                  accessibilityRole="button"
                  accessibilityLabel="Wallet privacy"
                  style={styles.itemRow}
                >
                  <View
                    style={[
                      styles.symbolTile,
                      { backgroundColor: palette.tint },
                    ]}
                  >
                    <ShieldCheckIcon color={palette.accent} size={18} />
                  </View>
                  <View style={styles.itemCenter}>
                    <Text style={[styles.itemTitle, { color: palette.ink }]}>
                      Wallet privacy
                    </Text>
                    <Text style={[styles.itemSub, { color: palette.dim }]}>
                      What LibreMiles stores and what stays on the provider site
                    </Text>
                  </View>
                  <ChevronRightIcon color={palette.dim} size={16} />
                </Pressable>
                {owner && canClearLegacyPartnerSignIns() ? (
                  <Pressable
                    onPress={() => setLegacySignOutOwner(owner)}
                    disabled={authBusy}
                    accessibilityRole="button"
                    accessibilityLabel="Clear old shared partner sign-ins"
                    accessibilityState={{ disabled: authBusy }}
                    style={styles.itemRow}
                  >
                    <View
                      style={[
                        styles.symbolTile,
                        { backgroundColor: palette.tint },
                      ]}
                    >
                      <ShieldCheckIcon color={palette.accent} size={18} />
                    </View>
                    <View style={styles.itemCenter}>
                      <Text style={[styles.itemTitle, { color: palette.ink }]}>
                        Clear old shared partner sign-ins
                      </Text>
                      <Text style={[styles.itemSub, { color: palette.dim }]}>
                        On this device only
                      </Text>
                    </View>
                    <ChevronRightIcon color={palette.dim} size={16} />
                  </Pressable>
                ) : null}
              </View>
            </>
          )}

          <View style={styles.securityNote}>
            <ShieldCheckIcon color={palette.accent} size={18} />
            <Text style={[styles.securityText, { color: palette.dim }]}>
              Enter your password and verification code only on the provider’s
              website.
            </Text>
          </View>

          {!isGuestMode && authUser ? (
            <Pressable
              onPress={() => {
                void signOutGoogle();
              }}
              disabled={authBusy}
              accessibilityRole="button"
              accessibilityLabel="Sign out"
              accessibilityState={{ disabled: authBusy, busy: authBusy }}
              style={({ pressed }) => [
                styles.signOutBottomBtn,
                {
                  backgroundColor: palette.surface,
                  borderColor: palette.border,
                },
                authBusy && { opacity: 0.65 },
                !authBusy && pressed && { opacity: 0.78 },
              ]}
            >
              {authBusy ? (
                <ActivityIndicator size="small" color={palette.warning} />
              ) : (
                <Text
                  style={[styles.signOutBottomText, { color: palette.warning }]}
                >
                  Sign out
                </Text>
              )}
            </Pressable>
          ) : null}
          {!isGuestMode && authUser ? (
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
                accessibilityRole="header"
                style={[styles.panelTitle, { color: palette.warning }]}
              >
                Danger Zone
              </Text>
              <DeletionRecoveryNotice />
              <Pressable
                onPress={() => {
                  const intent = beginAccountDeletion();
                  setDeletionOpenError(!intent);
                  setDeletionIntent(intent);
                }}
                disabled={authBusy}
                accessibilityRole="button"
                accessibilityState={{ disabled: authBusy }}
                accessibilityLabel="Permanently delete LibreMiles account"
                style={styles.itemRow}
              >
                <View style={styles.itemCenter}>
                  <Text style={[styles.itemTitle, { color: palette.warning }]}>
                    Permanently delete LibreMiles account
                  </Text>
                  <Text style={[styles.itemSub, { color: palette.dim }]}>
                    Permanently delete your LibreMiles sign-in and wallet
                  </Text>
                </View>
                <ChevronRightIcon color={palette.warning} size={16} />
              </Pressable>
              {deletionOpenError ? (
                <Text
                  accessibilityRole="alert"
                  style={[styles.itemSub, { color: palette.warning }]}
                >
                  We couldn’t verify this session. Sign in again before deleting
                  your account.
                </Text>
              ) : null}
            </View>
          ) : null}
          <Text
            style={[styles.versionFooter, { color: palette.dim }]}
            accessibilityLabel={`Version ${APP_VERSION_LABEL}`}
          >
            {APP_VERSION_LABEL}
          </Text>
        </ScrollView>
      </Animated.View>
      <WalletPrivacyModal
        visible={privacyOpen}
        onClose={() => setPrivacyOpen(false)}
      />
      {legacySignOutOwner && legacySignOutOwner === owner ? (
        <LegacyPartnerSignOutModal
          onClose={() => setLegacySignOutOwner(null)}
        />
      ) : null}
      {deletionIntent && authUser?.id === deletionIntent.ownerId ? (
        <AccountDeletionModal
          intent={deletionIntent}
          onClose={() => setDeletionIntent(null)}
        />
      ) : null}
    </View>
  );
}

function compactCloudSyncLabel(iso: string | null, nowMs: number): string {
  const full = formatLastSyncedToCloud(iso, nowMs);
  if (full === 'Not synced to cloud yet') return 'Not synced yet';
  if (full === 'Cloud sync time unknown') return 'Sync time unknown';
  return full.replace(/^Last synced to cloud /, 'Synced ');
}

function ToggleSwitch({
  value,
  onToggle,
  label,
}: {
  value: boolean;
  onToggle: () => void;
  label: string;
}) {
  const { palette } = useWallet();

  return (
    <Pressable
      onPress={onToggle}
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: value }}
      style={[
        styles.toggleTrack,
        {
          backgroundColor: value ? palette.switchOn : palette.switchOff,
          alignItems: value ? 'flex-end' : 'flex-start',
        },
      ]}
    >
      <View style={styles.toggleThumb} />
    </Pressable>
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
  overviewWrap: {
    position: 'absolute',
    left: 14,
    right: 14,
    zIndex: 2,
  },
  overviewCard: {
    backgroundColor: 'transparent',
    paddingHorizontal: 8,
    paddingTop: 10,
    paddingBottom: 10,
    gap: 14,
  },
  heroIdentityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  heroIdentityText: {
    flex: 1,
    minWidth: 0,
  },
  heroName: {
    color: '#FFFFFF',
    fontSize: 20,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: -0.5,
  },
  heroSub: {
    color: '#C2D7E4',
    fontSize: 12.5,
    fontFamily: FONT_FAMILY.regular,
    marginTop: 2,
  },
  providerPill: {
    backgroundColor: 'rgba(136, 245, 206, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(136, 245, 206, 0.24)',
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 12,
    maxWidth: 118,
  },
  providerPillText: {
    color: '#88F5CE',
    fontSize: 11,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
    textAlign: 'right',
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
  panelTitle: {
    fontSize: 17,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: -0.5,
    marginBottom: 8,
  },
  accountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingTop: 2,
  },
  guestBody: {
    gap: 11,
    paddingTop: 2,
  },
  settingsRow: {
    minHeight: 54,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  symbolTile: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemCenter: {
    flex: 1,
    minWidth: 0,
  },
  itemTitle: {
    fontSize: 14.5,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  itemSub: {
    fontSize: 12.5,
    marginTop: 2,
  },
  itemRow: {
    minHeight: 60,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  toggleTrack: {
    width: 44,
    height: 26,
    borderRadius: 15,
    padding: 3,
    justifyContent: 'center',
  },
  toggleThumb: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
  },
  themePillsRow: {
    flexDirection: 'row',
    gap: 8,
    paddingTop: 12,
    borderTopWidth: 1,
  },
  themePill: {
    flex: 1,
    height: 38,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  themePillText: {
    fontSize: 13,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  modeExplain: {
    fontSize: 13,
    lineHeight: 19,
  },
  googleBtn: {
    minHeight: 46,
    borderRadius: 23,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#DCE6EB',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
    paddingHorizontal: 16,
  },
  googleIcon: {
    width: 18,
    height: 18,
  },
  googleBtnText: {
    color: '#1F1F1F',
    fontSize: 14.5,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  backToSignInBtn: {
    minHeight: 44,
    borderRadius: 22,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
  },
  backToSignInText: {
    fontSize: 14,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  signOutBottomBtn: {
    minHeight: 46,
    borderRadius: 23,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  versionFooter: {
    textAlign: 'center',
    fontSize: 12,
    fontFamily: FONT_FAMILY.medium,
    marginTop: 4,
    marginBottom: 8,
  },
  signOutBottomText: {
    fontSize: 14,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  authErrorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginTop: 12,
  },
  authErrorText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 17,
  },
  authErrorDismiss: {
    fontSize: 12.5,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  securityNote: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  securityText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 19,
  },
  heroSyncStatus: {
    color: 'rgba(136, 245, 206, 0.9)',
    fontSize: 11.5,
    fontFamily: FONT_FAMILY.medium,
    fontWeight: '500',
    marginTop: 4,
  },
  heroSyncError: {
    color: '#FCD34D',
  },
});
