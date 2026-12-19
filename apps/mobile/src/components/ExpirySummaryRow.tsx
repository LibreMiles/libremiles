import React from 'react';
import { StyleSheet, Text, View, ViewStyle } from 'react-native';
import { useWallet } from '../state/WalletContext';
import { FONT_FAMILY, ThemePalette } from '../theme/tokens';
import {
  daysUntilMonthYearExpiry,
  formatDisplayDate,
  formatMonthYear,
  formatRelativeDays,
  getMonthChip,
  getMonthYearChip,
} from '../utils/dates';
import { formatBalance, NextExpiryItem } from '../utils/format';
import { ChevronRightIcon } from './Icons';

interface ExpirySummaryRowProps {
  item: NextExpiryItem;
  palette: ThemePalette;
  showChevron?: boolean;
  style?: ViewStyle;
}

/**
 * Shared expiry row matching the Wallet "Next expiry" card layout for both day and month-year precisions.
 */
export function ExpirySummaryRow({
  item,
  palette,
  showChevron = false,
  style,
}: ExpirySummaryRowProps) {
  const { referenceToday } = useWallet();
  const monthYearChip =
    item.precision === 'month-year' ? getMonthYearChip(item.month, item.year) : null;
  const dayChip = item.precision === 'day' ? getMonthChip(item.date) : null;
  const daysLeft =
    item.precision === 'month-year'
      ? daysUntilMonthYearExpiry(item.month, item.year, referenceToday)
      : item.daysLeft;

  return (
    <View style={[styles.dueRow, style]}>
      <View style={[styles.dateChip, { backgroundColor: palette.bg }]}>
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

      <View style={styles.dueInfo}>
        <Text style={[styles.dueAmount, { color: palette.ink }]}>
          {formatBalance(item.amount)} {item.unit}
        </Text>
        <Text style={[styles.dueProgram, { color: palette.dim }]} numberOfLines={1}>
          {item.programName}
        </Text>
      </View>

      <View style={styles.dueRight}>
        <Text style={[styles.daysLeft, { color: palette.warning }]}>
          {daysLeft !== null ? formatRelativeDays(daysLeft) : 'Scheduled'}
        </Text>
        <Text style={[styles.dateFormatted, { color: palette.dim }]}>
          {item.precision === 'month-year'
            ? formatMonthYear(item.month, item.year)
            : formatDisplayDate(item.date)}
        </Text>
      </View>

      {showChevron ? (
        <View style={styles.chevronWrap}>
          <ChevronRightIcon color={palette.dim} size={18} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  dueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  dateChip: {
    width: 46,
    borderRadius: 13,
    paddingTop: 6,
    paddingBottom: 6,
    alignItems: 'center',
  },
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
  dueRight: {
    alignItems: 'flex-end',
  },
  daysLeft: {
    fontSize: 12.5,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  dateFormatted: {
    fontSize: 12,
    fontFamily: FONT_FAMILY.regular,
    marginTop: 2,
  },
  chevronWrap: {
    width: 20,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 2,
  },
});
