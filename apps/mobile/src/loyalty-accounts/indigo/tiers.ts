import type { PartnerTierBadgeMeta } from '../types';

const BLU_3: PartnerTierBadgeMeta = {
  label: 'Blu 3',
  icon: 'crest-star',
  light: {
    bg: '#E8F0FE',
    text: '#1B3A8A',
    border: 'rgba(27, 58, 138, 0.22)',
  },
  dark: {
    bg: '#162447',
    text: '#9DBEFF',
    border: 'rgba(157, 190, 255, 0.28)',
  },
};

const BLU_2: PartnerTierBadgeMeta = {
  label: 'Blu 2',
  icon: 'crown-crest',
  light: {
    bg: '#DCE7FB',
    text: '#0E2670',
    border: 'rgba(14, 38, 112, 0.26)',
  },
  dark: {
    bg: '#1B2D60',
    text: '#B7CEFF',
    border: 'rgba(183, 206, 255, 0.3)',
  },
};

const BLU_1: PartnerTierBadgeMeta = {
  label: 'Blu 1',
  icon: 'diamond-crest',
  light: {
    bg: '#CEDCF8',
    text: '#001B94',
    border: 'rgba(0, 27, 148, 0.3)',
  },
  dark: {
    bg: '#0E1F63',
    text: '#D3E1FF',
    border: 'rgba(211, 225, 255, 0.34)',
  },
};

export const INDIGO_TIER_BADGES: Record<
  'blu 3' | 'blu3' | 'blu 2' | 'blu2' | 'blu 1' | 'blu1',
  PartnerTierBadgeMeta
> = {
  'blu 3': BLU_3,
  blu3: BLU_3,
  'blu 2': BLU_2,
  blu2: BLU_2,
  'blu 1': BLU_1,
  blu1: BLU_1,
};
