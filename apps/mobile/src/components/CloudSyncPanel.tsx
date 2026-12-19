import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { RefreshIcon } from './Icons';
import { WALLET_CLOUD_NOTICE } from '../data/cloudWallet';
import { useWallet } from '../state/WalletContext';
import { FONT_FAMILY } from '../theme/tokens';
import { formatLastSyncedToCloud } from '../utils/debugLog';

export function formatCloudSyncTimestamp(iso: string | null, nowMs: number = Date.now()): string {
  return formatLastSyncedToCloud(iso, nowMs);
}

export function isMissingMigrationError(error: string | null, code: string | null): boolean {
  if (!error && !code) return false;
  const msg = (error ?? '').toLowerCase();
  return (
    code === 'PGRST202' ||
    code === '42883' ||
    msg.includes('schema cache') ||
    msg.includes('could not find the function') ||
    (msg.includes('wallet_restore') && msg.includes('does not exist'))
  );
}

export function CloudSyncPanel() {
  const { palette, cloudSync } = useWallet();
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const statusMeta = useMemo(() => {
    if (!cloudSync.noticeAccepted) {
      return { label: 'Off', tone: palette.dim, bg: palette.surfaceSoft };
    }
    if (cloudSync.syncing) {
      return { label: 'Syncing', tone: palette.accent, bg: palette.tint };
    }
    if (cloudSync.lastError) {
      return { label: 'Error', tone: palette.warning, bg: palette.warningTint };
    }
    if (cloudSync.conflicts.length > 0) {
      return { label: 'Conflict', tone: palette.warning, bg: palette.warningTint };
    }
    if (cloudSync.pendingCount > 0) {
      return { label: 'Pending', tone: palette.accent, bg: palette.tint };
    }
    return { label: 'Synced', tone: palette.accent, bg: palette.tint };
  }, [
    cloudSync.conflicts.length,
    cloudSync.lastError,
    cloudSync.noticeAccepted,
    cloudSync.pendingCount,
    cloudSync.syncing,
    palette.accent,
    palette.dim,
    palette.surfaceSoft,
    palette.tint,
    palette.warning,
    palette.warningTint,
  ]);

  const missingMigration = isMissingMigrationError(cloudSync.lastError, cloudSync.lastErrorCode);
  const lastSyncedLabel = formatLastSyncedToCloud(cloudSync.lastSyncedAt, nowMs);

  return (
    <View
      style={[
        styles.panel,
        { backgroundColor: palette.surface, borderColor: palette.border },
      ]}
    >
      <View style={styles.headerRow}>
        <Text style={[styles.panelTitle, { color: palette.ink }]}>Cloud sync</Text>
        <View style={[styles.statusBadge, { backgroundColor: statusMeta.bg }]}>
          <Text style={[styles.statusBadgeText, { color: statusMeta.tone }]}>
            {statusMeta.label}
          </Text>
        </View>
      </View>

      <View style={styles.itemRow}>
        <View style={[styles.symbolTile, { backgroundColor: palette.tint }]}>
          {cloudSync.syncing ? (
            <ActivityIndicator size="small" color={palette.accent} />
          ) : (
            <RefreshIcon color={palette.accent} size={18} />
          )}
        </View>
        <View style={styles.itemCenter}>
          <Text style={[styles.itemTitle, { color: palette.ink }]}>
            {cloudSync.noticeAccepted
              ? cloudSync.syncing
                ? 'Syncing wallet…'
                : cloudSync.lastError
                  ? 'Sync needs attention'
                  : 'Automatic cloud sync enabled'
              : 'Keep a cloud copy of your wallet'}
          </Text>
          <Text style={[styles.itemSub, { color: palette.dim }]}>
            {cloudSync.noticeAccepted
              ? cloudSync.pendingCount > 0
                ? `${cloudSync.pendingCount} change${cloudSync.pendingCount === 1 ? '' : 's'} waiting to upload`
                : 'Balances, expiries, tiers, history dates, and settings sync for this signed-in account'
              : WALLET_CLOUD_NOTICE}
          </Text>
        </View>
      </View>

      {/* Diagnostic summary rows */}
      <View style={[styles.statsGrid, { borderTopColor: palette.rule }]}>
        <View style={styles.statRow}>
          <Text style={[styles.statLabel, { color: palette.dim }]}>Last synced</Text>
          <Text style={[styles.statValue, { color: palette.ink }]}>
            {cloudSync.noticeAccepted ? lastSyncedLabel : 'Not enabled'}
          </Text>
        </View>
        <View style={styles.statRow}>
          <Text style={[styles.statLabel, { color: palette.dim }]}>Pending changes</Text>
          <Text style={[styles.statValue, { color: palette.ink }]}>{cloudSync.pendingCount}</Text>
        </View>
        <View style={styles.statRow}>
          <Text style={[styles.statLabel, { color: palette.dim }]}>Conflicts</Text>
          <Text
            style={[
              styles.statValue,
              { color: cloudSync.conflicts.length > 0 ? palette.warning : palette.ink },
            ]}
          >
            {cloudSync.conflicts.length}
          </Text>
        </View>
      </View>

      {cloudSync.lastError ? (
        <View
          style={[
            styles.errorBox,
            { backgroundColor: palette.warningTint, borderColor: palette.warning },
          ]}
        >
          <Text style={[styles.errorTitle, { color: palette.warning }]}>
            {cloudSync.lastErrorCode ? `Sync error (${cloudSync.lastErrorCode})` : 'Sync error'}
          </Text>
          <Text style={[styles.errorText, { color: palette.ink }]}>{cloudSync.lastError}</Text>
          {missingMigration ? (
            <Text style={[styles.errorHint, { color: palette.dim }]}>
              The wallet sync SQL migration has not been applied to your Supabase project yet.
            </Text>
          ) : null}
        </View>
      ) : null}

      <View style={[styles.actionsRow, { borderTopColor: palette.rule }]}>
        <Pressable
          onPress={() => {
            if (cloudSync.noticeAccepted) {
              void cloudSync.syncNow();
            } else {
              void cloudSync.enableCloudSync();
            }
          }}
          disabled={cloudSync.syncing}
          accessibilityRole="button"
          style={[
            styles.actionButton,
            {
              backgroundColor: palette.tint,
              borderColor: palette.accent,
              opacity: cloudSync.syncing ? 0.6 : 1,
            },
          ]}
        >
          <Text style={[styles.actionButtonText, { color: palette.accent }]}>
            {cloudSync.noticeAccepted
              ? cloudSync.syncing
                ? 'Syncing…'
                : cloudSync.lastError
                  ? 'Retry sync'
                  : 'Sync now'
              : 'Enable cloud sync'}
          </Text>
        </Pressable>
      </View>

      {cloudSync.conflicts.map((conflict) => (
        <View
          key={conflict.id}
          style={[styles.conflictCard, { borderTopColor: palette.rule }]}
        >
          <Text style={[styles.itemTitle, { color: palette.warning }]}>
            Conflict: {conflict.title}
          </Text>
          <Text style={[styles.itemSub, { color: palette.dim }]}>{conflict.message}</Text>
          <View style={styles.conflictActions}>
            <Pressable
              onPress={() => {
                void cloudSync.dismissConflict(conflict.id);
              }}
              accessibilityRole="button"
              style={[
                styles.actionButton,
                { backgroundColor: palette.surfaceSoft, borderColor: palette.rule },
              ]}
            >
              <Text style={[styles.actionButtonText, { color: palette.dim }]}>Keep cloud</Text>
            </Pressable>
            <Pressable
              onPress={() => {
                void cloudSync.reapplyConflict(conflict.id);
              }}
              accessibilityRole="button"
              style={[
                styles.actionButton,
                { backgroundColor: palette.tint, borderColor: palette.accent },
              ]}
            >
              <Text style={[styles.actionButtonText, { color: palette.accent }]}>
                Reapply mine
              </Text>
            </Pressable>
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    borderRadius: 21,
    borderWidth: 1,
    padding: 16,
    shadowColor: '#0A1C2E',
    shadowOpacity: 0.05,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 4 },
    elevation: 1,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  panelTitle: {
    fontSize: 17,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: -0.5,
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  statusBadgeText: {
    fontSize: 11.5,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  itemRow: {
    minHeight: 56,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  symbolTile: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemCenter: {
    flex: 1,
    minWidth: 0,
  },
  itemTitle: {
    fontSize: 14.5,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  itemSub: {
    fontSize: 12.5,
    lineHeight: 17,
    marginTop: 2,
  },
  statsGrid: {
    borderTopWidth: 1,
    paddingTop: 10,
    marginTop: 6,
    gap: 6,
  },
  statRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  statLabel: {
    fontSize: 12.5,
  },
  statValue: {
    fontSize: 12.5,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  errorBox: {
    marginTop: 10,
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
    gap: 4,
  },
  errorTitle: {
    fontSize: 12.5,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
  },
  errorText: {
    fontSize: 12,
    lineHeight: 17,
  },
  errorHint: {
    fontSize: 11.5,
    lineHeight: 16,
    marginTop: 2,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 8,
    paddingTop: 12,
    marginTop: 12,
    borderTopWidth: 1,
  },
  actionButton: {
    flex: 1,
    height: 38,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionButtonText: {
    fontSize: 13,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  conflictCard: {
    paddingTop: 12,
    marginTop: 12,
    borderTopWidth: 1,
    gap: 8,
  },
  conflictActions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
});
