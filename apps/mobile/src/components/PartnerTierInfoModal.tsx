import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  listPartnerTiers,
  resolvePartnerTierBadge,
} from '../loyalty-accounts/registry';
import { useWallet } from '../state/WalletContext';
import { FONT_FAMILY } from '../theme/tokens';
import type { ProviderId } from '../types/wallet';
import { TierBadge } from './TierBadge';

export function PartnerTierInfoModal({
  visible,
  providerId,
  programName,
  currentTier,
  onClose,
}: {
  visible: boolean;
  providerId: ProviderId;
  programName: string;
  currentTier?: string | null;
  onClose: () => void;
}) {
  const { palette, resolvedTheme } = useWallet();
  const tiers = listPartnerTiers(providerId);
  const currentBadge = resolvePartnerTierBadge(
    providerId,
    currentTier,
    resolvedTheme,
  );

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Dismiss tier information"
          onPress={onClose}
          style={StyleSheet.absoluteFill}
        />
        <View
          accessibilityViewIsModal
          style={[
            styles.card,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <ScrollView
            bounces={false}
            contentContainerStyle={styles.cardContent}
          >
            <Text
              accessibilityRole="header"
              style={[styles.title, { color: palette.ink }]}
            >
              {programName} tiers
            </Text>
            <Text style={[styles.lead, { color: palette.dim }]}>
              LibreMiles shows the tier saved from the last sync. Qualification
              stays with the partner.
            </Text>

            {tiers.length > 0 ? (
              <View style={styles.tierListContent}>
                {tiers.map((tier) => {
                  const isCurrent =
                    currentBadge?.label.toLowerCase() ===
                    tier.label.toLowerCase();
                  return (
                    <View
                      key={tier.label}
                      style={[
                        styles.tierRow,
                        {
                          backgroundColor: isCurrent
                            ? palette.tint
                            : palette.surfaceSoft,
                          borderColor: isCurrent
                            ? palette.accent
                            : palette.border,
                        },
                      ]}
                    >
                      <TierBadge
                        providerId={providerId}
                        tier={tier.label}
                        size="md"
                      />
                      {isCurrent ? (
                        <Text
                          style={[
                            styles.currentMark,
                            { color: palette.accent },
                          ]}
                        >
                          Current
                        </Text>
                      ) : null}
                    </View>
                  );
                })}
              </View>
            ) : (
              <Text style={[styles.lead, { color: palette.dim }]}>
                No tier list is saved for this program yet.
              </Text>
            )}
          </ScrollView>

          <Pressable
            accessibilityRole="button"
            onPress={onClose}
            style={({ pressed }) => [
              styles.closeBtn,
              { backgroundColor: palette.accent },
              pressed && { opacity: 0.82 },
            ]}
          >
            <Text style={styles.closeBtnText}>Done</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(4, 15, 28, 0.56)',
    justifyContent: 'center',
    paddingHorizontal: 22,
  },
  card: {
    borderRadius: 22,
    borderWidth: 1,
    padding: 20,
    gap: 12,
    maxHeight: '82%',
  },
  cardContent: {
    gap: 12,
    paddingBottom: 4,
  },
  title: {
    fontSize: 18,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  lead: {
    fontSize: 13,
    lineHeight: 19,
    fontFamily: FONT_FAMILY.regular,
  },
  tierListContent: {
    gap: 8,
  },
  tierRow: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  currentMark: {
    fontSize: 12,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  closeBtn: {
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  closeBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
});
