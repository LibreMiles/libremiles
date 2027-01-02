import type { ProviderId } from '../../types/wallet';
import { emiratesFixtures } from './emirates';
import { hotelsLongHaulFixtures } from './hotelsLongHaul';
import { indiaAccorFixtures, iosAirIndiaFixtures } from './indiaAccor';
import {
  britishAirwaysFixturePages,
  qatarBritishFixtures,
} from './qatarBritish';

const pages: Partial<Record<ProviderId, Readonly<Record<string, string>>>> = {
  ...indiaAccorFixtures,
  ...hotelsLongHaulFixtures,
  ...qatarBritishFixtures,
  ...emiratesFixtures,
};

export function fixtureRouteKey(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (
      parsed.protocol !== 'https:' ||
      parsed.username ||
      parsed.password ||
      parsed.port
    )
      return null;
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return null;
  }
}

export function fixtureHtmlFor(
  provider: ProviderId,
  url: string,
): string | null {
  const pagesForProvider =
    provider === 'air-india' ? iosAirIndiaFixtures : fixturePagesFor(provider);
  const key = fixtureRouteKey(url);
  if (!pagesForProvider || !key) return null;
  return pagesForProvider[key] ?? pagesForProvider[`${key}/`] ?? null;
}

export function fixturePagesFor(provider: ProviderId) {
  if (provider === 'british-airways') return britishAirwaysFixturePages();
  return pages[provider] ?? null;
}
