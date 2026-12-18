import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Circle, Defs, Line, LinearGradient as SvgLinearGradient, Path, Stop } from 'react-native-svg';
import {
  formatInrValue,
  formatSignedInrDelta,
  PortfolioInrSummary,
} from '../data/valuations';
import { FONT_FAMILY } from '../theme/tokens';
import { formatDayMonth } from '../utils/dates';
import { InfoIcon, TrendingUpIcon } from './Icons';

interface PortfolioOverviewCardProps {
  isGuestMode: boolean;
  totalAccounts: number;
  summary: PortfolioInrSummary;
  hideBalances: boolean;
  onInfoPress: () => void;
  eyebrowLabel?: string;
  badgeText?: string;
  thirdStat?: { label: string; value: string };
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
  totalAccounts,
  summary,
  hideBalances,
  onInfoPress,
  eyebrowLabel = 'ESTIMATED PORTFOLIO VALUE',
  badgeText,
  thirdStat,
}: PortfolioOverviewCardProps) {
  const hasValuedAccounts = summary.valuedAccountCount > 0;
  const values = hasValuedAccounts ? summary.historyPoints.map((pt) => pt.valueInr) : [0];
  const chart = buildChartGeometry(values);
  const endPoint = chart.points[chart.points.length - 1]!;
  const hasMultiplePoints = summary.historyPoints.length >= 2;
  const isNegativeDelta = summary.deltaInr < 0;
  const deltaColor = isNegativeDelta ? '#FFB275' : '#88F5CE';

  const firstDateLabel = summary.firstDate ? formatDayMonth(summary.firstDate) : 'Start';
  const lastDateLabel = summary.lastDate ? formatDayMonth(summary.lastDate) : 'Current';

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
          accessibilityLabel="Estimated portfolio value info"
          style={styles.eyebrowBtn}
        >
          <Text style={styles.eyebrow} numberOfLines={1}>
            {eyebrowLabel}
          </Text>
          <InfoIcon color="#8FA9C2" size={14} />
        </Pressable>

        {summary.deltaPercent !== null ? (
          <View
            style={[
              styles.deltaPill,
              isNegativeDelta && {
                backgroundColor: 'rgba(255, 178, 117, 0.14)',
                borderColor: 'rgba(255, 178, 117, 0.28)',
              },
            ]}
          >
            <TrendingUpIcon color={deltaColor} size={12} />
            <Text style={[styles.deltaPillText, { color: deltaColor }]}>
              {summary.deltaPercent >= 0 ? '+' : ''}
              {summary.deltaPercent.toFixed(1)}%
              {isGuestMode ? ' (6M)' : ''}
            </Text>
          </View>
        ) : (
          <View style={styles.deltaPill}>
            <Text style={styles.deltaPillText}>
              {badgeText ?? `${totalAccounts} ${totalAccounts === 1 ? 'account' : 'accounts'}`}
            </Text>
          </View>
        )}
      </View>

      {/* Main Value Row */}
      <View style={styles.valueRow}>
        <Text style={styles.bigValue}>
          {hasValuedAccounts ? formatInrValue(summary.totalInr, hideBalances) : '—'}
        </Text>
        <View style={styles.valueRight}>
          {!hasValuedAccounts ? (
            <>
              <Text style={styles.deltaPeriod}>No rate set</Text>
              <Text style={styles.deltaPeriod}>Custom only</Text>
            </>
          ) : hasMultiplePoints ? (
            <>
              <Text style={[styles.deltaValue, { color: deltaColor }]}>
                {formatSignedInrDelta(summary.deltaInr, hideBalances)}
              </Text>
              <Text style={styles.deltaPeriod}>
                {isGuestMode ? 'in 6 months' : `since ${firstDateLabel}`}
              </Text>
            </>
          ) : (
            <>
              <Text style={styles.deltaValue}>Recorded</Text>
              <Text style={styles.deltaPeriod}>{lastDateLabel}</Text>
            </>
          )}
        </View>
      </View>

      {/* Chart Area */}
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

      {/* Bottom Stats Footer */}
      <View style={styles.statsRow}>
        <View style={styles.statCol}>
          <Text style={styles.statLabel}>{isGuestMode ? '6M LOW' : 'LOW'}</Text>
          <Text style={styles.statValue}>
            {hasValuedAccounts ? formatInrValue(summary.lowInr, hideBalances) : '—'}
          </Text>
        </View>
        <View style={styles.statCol}>
          <Text style={styles.statLabel}>{isGuestMode ? '6M HIGH' : 'HIGH'}</Text>
          <Text style={styles.statValue}>
            {hasValuedAccounts ? formatInrValue(summary.highInr, hideBalances) : '—'}
          </Text>
        </View>
        <View style={styles.statCol}>
          <Text style={styles.statLabel}>{thirdStat ? thirdStat.label : 'ACCOUNTS'}</Text>
          <Text style={styles.statValue}>
            {thirdStat
              ? thirdStat.value
              : summary.unvaluedAccountCount > 0
                ? `${summary.valuedAccountCount}/${totalAccounts} valued`
                : `${totalAccounts} active`}
          </Text>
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
