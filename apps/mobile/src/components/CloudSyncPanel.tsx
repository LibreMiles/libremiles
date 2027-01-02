import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { InfoIcon, RefreshIcon } from './Icons';
import { WALLET_CLOUD_NOTICE } from '../data/cloudWallet';
import { useWallet } from '../state/WalletContext';
import { FONT_FAMILY } from '../theme/tokens';
import { formatLastSyncedToCloud, isDebugModeEnabled } from '../utils/debugLog';

export function formatCloudSyncTimestamp(
  iso: string | null,
  nowMs: number = Date.now(),
): string {
  return formatLastSyncedToCloud(iso, nowMs);
}

export function isMissingMigrationError(
  error: string | null,
  code: string | null,
): boolean {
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
  const debugEnabled = isDebugModeEnabled();
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const statusMeta = useMemo(() => {
    if (cloudSync.syncing) {
      return { label: 'Syncing', tone: palette.accent, bg: palette.tint };
    }
    if (cloudSync.lastError) {
      return { label: 'Error', tone: palette.warning, bg: palette.warningTint };
    }
    if (cloudSync.conflicts.length > 0) {
      return {
        label: 'Conflict',
        tone: palette.warning,
        bg: palette.warningTint,
      };
    }
    if (cloudSync.pendingCount > 0) {
      return { label: 'Pending', tone: palette.accent, bg: palette.tint };
    }
    if (cloudSync.lastSyncedAt) {
      return { label: 'Synced', tone: palette.accent, bg: palette.tint };
    }
    return { label: 'Syncing', tone: palette.accent, bg: palette.tint };
  }, [
    cloudSync.conflicts.length,
    cloudSync.lastError,
    cloudSync.lastSyncedAt,
    cloudSync.pendingCount,
    cloudSync.syncing,
    palette.accent,
    palette.tint,
    palette.warning,
    palette.warningTint,
  ]);

  const missingMigration = isMissingMigrationError(
    cloudSync.lastError,
    cloudSync.lastErrorCode,
  );
  const lastSyncedLabel = formatLastSyncedToCloud(
    cloudSync.lastSyncedAt,
    nowMs,
  );

  const openInfoPopup = () => {
    Alert.alert('About cloud sync', WALLET_CLOUD_NOTICE, [{ text: 'OK' }]);
  };

  return (
    <View
      style={[
        styles.panel,
        { backgroundColor: palette.surface, borderColor: palette.border },
      ]}
    >
      <View style={styles.headerRow}>
        <View style={styles.titleRow}>
          <Text style={[styles.panelTitle, { color: palette.ink }]}>
            Cloud sync
          </Text>
          <Pressable
            onPress={openInfoPopup}
            accessibilityRole="button"
            accessibilityLabel="About cloud sync"
            hitSlop={10}
            style={({ pressed }) => [
              styles.infoBtn,
              pressed && { opacity: 0.6 },
            ]}
          >
            <InfoIcon color={palette.dim} size={15} />
          </Pressable>
        </View>
        <View style={[styles.statusBadge, { backgroundColor: statusMeta.bg }]}>
          <Text style={[styles.statusBadgeText, { color: statusMeta.tone }]}>
            {statusMeta.label}
          </Text>
        </View>
      </View>

      <View style={styles.statusRow}>
        <View style={[styles.symbolTile, { backgroundColor: palette.tint }]}>
          {cloudSync.syncing ? (
            <ActivityIndicator size="small" color={palette.accent} />
          ) : (
            <RefreshIcon color={palette.accent} size={15} />
          )}
        </View>
        <View style={styles.itemCenter}>
          <Text
            style={[styles.itemTitle, { color: palette.ink }]}
            numberOfLines={1}
          >
            {cloudSync.syncing
              ? 'Syncing to cloud…'
              : cloudSync.lastError
                ? 'Could not sync to cloud'
                : lastSyncedLabel}
          </Text>
          {cloudSync.pendingCount > 0 ? (
            <Text
              style={[styles.itemSub, { color: palette.dim }]}
              numberOfLines={1}
            >
              {cloudSync.pendingCount} change
              {cloudSync.pendingCount === 1 ? '' : 's'} waiting to upload
            </Text>
          ) : cloudSync.lastError && cloudSync.lastSyncedAt ? (
            <Text
              style={[styles.itemSub, { color: palette.dim }]}
              numberOfLines={1}
            >
              {lastSyncedLabel}
            </Text>
          ) : null}
        </View>
        <Pressable
          onPress={() => {
            void cloudSync.syncNow();
          }}
          disabled={cloudSync.syncing}
          accessibilityRole="button"
          style={[
            styles.syncButton,
            {
              backgroundColor: palette.tint,
              borderColor: palette.accent,
              opacity: cloudSync.syncing ? 0.6 : 1,
            },
          ]}
        >
          <Text style={[styles.syncButtonText, { color: palette.accent }]}>
            {cloudSync.syncing
              ? 'Syncing…'
              : cloudSync.lastError
                ? 'Retry'
                : 'Sync now'}
          </Text>
        </Pressable>
      </View>

      {cloudSync.lastError ? (
        <View
          style={[
            styles.errorBox,
            {
              backgroundColor: palette.warningTint,
              borderColor: palette.warning,
            },
          ]}
        >
          <Text style={[styles.errorTitle, { color: palette.warning }]}>
            {debugEnabled && cloudSync.lastErrorCode
              ? `Sync error (${cloudSync.lastErrorCode})`
              : 'Sync error'}
          </Text>
          <Text style={[styles.errorText, { color: palette.ink }]}>
            {debugEnabled
              ? cloudSync.lastError
              : 'Your changes are saved on this device and will sync automatically when available.'}
          </Text>
          {debugEnabled && missingMigration ? (
            <Text style={[styles.errorHint, { color: palette.dim }]}>
              The wallet sync SQL migration has not been applied to your
              Supabase project yet.
            </Text>
          ) : null}
        </View>
      ) : null}

      {cloudSync.conflicts.map((conflict) => (
        <View
          key={conflict.id}
          style={[styles.conflictCard, { borderTopColor: palette.rule }]}
        >
          <Text style={[styles.itemTitle, { color: palette.warning }]}>
            Conflict: {conflict.title}
          </Text>
          <Text style={[styles.itemSub, { color: palette.dim }]}>
            {conflict.message}
          </Text>
          <View style={styles.conflictActions}>
            <Pressable
              onPress={() => {
                void cloudSync.dismissConflict(conflict.id);
              }}
              accessibilityRole="button"
              style={[
                styles.actionButton,
                {
                  backgroundColor: palette.surfaceSoft,
                  borderColor: palette.rule,
                },
              ]}
            >
              <Text style={[styles.actionButtonText, { color: palette.dim }]}>
                {conflict.kind === 'partner_already_connected'
                  ? 'Dismiss'
                  : 'Keep cloud'}
              </Text>
            </Pressable>
            {conflict.kind !== 'partner_already_connected' ? (
              <Pressable
                onPress={() => {
                  void cloudSync.reapplyConflict(conflict.id);
                }}
                accessibilityRole="button"
                style={[
                  styles.actionButton,
                  {
                    backgroundColor: palette.tint,
                    borderColor: palette.accent,
                  },
                ]}
              >
                <Text
                  style={[styles.actionButtonText, { color: palette.accent }]}
                >
                  Reapply mine
                </Text>
              </Pressable>
            ) : null}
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
    paddingHorizontal: 12,
    paddingVertical: 10,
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
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  infoBtn: {
    padding: 1,
  },
  panelTitle: {
    fontSize: 17,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: -0.5,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  statusBadgeText: {
    fontSize: 11,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  symbolTile: {
    width: 28,
    height: 28,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemCenter: {
    flex: 1,
    minWidth: 0,
  },
  itemTitle: {
    fontSize: 13,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  itemSub: {
    fontSize: 11.5,
    lineHeight: 15,
    marginTop: 1,
  },
  errorBox: {
    marginTop: 8,
    padding: 8,
    borderRadius: 10,
    borderWidth: 1,
    gap: 3,
  },
  errorTitle: {
    fontSize: 12,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
  },
  errorText: {
    fontSize: 11.5,
    lineHeight: 16,
  },
  errorHint: {
    fontSize: 11,
    lineHeight: 15,
    marginTop: 1,
  },
  syncButton: {
    height: 30,
    paddingHorizontal: 10,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  syncButtonText: {
    fontSize: 12,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  actionButton: {
    flex: 1,
    height: 32,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionButtonText: {
    fontSize: 12.5,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  conflictCard: {
    paddingTop: 8,
    marginTop: 8,
    borderTopWidth: 1,
    gap: 6,
  },
  conflictActions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 2,
  },
});
