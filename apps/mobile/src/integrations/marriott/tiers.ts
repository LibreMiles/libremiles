import type { PartnerTierBadgeMeta } from '../types';

const MEMBER: PartnerTierBadgeMeta = {
  label: 'Member',
  icon: 'badge-check',
  light: {
    bg: '#F4F1EC',
    text: '#4A453F',
    border: 'rgba(74, 69, 63, 0.22)',
  },
  dark: {
    bg: '#2A2724',
    text: '#E7E1D8',
    border: 'rgba(231, 225, 216, 0.28)',
  },
};

const SILVER_ELITE: PartnerTierBadgeMeta = {
  label: 'Silver Elite',
  icon: 'crest-star',
  light: {
    bg: '#EEF1F4',
    text: '#3A4654',
    border: 'rgba(58, 70, 84, 0.22)',
  },
  dark: {
    bg: '#1C2430',
    text: '#D5DEE8',
    border: 'rgba(213, 222, 232, 0.28)',
  },
};

const GOLD_ELITE: PartnerTierBadgeMeta = {
  label: 'Gold Elite',
  icon: 'crown-crest',
  light: {
    bg: '#FBF3D4',
    text: '#7A5600',
    border: 'rgba(122, 86, 0, 0.24)',
  },
  dark: {
    bg: '#33290F',
    text: '#FFD56A',
    border: 'rgba(255, 213, 106, 0.32)',
  },
};

const PLATINUM_ELITE: PartnerTierBadgeMeta = {
  label: 'Platinum Elite',
  icon: 'feather-wing',
  light: {
    bg: '#E7EEF8',
    text: '#1A365D',
    border: 'rgba(26, 54, 93, 0.24)',
  },
  dark: {
    bg: '#152033',
    text: '#C9D8F2',
    border: 'rgba(201, 216, 242, 0.32)',
  },
};

const TITANIUM_ELITE: PartnerTierBadgeMeta = {
  label: 'Titanium Elite',
  icon: 'diamond-crest',
  light: {
    bg: '#E6F3F1',
    text: '#134E4A',
    border: 'rgba(19, 78, 74, 0.24)',
  },
  dark: {
    bg: '#102826',
    text: '#B7E4DF',
    border: 'rgba(183, 228, 223, 0.32)',
  },
};

const AMBASSADOR_ELITE: PartnerTierBadgeMeta = {
  label: 'Ambassador Elite',
  icon: 'crown-crest',
  light: {
    bg: '#F7F1E4',
    text: '#1C1917',
    border: 'rgba(28, 25, 23, 0.28)',
  },
  dark: {
    bg: '#16120C',
    text: '#F3D7A1',
    border: 'rgba(243, 215, 161, 0.34)',
  },
};

export const MARRIOTT_TIER_BADGES: Record<
  | 'member'
  | 'silver elite'
  | 'gold elite'
  | 'platinum elite'
  | 'titanium elite'
  | 'ambassador elite',
  PartnerTierBadgeMeta
> = {
  member: MEMBER,
  'silver elite': SILVER_ELITE,
  'gold elite': GOLD_ELITE,
  'platinum elite': PLATINUM_ELITE,
  'titanium elite': TITANIUM_ELITE,
  'ambassador elite': AMBASSADOR_ELITE,
};
