import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { AccountDeletionIntent } from '../auth/accountDeletion';
import { useWallet } from '../state/WalletContext';
import { FONT_FAMILY } from '../theme/tokens';

type Step = 'disclosure' | 'confirm' | 'reauthenticate';

export function AccountDeletionModal({
  intent,
  onClose,
}: {
  intent: AccountDeletionIntent;
  onClose: () => void;
}) {
  const {
    palette,
    endAccountDeletion,
    verifyAccountDeletionIdentity,
    permanentlyDeleteAccount,
  } = useWallet();
  const insets = useSafeAreaInsets();
  const [step, setStep] = useState<Step>('disclosure');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);
  const active = useRef(true);

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      endAccountDeletion(intent);
    };
  }, [endAccountDeletion, intent]);

  const cancel = () => {
    if (busyRef.current) return;
    endAccountDeletion(intent);
    onClose();
  };

  async function runAction() {
    if (busyRef.current) return;
    if (step === 'disclosure') {
      setStep('confirm');
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      if (step === 'reauthenticate') {
        const result = await verifyAccountDeletionIdentity(intent);
        if (!active.current) return;
        if (result === 'verified') {
          // Verification never submits deletion. Require another explicit tap.
          setStep('confirm');
          return;
        }
        if (result === 'wrong_account')
          setError(
            'That was a different account. Choose the account shown above.',
          );
        else if (result === 'unavailable')
          setError(
            'Couldn’t verify your sign-in. Try again in the LibreMiles mobile app.',
          );
        return;
      }
      const result = await permanentlyDeleteAccount(intent);
      if (!active.current || result === 'deleted') return;
      if (result === 'reauth_required') {
        setStep('reauthenticate');
      } else if (result === 'unauthorized') {
        setError(
          'We couldn’t verify this session or confirm deletion. No saved data was cleared on this device. Sign in again before retrying.',
        );
      } else if (result === 'delete_unconfirmed') {
        setError(
          'We couldn’t confirm whether the account was deleted. No saved data was cleared on this device. Try again or contact LibreMiles support.',
        );
      } else {
        setError(
          'Deletion couldn’t be confirmed right now. No saved data was cleared on this device.',
        );
      }
    } catch {
      if (active.current)
        setError(
          'Deletion couldn’t be confirmed. No saved data was cleared on this device.',
        );
    } finally {
      busyRef.current = false;
      if (active.current) setBusy(false);
    }
  }

  const title =
    step === 'disclosure'
      ? 'Delete LibreMiles account'
      : step === 'reauthenticate'
        ? 'Verify your sign-in'
        : 'Permanently delete your account?';
  const action =
    step === 'disclosure'
      ? 'Continue'
      : step === 'reauthenticate'
        ? 'Sign in again'
        : 'Permanently delete my account';
  const actionLabel = busy
    ? step === 'reauthenticate'
      ? 'Verifying sign-in…'
      : 'Deleting account…'
    : action;

  return (
    <Modal visible animationType="fade" transparent onRequestClose={cancel}>
      <View
        style={[
          styles.backdrop,
          {
            paddingTop: Math.max(16, insets.top),
            paddingBottom: Math.max(16, insets.bottom),
          },
        ]}
      >
        <View
          accessibilityViewIsModal
          style={[
            styles.card,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <ScrollView
            contentContainerStyle={styles.contents}
            keyboardShouldPersistTaps="handled"
          >
            <Text
              accessibilityRole="header"
              style={[styles.title, { color: palette.ink }]}
            >
              {title}
            </Text>
            {step === 'disclosure' ? (
              <>
                <Text style={[styles.copy, { color: palette.ink }]}>
                  This permanently deletes your LibreMiles account, wallet
                  balances and expiry dates, balance history, and account
                  settings. You can’t undo it.
                </Text>
                <Text style={[styles.copy, { color: palette.dim }]}>
                  Your Google account, loyalty memberships, and points with
                  providers are not deleted. Published Feed stories stay public.
                  Unpublished Feed drafts you submitted can stay in the private
                  editor queue. Your editorial access and account link in the
                  audit history are removed. Anonymous reports and limited
                  backup or security records may remain.
                </Text>
                <Text style={[styles.copy, { color: palette.dim }]}>
                  LibreMiles removes the saved wallet data for this account on
                  this device after the server confirms deletion. It can’t
                  immediately clear another offline device.{' '}
                  {Platform.OS === 'ios'
                    ? 'Your private partner sign-ins on this device are removed, including unfinished sign-ins. Old shared sign-ins from earlier app versions are left alone.'
                    : 'Partner sign-ins on this device may remain. To end them, sign out on the provider’s own page. Partner sign-ins on other devices are not changed.'}
                </Text>
                <Text style={[styles.copy, { color: palette.dim }]}>
                  If you return, sign in with the same Google account to create
                  a new LibreMiles account and start with an empty Wallet.
                </Text>
              </>
            ) : (
              <>
                <Text style={[styles.copy, { color: palette.dim }]}>
                  {step === 'reauthenticate'
                    ? 'Sign in again with the same account to continue:'
                    : 'You’re signed in as:'}
                </Text>
                <Text style={[styles.email, { color: palette.ink }]}>
                  {intent.email}
                </Text>
                <Text style={[styles.copy, { color: palette.dim }]}>
                  {step === 'reauthenticate'
                    ? 'Google may let you choose an account without entering a password. After verification, you’ll be asked to confirm deletion again.'
                    : 'This permanently deletes your LibreMiles account. You can’t undo it.'}
                </Text>
              </>
            )}
            {error ? (
              <Text
                accessibilityRole="alert"
                accessibilityLiveRegion="assertive"
                style={[styles.copy, { color: palette.warning }]}
              >
                {error}
              </Text>
            ) : null}
            <View style={styles.actions}>
              <Pressable
                disabled={busy}
                onPress={cancel}
                accessibilityRole="button"
                accessibilityState={{ disabled: busy }}
                style={[
                  styles.button,
                  {
                    backgroundColor: palette.surfaceSoft,
                    borderColor: palette.border,
                  },
                ]}
              >
                <Text style={[styles.buttonText, { color: palette.ink }]}>
                  Cancel
                </Text>
              </Pressable>
              <Pressable
                disabled={busy}
                onPress={() => {
                  void runAction();
                }}
                accessibilityRole="button"
                accessibilityState={{ disabled: busy, busy }}
                style={[
                  styles.button,
                  {
                    backgroundColor:
                      step === 'confirm' ? palette.warningTint : palette.tint,
                    borderColor:
                      step === 'confirm' ? palette.warning : palette.accent,
                  },
                ]}
              >
                {busy ? (
                  <ActivityIndicator
                    color={
                      step === 'confirm' ? palette.warning : palette.accent
                    }
                  />
                ) : null}
                <Text
                  style={[
                    styles.buttonText,
                    {
                      color:
                        step === 'confirm' ? palette.warning : palette.accent,
                    },
                  ]}
                >
                  {actionLabel}
                </Text>
              </Pressable>
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 16,
    backgroundColor: 'rgba(4, 12, 22, 0.62)',
  },
  card: {
    width: '100%',
    maxWidth: 440,
    maxHeight: '100%',
    borderWidth: 1,
    borderRadius: 21,
    overflow: 'hidden',
  },
  contents: { padding: 18, gap: 12 },
  title: { fontSize: 21, fontFamily: FONT_FAMILY.bold, fontWeight: '700' },
  copy: { fontSize: 14, fontFamily: FONT_FAMILY.regular },
  email: { fontSize: 16, fontFamily: FONT_FAMILY.semiBold, fontWeight: '600' },
  actions: { gap: 10, marginTop: 6 },
  button: {
    minHeight: 44,
    paddingVertical: 10,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: 12,
    gap: 8,
  },
  buttonText: {
    fontSize: 14,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
    flexShrink: 1,
    textAlign: 'center',
  },
});
