import { ImageSourcePropType } from 'react-native';
import { ProviderId } from '../types/wallet';

export const BRAND_HEADER_ICON = require('../../assets/brand/header.png') as ImageSourcePropType;
export const WING_HERO_IMAGE = require('../../assets/wing.jpg') as ImageSourcePropType;
export const GOOGLE_MARK_ICON = require('../../assets/providers/google.png') as ImageSourcePropType;

export const PROVIDER_ICONS: Record<Exclude<ProviderId, 'custom'>, ImageSourcePropType> = {
  'air-india': require('../../assets/providers/air-india.png') as ImageSourcePropType,
  indigo: require('../../assets/providers/indigo.jpg') as ImageSourcePropType,
  marriott: require('../../assets/providers/marriott.png') as ImageSourcePropType,
  'singapore-airlines': require('../../assets/providers/singapore-airlines.png') as ImageSourcePropType,
  hdfc: require('../../assets/providers/hdfc.png') as ImageSourcePropType,
  axis: require('../../assets/providers/axis.png') as ImageSourcePropType,
  accor: require('../../assets/providers/accor.png') as ImageSourcePropType,
  amex: require('../../assets/providers/amex.png') as ImageSourcePropType,
  emirates: require('../../assets/providers/emirates.png') as ImageSourcePropType,
  'qatar-airways': require('../../assets/providers/qatar-airways.png') as ImageSourcePropType,
  'virgin-atlantic': require('../../assets/providers/virgin-atlantic.png') as ImageSourcePropType,
};

export const PROVIDER_MARK_PADDED: Partial<Record<ProviderId, boolean>> = {
  marriott: true,
  hdfc: true,
  axis: true,
  accor: true,
  amex: true,
  'qatar-airways': true,
};
