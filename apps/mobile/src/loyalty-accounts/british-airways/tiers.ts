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

const BRONZE: PartnerTierBadgeMeta = {
  label: 'Bronze',
  icon: 'crest-star',
  light: {
    bg: '#F6EBDD',
    text: '#7A4314',
    border: 'rgba(122, 67, 20, 0.22)',
  },
  dark: {
    bg: '#2C1C10',
    text: '#F0C9A0',
    border: 'rgba(240, 201, 160, 0.28)',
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

const GOLD_GUEST_LIST: PartnerTierBadgeMeta = {
  label: 'Gold Guest List',
  icon: 'diamond-crest',
  light: {
    bg: '#F8EFD0',
    text: '#5C4300',
    border: 'rgba(92, 67, 0, 0.24)',
  },
  dark: {
    bg: '#2C240C',
    text: '#FFE08A',
    border: 'rgba(255, 224, 138, 0.32)',
  },
};

export const BRITISH_AIRWAYS_TIER_BADGES: Record<
  'blue' | 'bronze' | 'silver' | 'gold' | 'gold guest list',
  PartnerTierBadgeMeta
> = {
  blue: BLUE,
  bronze: BRONZE,
  silver: SILVER,
  gold: GOLD,
  'gold guest list': GOLD_GUEST_LIST,
};
