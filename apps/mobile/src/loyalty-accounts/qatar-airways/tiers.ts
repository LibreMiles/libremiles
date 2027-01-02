import type { PartnerTierBadgeMeta } from '../types';

const BURGUNDY: PartnerTierBadgeMeta = {
  label: 'Burgundy',
  icon: 'badge-check',
  light: {
    bg: '#F6E8EF',
    text: '#5C0632',
    border: 'rgba(92, 6, 50, 0.22)',
  },
  dark: {
    bg: '#2A101C',
    text: '#F0C9DA',
    border: 'rgba(240, 201, 218, 0.28)',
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

export const QATAR_TIER_BADGES: Record<
  'burgundy' | 'silver' | 'gold' | 'platinum',
  PartnerTierBadgeMeta
> = {
  burgundy: BURGUNDY,
  silver: SILVER,
  gold: GOLD,
  platinum: PLATINUM,
};
