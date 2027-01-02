import { useEffect, useState } from 'react';
import {
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WALLET_CLOUD_NOTICE } from '../data/cloudWallet';
import { useWallet } from '../state/WalletContext';
import {
  getSyncReportingEnabled,
  setSyncReportingEnabled,
} from '../observability/syncReportingPreference';
import { FONT_FAMILY } from '../theme/tokens';

const PRIVACY_POINTS = [
  'Enter loyalty passwords and verification codes only on the provider’s website.',
  WALLET_CLOUD_NOTICE,
  'Cloud wallet rows stay private to the signed-in account.',
  'Community sync reports are optional and off by default. If you enable them, LibreMiles keeps reports without an account identifier for up to 90 days and a separate private, account-linked vote for a 24-hour reporting window. Turning this off stops future reports from this device. It does not turn off Wallet sync.',
];

export function WalletPrivacyModal({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const { palette, authUser } = useWallet();
  const insets = useSafeAreaInsets();
  const ownerId = authUser?.id;
  const [choice, setChoice] = useState<{
    ownerId: string;
    enabled: boolean;
    busy: boolean;
    error: boolean;
  } | null>(null);
  const currentChoice = choice?.ownerId === ownerId ? choice : null;

  useEffect(() => {
    if (!visible || !ownerId) return;
    let active = true;
    setChoice({ ownerId, enabled: false, busy: true, error: false });
    void getSyncReportingEnabled(ownerId).then((enabled) => {
      if (active) setChoice({ ownerId, enabled, busy: false, error: false });
    });
    return () => {
      active = false;
    };
  }, [visible, ownerId]);

  async function changeReporting(enabled: boolean) {
    if (!ownerId || !currentChoice || currentChoice.busy) return;
    setChoice({ ownerId, enabled: false, busy: true, error: false });
    try {
      await setSyncReportingEnabled(ownerId, enabled);
      setChoice((choice) =>
        choice?.ownerId === ownerId
          ? { ownerId, enabled, busy: false, error: false }
          : choice,
      );
    } catch {
      setChoice((choice) =>
        choice?.ownerId === ownerId
          ? { ownerId, enabled: false, busy: false, error: true }
          : choice,
      );
    }
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.modalRoot}>
        <Pressable
          style={styles.backdrop}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close wallet privacy"
        />
        <View
          style={[
            styles.modalCard,
            Platform.OS === 'web' ? styles.modalCardWeb : null,
            {
              backgroundColor: palette.surface,
              borderColor: palette.border,
              marginTop: Math.max(18, insets.top + 8),
              marginBottom: Math.max(18, insets.bottom + 8),
            },
          ]}
        >
          <View style={styles.modalHeader}>
            <Text style={[styles.title, { color: palette.ink }]}>
              Wallet privacy
            </Text>
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Close wallet privacy"
              style={[
                styles.closeBtn,
                {
                  borderColor: palette.rule,
                  backgroundColor: palette.surfaceSoft,
                },
              ]}
            >
              <Text style={[styles.closeBtnText, { color: palette.ink }]}>
                Close
              </Text>
            </Pressable>
          </View>
          <ScrollView
            style={styles.modalScroll}
            contentContainerStyle={styles.modalScrollContent}
            showsVerticalScrollIndicator
          >
            {PRIVACY_POINTS.map((point) => (
              <Text key={point} style={[styles.point, { color: palette.dim }]}>
                {point}
              </Text>
            ))}
            {ownerId ? (
              <>
                <View style={styles.toggle}>
                  <Text
                    style={[
                      styles.point,
                      styles.toggleLabel,
                      { color: palette.ink },
                    ]}
                  >
                    Share community sync reports
                  </Text>
                  <Switch
                    accessibilityLabel="Share community sync reports"
                    value={currentChoice?.enabled ?? false}
                    disabled={!currentChoice || currentChoice.busy}
                    onValueChange={(enabled) => {
                      void changeReporting(enabled);
                    }}
                  />
                </View>
                {currentChoice?.error ? (
                  <Text
                    accessibilityRole="alert"
                    style={[styles.point, { color: palette.dim }]}
                  >
                    Couldn’t save your choice. Reporting is off for now; try
                    again to save it.
                  </Text>
                ) : null}
              </>
            ) : null}
            <Pressable
              accessibilityRole="link"
              onPress={() => {
                void Linking.openURL(
                  'https://docs.libremiles.com/privacy/',
                ).catch(() => undefined);
              }}
            >
              <Text
                style={[
                  styles.point,
                  { color: palette.accent, textDecorationLine: 'underline' },
                ]}
              >
                LibreMiles privacy policy
              </Text>
            </Pressable>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalRoot: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(4, 12, 22, 0.62)',
  },
  modalCard: {
    maxHeight: '86%',
    borderRadius: 21,
    borderWidth: 1,
    overflow: 'hidden',
    width: '100%',
  },
  modalCardWeb: {
    maxWidth: 398,
    alignSelf: 'center',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 8,
    gap: 12,
  },
  title: {
    fontSize: 17,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: -0.5,
    flexShrink: 1,
  },
  closeBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
    borderWidth: 1,
  },
  closeBtnText: {
    fontSize: 12,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  modalScroll: {
    flexShrink: 1,
  },
  modalScrollContent: {
    paddingHorizontal: 16,
    paddingBottom: 16,
    gap: 12,
  },
  toggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  toggleLabel: { flexShrink: 1 },
  point: {
    fontSize: 13.5,
    lineHeight: 20,
    fontFamily: FONT_FAMILY.regular,
  },
});
