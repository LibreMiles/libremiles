import React from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, {
  Circle,
  Defs,
  G,
  Path,
  Pattern,
  RadialGradient,
  Rect,
  Stop,
  Text as SvgText,
} from 'react-native-svg';
import { BRAND_HEADER_ICON } from '../data/assets';
import { NATURAL_EARTH_LAND_PATH } from '../data/worldMapPath';
import { useWallet } from '../state/WalletContext';
import { FONT_FAMILY } from '../theme/tokens';
import { APP_VERSION_LABEL } from '../utils/appVersion';
import { isDebugModeEnabled } from '../utils/debugLog';
import { PlusIcon } from './Icons';

interface RouteMapHeroProps {
  topInset: number;
  showAdd?: boolean;
  onAddPress?: () => void;
  onModePress?: () => void;
}

export function RouteMapBackdrop({ topInset, height }: { topInset: number; height: number }) {
  const { palette } = useWallet();
  return (
    <View style={[styles.mapBackdropWrap, { top: topInset + 54, height: Math.max(0, height - (topInset + 54)) }]} pointerEvents="none">
      <Svg
        width="100%"
        height="100%"
        viewBox="0 -84 860 490"
        preserveAspectRatio="xMidYMid slice"
      >
        <Defs>
          <RadialGradient id="oceanGlow" cx="80%" cy="35%" r="65%">
            <Stop offset="0%" stopColor="#196593" stopOpacity="0.45" />
            <Stop offset="100%" stopColor={palette.ocean} stopOpacity="0" />
          </RadialGradient>
          <Pattern id="dots" x="0" y="0" width="5" height="5" patternUnits="userSpaceOnUse">
            <Circle cx="1.2" cy="1.2" r="0.7" fill="#c7ede0" opacity="0.22" />
          </Pattern>
          <Pattern id="grid" width="65" height="53" patternUnits="userSpaceOnUse">
            <Path d="M65 0H0V53" fill="none" stroke="#c7ede0" strokeOpacity="0.12" />
          </Pattern>
        </Defs>

        <Rect x="-100" y="-120" width="1060" height="560" fill="url(#oceanGlow)" />
        <Path
          d={NATURAL_EARTH_LAND_PATH}
          fill={palette.land}
          stroke="#b5e5d4"
          strokeOpacity={0.34}
          strokeWidth={0.75}
        />
        <Path d={NATURAL_EARTH_LAND_PATH} fill="url(#dots)" />
        <Rect x="-100" y="-120" width="1060" height="560" fill="url(#grid)" />

        <G fill="#e5fffb" opacity={0.2}>
          <SvgText x={292} y={52} fontSize={10} letterSpacing={1.7}>
            INDIA
          </SvgText>
          <SvgText x={303} y={250} fontSize={10} letterSpacing={1.7}>
            SRI LANKA
          </SvgText>
          <SvgText x={622} y={114} fontSize={10} letterSpacing={1.7}>
            THAILAND
          </SvgText>
          <SvgText x={708} y={150} fontSize={10} letterSpacing={1.7}>
            VIETNAM
          </SvgText>
          <SvgText x={712} y={327} fontSize={10} letterSpacing={1.7}>
            INDONESIA
          </SvgText>
          <SvgText x={517} y={72} fontSize={10} letterSpacing={1.7}>
            MYANMAR
          </SvgText>
          <SvgText x={412} y={188} fontSize={10} letterSpacing={1.2}>
            Bay of Bengal
          </SvgText>
          <SvgText x={120} y={178} fontSize={10} letterSpacing={1.2}>
            Arabian Sea
          </SvgText>
        </G>

        <Path
          d="M244 105 Q487 -24 648 291"
          fill="none"
          stroke="#f5ffff"
          strokeWidth={1.6}
          strokeDasharray="5 5"
          opacity={0.42}
        />
        <Path
          d="M244 105 Q366 40 467 87"
          fill="none"
          stroke={palette.mintRoute}
          strokeWidth={2.4}
          opacity={0.55}
        />

        <G transform="translate(467 87) rotate(115)" opacity={0.62}>
          <Path
            d="M0 -19 Q3 -19 3 -5 L18 5 V8 L3 4 L2 13 L7 17 V19 L0 17 L-7 19 V17 L-2 13 L-3 4 L-18 8 V5 L-3 -5 Q-3 -19 0 -19"
            fill="#FFFFFF"
            stroke="#1A4442"
            strokeWidth={1}
          />
        </G>

        <G fill="#002E2D" stroke="#9BFFD1" strokeWidth={2.5} opacity={0.55}>
          <Circle cx={244} cy={105} r={5} />
          <Circle cx={648} cy={291} r={5} />
        </G>
      </Svg>
      <LinearGradient
        colors={
          palette.mode === 'dark'
            ? ['rgba(4, 15, 30, 0.38)', 'rgba(4, 15, 30, 0.58)', 'rgba(4, 15, 30, 0.42)']
            : ['rgba(6, 26, 44, 0.32)', 'rgba(6, 26, 44, 0.52)', 'rgba(6, 26, 44, 0.36)']
        }
        locations={[0, 0.5, 1]}
        style={StyleSheet.absoluteFill}
      />
      <LinearGradient
        colors={[palette.ocean, 'transparent']}
        style={styles.topFeather}
      />
    </View>
  );
}

export function RouteMapHero({
  topInset,
  showAdd = false,
  onAddPress,
  onModePress,
}: RouteMapHeroProps) {
  const { palette, isGuestMode } = useWallet();
  const modeLabel = isGuestMode ? 'GUEST DEMO' : 'PERSONAL';
  const modeAccessibilityLabel = isGuestMode ? 'Guest demo preview' : 'Personal wallet profile';
  const canShowAdd = showAdd && !isGuestMode && Boolean(onAddPress);

  return (
    <View
      style={[
        styles.cover,
        {
          backgroundColor: palette.ocean,
          height: 300 + topInset,
          paddingTop: topInset,
        },
      ]}
    >
      {/* Seamless header bar above the map SVG */}
      <View style={styles.header}>
        <View style={styles.brandRow}>
          <Image source={BRAND_HEADER_ICON} style={styles.logo} resizeMode="contain" />
          <Text style={styles.brandText}>LibreMiles</Text>
          <Text style={styles.versionText} accessibilityLabel={`Version ${APP_VERSION_LABEL}`}>
            {APP_VERSION_LABEL}
          </Text>
          {isDebugModeEnabled() ? (
            <View style={styles.debugPill}>
              <Text style={styles.debugPillText}>DEBUG</Text>
            </View>
          ) : null}
          {isGuestMode ? (
            <Pressable
              onPress={onModePress}
              accessibilityRole="button"
              accessibilityLabel={modeAccessibilityLabel}
              style={({ pressed }) => [styles.modePill, pressed && { opacity: 0.75 }]}
            >
              <Text style={styles.modeText}>{modeLabel}</Text>
            </Pressable>
          ) : null}
        </View>

        {canShowAdd && onAddPress ? (
          <View style={styles.topRightActions}>
            <Pressable
              onPress={onAddPress}
              accessibilityRole="button"
              accessibilityLabel="Add account"
              style={({ pressed }) => [styles.addButton, pressed && { opacity: 0.75 }]}
            >
              <PlusIcon color="#FFFFFF" size={18} />
            </Pressable>
          </View>
        ) : null}
      </View>

      {/* Full-width map SVG explicitly placed below the top bar */}
      <RouteMapBackdrop topInset={topInset} height={300 + topInset} />
    </View>
  );
}

const styles = StyleSheet.create({
  cover: {
    position: 'relative',
    justifyContent: 'space-between',
    overflow: 'hidden',
  },
  header: {
    height: 54,
    paddingHorizontal: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 2,
  },
  mapBackdropWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    zIndex: 1,
    overflow: 'hidden',
  },
  topFeather: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 46,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  logo: {
    width: 34,
    height: 34,
  },
  brandText: {
    color: '#FFFFFF',
    fontSize: 19,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: -0.9,
  },
  versionText: {
    color: 'rgba(255, 255, 255, 0.72)',
    fontSize: 11,
    fontFamily: FONT_FAMILY.medium,
    fontWeight: '500',
    marginTop: 2,
  },
  modePill: {
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.4)',
    borderRadius: 7,
    paddingHorizontal: 7,
    paddingVertical: 2,
    marginLeft: 2,
  },
  modeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: 0.65,
  },
  debugPill: {
    borderWidth: 1,
    borderColor: 'rgba(252, 211, 77, 0.7)',
    backgroundColor: 'rgba(252, 211, 77, 0.16)',
    borderRadius: 7,
    paddingHorizontal: 6,
    paddingVertical: 2,
    marginLeft: 2,
  },
  debugPillText: {
    color: '#FCD34D',
    fontSize: 9.5,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: 0.6,
  },
  topRightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  addButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
