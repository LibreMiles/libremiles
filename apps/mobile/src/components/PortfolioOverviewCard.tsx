import React from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Svg, { Circle, Defs, Line, LinearGradient as SvgLinearGradient, Path, Stop } from 'react-native-svg';
import { useWallet } from '../state/WalletContext';
import {
  formatInrValue,
  formatSignedInrDelta,
  PortfolioInrSummary,
} from '../data/valuations';
import { FONT_FAMILY } from '../theme/tokens';
import { formatDayMonth } from '../utils/dates';
import { formatBalance } from '../utils/format';
import { needsTextReflow, wrapGroupedNumber } from '../utils/readableText';
import { InfoIcon, TrendingUpIcon } from './Icons';

interface PortfolioOverviewCardProps {
  isGuestMode: boolean;
  totalAccounts: number;
  summary: PortfolioInrSummary;
  onInfoPress: () => void;
  eyebrowLabel?: string;
  badgeText?: string;
  thirdStat?: { label: string; value: string };
  displayMode?: 'inr' | 'units';
  unitLabel?: string;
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
  onInfoPress,
  eyebrowLabel = 'ESTIMATED PORTFOLIO VALUE',
  badgeText,
  thirdStat,
  displayMode = 'inr',
  unitLabel,
}: PortfolioOverviewCardProps) {
  const { palette } = useWallet();
  const reflow = needsTextReflow(useWindowDimensions().fontScale);
  const isDark = palette.mode === 'dark';
  const dotStroke = isDark ? '#06132C' : '#092944';
  const isUnitsMode = displayMode === 'units';
  const hasValuedAccounts = isUnitsMode || summary.valuedAccountCount > 0;
  const formatVal = (val: number) =>
    isUnitsMode ? formatBalance(val) : formatInrValue(val);
  const formatDelta = (delta: number) => {
    if (isUnitsMode) {
      const rounded = Math.round(delta);
      if (rounded === 0) return '0';
      return `${rounded > 0 ? '+' : '-'}${formatBalance(Math.abs(rounded))}`;
    }
    return formatSignedInrDelta(delta);
  };
  const values = hasValuedAccounts ? summary.historyPoints.map((pt) => pt.valueInr) : [0];
  const chart = buildChartGeometry(values);
  const endPoint = chart.points[chart.points.length - 1]!;
  const hasMultiplePoints = summary.historyPoints.length >= 2;
  const isNegativeDelta = summary.deltaInr < 0;
  const deltaColor = isNegativeDelta ? '#FFB275' : '#88F5CE';

  const firstDateLabel = summary.firstDate ? formatDayMonth(summary.firstDate) : 'Start';
  const lastDateLabel = summary.lastDate ? formatDayMonth(summary.lastDate) : 'Current';
  const totalLabel = hasValuedAccounts ? formatVal(summary.totalInr) : '—';

  return (
    <View style={styles.card}>
      {/* Header Row */}
      <View style={[styles.headerRow, reflow && styles.headerRowAtLargeType]}>
        <Pressable
          onPress={onInfoPress}
          accessibilityRole="button"
          accessibilityLabel="Estimated portfolio value info"
          style={styles.eyebrowBtn}
        >
          <Text style={[styles.eyebrow, reflow && styles.reflowText]} numberOfLines={reflow ? undefined : 1}>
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
      <View style={[styles.valueRow, reflow && styles.valueRowAtLargeType]}>
        <Text
          style={styles.bigValue}
          accessibilityLabel={reflow ? `${totalLabel}${isUnitsMode && unitLabel ? ` ${unitLabel}` : ''}` : undefined}
        >
          {reflow ? wrapGroupedNumber(totalLabel) : totalLabel}
          {isUnitsMode && unitLabel ? (
            <Text style={styles.bigUnit}> {unitLabel}</Text>
          ) : null}
        </Text>
        <View style={[styles.valueRight, reflow && styles.valueRightAtLargeType]}>
          {!hasValuedAccounts ? (
            <>
              <Text style={styles.deltaPeriod}>No rate set</Text>
              <Text style={styles.deltaPeriod}>Custom only</Text>
            </>
          ) : hasMultiplePoints ? (
            <>
              <Text style={[styles.deltaValue, { color: deltaColor }]}>
                {formatDelta(summary.deltaInr)}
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
            stroke={dotStroke}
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
      <View style={[styles.statsRow, reflow && styles.statsRowAtLargeType]}>
        <View style={[styles.statCol, reflow && styles.statColAtLargeType]}>
          <Text style={styles.statLabel}>{isGuestMode ? '6M LOW' : 'LOW'}</Text>
          <Text style={styles.statValue}>
            {hasValuedAccounts ? (reflow ? wrapGroupedNumber(formatVal(summary.lowInr)) : formatVal(summary.lowInr)) : '—'}
          </Text>
        </View>
        <View style={[styles.statCol, reflow && styles.statColAtLargeType]}>
          <Text style={styles.statLabel}>{isGuestMode ? '6M HIGH' : 'HIGH'}</Text>
          <Text style={styles.statValue}>
            {hasValuedAccounts ? (reflow ? wrapGroupedNumber(formatVal(summary.highInr)) : formatVal(summary.highInr)) : '—'}
          </Text>
        </View>
        <View style={[styles.statCol, reflow && styles.lastStatAtLargeType]}>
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
  headerRowAtLargeType: { flexWrap: 'wrap', justifyContent: 'flex-start' },
  reflowText: { flexShrink: 1 },
  eyebrowBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flexShrink: 1,
  },
  eyebrow: {
    color: '#CBE0ED',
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
  valueRowAtLargeType: { flexDirection: 'column', alignItems: 'stretch' },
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
    color: '#CBE0ED',
    fontSize: 15,
    fontFamily: FONT_FAMILY.medium,
    fontWeight: '500',
    letterSpacing: -0.2,
  },
  valueRight: {
    alignItems: 'flex-end',
  },
  valueRightAtLargeType: { alignItems: 'flex-start' },
  deltaValue: {
    color: '#88F5CE',
    fontSize: 12.5,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  deltaPeriod: {
    color: '#BDD5E4',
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
    color: '#BDD5E4',
    fontSize: 10.5,
    fontFamily: FONT_FAMILY.medium,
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
  statsRowAtLargeType: { flexWrap: 'wrap', rowGap: 8 },
  statColAtLargeType: { flexBasis: '45%', maxWidth: '100%' },
  lastStatAtLargeType: { flexBasis: '100%' },
  statLabel: {
    color: '#BDD5E4',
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
