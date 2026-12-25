import React from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BRAND_HEADER_ICON, GOOGLE_MARK_ICON, WING_HERO_IMAGE } from '../data/assets';
import { ProviderMark } from '../components/ProviderMark';
import { CompassIcon, ShieldCheckIcon } from '../components/Icons';
import { useWallet } from '../state/WalletContext';
import { FONT_FAMILY } from '../theme/tokens';
import { ProviderId } from '../types/wallet';

const FEATURED_PROVIDERS: Exclude<ProviderId, 'custom'>[] = [
  'air-india',
  'indigo',
  'marriott',
  'singapore-airlines',
  'emirates',
  'qatar-airways',
];

export function WelcomeScreen() {
  const insets = useSafeAreaInsets();
  const {
    palette,
    enterGuestMode,
    authUser,
    authBusy,
    authError,
    clearAuthError,
    localDevAuthEnabled,
    signInWithGoogle,
    signInWithLocalDevAuth,
    accountDeletionNotice,
    retryAccountDeletionCleanup,
  } = useWallet();
  const needsCleanup = accountDeletionNotice === 'cleanup_pending' || accountDeletionNotice === 'cleanup_pending_this_run';
  const cleanupBusy = authBusy && needsCleanup;
  const deletionText = accountDeletionNotice === 'deleted'
    ? 'Your LibreMiles account was deleted. Its saved wallet data was removed from this device.'
    : accountDeletionNotice === 'shared_signins_retained'
      ? 'Your LibreMiles account was deleted and its saved wallet data was removed from this device. Shared partner sign-ins were kept to protect other accounts. Sign out on the provider’s site before linking it again.'
      : accountDeletionNotice === 'cleanup_pending'
        ? 'Your LibreMiles account was deleted, but some saved data on this device may remain. Retry cleanup to finish removing it from this device.'
        : accountDeletionNotice === 'cleanup_pending_this_run'
          ? 'Your LibreMiles account was deleted, but some saved data may remain. Retry cleanup before closing the app; this device couldn’t save the retry record.'
          : accountDeletionNotice === 'unconfirmed'
            ? 'We couldn’t confirm whether your LibreMiles account was deleted. Your saved data was not cleared from this device.'
            : null;

  const handleExploreAsGuest = () => {
    clearAuthError();
    enterGuestMode();
  };

  return (
    <View style={[styles.container, { backgroundColor: palette.bg }]}>
      <ScrollView
        bounces={false}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(24, insets.bottom + 16) },
        ]}
      >
        <View style={[styles.heroPhoto, { height: 356 + insets.top }]}>
          <Image
            source={WING_HERO_IMAGE}
            style={styles.heroImage}
            resizeMode="cover"
          />
          <LinearGradient
            colors={[
              'rgba(6, 27, 51, 0.72)',
              'rgba(6, 27, 51, 0.12)',
              'rgba(7, 25, 49, 0.78)',
              palette.bg,
              palette.bg,
            ]}
            locations={[0, 0.30, 0.66, 0.90, 1]}
            style={StyleSheet.absoluteFill}
          />

          {/* Top brand header */}
          <View style={[styles.header, { paddingTop: insets.top + 6 }]}>
            <View style={styles.brandRow}>
              <Image source={BRAND_HEADER_ICON} style={styles.logo} resizeMode="contain" />
              <Text style={styles.brandText}>LibreMiles</Text>
              <View style={styles.guestPill}>
                <Text style={styles.guestPillText}>SIGN IN</Text>
              </View>
            </View>
          </View>

          {/* Headline & Provider marks */}
          <View style={styles.heroBody}>
            <Text style={styles.heroTitle}>One wallet for{'\n'}every journey.</Text>
            <View style={styles.badgesRow}>
              {FEATURED_PROVIDERS.map((id) => (
                <View key={id} style={styles.badgeFrame}>
                  <ProviderMark providerId={id} size={36} />
                </View>
              ))}
            </View>
          </View>
        </View>

        <View style={[styles.body, { backgroundColor: palette.bg }]}>
          <View
            style={[
              styles.authCard,
              {
                backgroundColor: palette.surface,
                borderColor: palette.border,
              },
            ]}
          >
            <Text style={[styles.authHeading, { color: palette.ink }]}>
              Sign in to your wallet
            </Text>
            <Text style={[styles.introText, { color: palette.dim }]}>
              Sign in with Google to see your miles, points and expiry dates together.
            </Text>
            {deletionText ? (
              <View style={[styles.authErrorBox, { backgroundColor: palette.surfaceSoft }]}>
                <Text accessibilityRole="alert" accessibilityLiveRegion="polite"
                  style={[styles.authErrorText, { color: palette.ink }]}>{deletionText}</Text>
                {needsCleanup ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ disabled: authBusy, busy: cleanupBusy }}
                    disabled={authBusy}
                    onPress={() => { void retryAccountDeletionCleanup(); }}
                    style={[styles.secondaryBtn, { backgroundColor: palette.tint, borderColor: palette.border }]}
                  >
                    <Text style={[styles.devAuthBtnText, { color: palette.accent }]}>
                      {cleanupBusy ? 'Clearing this device…' : 'Retry local cleanup'}
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}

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
                !authBusy && pressed && { opacity: 0.88, transform: [{ scale: 0.99 }] },
              ]}
            >
              {authBusy ? (
                <ActivityIndicator size="small" color="#1F1F1F" />
              ) : (
                <Image source={GOOGLE_MARK_ICON} style={styles.googleIcon} resizeMode="contain" />
              )}
              <Text style={styles.googleBtnText}>
                {authBusy && !cleanupBusy ? 'Signing in with Google…' : 'Continue with Google'}
              </Text>
            </Pressable>

            {localDevAuthEnabled && !authUser && (
              <Pressable
                onPress={() => {
                  void signInWithLocalDevAuth();
                }}
                disabled={authBusy}
                accessibilityRole="button"
                testID="welcome-local-auth"
                accessibilityLabel="Continue with Local Dev Auth"
                accessibilityState={{ disabled: authBusy, busy: authBusy }}
                style={({ pressed }) => [
                  styles.devAuthBtn,
                  { backgroundColor: palette.tint, borderColor: palette.accent },
                  authBusy && { opacity: 0.6 },
                  !authBusy && pressed && { opacity: 0.85 },
                ]}
              >
                <Text style={[styles.devAuthBtnText, { color: palette.accent }]}>
                  Continue with Local Dev Auth
                </Text>
              </Pressable>
            )}

            {authError ? (
              <View style={[styles.authErrorBox, { backgroundColor: palette.warningTint }]}>
                <Text style={[styles.authErrorText, { color: palette.warning }]}>{authError}</Text>
              </View>
            ) : null}

            {!authUser && (
              <Pressable
                onPress={handleExploreAsGuest}
                disabled={authBusy}
                accessibilityRole="button"
                testID="welcome-guest"
                accessibilityLabel="Explore as guest"
                accessibilityState={{ disabled: authBusy }}
                style={({ pressed }) => [
                  styles.secondaryBtn,
                  { backgroundColor: palette.tint, borderColor: palette.border },
                  authBusy && { opacity: 0.6 },
                  !authBusy && pressed && { opacity: 0.85 },
                ]}
              >
                <Text style={[styles.secondaryBtnText, { color: palette.accent }]}>
                  Explore as guest
                </Text>
                <CompassIcon color={palette.accent} size={18} />
              </Pressable>
            )}
          </View>

          <View style={styles.noticeRow}>
            <ShieldCheckIcon color={palette.accent} size={18} />
            <Text style={[styles.noticeText, { color: palette.dim }]}>
              Free and open-source. LibreMiles never stores your loyalty account credentials. Enter
              loyalty passwords only on each provider’s website.
            </Text>
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
  },
  heroPhoto: {
    position: 'relative',
    justifyContent: 'space-between',
    overflow: 'hidden',
  },
  heroImage: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    height: '100%',
  },
  header: {
    paddingHorizontal: 18,
    minHeight: 58,
    flexDirection: 'row',
    alignItems: 'center',
    zIndex: 2,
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
  guestPill: {
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.44)',
    borderRadius: 7,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  guestPillText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: 0.65,
  },
  heroBody: {
    paddingHorizontal: 20,
    paddingBottom: 38,
    zIndex: 2,
  },
  heroTitle: {
    color: '#FFFFFF',
    fontSize: 36,
    lineHeight: 39,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: -1.6,
    textShadowColor: 'rgba(3, 20, 46, 0.5)',
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 12,
  },
  badgesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 18,
  },
  badgeFrame: {
    borderRadius: 11,
    shadowColor: '#000',
    shadowOpacity: 0.22,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
  },
  body: {
    flex: 1,
    paddingHorizontal: 18,
    marginTop: -22,
    zIndex: 3,
  },
  authCard: {
    borderRadius: 24,
    paddingHorizontal: 18,
    paddingVertical: 20,
    borderWidth: 1,
    shadowColor: '#07182B',
    shadowOpacity: 0.08,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 6 },
    elevation: 2,
  },
  authHeading: {
    fontSize: 22,
    lineHeight: 26,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: -0.8,
    textAlign: 'center',
    marginBottom: 8,
  },
  introText: {
    fontSize: 13.5,
    lineHeight: 19.5,
    fontFamily: FONT_FAMILY.regular,
    textAlign: 'center',
    marginBottom: 16,
  },
  googleBtn: {
    height: 50,
    borderRadius: 25,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#747775',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    marginBottom: 10,
  },
  googleIcon: {
    width: 20,
    height: 20,
  },
  googleBtnText: {
    color: '#1F1F1F',
    fontSize: 15,
    fontFamily: FONT_FAMILY.medium,
    fontWeight: '600',
    letterSpacing: -0.1,
  },
  devAuthBtn: {
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    borderStyle: 'dashed',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  devAuthBtnText: {
    fontSize: 13.5,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  authErrorBox: {
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginBottom: 10,
  },
  authErrorText: {
    fontSize: 12.5,
    lineHeight: 17.5,
    fontFamily: FONT_FAMILY.medium,
    textAlign: 'center',
  },
  secondaryBtn: {
    height: 48,
    borderRadius: 24,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  secondaryBtnText: {
    fontSize: 15,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  noticeRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    marginTop: 14,
    paddingHorizontal: 4,
  },
  noticeText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 18,
    fontFamily: FONT_FAMILY.regular,
  },
});
