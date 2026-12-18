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
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GOOGLE_MARK_ICON } from '../data/assets';
import { ContinuousHeader } from '../components/ContinuousHeader';
import { ProfileAvatar } from '../components/HeaderProfileButton';
import {
  ChevronRightIcon,
  CompassIcon,
  SettingsTabIcon,
  ShieldCheckIcon,
} from '../components/Icons';
import { useWallet } from '../state/WalletContext';
import { FONT_FAMILY } from '../theme/tokens';

interface ProfileScreenProps {
  onOpenSettings: () => void;
}

export function ProfileScreen({ onOpenSettings }: ProfileScreenProps) {
  const insets = useSafeAreaInsets();
  const {
    palette,
    isGuestMode,
    exitGuestToSignIn,
    setModal,
    authUser,
    authBusy,
    authError,
    clearAuthError,
    signInWithGoogle,
    signOutGoogle,
  } = useWallet();

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: palette.bg }]}
      contentContainerStyle={styles.scrollContent}
      showsVerticalScrollIndicator={false}
    >
      <ContinuousHeader
        topInset={insets.top}
        title="Profile"
        subtitle={isGuestMode ? 'Read-only guest preview' : undefined}
        showAdd={!isGuestMode}
        onAddPress={() => setModal({ type: 'add' })}
        rightActionLabel={isGuestMode ? 'Sign in' : undefined}
        onRightActionPress={isGuestMode ? exitGuestToSignIn : undefined}
        compactBottom
      />

      <View style={styles.body}>
        {/* Account / Guest Session */}
        <View
          style={[
            styles.panel,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <Text style={[styles.panelTitle, { color: palette.ink }]}>
            {isGuestMode ? 'Guest preview' : 'Account'}
          </Text>

          {!isGuestMode && authUser ? (
            <View style={styles.accountRow}>
              <ProfileAvatar variant="surface" size={40} />
              <View style={styles.itemCenter}>
                <Text style={[styles.itemTitle, { color: palette.ink }]} numberOfLines={1}>
                  {authUser.fullName || authUser.email || 'Google account'}
                </Text>
                <Text style={[styles.itemSub, { color: palette.dim }]} numberOfLines={2}>
                  {authUser.fullName && authUser.email
                    ? `${authUser.email} · Signed in via Google`
                    : 'Signed in via Google'}
                </Text>
              </View>
              <Pressable
                onPress={() => {
                  void signOutGoogle();
                }}
                disabled={authBusy}
                accessibilityRole="button"
                accessibilityLabel="Sign out"
                accessibilityState={{ disabled: authBusy, busy: authBusy }}
                style={({ pressed }) => [
                  styles.signOutBtn,
                  { backgroundColor: palette.tint, borderColor: palette.border },
                  authBusy && { opacity: 0.65 },
                  !authBusy && pressed && { opacity: 0.8 },
                ]}
              >
                {authBusy ? (
                  <ActivityIndicator size="small" color={palette.accent} />
                ) : (
                  <Text style={[styles.signOutBtnText, { color: palette.accent }]}>Sign out</Text>
                )}
              </Pressable>
            </View>
          ) : (
            <View style={styles.guestBody}>
              <View style={styles.accountRow}>
                <ProfileAvatar variant="surface" size={38} />
                <View style={styles.itemCenter}>
                  <Text style={[styles.itemTitle, { color: palette.ink }]}>Guest session</Text>
                  <Text style={[styles.itemSub, { color: palette.dim }]}>
                    Read-only sample wallet
                  </Text>
                </View>
              </View>
              <Text style={[styles.modeExplain, { color: palette.dim }]}>
                You are browsing isolated, read-only sample accounts. Sign in with Google to save
                and manage your personal balances.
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
                  !authBusy && pressed && { opacity: 0.88, transform: [{ scale: 0.99 }] },
                ]}
              >
                {authBusy ? (
                  <ActivityIndicator size="small" color="#1F1F1F" />
                ) : (
                  <Image source={GOOGLE_MARK_ICON} style={styles.googleIcon} resizeMode="contain" />
                )}
                <Text style={styles.googleBtnText}>
                  {authBusy ? 'Signing in with Google…' : 'Continue with Google'}
                </Text>
              </Pressable>

              <Pressable
                onPress={exitGuestToSignIn}
                accessibilityRole="button"
                accessibilityLabel="Back to sign-in screen"
                style={({ pressed }) => [
                  styles.backToSignInBtn,
                  { backgroundColor: palette.tint, borderColor: palette.border },
                  pressed && { opacity: 0.82 },
                ]}
              >
                <CompassIcon color={palette.accent} size={17} />
                <Text style={[styles.backToSignInText, { color: palette.accent }]}>
                  Back to sign-in screen
                </Text>
              </Pressable>
            </View>
          )}

          {authError ? (
            <View style={[styles.authErrorBox, { backgroundColor: palette.warningTint }]}>
              <Text style={[styles.authErrorText, { color: palette.warning }]}>{authError}</Text>
              <Pressable
                onPress={clearAuthError}
                accessibilityRole="button"
                accessibilityLabel="Dismiss sign-in error"
              >
                <Text style={[styles.authErrorDismiss, { color: palette.warning }]}>Dismiss</Text>
              </Pressable>
            </View>
          ) : null}
        </View>

        {/* Dedicated Settings Row */}
        <View
          style={[
            styles.panel,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <Pressable
            onPress={onOpenSettings}
            accessibilityRole="button"
            accessibilityLabel="Settings"
            accessibilityHint={
              isGuestMode
                ? 'Opens appearance settings'
                : 'Opens appearance, notifications, and privacy settings'
            }
            style={({ pressed }) => [styles.settingsRow, pressed && { opacity: 0.72 }]}
          >
            <View style={[styles.symbolTile, { backgroundColor: palette.tint }]}>
              <SettingsTabIcon color={palette.accent} size={19} />
            </View>
            <View style={styles.itemCenter}>
              <Text style={[styles.itemTitle, { color: palette.ink }]}>Settings</Text>
              <Text style={[styles.itemSub, { color: palette.dim }]}>
                {isGuestMode
                  ? 'Theme and appearance'
                  : 'Appearance, notifications, and privacy'}
              </Text>
            </View>
            <ChevronRightIcon color={palette.dim} size={16} />
          </Pressable>
        </View>

        <View style={styles.securityNote}>
          <ShieldCheckIcon color={palette.accent} size={18} />
          <Text style={[styles.securityText, { color: palette.dim }]}>
            Enter your password and verification code only on the provider’s website.
          </Text>
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 32,
  },
  body: {
    paddingHorizontal: 18,
    marginTop: -20,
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
    gap: 10,
  },
  settingsRow: {
    minHeight: 52,
    paddingVertical: 4,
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
  modeExplain: {
    fontSize: 12.5,
    lineHeight: 18,
  },
  googleIcon: {
    width: 20,
    height: 20,
  },
  googleBtn: {
    height: 46,
    borderRadius: 23,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#747775',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 11,
  },
  googleBtnText: {
    color: '#1F1F1F',
    fontSize: 14.5,
    fontFamily: FONT_FAMILY.medium,
    fontWeight: '600',
    letterSpacing: -0.1,
  },
  backToSignInBtn: {
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  backToSignInText: {
    fontSize: 14,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  signOutBtn: {
    height: 34,
    paddingHorizontal: 13,
    borderRadius: 17,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  signOutBtnText: {
    fontSize: 13,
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
});
