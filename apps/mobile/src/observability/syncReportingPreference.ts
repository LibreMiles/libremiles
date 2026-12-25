import AsyncStorage from '@react-native-async-storage/async-storage';
import { createSyncReportingPreference } from './syncReportingPreferenceState';

export const {
  getSyncReportingEnabled,
  getSyncReportingRevocationSignal,
  setSyncReportingEnabled,
  eraseDeletedOwnerReportingPreference,
} = createSyncReportingPreference(AsyncStorage);
