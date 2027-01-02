import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { getSupabaseClient } from '../auth/supabase';
import {
  cachedPartnerSyncRow,
  parsePartnerSyncStatusRows,
  partnerSyncCacheIsFresh,
  partnerSyncStatusLabel,
  type PartnerSyncStatusRow,
  type PartnerSyncDisplayStatus,
} from '../observability/partnerSyncStatus';
import { DEMO_PARTNER_HEALTH, DEMO_WALLET_NOW_MS } from '../data/fixtures';
import { isSyncPartner } from '../observability/syncStatusPayload';
import { FONT_FAMILY } from '../theme/tokens';
import { useWallet } from '../state/WalletContext';

let cache: { at: number; rows: PartnerSyncStatusRow[] } | null = null;

/** Community aggregate partner sync health (issue #39). Hidden when unknown. */
export function PartnerSyncStatusLine({ providerId }: { providerId: string }) {
  const { isGuestMode } = useWallet();
  if (isGuestMode) {
    return (
      <StatusLabel
        row={
          isSyncPartner(providerId)
            ? DEMO_PARTNER_HEALTH[providerId]
            : undefined
        }
        now={DEMO_WALLET_NOW_MS}
        sample
      />
    );
  }
  return <LivePartnerStatus providerId={providerId} />;
}

function LivePartnerStatus({ providerId }: { providerId: string }) {
  const [now, setNow] = useState(Date.now);
  const [row, setRow] = useState<PartnerSyncStatusRow | undefined>(() =>
    cachedPartnerSyncRow(cache, providerId, Date.now()),
  );

  useEffect(() => {
    let cancelled = false;
    const refresh = () => {
      const now = Date.now();
      setNow(now);
      if (partnerSyncCacheIsFresh(cache, now)) {
        setRow(cachedPartnerSyncRow(cache, providerId, now));
        return;
      }
      const { client } = getSupabaseClient();
      if (!client) {
        if (!partnerSyncCacheIsFresh(cache, now)) setRow(undefined);
        return;
      }
      void client.rpc('sync_status_v1').then(
        ({ data, error }) => {
          if (cancelled) return;
          if (error) {
            if (!partnerSyncCacheIsFresh(cache, Date.now())) setRow(undefined);
            return;
          }
          const rows = parsePartnerSyncStatusRows(data);
          cache = { at: Date.now(), rows };
          setRow(rows.find((r) => r.partner === providerId));
        },
        () => {
          if (!cancelled && !partnerSyncCacheIsFresh(cache, Date.now()))
            setRow(undefined);
        },
      );
    };
    refresh();
    const timer = setInterval(refresh, 60_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [providerId]);

  return (
    <StatusLabel
      row={row?.partner === providerId ? row : undefined}
      now={now}
    />
  );
}

function StatusLabel({
  row,
  now,
  sample = false,
}: {
  row: PartnerSyncDisplayStatus | undefined;
  now: number;
  sample?: boolean;
}) {
  const { palette } = useWallet();
  const statusLabel = partnerSyncStatusLabel(row, now);
  if (!statusLabel || !row) return null;
  const label = sample ? `Sample · ${statusLabel}` : statusLabel;
  const dotColor =
    row.status === 'operational'
      ? palette.accent
      : row.status === 'degraded'
        ? '#D97706'
        : '#DC2626';
  return (
    <View style={styles.row} accessible accessibilityLabel={label}>
      <View style={[styles.dot, { backgroundColor: dotColor }]} />
      <Text style={[styles.text, { color: palette.dim }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  text: { fontFamily: FONT_FAMILY.regular, fontSize: 12 },
});
