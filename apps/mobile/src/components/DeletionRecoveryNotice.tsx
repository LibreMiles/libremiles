import { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useWallet } from '../state/WalletContext';

export function DeletionRecoveryNotice() {
  const {
    accountDeletionNotice: notice,
    authUser,
    authBusy,
    checkingDeletionStatus,
    retryAccountDeletionCleanup,
    canEraseUnconfirmedLocal,
    eraseUnconfirmedLocal,
    palette,
  } = useWallet();
  const [confirmLocal, setConfirmLocal] = useState(false);
  if (!notice) return null;
  const subject = authUser
    ? 'The LibreMiles account from the deletion request'
    : 'Your LibreMiles account';
  const messages = {
    deleted: `${subject} was deleted. Its saved wallet data was removed from this device.`,
    shared_signins_retained: `${subject} was deleted and its saved wallet data was removed from this device. Old shared partner sign-ins may remain. Clearing them in Profile affects everyone who used those old sign-ins on this device.`,
    cleanup_pending: `${subject} was deleted, but some saved data on this device may remain. Retry local cleanup to finish removing it.`,
    storage_unavailable:
      'This device couldn’t read its saved cleanup records. Retry before signing in. No account data has been cleared.',
    unconfirmed:
      'This device couldn’t confirm whether the requested account was deleted. Check its status without sending another deletion request.',
    still_exists:
      'At the last check, the account from the deletion request still existed. Its wallet was not cleared. Check again or start a new request from that account.',
    local_only:
      'The requested wallet’s saved data was removed from this device only. Cloud account deletion is still unconfirmed. Partner sign-ins haven’t changed. ' +
      (Platform.OS === 'ios'
        ? 'If deletion is confirmed later, LibreMiles can finish clearing that account’s private partner sign-ins on this device.'
        : 'To end a remaining partner sign-in, sign out on the provider’s own page.'),
    local_only_still_exists:
      'The saved wallet was removed from this device. At the last check, the cloud account still existed. Check again if you need to confirm its current status.',
    local_only_status_unavailable:
      'The saved wallet was removed from this device. The deletion status check is no longer valid, so cloud deletion could not be confirmed. Partner sign-ins were not changed.',
  };
  const check =
    notice === 'unconfirmed' ||
    notice === 'still_exists' ||
    notice === 'local_only' ||
    notice === 'local_only_still_exists';
  const retry =
    check || notice === 'cleanup_pending' || notice === 'storage_unavailable';
  const busy = authBusy || checkingDeletionStatus;
  const button = (title: string, press: () => void, danger = false) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: busy }}
      disabled={busy}
      onPress={press}
      style={[styles.button, { borderColor: palette.border }]}
    >
      <Text style={{ color: danger ? palette.warning : palette.accent }}>
        {title}
      </Text>
    </Pressable>
  );
  return (
    <View style={[styles.box, { backgroundColor: palette.surfaceSoft }]}>
      <Text
        accessibilityRole="alert"
        accessibilityLiveRegion="polite"
        style={{ color: palette.ink }}
      >
        {messages[notice]}
      </Text>
      {retry &&
        button(
          check
            ? 'Check deletion status'
            : notice === 'storage_unavailable'
              ? 'Retry reading this device'
              : 'Retry local cleanup',
          () => {
            void retryAccountDeletionCleanup();
          },
        )}
      {canEraseUnconfirmedLocal &&
        (confirmLocal ? (
          <>
            <Text style={{ color: palette.ink }}>
              Remove only the saved wallet for the account whose deletion was
              requested? Unsynced changes will be lost. This won’t delete or
              verify the cloud account.
            </Text>
            {button('Cancel', () => setConfirmLocal(false))}
            {button(
              'Confirm removal from this device only',
              () => {
                setConfirmLocal(false);
                void eraseUnconfirmedLocal();
              },
              true,
            )}
          </>
        ) : (
          button('Remove this wallet from this device only', () =>
            setConfirmLocal(true),
          )
        ))}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: 12, padding: 12, gap: 8 },
  button: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
  },
});
