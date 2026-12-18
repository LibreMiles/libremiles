import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ContinuousHeader } from '../components/ContinuousHeader';
import { BellIcon, ChevronLeftIcon, ChevronRightIcon } from '../components/Icons';
import { ProviderMark } from '../components/ProviderMark';
import { useWallet } from '../state/WalletContext';
import { FONT_FAMILY } from '../theme/tokens';
import {
  addMonths,
  buildMonthGrid,
  formatDayMonth,
  formatDisplayDate,
  formatMonthHeading,
  parseCalendarDate,
} from '../utils/dates';
import { extractExpiries, FlattenedExpiryItem, formatBalance } from '../utils/format';

const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

export function ExpiriesScreen() {
  const insets = useSafeAreaInsets();
  const { palette, accounts, isGuestMode, exitGuestToSignIn, referenceToday, settings, setModal, setActiveTab } =
    useWallet();

  const allExpiries = useMemo(
    () => extractExpiries(accounts, referenceToday),
    [accounts, referenceToday]
  );

  const initialMonth = useMemo(() => {
    const firstDate = allExpiries[0]?.date ?? referenceToday;
    const parsed = parseCalendarDate(firstDate);
    return parsed ? { year: parsed.year, month: parsed.month } : { year: 2026, month: 12 };
  }, [allExpiries, referenceToday]);

  const [calendarMonth, setCalendarMonth] = useState(initialMonth);
  const [selectedDayIso, setSelectedDayIso] = useState<string | null>(null);
  const [activeBatch, setActiveBatch] = useState<FlattenedExpiryItem | null>(null);

  useEffect(() => {
    setCalendarMonth(initialMonth);
    setSelectedDayIso(null);
  }, [initialMonth.year, initialMonth.month]);

  const expiryDatesSet = useMemo(() => {
    const set = new Set<string>();
    for (const item of allExpiries) {
      set.add(item.date);
    }
    return set;
  }, [allExpiries]);

  const monthGrid = useMemo(
    () => buildMonthGrid(calendarMonth.year, calendarMonth.month),
    [calendarMonth.year, calendarMonth.month]
  );

  const firstExpiryInMonth = useMemo(() => {
    const prefix = `${calendarMonth.year}-${String(calendarMonth.month).padStart(2, '0')}-`;
    return allExpiries.find((item) => item.date.startsWith(prefix)) ?? allExpiries[0] ?? null;
  }, [allExpiries, calendarMonth.month, calendarMonth.year]);

  const displayedExpiries = useMemo(() => {
    if (!selectedDayIso) return allExpiries;
    return allExpiries.filter((item) => item.date === selectedDayIso);
  }, [allExpiries, selectedDayIso]);

  const unknownExpiryAccounts = useMemo(
    () =>
      accounts.filter(
        (acc) => !acc.expiryDate && (!acc.batches || acc.batches.length === 0)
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
        {/* Calendar Month Panel */}
        <View
          style={[
            styles.panel,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <View style={styles.calHeader}>
            <Text style={[styles.panelTitle, { color: palette.ink }]}>
              {formatMonthHeading(calendarMonth.year, calendarMonth.month)}
            </Text>
            <View style={styles.calNav}>
              <Pressable
                onPress={() => setCalendarMonth((m) => addMonths(m.year, m.month, -1))}
                accessibilityRole="button"
                accessibilityLabel="Previous month"
                style={styles.calNavBtn}
              >
                <ChevronLeftIcon color={palette.dim} size={18} />
              </Pressable>
              <Pressable
                onPress={() => setCalendarMonth((m) => addMonths(m.year, m.month, 1))}
                accessibilityRole="button"
                accessibilityLabel="Next month"
                style={styles.calNavBtn}
              >
                <ChevronRightIcon color={palette.dim} size={18} />
              </Pressable>
            </View>
          </View>

          {/* Weekday Row */}
          <View style={styles.weekRow}>
            {WEEKDAYS.map((day, idx) => (
              <View key={`${day}-${idx}`} style={styles.dayCell}>
                <Text style={[styles.weekdayText, { color: palette.dim }]}>{day}</Text>
              </View>
            ))}
          </View>

          {/* Day Grid */}
          <View style={styles.gridWrap}>
            {monthGrid.map((cell) => {
              if (!cell.day || !cell.isoDate) {
                return <View key={cell.key} style={styles.dayCell} />;
              }
              const isToday = cell.isoDate === referenceToday;
              const hasExpiry = expiryDatesSet.has(cell.isoDate);
              const isSelected = cell.isoDate === selectedDayIso;

              return (
                <Pressable
                  key={cell.key}
                  onPress={() =>
                    setSelectedDayIso((prev) => (prev === cell.isoDate ? null : cell.isoDate))
                  }
                  accessibilityRole="button"
                  accessibilityLabel={`${formatDisplayDate(cell.isoDate)}${hasExpiry ? ', expiry date' : ''}`}
                  style={styles.dayCell}
                >
                  <View
                    style={[
                      styles.dayBadge,
                      isToday && { borderWidth: 1.5, borderColor: palette.accent },
                      hasExpiry && { backgroundColor: palette.accentButton },
                      isSelected && !hasExpiry && { backgroundColor: palette.tint },
                    ]}
                  >
                    <Text
                      style={[
                        styles.dayNum,
                        {
                          color: hasExpiry
                            ? palette.accentButtonText
                            : isSelected
                              ? palette.accent
                              : palette.ink,
                          fontFamily: hasExpiry ? FONT_FAMILY.bold : FONT_FAMILY.medium,
                          fontWeight: hasExpiry ? '700' : '500',
                        },
                      ]}
                    >
                      {cell.day}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.spreadRow}>
            <Text style={[styles.spreadLeft, { color: palette.dim }]}>
              Today · {formatDayMonth(referenceToday)}
            </Text>
            <Text style={[styles.spreadRight, { color: palette.ink }]}>
              {selectedDayIso
                ? `Selected · ${formatDayMonth(selectedDayIso)}`
                : firstExpiryInMonth
                  ? `Expiry · ${formatDayMonth(firstExpiryInMonth.date)}`
                  : 'No expiries scheduled'}
            </Text>
          </View>
        </View>

        {/* Active Batch Detail Overlay Card */}
        {activeBatch && (
          <View
            style={[
              styles.batchPanel,
              { backgroundColor: palette.surface, borderColor: palette.accent },
            ]}
          >
            <Text style={[styles.panelTitle, { color: palette.ink }]}>
              {activeBatch.programName}
            </Text>
            <Text style={[styles.batchSub, { color: palette.dim }]}>
              Total balance · {formatBalance(activeBatch.totalAccountBalance, settings.hideBalances)}{' '}
              {activeBatch.unit}
            </Text>
            <View style={[styles.batchBox, { backgroundColor: palette.tint }]}>
              <Text style={[styles.batchBoxAmount, { color: palette.accent }]}>
                {formatBalance(activeBatch.amount, settings.hideBalances)} {activeBatch.unit}
              </Text>
              <Text style={[styles.batchBoxMeta, { color: palette.ink }]}>
                Expires {formatDisplayDate(activeBatch.date)} ·{' '}
                {activeBatch.confirmed ? 'Confirmed' : 'Manual date'}
              </Text>
            </View>
            <View style={styles.batchActions}>
              <Pressable
                onPress={() => {
                  const accountId = activeBatch.accountId;
                  setActiveBatch(null);
                  setModal({ type: 'details', accountId });
                }}
                style={[styles.batchPrimaryBtn, { backgroundColor: palette.accentButton }]}
              >
                <Text style={[styles.batchPrimaryText, { color: palette.accentButtonText }]}>
                  Open account
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setActiveBatch(null)}
                style={[styles.batchSecondaryBtn, { backgroundColor: palette.surfaceSoft }]}
              >
                <Text style={[styles.batchSecondaryText, { color: palette.accent }]}>
                  Back to expiries
                </Text>
              </Pressable>
            </View>
          </View>
        )}

        {/* Upcoming Expiries Panel */}
        <View
          style={[
            styles.panel,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <View style={styles.panelHeadRow}>
            <Text style={[styles.panelTitle, { color: palette.ink }]}>Upcoming expiries</Text>
            {selectedDayIso && (
              <Pressable onPress={() => setSelectedDayIso(null)}>
                <Text style={[styles.clearFilter, { color: palette.accent }]}>Show all</Text>
              </Pressable>
            )}
          </View>

          {displayedExpiries.length === 0 ? (
            <View style={styles.emptyBox}>
              <Text style={[styles.emptyTitle, { color: palette.ink }]}>
                {selectedDayIso
                  ? `No expiries on ${formatDayMonth(selectedDayIso)}`
                  : 'No expiry dates recorded yet'}
              </Text>
              <Text style={[styles.emptySub, { color: palette.dim }]}>
                {selectedDayIso
                  ? 'Tap Show all or select a highlighted date on the calendar.'
                  : 'Add an optional calendar expiry date when editing any account.'}
              </Text>
            </View>
          ) : (
            displayedExpiries.map((item, idx) => (
              <Pressable
                key={item.id}
                onPress={() => setActiveBatch(item)}
                accessibilityRole="button"
                style={({ pressed }) => [
                  styles.expiryRow,
                  idx > 0 && { borderTopWidth: 1, borderTopColor: palette.rule },
                  pressed && { opacity: 0.72 },
                ]}
              >
                <ProviderMark
                  providerId={item.providerId}
                  programName={item.programName}
                  size={36}
                />
                <View style={styles.expiryCenter}>
                  <Text style={[styles.expiryAmount, { color: palette.ink }]}>
                    {formatBalance(item.amount, settings.hideBalances)} {item.unit}
                  </Text>
                  <Text style={[styles.expiryMeta, { color: palette.dim }]}>
                    {item.programName} · {formatDisplayDate(item.date)}
                  </Text>
                </View>

                {idx === 0 ? (
                  <View style={[styles.viewBatchPill, { backgroundColor: palette.tint }]}>
                    <Text style={[styles.viewBatchText, { color: palette.accent }]}>
                      View batch ›
                    </Text>
                  </View>
                ) : (
                  <Text style={[styles.confirmedText, { color: palette.accent }]}>
                    {item.confirmed ? 'Confirmed' : 'Manual'}
                  </Text>
                )}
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
          onPress={() => setActiveTab('settings')}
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
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  panelTitle: {
    fontSize: 17,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: -0.5,
  },
  calHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  calNav: {
    flexDirection: 'row',
    gap: 6,
  },
  calNavBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weekRow: {
    flexDirection: 'row',
    marginBottom: 6,
  },
  gridWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginBottom: 10,
  },
  dayCell: {
    width: '14.2857%',
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weekdayText: {
    fontSize: 12,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
  },
  dayBadge: {
    width: 34,
    height: 34,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayNum: {
    fontSize: 14,
    fontVariant: ['tabular-nums'],
  },
  spreadRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: 4,
  },
  spreadLeft: {
    fontSize: 13,
    fontFamily: FONT_FAMILY.medium,
  },
  spreadRight: {
    fontSize: 13,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
  },
  clearFilter: {
    fontSize: 13,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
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
  viewBatchPill: {
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 18,
  },
  viewBatchText: {
    fontSize: 13,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  confirmedText: {
    fontSize: 12.5,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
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
  batchPanel: {
    borderRadius: 21,
    borderWidth: 1.5,
    padding: 16,
    gap: 10,
  },
  batchSub: {
    fontSize: 13,
  },
  batchBox: {
    borderRadius: 14,
    padding: 14,
    gap: 4,
  },
  batchBoxAmount: {
    fontSize: 20,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  batchBoxMeta: {
    fontSize: 13,
    fontFamily: FONT_FAMILY.medium,
  },
  batchActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 2,
  },
  batchPrimaryBtn: {
    flex: 1,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },
  batchPrimaryText: {
    fontSize: 13.5,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  batchSecondaryBtn: {
    flex: 1,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },
  batchSecondaryText: {
    fontSize: 13.5,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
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
