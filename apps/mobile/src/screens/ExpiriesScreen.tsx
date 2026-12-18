import React, { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ContinuousHeader } from '../components/ContinuousHeader';
import { ExpirySummaryRow } from '../components/ExpirySummaryRow';
import { BellIcon, ChevronRightIcon } from '../components/Icons';
import { ProviderMark } from '../components/ProviderMark';
import { useWallet } from '../state/WalletContext';
import { FONT_FAMILY } from '../theme/tokens';
import { sanitizePointsExpiry } from '../utils/dates';
import { formatBalance, getUpcomingExpiries } from '../utils/format';

export function ExpiriesScreen() {
  const insets = useSafeAreaInsets();
  const { palette, accounts, isGuestMode, exitGuestToSignIn, referenceToday, settings, setModal } =
    useWallet();

  const upcomingExpiries = useMemo(
    () => getUpcomingExpiries(accounts, referenceToday),
    [accounts, referenceToday]
  );

  const unknownExpiryAccounts = useMemo(
    () =>
      accounts.filter(
        (acc) =>
          !acc.expiryDate &&
          (!acc.batches || acc.batches.length === 0) &&
          !sanitizePointsExpiry(acc.pointsExpiry)
      ),
    [accounts]
  );

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: palette.bg }]}
      contentContainerStyle={styles.scrollContent}
      showsVerticalScrollIndicator={false}
    >
      <ContinuousHeader
        topInset={insets.top}
        title="Expiries"
        subtitle={isGuestMode ? 'Sample expiry batches in guest preview' : undefined}
        showAdd={!isGuestMode}
        onAddPress={() => setModal({ type: 'add' })}
        rightActionLabel={isGuestMode ? 'Sign in' : undefined}
        onRightActionPress={isGuestMode ? exitGuestToSignIn : undefined}
        compactBottom
      />

      <View style={styles.body}>
        {/* Upcoming Expiries Panel */}
        <View
          style={[
            styles.panel,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <View style={styles.panelHeadRow}>
            <Text style={[styles.panelTitle, { color: palette.ink }]}>Upcoming expiries</Text>
            {upcomingExpiries.length > 0 && (
              <Text style={[styles.countText, { color: palette.dim }]}>
                {upcomingExpiries.length}
              </Text>
            )}
          </View>

          {upcomingExpiries.length === 0 ? (
            <View style={styles.emptyBox}>
              <Text style={[styles.emptyTitle, { color: palette.ink }]}>
                No expiry dates recorded yet
              </Text>
              <Text style={[styles.emptySub, { color: palette.dim }]}>
                Add an optional calendar expiry date when editing any account.
              </Text>
            </View>
          ) : (
            upcomingExpiries.map((item, idx) => (
              <Pressable
                key={item.id}
                onPress={() => setModal({ type: 'details', accountId: item.accountId })}
                accessibilityRole="button"
                accessibilityLabel={`${item.programName}, ${formatBalance(item.amount, settings.hideBalances)} ${item.unit}, open account details`}
                style={({ pressed }) => [
                  styles.upcomingRowWrap,
                  idx > 0 && { borderTopWidth: 1, borderTopColor: palette.rule },
                  pressed && { opacity: 0.72 },
                ]}
              >
                <ExpirySummaryRow
                  item={item}
                  hideBalances={settings.hideBalances}
                  palette={palette}
                  monthYearSubtitle="Month & year"
                  showChevron
                />
              </Pressable>
            ))
          )}
        </View>

        {/* Unknown expiry dates kept distinct per docs/mobile.md */}
        {unknownExpiryAccounts.length > 0 && (
          <View
            style={[
              styles.panel,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            <Text style={[styles.panelTitle, { color: palette.ink }]}>Unknown expiry date</Text>
            <Text style={[styles.unknownHint, { color: palette.dim }]}>
              These accounts have no expiry date set. Tap any account to inspect or add a date.
            </Text>
            {unknownExpiryAccounts.map((acc, idx) => (
              <Pressable
                key={acc.id}
                onPress={() => setModal({ type: 'details', accountId: acc.id })}
                style={({ pressed }) => [
                  styles.expiryRow,
                  idx > 0 && { borderTopWidth: 1, borderTopColor: palette.rule },
                  pressed && { opacity: 0.72 },
                ]}
              >
                <ProviderMark
                  providerId={acc.providerId}
                  programName={acc.programName}
                  size={34}
                />
                <View style={styles.expiryCenter}>
                  <Text style={[styles.expiryAmount, { color: palette.ink }]}>
                    {acc.programName}
                  </Text>
                  <Text style={[styles.expiryMeta, { color: palette.dim }]}>
                    {formatBalance(acc.balance, settings.hideBalances)} {acc.unit} · Date not set
                  </Text>
                </View>
                <ChevronRightIcon color={palette.dim} size={16} />
              </Pressable>
            ))}
          </View>
        )}

        {/* Manage Reminders CTA */}
        <Pressable
          onPress={() => setModal({ type: 'settings' })}
          accessibilityRole="button"
          accessibilityLabel="Manage reminders"
          style={({ pressed }) => [
            styles.remindersBtn,
            { backgroundColor: palette.tint },
            pressed && { opacity: 0.84 },
          ]}
        >
          <Text style={[styles.remindersText, { color: palette.accent }]}>Manage reminders</Text>
          <BellIcon color={palette.accent} size={17} />
        </Pressable>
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
  panelHeadRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  panelTitle: {
    fontSize: 17,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: -0.5,
  },
  countText: {
    fontSize: 13.5,
    fontFamily: FONT_FAMILY.medium,
  },
  upcomingRowWrap: {
    paddingVertical: 12,
  },
  expiryRow: {
    minHeight: 62,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  expiryCenter: {
    flex: 1,
    minWidth: 0,
  },
  expiryAmount: {
    fontSize: 15,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  expiryMeta: {
    fontSize: 12.5,
    marginTop: 2,
  },
  emptyBox: {
    paddingVertical: 12,
    gap: 4,
  },
  emptyTitle: {
    fontSize: 14.5,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  emptySub: {
    fontSize: 13,
    lineHeight: 19,
  },
  unknownHint: {
    fontSize: 12.5,
    lineHeight: 18,
    marginTop: 4,
    marginBottom: 6,
  },
  remindersBtn: {
    height: 48,
    borderRadius: 24,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  remindersText: {
    fontSize: 14.5,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
});
