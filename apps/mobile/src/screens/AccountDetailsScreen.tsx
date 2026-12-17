import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, Line, LinearGradient as SvgLinearGradient, Path, Stop } from 'react-native-svg';
import { ContinuousHeader } from '../components/ContinuousHeader';
import { ClockIcon, EditIcon, ExpiriesTabIcon } from '../components/Icons';
import { ProviderMark } from '../components/ProviderMark';
import { useWallet } from '../state/WalletContext';
import { FONT_FAMILY } from '../theme/tokens';
import { formatDisplayDate } from '../utils/dates';
import { formatBalance } from '../utils/format';

interface AccountDetailsScreenProps {
  accountId: string;
  onClose: () => void;
}

export function AccountDetailsScreen({ accountId, onClose }: AccountDetailsScreenProps) {
  const insets = useSafeAreaInsets();
  const { palette, accounts, settings, setModal } = useWallet();

  const account = accounts.find((a) => a.id === accountId);

  if (!account) {
    return (
      <View style={[styles.container, { backgroundColor: palette.bg }]}>
        <ContinuousHeader
          topInset={insets.top}
          title="Account details"
          backLabel="Back"
          onBack={onClose}
        />
        <View style={styles.missingWrap}>
          <Text style={[styles.missingText, { color: palette.dim }]}>
            This account is no longer in the active wallet.
          </Text>
        </View>
      </View>
    );
  }

  const recordedHistory = account.history ?? [account.balance];
  const hasTrend = recordedHistory.length >= 2;
  const minVal = Math.min(...recordedHistory);
  const maxVal = Math.max(...recordedHistory);
  const isFlat = maxVal === minVal;
  const range = Math.max(1, maxVal - minVal);

  const points = hasTrend
    ? recordedHistory.map((val, idx) => {
        const x = 6 + (idx / (recordedHistory.length - 1)) * 308;
        const y = isFlat ? 43 : 74 - ((val - minVal) / range) * 62;
        return { x, y };
      })
    : [];

  const linePath = points
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'}${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(' ');
  const areaPath = hasTrend ? `${linePath} L314 88 L6 88 Z` : '';

  const batches =
    account.batches && account.batches.length > 0
      ? account.batches
      : account.expiryDate
        ? [
            {
              id: 'manual-whole',
              amount: account.balance,
              unit: account.unit,
              date: account.expiryDate,
              confirmed: account.expiryConfirmed,
            },
          ]
        : [];

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: palette.bg }]}
      contentContainerStyle={{ paddingBottom: Math.max(32, insets.bottom + 24) }}
      showsVerticalScrollIndicator={false}
    >
      <ContinuousHeader
        topInset={insets.top}
        title="Account details"
        backLabel="Back"
        onBack={onClose}
        compactBottom
      />

      <View style={styles.body}>
        {/* Hero Ticket Card */}
        <LinearGradient
          colors={['#0C2038', '#0F474C']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.ticket}
        >
          <ProviderMark
            providerId={account.providerId}
            programName={account.programName}
            size={40}
          />
          <Text style={styles.ticketBalance}>
            {formatBalance(account.balance, settings.hideBalances)} {account.unit}
          </Text>
          <Text style={styles.ticketMeta}>
            {account.programName} · {account.statusText}
          </Text>
        </LinearGradient>

        {/* Edit / Save CTA */}
        {account.source === 'manual' ? (
          <Pressable
            onPress={() => setModal({ type: 'manual', accountId: account.id })}
            accessibilityRole="button"
            accessibilityLabel="Edit balance"
            style={({ pressed }) => [
              styles.editBtn,
              { backgroundColor: palette.accentButton },
              pressed && { opacity: 0.88 },
            ]}
          >
            <EditIcon color={palette.accentButtonText} size={17} />
            <Text style={[styles.editBtnText, { color: palette.accentButtonText }]}>
              Edit manual balance
            </Text>
          </Pressable>
        ) : (
          <Pressable
            onPress={() =>
              setModal({
                type: 'manual',
                prefillProgram: account.programName,
                prefillProviderId: account.providerId,
                prefillCategory: account.category,
                prefillUnit: account.unit,
              })
            }
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.editBtn,
              { backgroundColor: palette.tint },
              pressed && { opacity: 0.84 },
            ]}
          >
            <EditIcon color={palette.accent} size={17} />
            <Text style={[styles.editBtnText, { color: palette.accent }]}>
              Copy to personal wallet manually
            </Text>
          </Pressable>
        )}

        {/* Balance History Sparkline */}
        <View
          style={[
            styles.panel,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <Text style={[styles.panelTitle, { color: palette.ink }]}>Balance history</Text>
          {hasTrend ? (
            <>
              <Svg viewBox="0 0 320 92" width="100%" height={112} style={styles.spark}>
                <Defs>
                  <SvgLinearGradient id="sparkFill" x1="0" y1="0" x2="0" y2="1">
                    <Stop offset="0%" stopColor={palette.accent} stopOpacity="0.22" />
                    <Stop offset="100%" stopColor={palette.accent} stopOpacity="0.02" />
                  </SvgLinearGradient>
                </Defs>
                <Line x1="6" y1="74" x2="314" y2="74" stroke={palette.dim} strokeOpacity="0.22" strokeDasharray="4 4" />
                <Line x1="6" y1="42" x2="314" y2="42" stroke={palette.dim} strokeOpacity="0.22" strokeDasharray="4 4" />
                <Line x1="6" y1="12" x2="314" y2="12" stroke={palette.dim} strokeOpacity="0.22" strokeDasharray="4 4" />
                <Path d={areaPath} fill="url(#sparkFill)" />
                <Path d={linePath} fill="none" stroke={palette.accent} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
              </Svg>
              {account.source === 'demo' ? (
                <View style={styles.spreadRow}>
                  <Text style={[styles.spreadLabel, { color: palette.dim }]}>Jun</Text>
                  <Text style={[styles.spreadLabel, { color: palette.dim }]}>Sep</Text>
                  <Text style={[styles.spreadLabel, { color: palette.dim }]}>Dec</Text>
                </View>
              ) : (
                <View style={styles.spreadRow}>
                  <Text style={[styles.spreadLabel, { color: palette.dim }]}>Initial</Text>
                  <Text style={[styles.spreadLabel, { color: palette.dim }]}>
                    {recordedHistory.length} updates
                  </Text>
                  <Text style={[styles.spreadLabel, { color: palette.dim }]}>Current</Text>
                </View>
              )}
            </>
          ) : (
            <View style={styles.unknownBox}>
              <Text style={[styles.unknownTitle, { color: palette.ink }]}>
                Initial balance recorded
              </Text>
              <Text style={[styles.unknownSub, { color: palette.dim }]}>
                Your balance trend will plot here as you update this manual account over time.
              </Text>
            </View>
          )}
        </View>

        {/* Expiry Batches */}
        <View
          style={[
            styles.panel,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <Text style={[styles.panelTitle, { color: palette.ink }]}>Expiry batches</Text>

          {batches.length === 0 ? (
            <View style={styles.unknownBox}>
              <Text style={[styles.unknownTitle, { color: palette.ink }]}>No expiry date set</Text>
              <Text style={[styles.unknownSub, { color: palette.dim }]}>
                An unknown expiry date is kept distinct from a confirmed expiry date.
              </Text>
            </View>
          ) : (
            batches.map((batch, idx) => (
              <View
                key={batch.id}
                style={[
                  styles.batchRow,
                  idx > 0 && { borderTopWidth: 1, borderTopColor: palette.rule },
                ]}
              >
                <View style={[styles.symbolTile, { backgroundColor: palette.tint }]}>
                  {idx < 2 ? (
                    <ExpiriesTabIcon color={palette.accent} size={18} />
                  ) : (
                    <ClockIcon color={palette.accent} size={18} />
                  )}
                </View>

                <View style={{ flex: 1 }}>
                  <Text style={[styles.batchDate, { color: palette.ink }]}>
                    {formatDisplayDate(batch.date)}
                  </Text>
                  <Text style={[styles.batchMeta, { color: palette.dim }]}>
                    {batch.confirmed ? 'Confirmed' : 'Manual calendar date'}
                  </Text>
                </View>

                <Text style={[styles.batchAmount, { color: palette.ink }]}>
                  {formatBalance(batch.amount, settings.hideBalances)} {batch.unit}
                </Text>
              </View>
            ))
          )}
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  body: {
    paddingHorizontal: 18,
    marginTop: -20,
    gap: 14,
  },
  missingWrap: {
    padding: 24,
  },
  missingText: {
    fontSize: 14,
  },
  ticket: {
    borderRadius: 23,
    padding: 22,
    gap: 12,
  },
  ticketBalance: {
    color: '#FFFFFF',
    fontSize: 31,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: -1.3,
    fontVariant: ['tabular-nums'],
    marginTop: 4,
  },
  ticketMeta: {
    color: '#D7E8EC',
    fontSize: 13.5,
    fontFamily: FONT_FAMILY.medium,
  },
  editBtn: {
    minHeight: 48,
    borderRadius: 24,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 18,
  },
  editBtnText: {
    fontSize: 14.5,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  panel: {
    borderRadius: 21,
    borderWidth: 1,
    padding: 16,
  },
  panelTitle: {
    fontSize: 17,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: -0.5,
    marginBottom: 10,
  },
  spark: {
    width: '100%',
    height: 112,
  },
  spreadRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  spreadLabel: {
    fontSize: 12.5,
    fontFamily: FONT_FAMILY.medium,
  },
  batchRow: {
    minHeight: 58,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  symbolTile: {
    width: 34,
    height: 34,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  batchDate: {
    fontSize: 14,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  batchMeta: {
    fontSize: 12,
    marginTop: 2,
  },
  batchAmount: {
    fontSize: 14,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  unknownBox: {
    paddingVertical: 6,
    gap: 4,
  },
  unknownTitle: {
    fontSize: 14,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  unknownSub: {
    fontSize: 13,
    lineHeight: 19,
  },
});
