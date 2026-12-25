import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { PartnerSyncResult } from '../loyalty-accounts/partnerSyncResult';
import { useWallet } from '../state/WalletContext';

export function PartnerSyncResultModal({
  result,
  onDone,
  onRetry,
}: {
  result: PartnerSyncResult | null;
  onDone: () => void;
  onRetry?: () => void;
}) {
  const { palette } = useWallet();
  const insets = useSafeAreaInsets();
  if (!result) return null;

  return (
    <View
      accessibilityViewIsModal
      style={[
        styles.root,
        { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 },
      ]}
    >
      <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.border }]}>
        <Text style={[styles.kicker, { color: result.ok ? palette.accent : palette.warning }]}>
          {result.ok ? 'Success' : 'Not updated'}
        </Text>
        <Text style={[styles.title, { color: palette.ink }]}>{result.title}</Text>
        <Text style={[styles.program, { color: palette.ink }]}>{result.programName}</Text>
        <Text style={[styles.message, { color: palette.ink }]}>{result.message}</Text>
        {result.fields.length > 0 ? (
          <View style={[styles.fields, { backgroundColor: palette.surfaceSoft }]}>
            {result.fields.map((field) => (
              <View key={field.label} style={styles.fieldRow}>
                <Text style={[styles.fieldLabel, { color: palette.ink }]}>{field.label}</Text>
                <Text style={[styles.fieldValue, { color: palette.ink }]}>{field.value}</Text>
              </View>
            ))}
          </View>
        ) : null}
        {!result.ok && onRetry ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Retry partner sync"
            onPress={onRetry}
            style={[styles.primary, { backgroundColor: palette.accentButton }]}
          >
            <Text style={[styles.primaryText, { color: palette.accentButtonText }]}>Try again</Text>
          </Pressable>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={result.ok ? 'Done' : 'Close sync result'}
          onPress={onDone}
          style={[
            result.ok ? styles.primary : styles.secondary,
            result.ok
              ? { backgroundColor: palette.accentButton }
              : { borderColor: palette.border, backgroundColor: palette.surfaceSoft },
          ]}
        >
          <Text style={[styles.primaryText, { color: result.ok ? palette.accentButtonText : palette.ink }]}>
            {result.ok ? 'Done' : 'Close'}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    ...StyleSheet.absoluteFill,
    justifyContent: 'center',
    paddingHorizontal: 20,
    backgroundColor: 'rgba(15, 23, 32, 0.45)',
  },
  card: {
    borderRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 20,
    gap: 10,
  },
  kicker: { fontSize: 13, fontWeight: '700', letterSpacing: 0.3 },
  title: { fontSize: 22, fontWeight: '700' },
  program: { fontSize: 16, fontWeight: '600' },
  message: { fontSize: 15, lineHeight: 21 },
  fields: { borderRadius: 16, padding: 14, gap: 10, marginTop: 4 },
  fieldRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  fieldLabel: { fontSize: 14, opacity: 0.72 },
  fieldValue: { fontSize: 15, fontWeight: '600', flexShrink: 1, textAlign: 'right' },
  primary: {
    minHeight: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
  },
  secondary: {
    minHeight: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
  },
  primaryText: { fontSize: 16, fontWeight: '600' },
});
