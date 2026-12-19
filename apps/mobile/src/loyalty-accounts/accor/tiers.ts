import type { PartnerTierBadgeMeta } from '../types';

const CLASSIC: PartnerTierBadgeMeta = {
  label: 'Classic',
  icon: 'badge-check',
  light: {
    bg: '#F4F1EA',
    text: '#5C5346',
    border: 'rgba(92, 83, 70, 0.22)',
  },
  dark: {
    bg: '#2A2622',
    text: '#E6DCCB',
    border: 'rgba(230, 220, 203, 0.28)',
  },
};

const SILVER: PartnerTierBadgeMeta = {
  label: 'Silver',
  icon: 'crest-star',
  light: {
    bg: '#EEF1F4',
    text: '#3E4C59',
    border: 'rgba(62, 76, 89, 0.22)',
  },
  dark: {
    bg: '#1E2830',
    text: '#D5DEE6',
    border: 'rgba(213, 222, 230, 0.28)',
  },
};

const GOLD: PartnerTierBadgeMeta = {
  label: 'Gold',
  icon: 'crown-crest',
  light: {
    bg: '#FBF3D8',
    text: '#7A5B00',
    border: 'rgba(122, 91, 0, 0.24)',
  },
  dark: {
    bg: '#332A12',
    text: '#FFD978',
    border: 'rgba(255, 217, 120, 0.3)',
  },
};

const PLATINUM: PartnerTierBadgeMeta = {
  label: 'Platinum',
  icon: 'feather-wing',
  light: {
    bg: '#EDE8F5',
    text: '#3C2A63',
    border: 'rgba(60, 42, 99, 0.24)',
  },
  dark: {
    bg: '#241C36',
    text: '#D7C8F5',
    border: 'rgba(215, 200, 245, 0.3)',
  },
};

const DIAMOND: PartnerTierBadgeMeta = {
  label: 'Diamond',
  icon: 'diamond-crest',
  light: {
    bg: '#E7F4F8',
    text: '#0E4E66',
    border: 'rgba(14, 78, 102, 0.24)',
  },
  dark: {
    bg: '#102833',
    text: '#B7E7F6',
    border: 'rgba(183, 231, 246, 0.32)',
  },
};

const LIMITLESS: PartnerTierBadgeMeta = {
  label: 'Limitless',
  icon: 'crown-crest',
  light: {
    bg: '#F7F1E4',
    text: '#1A1A1A',
    border: 'rgba(26, 26, 26, 0.28)',
  },
  dark: {
    bg: '#14120E',
    text: '#F2D48A',
    border: 'rgba(242, 212, 138, 0.34)',
  },
};

export const ACCOR_TIER_BADGES: Record<
  | 'classic'
  | 'silver'
  | 'gold'
  | 'platinum'
  | 'diamond'
  | 'limitless'
  | 'all classic'
  | 'all silver'
  | 'all gold'
  | 'all platinum'
  | 'all diamond'
  | 'all limitless',
  PartnerTierBadgeMeta
> = {
  classic: CLASSIC,
  silver: SILVER,
  gold: GOLD,
  platinum: PLATINUM,
  diamond: DIAMOND,
  limitless: LIMITLESS,
  'all classic': CLASSIC,
  'all silver': SILVER,
  'all gold': GOLD,
  'all platinum': PLATINUM,
  'all diamond': DIAMOND,
  'all limitless': LIMITLESS,
};
