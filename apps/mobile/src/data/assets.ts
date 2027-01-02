import type { ImageSourcePropType } from 'react-native';
import type { ProviderId } from '../types/wallet';

export const BRAND_HEADER_ICON =
  require('../../assets/brand/header.png') as ImageSourcePropType;
export const WING_HERO_IMAGE =
  require('../../assets/wing.jpg') as ImageSourcePropType;
export const GOOGLE_MARK_ICON =
  require('../../assets/providers/google.png') as ImageSourcePropType;

export const PROVIDER_ICONS: Record<
  Exclude<ProviderId, 'custom'>,
  ImageSourcePropType
> = {
  'air-india':
    require('../../assets/providers/air-india.png') as ImageSourcePropType,
  indigo: require('../../assets/providers/indigo.jpg') as ImageSourcePropType,
  marriott:
    require('../../assets/providers/marriott.png') as ImageSourcePropType,
  'singapore-airlines':
    require('../../assets/providers/singapore-airlines.png') as ImageSourcePropType,
  accor: require('../../assets/providers/accor.png') as ImageSourcePropType,
  emirates:
    require('../../assets/providers/emirates.png') as ImageSourcePropType,
  'qatar-airways':
    require('../../assets/providers/qatar-airways.png') as ImageSourcePropType,
  'virgin-atlantic':
    require('../../assets/providers/virgin-atlantic.png') as ImageSourcePropType,
  'british-airways':
    require('../../assets/providers/british-airways.png') as ImageSourcePropType,
  'cathay-pacific':
    require('../../assets/providers/cathay-pacific.png') as ImageSourcePropType,
  united: require('../../assets/providers/united.jpg') as ImageSourcePropType,
  'flying-blue':
    require('../../assets/providers/flying-blue.png') as ImageSourcePropType,
  aeroplan:
    require('../../assets/providers/aeroplan.png') as ImageSourcePropType,
  etihad: require('../../assets/providers/etihad.png') as ImageSourcePropType,
  'turkish-airlines':
    require('../../assets/providers/turkish-airlines.png') as ImageSourcePropType,
  'vietnam-airlines':
    require('../../assets/providers/vietnam-airlines.png') as ImageSourcePropType,
  ihg: require('../../assets/providers/ihg.png') as ImageSourcePropType,
  hilton: require('../../assets/providers/hilton.png') as ImageSourcePropType,
  itc: require('../../assets/providers/itc.png') as ImageSourcePropType,
  wyndham: require('../../assets/providers/wyndham.png') as ImageSourcePropType,
  radisson:
    require('../../assets/providers/radisson.png') as ImageSourcePropType,
};

export const PROVIDER_MARK_PADDED: Partial<Record<ProviderId, boolean>> = {
  marriott: true,
  accor: true,
  'qatar-airways': true,
  'flying-blue': true,
  ihg: true,
  hilton: true,
  itc: true,
  wyndham: true,
  radisson: true,
};
