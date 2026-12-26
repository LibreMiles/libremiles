import type { ProviderId } from '../../types/wallet';
import { emiratesFixtures } from './emirates';
import { hotelsLongHaulFixtures } from './hotelsLongHaul';
import { indiaAccorFixtures } from './indiaAccor';
import { qatarBritishFixtures } from './qatarBritish';

const pages: Partial<Record<ProviderId, Readonly<Record<string, string>>>> = {
  ...indiaAccorFixtures,
  ...hotelsLongHaulFixtures,
  ...qatarBritishFixtures,
  ...emiratesFixtures,
};

export function fixturePagesFor(provider: ProviderId) {
  return pages[provider] ?? null;
}
