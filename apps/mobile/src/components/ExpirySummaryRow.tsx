import React from 'react';
import { StyleSheet, Text, useWindowDimensions, View, ViewStyle } from 'react-native';
import { useWallet } from '../state/WalletContext';
import { FONT_FAMILY, ThemePalette } from '../theme/tokens';
import {
  daysUntilMonthYearExpiry,
  formatDisplayDate,
  getMonthChip,
  getMonthYearChip,
} from '../utils/dates';
import { formatBalance, NextExpiryItem } from '../utils/format';
import { needsTextReflow, wrapGroupedNumber } from '../utils/readableText';

interface ExpirySummaryRowProps {
  item: NextExpiryItem;
  palette: ThemePalette;
  style?: ViewStyle;
}

function daysLeftColor(daysLeft: number, palette: ThemePalette): string {
  if (daysLeft < 30) return palette.mode === 'dark' ? '#FF7A7A' : '#B42318';
  if (daysLeft < 100) return palette.mode === 'dark' ? '#FF9B7A' : '#C2410C';
  if (daysLeft <= 300) return palette.warning;
  return palette.accent;
}

function DaysLeftChip({
  daysLeft,
  palette,
}: {
  daysLeft: number | null;
  palette: ThemePalette;
}) {
  if (daysLeft === null) {
    return (
      <View style={[styles.daysChip, { backgroundColor: palette.bg }]}>
        <Text style={[styles.daysChipNumber, { color: palette.dim }]}>—</Text>
        <Text style={[styles.daysChipLabel, { color: palette.dim }]}>SCHEDULED</Text>
      </View>
    );
  }

  const color = daysLeftColor(daysLeft, palette);
  const label = daysLeft === 0 ? 'TODAY' : daysLeft === 1 ? 'DAY LEFT' : 'DAYS LEFT';

  return (
    <View style={[styles.daysChip, { backgroundColor: palette.bg }]}>
      <Text style={[styles.daysChipNumber, { color }]}>{daysLeft}</Text>
      <Text style={[styles.daysChipLabel, { color }]}>{label}</Text>
    </View>
  );
}

/**
 * Shared expiry row matching the Wallet "Next expiry" card layout for both day and month-year precisions.
 */
export function ExpirySummaryRow({
  item,
  palette,
  style,
}: ExpirySummaryRowProps) {
  const { referenceToday } = useWallet();
  const reflow = needsTextReflow(useWindowDimensions().fontScale);
  const monthYearChip =
    item.precision === 'month-year' ? getMonthYearChip(item.month, item.year) : null;
  const dayChip = item.precision === 'day' ? getMonthChip(item.date) : null;
  const daysLeft =
    item.precision === 'month-year'
      ? daysUntilMonthYearExpiry(item.month, item.year, referenceToday)
      : item.daysLeft;

  return (
    <View style={[styles.dueRow, reflow && styles.dueRowAtLargeType, style]}>
      <View style={[styles.dateChip, reflow && styles.dateChipAtLargeType, { backgroundColor: palette.bg }]}>
        {monthYearChip ? (
          <>
            <Text style={[styles.dateChipMonth, { color: palette.warning }]}>
              {monthYearChip.monthUpper}
            </Text>
            <Text style={[styles.dateChipYear, { color: palette.ink }]}>
              {monthYearChip.yearText}
            </Text>
          </>
        ) : (
          <>
            <Text style={[styles.dateChipMonth, { color: palette.warning }]}>
              {dayChip?.monthUpper}
            </Text>
            <Text style={[styles.dateChipDay, { color: palette.ink }]}>{dayChip?.day}</Text>
          </>
        )}
      </View>

      <View style={[styles.dueInfo, reflow && styles.dueInfoAtLargeType]}>
        <Text style={[styles.dueAmount, { color: palette.ink }]}>
          {reflow ? wrapGroupedNumber(formatBalance(item.amount)) : formatBalance(item.amount)} {item.unit}
        </Text>
        <Text style={[styles.dueProgram, { color: palette.dim }]} numberOfLines={reflow ? undefined : 1}>
          {item.programName}
        </Text>
        {item.precision === 'day' ? (
          <Text style={[styles.dateFormatted, { color: palette.dim }]}>
            {formatDisplayDate(item.date)}
          </Text>
        ) : null}
      </View>

      <DaysLeftChip daysLeft={daysLeft} palette={palette} />
    </View>
  );
}

const styles = StyleSheet.create({
  dueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  dueRowAtLargeType: { flexWrap: 'wrap', alignItems: 'flex-start' },
  dateChip: {
    width: 46,
    borderRadius: 13,
    paddingTop: 6,
    paddingBottom: 6,
    alignItems: 'center',
  },
  dateChipAtLargeType: { width: 'auto', minWidth: 46, paddingHorizontal: 8 },
  dateChipMonth: {
    fontSize: 10,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: 0.7,
  },
  dateChipDay: {
    fontSize: 21,
    lineHeight: 24,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: -0.8,
    fontVariant: ['tabular-nums'],
  },
  dateChipYear: {
    fontSize: 13.5,
    lineHeight: 20,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: -0.4,
    fontVariant: ['tabular-nums'],
  },
  dueInfo: {
    flex: 1,
    minWidth: 0,
  },
  dueInfoAtLargeType: { flexBasis: '50%' },
  dueAmount: {
    fontSize: 17,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: -0.5,
    fontVariant: ['tabular-nums'],
  },
  dueProgram: {
    fontSize: 12.5,
    fontFamily: FONT_FAMILY.regular,
    marginTop: 2,
  },
  dateFormatted: {
    fontSize: 12,
    fontFamily: FONT_FAMILY.regular,
    marginTop: 2,
  },
  daysChip: {
    minWidth: 58,
    borderRadius: 13,
    paddingTop: 6,
    paddingBottom: 6,
    paddingHorizontal: 8,
    alignItems: 'center',
  },
  daysChipNumber: {
    fontSize: 18,
    lineHeight: 22,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: -0.6,
    fontVariant: ['tabular-nums'],
  },
  daysChipLabel: {
    fontSize: 8.5,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: 0.5,
    marginTop: 1,
  },
});
