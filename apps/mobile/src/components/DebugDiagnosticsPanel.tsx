import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useWallet } from '../state/WalletContext';
import { FONT_FAMILY } from '../theme/tokens';
import {
  clearDebugEntries,
  DebugLogEntry,
  getDebugEntries,
  isDebugModeEnabled,
  subscribeDebugLog,
} from '../utils/debugLog';

function formatEntryTime(iso: string): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return iso;
  return date.toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export function DebugDiagnosticsPanel() {
  const enabled = isDebugModeEnabled();
  const { palette, cloudSync, sessionKind, hydrated } = useWallet();
  const [entries, setEntries] = useState<readonly DebugLogEntry[]>(() => (enabled ? getDebugEntries() : []));
  const [expandedId, setExpandedId] = useState<number | null>(null);

  useEffect(() => {
    if (!enabled) return;
    setEntries(getDebugEntries());
    return subscribeDebugLog(() => {
      setEntries(getDebugEntries());
    });
  }, [enabled]);

  if (!enabled) {
    return null;
  }

  return (
    <View
      style={[
        styles.panel,
        { backgroundColor: palette.surface, borderColor: palette.warning },
      ]}
    >
      <View style={styles.headerRow}>
        <View style={styles.titleRow}>
          <Text style={[styles.panelTitle, { color: palette.ink }]}>Debug diagnostics</Text>
          <View style={[styles.badge, { backgroundColor: palette.warningTint }]}>
            <Text style={[styles.badgeText, { color: palette.warning }]}>DEBUG</Text>
          </View>
        </View>
        {entries.length > 0 ? (
          <Pressable
            onPress={() => {
              clearDebugEntries();
              setExpandedId(null);
            }}
            accessibilityRole="button"
            style={[styles.clearBtn, { borderColor: palette.rule, backgroundColor: palette.surfaceSoft }]}
          >
            <Text style={[styles.clearBtnText, { color: palette.dim }]}>Clear</Text>
          </Pressable>
        ) : null}
      </View>

      <Text style={[styles.hint, { color: palette.dim }]}>
        Controlled by EXPO_PUBLIC_DEBUG_MODE. Disable before publishing. Tokens, passwords, and emails are redacted.
      </Text>

      <View style={[styles.kvBox, { backgroundColor: palette.surfaceSoft, borderColor: palette.rule }]}>
        <Text style={[styles.kvLine, { color: palette.ink }]}>
          session={sessionKind} hydrated={String(hydrated)} notice={String(cloudSync.noticeAccepted)}
        </Text>
        <Text style={[styles.kvLine, { color: palette.ink }]}>
          syncing={String(cloudSync.syncing)} pending={cloudSync.pendingCount} conflicts={cloudSync.conflicts.length}
        </Text>
        <Text style={[styles.kvLine, { color: palette.ink }]}>
          lastSynced={cloudSync.lastSyncedAt ?? 'null'}
        </Text>
        <Text style={[styles.kvLine, { color: cloudSync.lastError ? palette.warning : palette.ink }]}>
          lastError={cloudSync.lastErrorCode ? `[${cloudSync.lastErrorCode}] ` : ''}{cloudSync.lastError ?? 'none'}
        </Text>
      </View>

      <Text style={[styles.sectionLabel, { color: palette.dim }]}>
        Recent events & exceptions ({entries.length})
      </Text>

      {entries.length === 0 ? (
        <Text style={[styles.emptyText, { color: palette.dim }]}>
          No debug events captured yet.
        </Text>
      ) : (
        <View style={styles.logList}>
          {entries.map((entry) => {
            const expanded = expandedId === entry.id;
            const levelColor =
              entry.level === 'error'
                ? palette.warning
                : entry.level === 'warn'
                  ? palette.accent
                  : palette.dim;
            return (
              <Pressable
                key={entry.id}
                onPress={() => setExpandedId(expanded ? null : entry.id)}
                accessibilityRole="button"
                style={[styles.logItem, { borderTopColor: palette.rule }]}
              >
                <View style={styles.logTopRow}>
                  <Text style={[styles.logLevel, { color: levelColor }]}>
                    {entry.level.toUpperCase()}
                  </Text>
                  <Text style={[styles.logMeta, { color: palette.dim }]}>
                    {formatEntryTime(entry.timestamp)} · {entry.source}
                    {entry.code ? ` · ${entry.code}` : ''}
                  </Text>
                </View>
                <Text
                  style={[styles.logMessage, { color: palette.ink }]}
                  numberOfLines={expanded ? undefined : 2}
                >
                  {entry.message}
                </Text>
                {expanded && entry.detail ? (
                  <Text style={[styles.logDetail, { color: palette.dim, backgroundColor: palette.surfaceSoft }]}>
                    {entry.detail}
                  </Text>
                ) : null}
              </Pressable>
            );
          })}
        </View>
      )}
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
    marginBottom: 6,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  panelTitle: {
    fontSize: 17,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: -0.5,
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  badgeText: {
    fontSize: 10,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  clearBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
    borderWidth: 1,
  },
  clearBtnText: {
    fontSize: 12,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  hint: {
    fontSize: 11.5,
    lineHeight: 16,
    marginBottom: 10,
  },
  kvBox: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 10,
    gap: 3,
    marginBottom: 12,
  },
  kvLine: {
    fontSize: 11,
    fontFamily: 'Courier',
  },
  sectionLabel: {
    fontSize: 12,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
    marginBottom: 6,
  },
  emptyText: {
    fontSize: 12,
    fontStyle: 'italic',
  },
  logList: {
    gap: 2,
  },
  logItem: {
    paddingTop: 8,
    paddingBottom: 6,
    borderTopWidth: 1,
    gap: 2,
  },
  logTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  logLevel: {
    fontSize: 10.5,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
  },
  logMeta: {
    fontSize: 10.5,
    fontFamily: 'Courier',
    flex: 1,
  },
  logMessage: {
    fontSize: 12,
    lineHeight: 16,
  },
  logDetail: {
    marginTop: 4,
    padding: 8,
    borderRadius: 8,
    fontSize: 10.5,
    lineHeight: 14,
    fontFamily: 'Courier',
  },
});
