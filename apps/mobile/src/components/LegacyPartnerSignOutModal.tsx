import { useEffect, useRef, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  clearLegacyPartnerSignIns,
  type PartnerSessionClearResult,
} from '../loyalty-accounts/partnerSession';
import { useWallet } from '../state/WalletContext';
import { FONT_FAMILY } from '../theme/tokens';

export function LegacyPartnerSignOutModal({
  onClose,
}: {
  onClose: () => void;
}) {
  const { palette } = useWallet();
  const insets = useSafeAreaInsets();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<PartnerSessionClearResult | null>(null);
  const running = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  async function confirm() {
    if (running.current || result === 'cleared' || result === 'unavailable')
      return;
    running.current = true;
    setBusy(true);
    setResult(null);
    try {
      const outcome = await clearLegacyPartnerSignIns();
      if (mounted.current) setResult(outcome);
    } catch {
      if (mounted.current) setResult('failed');
    } finally {
      running.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  const close = () => {
    if (!running.current) onClose();
  };
  const dismissed = result === 'cleared' || result === 'unavailable';

  return (
    <Modal visible transparent animationType="fade" onRequestClose={close}>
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
          <ScrollView contentContainerStyle={styles.contents}>
            <Text
              accessibilityRole="header"
              style={[styles.title, { color: palette.ink }]}
            >
              Clear old shared partner sign-ins?
            </Text>
            {result !== 'cleared' ? (
              <>
                <Text style={[styles.copy, { color: palette.dim }]}>
                  This clears supported airline and hotel sign-ins saved in
                  LibreMiles’ shared browser on this device. Other people who
                  use LibreMiles here may have to sign in to those partners
                  again.
                </Text>
                <Text style={[styles.copy, { color: palette.dim }]}>
                  Your LibreMiles account, Wallet, and loyalty points won’t
                  change. This doesn’t clear Safari or sign-ins on other
                  devices.
                </Text>
              </>
            ) : null}
            {result ? (
              <Text
                accessibilityRole="alert"
                accessibilityLiveRegion="polite"
                style={[
                  styles.copy,
                  {
                    color: result === 'cleared' ? palette.ink : palette.warning,
                  },
                ]}
              >
                {result === 'cleared'
                  ? 'Old shared partner sign-ins were cleared on this device.'
                  : result === 'unavailable'
                    ? 'This app build cannot clear old shared partner sign-ins.'
                    : 'Couldn’t confirm that all old shared partner sign-ins were cleared. Some may remain. You can try again.'}
              </Text>
            ) : null}
            <View style={styles.actions}>
              <Pressable
                onPress={close}
                disabled={busy}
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
                <Text style={[styles.action, { color: palette.ink }]}>
                  {result ? 'Close' : 'Cancel'}
                </Text>
              </Pressable>
              {!dismissed ? (
                <Pressable
                  onPress={() => {
                    void confirm();
                  }}
                  disabled={busy}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: busy, busy }}
                  style={[
                    styles.button,
                    {
                      backgroundColor: palette.warningTint,
                      borderColor: palette.warning,
                    },
                  ]}
                >
                  <Text style={[styles.action, { color: palette.warning }]}>
                    {busy
                      ? 'Clearing sign-ins…'
                      : result === 'failed'
                        ? 'Try again'
                        : 'Clear shared sign-ins'}
                  </Text>
                </Pressable>
              ) : null}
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
    backgroundColor: 'rgba(4, 12, 20, 0.62)',
  },
  card: {
    width: '100%',
    maxWidth: 440,
    maxHeight: '100%',
    borderWidth: 1,
    borderRadius: 21,
    overflow: 'hidden',
  },
  contents: { padding: 20, gap: 12 },
  title: { fontFamily: FONT_FAMILY.bold, fontSize: 20 },
  copy: { fontFamily: FONT_FAMILY.regular, fontSize: 14, lineHeight: 21 },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: 8,
  },
  button: {
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 9,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: 12,
  },
  action: {
    fontFamily: FONT_FAMILY.semiBold,
    fontSize: 14,
    textAlign: 'center',
  },
});
