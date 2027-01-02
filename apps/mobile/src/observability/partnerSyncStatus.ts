import { isSyncPartner, type SyncPartner } from './syncStatusPayload';

/** Community aggregate partner sync status from sync_status_v1 (issue #39). */
export type PartnerSyncHealth = 'operational' | 'degraded' | 'down' | 'unknown';

export interface PartnerSyncStatusRow {
  partner: SyncPartner;
  status: PartnerSyncHealth;
  events24h: number;
  successRate1h: number | null;
  successRate24h: number | null;
  lastSuccessAt: string | null;
}

export type PartnerSyncDisplayStatus = Pick<
  PartnerSyncStatusRow,
  'status' | 'lastSuccessAt'
>;

export const PARTNER_SYNC_STATUS_CACHE_MS = 5 * 60_000;

export function partnerSyncCacheIsFresh(
  cache: { at: number } | null | undefined,
  nowMs: number,
): boolean {
  return !!cache && nowMs - cache.at < PARTNER_SYNC_STATUS_CACHE_MS;
}

export function cachedPartnerSyncRow(
  cache: { at: number; rows: PartnerSyncStatusRow[] } | null | undefined,
  partner: string,
  nowMs: number,
): PartnerSyncStatusRow | undefined {
  if (!partnerSyncCacheIsFresh(cache, nowMs) || !cache) return undefined;
  return cache.rows.find((row) => row.partner === partner);
}

export function parsePartnerSyncStatusRows(
  value: unknown,
): PartnerSyncStatusRow[] {
  if (!Array.isArray(value)) return [];
  const rows: PartnerSyncStatusRow[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    if (typeof row.partner !== 'string' || !isSyncPartner(row.partner))
      continue;
    const status =
      row.status === 'operational' ||
      row.status === 'degraded' ||
      row.status === 'down'
        ? row.status
        : 'unknown';
    rows.push({
      partner: row.partner,
      status,
      events24h: typeof row.events_24h === 'number' ? row.events_24h : 0,
      successRate1h:
        typeof row.success_rate_1h === 'number' ? row.success_rate_1h : null,
      successRate24h:
        typeof row.success_rate_24h === 'number' ? row.success_rate_24h : null,
      lastSuccessAt:
        typeof row.last_success_at === 'string' ? row.last_success_at : null,
    });
  }
  return rows;
}

export function formatRelativeAgo(
  iso: string | null,
  nowMs: number,
): string | null {
  if (!iso) return null;
  const then = Date.parse(iso);
  if (!Number.isFinite(then)) return null;
  // Public timestamps identify an hour, not the exact time of a sync.
  const hours = Math.max(
    0,
    Math.floor(nowMs / 3_600_000) - Math.floor(then / 3_600_000),
  );
  if (hours === 0) return 'this hour';
  if (hours === 1) return 'last hour';
  if (hours < 24) return `about ${hours}h ago`;
  return `about ${Math.floor(hours / 24)}d ago`;
}

/**
 * Community aggregate label — explicitly distinct from the user's own
 * last sync time shown elsewhere.
 */
export function partnerSyncStatusLabel(
  row: PartnerSyncDisplayStatus | undefined,
  nowMs: number,
): string | null {
  if (!row || row.status === 'unknown') return null;
  const ago = formatRelativeAgo(row.lastSuccessAt, nowMs);
  const health =
    row.status === 'operational'
      ? 'Sync operational'
      : row.status === 'degraded'
        ? 'Sync degraded'
        : 'Sync down';
  return ago
    ? `${health} · last successful sync ${ago} (community reports)`
    : `${health} (community reports)`;
}
