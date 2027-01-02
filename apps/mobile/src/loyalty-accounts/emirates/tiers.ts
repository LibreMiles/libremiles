import type { PartnerTierBadgeMeta } from '../types';

const BLUE: PartnerTierBadgeMeta = {
  label: 'Blue',
  icon: 'badge-check',
  light: {
    bg: '#E7F1FA',
    text: '#123A66',
    border: 'rgba(18, 58, 102, 0.22)',
  },
  dark: {
    bg: '#102033',
    text: '#C5DCF5',
    border: 'rgba(197, 220, 245, 0.28)',
  },
};

const SILVER: PartnerTierBadgeMeta = {
  label: 'Silver',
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

const GOLD: PartnerTierBadgeMeta = {
  label: 'Gold',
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

const PLATINUM: PartnerTierBadgeMeta = {
  label: 'Platinum',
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

export const EMIRATES_TIER_BADGES: Record<
  'blue' | 'silver' | 'gold' | 'platinum',
  PartnerTierBadgeMeta
> = {
  blue: BLUE,
  silver: SILVER,
  gold: GOLD,
  platinum: PLATINUM,
};
