import React from 'react';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WALLET_CLOUD_NOTICE } from '../data/cloudWallet';
import { useWallet } from '../state/WalletContext';
import { FONT_FAMILY } from '../theme/tokens';

const PRIVACY_POINTS = [
  'Enter loyalty passwords and verification codes only on the provider’s website.',
  WALLET_CLOUD_NOTICE,
  'Cloud wallet rows stay private to the signed-in account.',
  'After a signed-in partner sync, LibreMiles may send a community report with the partner, success or failure, a short error code, whether the failure happened while reading or saving, and the app version. The 90-day report row does not include your account ID, balances, member IDs, email, device ID, or partner credentials. For 24 hours, a private pseudonymous vote row stores SHA-256 of your LibreMiles account ID and the partner, plus that account’s latest outcome. Anyone who knows the account ID can recompute that hash and read the current vote. The raw account ID is not stored. Community reports are on by default for signed-in syncs; this release has no opt-out toggle.',
];

export function WalletPrivacyModal({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const { palette } = useWallet();
  const insets = useSafeAreaInsets();

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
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
            <Text style={[styles.title, { color: palette.ink }]}>Wallet privacy</Text>
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Close wallet privacy"
              style={[styles.closeBtn, { borderColor: palette.rule, backgroundColor: palette.surfaceSoft }]}
            >
              <Text style={[styles.closeBtnText, { color: palette.ink }]}>Close</Text>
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
  point: {
    fontSize: 13.5,
    lineHeight: 20,
    fontFamily: FONT_FAMILY.regular,
  },
});
