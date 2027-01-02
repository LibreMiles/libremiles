import type React from 'react';
import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useWallet } from '../state/WalletContext';
import { FONT_FAMILY } from '../theme/tokens';
import {
  clearDebugEntries,
  type DebugLogEntry,
  getDebugEntries,
  isDebugModeEnabled,
  subscribeDebugLog,
} from '../utils/debugLog';
import { FlaskIcon } from './Icons';

interface DebugDiagnosticsUi {
  visible: boolean;
  open: () => void;
  close: () => void;
}

const DebugDiagnosticsContext = createContext<DebugDiagnosticsUi | null>(null);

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

export function DebugDiagnosticsProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [visible, setVisible] = useState(false);
  const value = useMemo<DebugDiagnosticsUi>(
    () => ({
      visible,
      open: () => setVisible(true),
      close: () => setVisible(false),
    }),
    [visible],
  );
  return (
    <DebugDiagnosticsContext.Provider value={value}>
      {children}
    </DebugDiagnosticsContext.Provider>
  );
}

function useDebugDiagnosticsUi(): DebugDiagnosticsUi {
  const value = useContext(DebugDiagnosticsContext);
  if (!value) {
    throw new Error('Debug diagnostics UI is not available.');
  }
  return value;
}

export function DebugHeaderButton() {
  const enabled = isDebugModeEnabled();
  const { open } = useDebugDiagnosticsUi();
  if (!enabled) return null;

  return (
    <Pressable
      onPress={open}
      accessibilityRole="button"
      accessibilityLabel="Debug diagnostics"
      style={({ pressed }) => [
        styles.headerButton,
        pressed && { opacity: 0.75 },
      ]}
    >
      <FlaskIcon color="#FCD34D" size={18} />
    </Pressable>
  );
}

export function DebugDiagnosticsModal() {
  const enabled = isDebugModeEnabled();
  const { visible, close } = useDebugDiagnosticsUi();
  const { palette } = useWallet();
  const insets = useSafeAreaInsets();

  if (!enabled) return null;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={close}
    >
      <View style={styles.modalRoot}>
        <Pressable
          style={styles.backdrop}
          onPress={close}
          accessibilityRole="button"
          accessibilityLabel="Close debug diagnostics"
        />
        <View
          style={[
            styles.modalCard,
            Platform.OS === 'web' ? styles.modalCardWeb : null,
            {
              backgroundColor: palette.surface,
              borderColor: palette.warning,
              marginTop: Math.max(18, insets.top + 8),
              marginBottom: Math.max(18, insets.bottom + 8),
            },
          ]}
        >
          <View style={styles.modalHeader}>
            <Text style={[styles.panelTitle, { color: palette.ink }]}>
              Debug diagnostics
            </Text>
            <Pressable
              onPress={close}
              accessibilityRole="button"
              accessibilityLabel="Close debug diagnostics"
              style={[
                styles.closeBtn,
                {
                  borderColor: palette.rule,
                  backgroundColor: palette.surfaceSoft,
                },
              ]}
            >
              <Text style={[styles.closeBtnText, { color: palette.ink }]}>
                Close
              </Text>
            </Pressable>
          </View>
          <ScrollView
            style={styles.modalScroll}
            contentContainerStyle={styles.modalScrollContent}
            showsVerticalScrollIndicator
          >
            <DebugDiagnosticsPanel />
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

export function DebugDiagnosticsPanel() {
  const enabled = isDebugModeEnabled();
  const { palette, cloudSync, sessionKind, hydrated } = useWallet();
  const [entries, setEntries] = useState<readonly DebugLogEntry[]>(() =>
    enabled ? getDebugEntries() : [],
  );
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
    <View style={styles.panel}>
      <View style={styles.headerRow}>
        <View style={styles.titleRow}>
          <View
            style={[styles.badge, { backgroundColor: palette.warningTint }]}
          >
            <Text style={[styles.badgeText, { color: palette.warning }]}>
              DEBUG
            </Text>
          </View>
        </View>
        {entries.length > 0 ? (
          <Pressable
            onPress={() => {
              clearDebugEntries();
              setExpandedId(null);
            }}
            accessibilityRole="button"
            style={[
              styles.clearBtn,
              {
                borderColor: palette.rule,
                backgroundColor: palette.surfaceSoft,
              },
            ]}
          >
            <Text style={[styles.clearBtnText, { color: palette.dim }]}>
              Clear
            </Text>
          </Pressable>
        ) : null}
      </View>

      <Text style={[styles.hint, { color: palette.dim }]}>
        Controlled by EXPO_PUBLIC_DEBUG_MODE. Disable before publishing. Tokens,
        passwords, and emails are redacted.
      </Text>

      <View
        style={[
          styles.kvBox,
          { backgroundColor: palette.surfaceSoft, borderColor: palette.rule },
        ]}
      >
        <Text style={[styles.kvLine, { color: palette.ink }]}>
          session={sessionKind} hydrated={String(hydrated)} notice=
          {String(cloudSync.noticeAccepted)}
        </Text>
        <Text style={[styles.kvLine, { color: palette.ink }]}>
          syncing={String(cloudSync.syncing)} pending={cloudSync.pendingCount}{' '}
          conflicts={cloudSync.conflicts.length}
        </Text>
        <Text style={[styles.kvLine, { color: palette.ink }]}>
          lastSynced={cloudSync.lastSyncedAt ?? 'null'}
        </Text>
        <Text
          style={[
            styles.kvLine,
            { color: cloudSync.lastError ? palette.warning : palette.ink },
          ]}
        >
          lastError=
          {cloudSync.lastErrorCode ? `[${cloudSync.lastErrorCode}] ` : ''}
          {cloudSync.lastError ?? 'none'}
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
                  <Text
                    style={[
                      styles.logDetail,
                      {
                        color: palette.dim,
                        backgroundColor: palette.surfaceSoft,
                      },
                    ]}
                  >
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
  headerButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(252, 211, 77, 0.18)',
    borderWidth: 1,
    borderColor: 'rgba(252, 211, 77, 0.7)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalRoot: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(4, 12, 22, 0.62)',
  },
  modalCard: {
    maxHeight: '86%',
    borderRadius: 21,
    borderWidth: 1,
    overflow: 'hidden',
    width: '100%',
  },
  modalCardWeb: {
    maxWidth: 398,
    alignSelf: 'center',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 8,
    gap: 12,
  },
  modalScroll: {
    flexShrink: 1,
  },
  modalScrollContent: {
    paddingHorizontal: 16,
    paddingBottom: 16,
  },
  closeBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
    borderWidth: 1,
  },
  closeBtnText: {
    fontSize: 12,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  panel: {
    paddingTop: 2,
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
    flexShrink: 1,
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
