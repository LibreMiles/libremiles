import React from 'react';
import { StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Circle, Defs, Line, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { ProviderId } from '../types/wallet';

interface PartnerTheme {
  gradient: [string, string, string];
  glow: string;
  stroke: string;
  solidBase: string;
}

export const PARTNER_BACKDROP_THEMES: Record<ProviderId, PartnerTheme> = {
  'air-india': {
    gradient: ['#4E1020', '#2B0B17', '#160912'],
    glow: '#E5A358',
    stroke: '#F2C185',
    solidBase: '#160912',
  },
  indigo: {
    gradient: ['#0C2B7C', '#0A1C4E', '#07112B'],
    glow: '#5FA2FF',
    stroke: '#9BC4FF',
    solidBase: '#07112B',
  },
  'singapore-airlines': {
    gradient: ['#0E2854', '#0B1D3B', '#081224'],
    glow: '#E8BD70',
    stroke: '#F4D8A3',
    solidBase: '#081224',
  },
  emirates: {
    gradient: ['#591218', '#330C10', '#19080A'],
    glow: '#F2C882',
    stroke: '#F7DFB3',
    solidBase: '#19080A',
  },
  'qatar-airways': {
    gradient: ['#5C0632', '#3A041F', '#1C0210'],
    glow: '#C4A0B4',
    stroke: '#E4C9D6',
    solidBase: '#1C0210',
  },
  'virgin-atlantic': {
    gradient: ['#A8002B', '#6B1028', '#2A0C18'],
    glow: '#F2A0B4',
    stroke: '#F7C5D1',
    solidBase: '#2A0C18',
  },
  marriott: {
    gradient: ['#432128', '#28151C', '#160D13'],
    glow: '#F29F80',
    stroke: '#F7C2AD',
    solidBase: '#160D13',
  },
  accor: {
    gradient: ['#332648', '#1F1830', '#110E1C'],
    glow: '#D9B570',
    stroke: '#EBD3A3',
    solidBase: '#110E1C',
  },
  hdfc: {
    gradient: ['#0C2855', '#091C3C', '#061124'],
    glow: '#6EC2E6',
    stroke: '#A8DDF2',
    solidBase: '#061124',
  },
  axis: {
    gradient: ['#531234', '#2E0B20', '#180713'],
    glow: '#E373A5',
    stroke: '#F0A8C8',
    solidBase: '#180713',
  },
  amex: {
    gradient: ['#0F434C', '#0B2B34', '#071921'],
    glow: '#90E0EF',
    stroke: '#C0EFF7',
    solidBase: '#071921',
  },
  custom: {
    gradient: ['#183448', '#102330', '#09151E'],
    glow: '#88F5CE',
    stroke: '#B5FAE1',
    solidBase: '#09151E',
  },
};

export function getPartnerBackdropBaseColor(providerId: ProviderId): string {
  return PARTNER_BACKDROP_THEMES[providerId].solidBase;
}

interface PartnerHeroBackdropProps {
  providerId: ProviderId;
  height: number;
}

export function PartnerHeroBackdrop({ providerId, height }: PartnerHeroBackdropProps) {
  const theme = PARTNER_BACKDROP_THEMES[providerId];

  return (
    <View style={[styles.wrap, { height }]} pointerEvents="none">
      <LinearGradient
        colors={theme.gradient}
        locations={[0, 0.58, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <Svg
        width="100%"
        height="100%"
        viewBox="0 0 390 320"
        preserveAspectRatio="xMidYMid slice"
        style={StyleSheet.absoluteFill}
      >
        <Defs>
          <RadialGradient id="partnerGlow" cx="84%" cy="18%" r="58%">
            <Stop offset="0%" stopColor={theme.glow} stopOpacity="0.30" />
            <Stop offset="100%" stopColor={theme.glow} stopOpacity="0" />
          </RadialGradient>
          <RadialGradient id="partnerGlowLow" cx="12%" cy="88%" r="48%">
            <Stop offset="0%" stopColor={theme.glow} stopOpacity="0.16" />
            <Stop offset="100%" stopColor={theme.glow} stopOpacity="0" />
          </RadialGradient>
        </Defs>

        <Rect x={0} y={0} width={390} height={320} fill="url(#partnerGlow)" />
        <Rect x={0} y={0} width={390} height={320} fill="url(#partnerGlowLow)" />

        {/* Subtle unique geometric motif per partner (no text to clash with overview numbers) */}
        {providerId === 'air-india' && (
          <>
            <Path d="M-20 250 Q160 120 420 55" fill="none" stroke={theme.stroke} strokeOpacity={0.18} strokeWidth={1.6} />
            <Path d="M-20 290 Q190 155 420 95" fill="none" stroke={theme.stroke} strokeOpacity={0.12} strokeWidth={1.2} />
            <Path d="M265 0 Q315 110 410 175" fill="none" stroke={theme.stroke} strokeOpacity={0.16} strokeWidth={2} />
          </>
        )}
        {providerId === 'indigo' && (
          <>
            <Line x1={230} y1={-10} x2={410} y2={150} stroke={theme.stroke} strokeOpacity={0.16} strokeWidth={1.5} />
            <Line x1={180} y1={-10} x2={410} y2={195} stroke={theme.stroke} strokeOpacity={0.12} strokeWidth={1.2} />
            <Path d="M-10 240 L190 70 L410 240" fill="none" stroke={theme.stroke} strokeOpacity={0.11} strokeWidth={1.4} />
          </>
        )}
        {providerId === 'singapore-airlines' && (
          <>
            <Circle cx={335} cy={72} r={115} fill="none" stroke={theme.stroke} strokeOpacity={0.13} strokeWidth={1.2} />
            <Circle cx={335} cy={72} r={175} fill="none" stroke={theme.stroke} strokeOpacity={0.09} strokeWidth={1} strokeDasharray="5 5" />
            <Path d="M-20 205 Q195 25 410 165" fill="none" stroke={theme.stroke} strokeOpacity={0.15} strokeWidth={1.4} />
          </>
        )}
        {providerId === 'emirates' && (
          <>
            <Path d="M-20 220 Q120 130 250 185 T420 140" fill="none" stroke={theme.stroke} strokeOpacity={0.16} strokeWidth={1.5} />
            <Path d="M-20 265 Q140 175 270 230 T420 185" fill="none" stroke={theme.stroke} strokeOpacity={0.11} strokeWidth={1.2} />
            <Circle cx={330} cy={62} r={52} fill="none" stroke={theme.stroke} strokeOpacity={0.12} strokeWidth={1} />
          </>
        )}
        {providerId === 'marriott' && (
          <>
            <Circle cx={330} cy={80} r={86} fill="none" stroke={theme.stroke} strokeOpacity={0.14} strokeWidth={1.4} />
            <Circle cx={280} cy={125} r={86} fill="none" stroke={theme.stroke} strokeOpacity={0.09} strokeWidth={1.2} />
            <Circle cx={60} cy={270} r={110} fill="none" stroke={theme.stroke} strokeOpacity={0.09} strokeWidth={1} />
          </>
        )}
        {providerId === 'accor' && (
          <>
            <Path d="M310 10 L395 95 L310 180 L225 95 Z" fill="none" stroke={theme.stroke} strokeOpacity={0.15} strokeWidth={1.3} />
            <Path d="M310 38 L367 95 L310 152 L253 95 Z" fill="none" stroke={theme.stroke} strokeOpacity={0.10} strokeWidth={1} />
            <Path d="M65 180 L145 260 L65 340 L-15 260 Z" fill="none" stroke={theme.stroke} strokeOpacity={0.09} strokeWidth={1.1} />
          </>
        )}
        {providerId === 'hdfc' && (
          <>
            <Line x1={200} y1={330} x2={410} y2={-10} stroke={theme.stroke} strokeOpacity={0.12} strokeWidth={24} />
            <Line x1={130} y1={330} x2={340} y2={-10} stroke={theme.stroke} strokeOpacity={0.06} strokeWidth={14} />
            <Line x1={0} y1={140} x2={390} y2={140} stroke={theme.stroke} strokeOpacity={0.08} strokeWidth={1} strokeDasharray="4 6" />
          </>
        )}
        {providerId === 'axis' && (
          <>
            <Circle cx={350} cy={50} r={90} fill="none" stroke={theme.stroke} strokeOpacity={0.14} strokeWidth={1.2} />
            <Circle cx={350} cy={50} r={145} fill="none" stroke={theme.stroke} strokeOpacity={0.10} strokeWidth={1.2} />
            <Circle cx={350} cy={50} r={200} fill="none" stroke={theme.stroke} strokeOpacity={0.07} strokeWidth={1} />
          </>
        )}
        {providerId === 'amex' && (
          <>
            <Path d="M-10 40 L400 220" stroke={theme.stroke} strokeOpacity={0.09} strokeWidth={1} />
            <Path d="M-10 90 L400 270" stroke={theme.stroke} strokeOpacity={0.09} strokeWidth={1} />
            <Path d="M400 40 L-10 220" stroke={theme.stroke} strokeOpacity={0.09} strokeWidth={1} />
            <Path d="M400 90 L-10 270" stroke={theme.stroke} strokeOpacity={0.09} strokeWidth={1} />
            <Circle cx={320} cy={78} r={72} fill="none" stroke={theme.stroke} strokeOpacity={0.12} strokeWidth={1.2} />
          </>
        )}
        {providerId === 'custom' && (
          <>
            <Circle cx={325} cy={76} r={98} fill="none" stroke={theme.stroke} strokeOpacity={0.12} strokeWidth={1.2} strokeDasharray="4 6" />
            <Circle cx={70} cy={260} r={120} fill="none" stroke={theme.stroke} strokeOpacity={0.08} strokeWidth={1} />
          </>
        )}
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    overflow: 'hidden',
  },
});
