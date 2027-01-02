import type { PartnerTierBadgeMeta } from '../types';

const KRISFLYER: PartnerTierBadgeMeta = {
  label: 'KrisFlyer',
  icon: 'badge-check',
  light: {
    bg: '#E6EEF8',
    text: '#0A2540',
    border: 'rgba(10, 37, 64, 0.22)',
  },
  dark: {
    bg: '#102033',
    text: '#D5E4F7',
    border: 'rgba(213, 228, 247, 0.28)',
  },
};

const ELITE_SILVER: PartnerTierBadgeMeta = {
  label: 'Elite Silver',
  icon: 'crest-star',
  light: {
    bg: '#F1F3F5',
    text: '#3D4652',
    border: 'rgba(61, 70, 82, 0.22)',
  },
  dark: {
    bg: '#1B222B',
    text: '#E3E8EE',
    border: 'rgba(227, 232, 238, 0.28)',
  },
};

const ELITE_GOLD: PartnerTierBadgeMeta = {
  label: 'Elite Gold',
  icon: 'crown-crest',
  light: {
    bg: '#FBF4D8',
    text: '#7A5600',
    border: 'rgba(122, 86, 0, 0.24)',
  },
  dark: {
    bg: '#33290F',
    text: '#FFD56A',
    border: 'rgba(255, 213, 106, 0.32)',
  },
};

const PPS_CLUB: PartnerTierBadgeMeta = {
  label: 'PPS Club',
  icon: 'feather-wing',
  light: {
    bg: '#F7F1E4',
    text: '#1C140C',
    border: 'rgba(28, 20, 12, 0.28)',
  },
  dark: {
    bg: '#16110C',
    text: '#F3D7A1',
    border: 'rgba(243, 215, 161, 0.34)',
  },
};

const SOLITAIRE_PPS_CLUB: PartnerTierBadgeMeta = {
  label: 'Solitaire PPS Club',
  icon: 'diamond-crest',
  light: {
    bg: '#E7F2F8',
    text: '#0E3A4D',
    border: 'rgba(14, 58, 77, 0.24)',
  },
  dark: {
    bg: '#0E1C28',
    text: '#D7F3FF',
    border: 'rgba(215, 243, 255, 0.34)',
  },
};

export const KRISFLYER_TIER_BADGES: Record<
  | 'krisflyer'
  | 'elite silver'
  | 'elite gold'
  | 'pps club'
  | 'solitaire pps club',
  PartnerTierBadgeMeta
> = {
  krisflyer: KRISFLYER,
  'elite silver': ELITE_SILVER,
  'elite gold': ELITE_GOLD,
  'pps club': PPS_CLUB,
  'solitaire pps club': SOLITAIRE_PPS_CLUB,
};
