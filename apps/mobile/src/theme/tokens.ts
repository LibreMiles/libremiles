export type ThemeMode = 'light' | 'dark';

export interface ThemePalette {
  mode: ThemeMode;
  bg: string;
  surface: string;
  surfaceSoft: string;
  ink: string;
  dim: string;
  accent: string;
  accentButton: string;
  accentButtonText: string;
  tint: string;
  border: string;
  rule: string;
  ocean: string;
  land: string;
  skyTop: string;
  skyBottom: string;
  warning: string;
  syncOld: string;
  historyYearMonthColors: readonly [string, string, string];
  warningTint: string;
  mintRoute: string;
  mintBadge: string;
  navBg: string;
  switchOff: string;
  switchOn: string;
}

export const LIGHT_THEME: ThemePalette = {
  mode: 'light',
  bg: '#EDF1F5',
  surface: '#FFFFFF',
  surfaceSoft: '#F0F5F7',
  ink: '#111D29',
  dim: '#536475',
  accent: '#006D58',
  accentButton: '#006952',
  accentButtonText: '#FFFFFF',
  tint: '#DEF5ED',
  border: 'rgba(18, 46, 69, 0.08)',
  rule: '#DCE6EB',
  ocean: '#092944',
  land: '#21635F',
  skyTop: '#092943',
  skyBottom: '#113C54',
  warning: '#AB470B',
  syncOld: '#B42318',
  historyYearMonthColors: ['#235BA8', '#006D58', '#6941A5'],
  warningTint: '#FFF0D8',
  mintRoute: '#7CFFC7',
  mintBadge: '#9DF7CC',
  navBg: 'rgba(255, 255, 255, 0.94)',
  switchOff: '#81919B',
  switchOn: '#008062',
};

export const DARK_THEME: ThemePalette = {
  mode: 'dark',
  bg: '#080D14',
  surface: '#151E29',
  surfaceSoft: '#162536',
  ink: '#F2F7FC',
  dim: '#B1BFD0',
  accent: '#77F1CA',
  accentButton: '#9AF5D4',
  accentButtonText: '#06382E',
  tint: '#113D37',
  border: 'rgba(172, 197, 226, 0.12)',
  rule: '#2A3645',
  ocean: '#06132C',
  land: '#153D50',
  skyTop: '#071931',
  skyBottom: '#0D263F',
  warning: '#FFB275',
  syncOld: '#FF948B',
  historyYearMonthColors: ['#9BC5FF', '#77F1CA', '#D1AEFF'],
  warningTint: '#3F2B20',
  mintRoute: '#7CFFC7',
  mintBadge: '#9DF7CC',
  navBg: 'rgba(21, 30, 41, 0.94)',
  switchOff: '#3A4B5C',
  switchOn: '#008062',
};

export const FONT_FAMILY = {
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semiBold: 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
};

export const RADII = {
  card: 19,
  hero: 23,
  sheet: 28,
  input: 13,
  button: 16,
  pill: 999,
};
