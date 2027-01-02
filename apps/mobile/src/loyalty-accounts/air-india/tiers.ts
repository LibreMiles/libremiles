import type { PartnerTierBadgeMeta } from '../types';

export const AIR_INDIA_TIER_BADGES: Record<
  'red' | 'silver' | 'gold' | 'platinum',
  PartnerTierBadgeMeta
> = {
  red: {
    label: 'Red',
    icon: 'feather-wing',
    light: {
      bg: '#FDE8EC',
      text: '#9E1930',
      border: 'rgba(158, 25, 48, 0.22)',
    },
    dark: {
      bg: '#3B1822',
      text: '#FF9BAE',
      border: 'rgba(255, 155, 174, 0.28)',
    },
  },
  silver: {
    label: 'Silver',
    icon: 'crest-star',
    light: {
      bg: '#E8EEF4',
      text: '#384B5E',
      border: 'rgba(56, 75, 94, 0.22)',
    },
    dark: {
      bg: '#212D3A',
      text: '#D3E0EC',
      border: 'rgba(211, 224, 236, 0.26)',
    },
  },
  gold: {
    label: 'Gold',
    icon: 'crown-crest',
    light: {
      bg: '#FDF2D6',
      text: '#7D5100',
      border: 'rgba(125, 81, 0, 0.24)',
    },
    dark: {
      bg: '#352A14',
      text: '#FFD777',
      border: 'rgba(255, 215, 119, 0.28)',
    },
  },
  platinum: {
    label: 'Platinum',
    icon: 'diamond-crest',
    light: {
      bg: '#E5ECF8',
      text: '#223B70',
      border: 'rgba(34, 59, 112, 0.24)',
    },
    dark: {
      bg: '#1B2742',
      text: '#BDD2FF',
      border: 'rgba(189, 210, 255, 0.28)',
    },
  },
};
