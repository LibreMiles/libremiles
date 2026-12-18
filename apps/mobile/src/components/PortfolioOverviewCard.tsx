import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Circle, Defs, Line, LinearGradient as SvgLinearGradient, Path, Stop } from 'react-native-svg';
import { DEMO_PORTFOLIO_ESTIMATE } from '../data/fixtures';
import { FONT_FAMILY } from '../theme/tokens';
import { RewardAccount } from '../types/wallet';
import { formatDayMonth } from '../utils/dates';
import { formatBalance, UnitSummary } from '../utils/format';
import { InfoIcon, TrendingUpIcon } from './Icons';

interface PortfolioOverviewCardProps {
  isGuestMode: boolean;
  accounts: RewardAccount[];
  unitSummaries: UnitSummary[];
  hideBalances: boolean;
  onInfoPress: () => void;
}

const CHART_WIDTH = 308;
const CHART_TOP = 10;
const CHART_BOTTOM = 50;
const CHART_BASE = 60;

function buildChartGeometry(values: number[]) {
  if (values.length <= 1) {
    const pt = { x: CHART_WIDTH / 2, y: 30 };
    return {
      points: [pt],
      linePath: `M0 30 L${CHART_WIDTH} 30`,
      areaPath: `M0 30 L${CHART_WIDTH} 30 L${CHART_WIDTH} ${CHART_BASE} L0 ${CHART_BASE} Z`,
    };
  }
  const minVal = Math.min(...values);
  const maxVal = Math.max(...values);
  const isFlat = maxVal === minVal;
  const range = Math.max(1, maxVal - minVal);
  const points = values.map((val, idx) => ({
    x: (idx / (values.length - 1)) * CHART_WIDTH,
    y: isFlat ? 30 : CHART_BOTTOM - ((val - minVal) / range) * (CHART_BOTTOM - CHART_TOP),
  }));
  const linePath = points
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'}${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(' ');
  const areaPath = `${linePath} L${CHART_WIDTH} ${CHART_BASE} L0 ${CHART_BASE} Z`;
  return { points, linePath, areaPath };
}

export function PortfolioOverviewCard({
  isGuestMode,
  accounts,
  unitSummaries,
  hideBalances,
  onInfoPress,
}: PortfolioOverviewCardProps) {
  const singleUnit = !isGuestMode && unitSummaries.length === 1 ? unitSummaries[0]! : null;
  const singleAccount =
    singleUnit && accounts.length === 1 ? accounts[0]! : null;

  const personalHistoryEntries = singleAccount?.historyEntries && singleAccount.historyEntries.length > 0
    ? singleAccount.historyEntries
    : null;
  const personalValues = isGuestMode
    ? DEMO_PORTFOLIO_ESTIMATE.history
    : personalHistoryEntries
      ? personalHistoryEntries.map((entry) => entry.balance)
      : singleAccount?.history && singleAccount.history.length > 0
        ? singleAccount.history
        : singleUnit
          ? [singleUnit.total]
          : [];

  const hasChart = isGuestMode || Boolean(singleUnit);
  const chart = hasChart ? buildChartGeometry(personalValues) : null;
  const endPoint = chart ? chart.points[chart.points.length - 1]! : null;

  const minVal = personalValues.length > 0 ? Math.min(...personalValues) : 0;
  const maxVal = personalValues.length > 0 ? Math.max(...personalValues) : 0;
  const firstVal = personalValues[0] ?? 0;
  const lastVal = personalValues[personalValues.length - 1] ?? 0;
  const personalDelta = lastVal - firstVal;
  const hasMultiplePoints = personalValues.length >= 2;

  const firstDateLabel =
    personalHistoryEntries && personalHistoryEntries[0]
      ? formatDayMonth(personalHistoryEntries[0].date)
      : 'Start';
  const lastDateLabel =
    personalHistoryEntries && personalHistoryEntries[personalHistoryEntries.length - 1]
      ? formatDayMonth(personalHistoryEntries[personalHistoryEntries.length - 1]!.date)
      : 'Current';

  return (
    <LinearGradient
      colors={['#0B2136', '#081827']}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={styles.card}
    >
      {/* Header Row */}
      <View style={styles.headerRow}>
        <Pressable
          onPress={onInfoPress}
          accessibilityRole="button"
          accessibilityLabel={
            isGuestMode ? 'Estimated portfolio value info' : 'Personal wallet overview info'
          }
          style={styles.eyebrowBtn}
        >
          <Text style={styles.eyebrow}>
            {isGuestMode ? 'ESTIMATED PORTFOLIO VALUE' : 'PERSONAL WALLET OVERVIEW'}
          </Text>
          <InfoIcon color="#8FA9C2" size={14} />
        </Pressable>

        {isGuestMode ? (
          <View style={styles.deltaPill}>
            <TrendingUpIcon color="#88F5CE" size={12} />
            <Text style={styles.deltaPillText}>+{DEMO_PORTFOLIO_ESTIMATE.deltaPercent} (6M)</Text>
          </View>
        ) : (
          <View style={styles.deltaPill}>
            <Text style={styles.deltaPillText}>
              {accounts.length} {accounts.length === 1 ? 'account' : 'accounts'}
            </Text>
          </View>
        )}
      </View>

      {/* Main Value Row */}
      {isGuestMode ? (
        <View style={styles.valueRow}>
          <Text style={styles.bigValue}>
            {hideBalances ? '•••••' : DEMO_PORTFOLIO_ESTIMATE.formattedValue}
          </Text>
          <View style={styles.valueRight}>
            <Text style={styles.deltaValue}>
              {hideBalances ? '•••••' : DEMO_PORTFOLIO_ESTIMATE.deltaValue}
            </Text>
            <Text style={styles.deltaPeriod}>{DEMO_PORTFOLIO_ESTIMATE.periodLabel}</Text>
          </View>
        </View>
      ) : singleUnit ? (
        <View style={styles.valueRow}>
          <Text style={styles.bigValue}>
            {formatBalance(singleUnit.total, hideBalances)}{' '}
            <Text style={styles.bigUnit}>{singleUnit.unit}</Text>
          </Text>
          <View style={styles.valueRight}>
            {hasMultiplePoints ? (
              <>
                <Text
                  style={[
                    styles.deltaValue,
                    personalDelta < 0 && { color: '#FFB275' },
                  ]}
                >
                  {hideBalances
                    ? '••••'
                    : personalDelta > 0
                      ? `+${formatBalance(personalDelta)}`
                      : personalDelta < 0
                        ? `-${formatBalance(Math.abs(personalDelta))}`
                        : 'No change'}
                </Text>
                <Text style={styles.deltaPeriod}>since {firstDateLabel}</Text>
              </>
            ) : (
              <>
                <Text style={styles.deltaValue}>Recorded</Text>
                <Text style={styles.deltaPeriod}>{lastDateLabel}</Text>
              </>
            )}
          </View>
        </View>
      ) : (
        <View style={styles.multiUnitsWrap}>
          {unitSummaries.slice(0, 4).map((item) => (
            <View key={item.unit} style={styles.unitChip}>
              <Text style={styles.unitChipValue}>
                {formatBalance(item.total, hideBalances)}
              </Text>
              <Text style={styles.unitChipLabel}>{item.unit}</Text>
            </View>
          ))}
        </View>
      )}

      {/* Chart Area */}
      {chart && endPoint ? (
        <View style={styles.chartWrap}>
          <Svg viewBox={`0 0 ${CHART_WIDTH} ${CHART_BASE}`} width="100%" height={52}>
            <Defs>
              <SvgLinearGradient id="overviewFill" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0%" stopColor="#88F5CE" stopOpacity="0.28" />
                <Stop offset="100%" stopColor="#88F5CE" stopOpacity="0.02" />
              </SvgLinearGradient>
            </Defs>
            <Line
              x1={0}
              y1={50}
              x2={CHART_WIDTH}
              y2={50}
              stroke="#FFFFFF"
              strokeOpacity="0.1"
              strokeDasharray="4 4"
            />
            <Line
              x1={0}
              y1={30}
              x2={CHART_WIDTH}
              y2={30}
              stroke="#FFFFFF"
              strokeOpacity="0.1"
              strokeDasharray="4 4"
            />
            <Line
              x1={0}
              y1={10}
              x2={CHART_WIDTH}
              y2={10}
              stroke="#FFFFFF"
              strokeOpacity="0.1"
              strokeDasharray="4 4"
            />
            <Path d={chart.areaPath} fill="url(#overviewFill)" />
            <Path
              d={chart.linePath}
              fill="none"
              stroke="#88F5CE"
              strokeWidth={2.5}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <Circle
              cx={endPoint.x}
              cy={endPoint.y}
              r={4}
              fill="#88F5CE"
              stroke="#081827"
              strokeWidth={1.5}
            />
          </Svg>

          {isGuestMode ? (
            <View style={styles.axisRow}>
              <Text style={styles.axisLabel}>Jun</Text>
              <Text style={styles.axisLabel}>Aug</Text>
              <Text style={styles.axisLabel}>Oct</Text>
              <Text style={styles.axisLabel}>Dec</Text>
            </View>
          ) : (
            <View style={styles.axisRow}>
              <Text style={styles.axisLabel}>{firstDateLabel}</Text>
              <Text style={styles.axisLabel}>{lastDateLabel}</Text>
            </View>
          )}
        </View>
      ) : (
        <View style={styles.multiUnitNote}>
          <Text style={styles.multiUnitNoteText}>
            Balances are kept strictly in their own program units so unrelated miles and points are
            never combined.
          </Text>
        </View>
      )}

      {/* Bottom Stats Footer */}
      <View style={styles.statsRow}>
        {isGuestMode ? (
          <>
            <View style={styles.statCol}>
              <Text style={styles.statLabel}>6M LOW</Text>
              <Text style={styles.statValue}>
                {hideBalances ? '•••••' : DEMO_PORTFOLIO_ESTIMATE.lowValue}
              </Text>
            </View>
            <View style={styles.statCol}>
              <Text style={styles.statLabel}>6M HIGH</Text>
              <Text style={styles.statValue}>
                {hideBalances ? '•••••' : DEMO_PORTFOLIO_ESTIMATE.highValue}
              </Text>
            </View>
          </>
        ) : singleUnit ? (
          <>
            <View style={styles.statCol}>
              <Text style={styles.statLabel}>LOW</Text>
              <Text style={styles.statValue}>{formatBalance(minVal, hideBalances)}</Text>
            </View>
            <View style={styles.statCol}>
              <Text style={styles.statLabel}>HIGH</Text>
              <Text style={styles.statValue}>{formatBalance(maxVal, hideBalances)}</Text>
            </View>
          </>
        ) : (
          <View style={styles.statCol}>
            <Text style={styles.statLabel}>UNITS</Text>
            <Text style={styles.statValue}>{unitSummaries.length} tracked</Text>
          </View>
        )}

        <View style={styles.statCol}>
          <Text style={styles.statLabel}>ACCOUNTS</Text>
          <Text style={styles.statValue}>{accounts.length} active</Text>
        </View>
      </View>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(136, 245, 206, 0.14)',
    paddingHorizontal: 15,
    paddingTop: 12,
    paddingBottom: 11,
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
    color: '#9CB4CB',
    fontSize: 10.5,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: 0.7,
  },
  deltaPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(136, 245, 206, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(136, 245, 206, 0.24)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
  },
  deltaPillText: {
    color: '#88F5CE',
    fontSize: 11,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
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
  bigUnit: {
    color: '#9CB4CB',
    fontSize: 15,
    fontFamily: FONT_FAMILY.medium,
    fontWeight: '500',
    letterSpacing: -0.2,
  },
  valueRight: {
    alignItems: 'flex-end',
  },
  deltaValue: {
    color: '#88F5CE',
    fontSize: 12.5,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  deltaPeriod: {
    color: '#8FA9C2',
    fontSize: 11,
    fontFamily: FONT_FAMILY.regular,
    marginTop: 1,
  },
  multiUnitsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingVertical: 4,
  },
  unitChip: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 5,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  unitChipValue: {
    color: '#FFFFFF',
    fontSize: 16,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  unitChipLabel: {
    color: '#9CB4CB',
    fontSize: 12,
    fontFamily: FONT_FAMILY.medium,
  },
  chartWrap: {
    gap: 4,
  },
  axisRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  axisLabel: {
    color: '#8FA9C2',
    fontSize: 10.5,
    fontFamily: FONT_FAMILY.medium,
  },
  multiUnitNote: {
    paddingVertical: 8,
  },
  multiUnitNoteText: {
    color: '#9CB4CB',
    fontSize: 12.5,
    lineHeight: 18,
  },
  statsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.09)',
  },
  statCol: {
    gap: 2,
  },
  statLabel: {
    color: '#8FA9C2',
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
