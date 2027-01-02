import type { PartnerTierBadgeMeta } from '../types';

const RED: PartnerTierBadgeMeta = {
  label: 'Red',
  icon: 'badge-check',
  light: {
    bg: '#FDECEF',
    text: '#A8002B',
    border: 'rgba(168, 0, 43, 0.22)',
  },
  dark: {
    bg: '#2A1018',
    text: '#F7C5D1',
    border: 'rgba(247, 197, 209, 0.28)',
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

export const VIRGIN_ATLANTIC_TIER_BADGES: Record<
  'red' | 'silver' | 'gold',
  PartnerTierBadgeMeta
> = {
  red: RED,
  silver: SILVER,
  gold: GOLD,
};
