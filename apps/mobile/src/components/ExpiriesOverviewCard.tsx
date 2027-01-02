import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Line, Rect } from 'react-native-svg';
import { formatInrValue, getPartnerInrRate } from '../data/valuations';
import { useWallet } from '../state/WalletContext';
import { FONT_FAMILY } from '../theme/tokens';
import {
  formatMonthYear,
  formatRelativeDays,
  parseCalendarDate,
} from '../utils/dates';
import {
  expiryCountdownDays,
  type NextExpiryItem,
  partnerExpiryWindow,
} from '../utils/format';
import { InfoIcon } from './Icons';

interface ExpiriesOverviewCardProps {
  upcomingExpiries: NextExpiryItem[];
  unknownCount: number;
  onInfoPress: () => void;
}

interface MonthBucket {
  key: string;
  label: string;
  valueInr: number;
  isSoon: boolean;
}

const MONTH_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function buildMonthBuckets(items: NextExpiryItem[]): MonthBucket[] {
  const map = new Map<string, MonthBucket>();

  for (const item of items) {
    const rate = getPartnerInrRate(item.providerId) ?? 0;
    const itemInr = Math.round(item.amount * rate);
    let year: number;
    let month: number;
    if (item.precision === 'month-year') {
      year = item.year;
      month = item.month;
    } else {
      const parsed = parseCalendarDate(item.date);
      if (!parsed) continue;
      year = parsed.year;
      month = parsed.month;
    }
    const key = `${year}-${String(month).padStart(2, '0')}`;
    const existing = map.get(key);
    const isSoon = item.daysLeft !== null && item.daysLeft <= 90;
    const monthName = MONTH_SHORT[month - 1] ?? '';
    const shortYear = String(year).slice(-2);
    const label = items.some(
      (other) =>
        (other.precision === 'month-year'
          ? other.year
          : parseCalendarDate(other.date)?.year) !== year,
    )
      ? `${monthName} '${shortYear}`
      : monthName;

    if (existing) {
      existing.valueInr += itemInr;
      if (isSoon) existing.isSoon = true;
    } else {
      map.set(key, { key, label, valueInr: itemInr, isSoon });
    }
  }

  return [...map.values()]
    .sort((a, b) => a.key.localeCompare(b.key))
    .slice(0, 6);
}

const CHART_WIDTH = 308;
const CHART_HEIGHT = 48;
const BAR_BASE_Y = 44;
const BAR_MAX_H = 34;

export function ExpiriesOverviewCard({
  upcomingExpiries,
  unknownCount,
  onInfoPress,
}: ExpiriesOverviewCardProps) {
  const { referenceToday } = useWallet();
  const totalExpiringInr = upcomingExpiries.reduce((sum, item) => {
    const rate = getPartnerInrRate(item.providerId);
    return rate !== null ? sum + Math.round(item.amount * rate) : sum;
  }, 0);

  const atRisk90Inr = upcomingExpiries.reduce((sum, item) => {
    if (item.daysLeft === null || item.daysLeft > 90) return sum;
    const rate = getPartnerInrRate(item.providerId);
    return rate !== null ? sum + Math.round(item.amount * rate) : sum;
  }, 0);

  const hasValuedExpiring = upcomingExpiries.some(
    (item) => getPartnerInrRate(item.providerId) !== null,
  );

  const nextItem = upcomingExpiries[0] ?? null;
  const nextDaysLeft = nextItem
    ? expiryCountdownDays(nextItem, referenceToday)
    : null;
  const nextStatText = !nextItem
    ? '—'
    : nextItem.precision === 'month-year'
      ? formatMonthYear(nextItem.month, nextItem.year)
      : nextDaysLeft !== null
        ? nextDaysLeft === 0
          ? 'Today'
          : `${nextDaysLeft}d`
        : 'Scheduled';

  const nextRightTop = !nextItem
    ? 'No dates'
    : (partnerExpiryWindow(nextItem, referenceToday) ??
      (nextDaysLeft !== null ? formatRelativeDays(nextDaysLeft) : 'Scheduled'));

  const buckets = buildMonthBuckets(upcomingExpiries);
  const maxBucket = Math.max(1, ...buckets.map((b) => b.valueInr));

  return (
    <View style={styles.card}>
      {/* Header Row */}
      <View style={styles.headerRow}>
        <Pressable
          onPress={onInfoPress}
          accessibilityRole="button"
          accessibilityLabel="Expiring value info"
          style={styles.eyebrowBtn}
        >
          <Text style={styles.eyebrow}>EXPIRING VALUE AT RISK</Text>
          <InfoIcon color="#B9CBD8" size={14} />
        </Pressable>

        <View
          style={[
            styles.countPill,
            upcomingExpiries.length > 0 &&
              atRisk90Inr > 0 &&
              styles.countPillWarning,
          ]}
        >
          <Text
            style={[
              styles.countPillText,
              upcomingExpiries.length > 0 &&
                atRisk90Inr > 0 &&
                styles.countPillTextWarning,
            ]}
          >
            {upcomingExpiries.length > 0
              ? `${upcomingExpiries.length} upcoming`
              : 'All clear'}
          </Text>
        </View>
      </View>

      {/* Main Value Row */}
      <View style={styles.valueRow}>
        <Text style={styles.bigValue}>
          {upcomingExpiries.length === 0
            ? '₹0'
            : hasValuedExpiring
              ? formatInrValue(totalExpiringInr)
              : '—'}
        </Text>
        <View style={styles.valueRight}>
          <Text
            style={[
              styles.nextValue,
              nextDaysLeft !== null && nextDaysLeft < 30
                ? { color: '#FF7A7A' }
                : nextDaysLeft !== null && nextDaysLeft < 100
                  ? { color: '#FF9B7A' }
                  : nextDaysLeft !== null && nextDaysLeft <= 300
                    ? { color: '#FFB275' }
                    : { color: '#88F5CE' },
            ]}
          >
            {nextRightTop}
          </Text>
          <Text style={styles.nextLabel}>next expiry</Text>
        </View>
      </View>

      {/* Monthly Bar Chart */}
      <View style={styles.chartWrap}>
        {buckets.length > 0 ? (
          <>
            <Svg
              viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
              width="100%"
              height={CHART_HEIGHT}
            >
              <Line
                x1={0}
                y1={BAR_BASE_Y}
                x2={CHART_WIDTH}
                y2={BAR_BASE_Y}
                stroke="#FFFFFF"
                strokeOpacity="0.16"
                strokeWidth={1}
              />
              {buckets.map((bucket, idx) => {
                const slotW = CHART_WIDTH / buckets.length;
                const barW = Math.min(34, Math.max(14, slotW * 0.42));
                const x = idx * slotW + (slotW - barW) / 2;
                const h = Math.max(
                  6,
                  (bucket.valueInr / maxBucket) * BAR_MAX_H,
                );
                const y = BAR_BASE_Y - h;
                return (
                  <Rect
                    key={bucket.key}
                    x={x}
                    y={y}
                    width={barW}
                    height={h}
                    rx={5}
                    fill={bucket.isSoon ? '#FFB275' : '#88F5CE'}
                    opacity={0.92}
                  />
                );
              })}
            </Svg>
            <View style={styles.axisRow}>
              {buckets.map((bucket) => (
                <Text
                  key={bucket.key}
                  style={styles.axisLabel}
                  numberOfLines={1}
                >
                  {bucket.label}
                </Text>
              ))}
            </View>
          </>
        ) : (
          <View style={styles.emptyChart}>
            <Text style={styles.emptyChartText}>
              Add expiry dates to track upcoming value by month.
            </Text>
          </View>
        )}
      </View>

      {/* Bottom 3-Column Stats */}
      <View style={styles.statsRow}>
        <View style={styles.statCol}>
          <Text style={styles.statLabel}>NEXT</Text>
          <Text style={styles.statValue}>{nextStatText}</Text>
        </View>
        <View style={styles.statCol}>
          <Text style={styles.statLabel}>90D AT RISK</Text>
          <Text
            style={[styles.statValue, atRisk90Inr > 0 && { color: '#FFB275' }]}
          >
            {formatInrValue(atRisk90Inr)}
          </Text>
        </View>
        <View style={styles.statCol}>
          <Text style={styles.statLabel}>UNKNOWN</Text>
          <Text style={styles.statValue}>
            {unknownCount} {unknownCount === 1 ? 'account' : 'accounts'}
          </Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: 'transparent',
    paddingHorizontal: 8,
    paddingTop: 10,
    paddingBottom: 10,
    gap: 8,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  eyebrowBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flexShrink: 1,
  },
  eyebrow: {
    color: '#D4DFE8',
    fontSize: 10.5,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: 0.7,
  },
  countPill: {
    backgroundColor: 'rgba(136, 245, 206, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(136, 245, 206, 0.24)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
  },
  countPillWarning: {
    backgroundColor: 'rgba(255, 178, 117, 0.16)',
    borderColor: 'rgba(255, 178, 117, 0.34)',
  },
  countPillText: {
    color: '#88F5CE',
    fontSize: 11,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  countPillTextWarning: {
    color: '#FFB275',
  },
  valueRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 8,
  },
  bigValue: {
    color: '#FFFFFF',
    fontSize: 30,
    lineHeight: 34,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: -1.1,
    fontVariant: ['tabular-nums'],
  },
  valueRight: {
    alignItems: 'flex-end',
  },
  nextValue: {
    fontSize: 12.5,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  nextLabel: {
    color: '#C2D1DC',
    fontSize: 11,
    fontFamily: FONT_FAMILY.regular,
    marginTop: 1,
  },
  chartWrap: {
    gap: 4,
  },
  axisRow: {
    flexDirection: 'row',
  },
  axisLabel: {
    flex: 1,
    textAlign: 'center',
    color: '#C2D1DC',
    fontSize: 10.5,
    fontFamily: FONT_FAMILY.medium,
  },
  emptyChart: {
    minHeight: 48,
    justifyContent: 'center',
  },
  emptyChartText: {
    color: '#C2D1DC',
    fontSize: 12.5,
  },
  statsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.14)',
  },
  statCol: {
    gap: 2,
  },
  statLabel: {
    color: '#C2D1DC',
    fontSize: 10,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: 0.65,
  },
  statValue: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
});
