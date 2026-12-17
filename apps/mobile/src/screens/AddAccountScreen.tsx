import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ContinuousHeader } from '../components/ContinuousHeader';
import { ChevronRightIcon, InfoIcon, PlusIcon, SearchIcon } from '../components/Icons';
import { ProviderMark } from '../components/ProviderMark';
import { POPULAR_PROVIDERS, PopularProviderOption } from '../data/fixtures';
import { useWallet } from '../state/WalletContext';
import { FONT_FAMILY } from '../theme/tokens';

interface AddAccountScreenProps {
  onClose: () => void;
}

export function AddAccountScreen({ onClose }: AddAccountScreenProps) {
  const insets = useSafeAreaInsets();
  const { palette, setModal } = useWallet();
  const [query, setQuery] = useState('');
  const [selectedPreview, setSelectedPreview] = useState<PopularProviderOption | null>(null);

  const providers = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return POPULAR_PROVIDERS;
    return POPULAR_PROVIDERS.filter((p) => p.programName.toLowerCase().includes(q));
  }, [query]);

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: palette.bg }]}
      contentContainerStyle={{ paddingBottom: Math.max(32, insets.bottom + 24) }}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      <ContinuousHeader
        topInset={insets.top}
        title="Add account"
        backLabel="Back"
        onBack={onClose}
        compactBottom
      />

      <View style={styles.body}>
        <View
          style={[
            styles.searchBar,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <SearchIcon color={palette.dim} size={18} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search providers"
            placeholderTextColor={palette.dim}
            style={[styles.searchInput, { color: palette.ink }]}
            accessibilityLabel="Search providers"
          />
        </View>

        {selectedPreview && (
          <View
            style={[
              styles.previewCard,
              { backgroundColor: palette.tint, borderColor: palette.border },
            ]}
          >
            <View style={styles.previewRow}>
              <InfoIcon color={palette.accent} size={18} />
              <Text style={[styles.previewTitle, { color: palette.accent }]}>
                {selectedPreview.programName} sync is not connected in this milestone
              </Text>
            </View>
            <Text style={[styles.previewBody, { color: palette.ink }]}>
              No live provider login or external sync runs in Milestone 1. You can add your{' '}
              {selectedPreview.programName} balance manually right now and edit it anytime.
            </Text>
            <Pressable
              onPress={() =>
                setModal({
                  type: 'manual',
                  prefillProgram: selectedPreview.programName,
                  prefillProviderId: selectedPreview.id,
                  prefillCategory: selectedPreview.category,
                  prefillUnit: selectedPreview.defaultUnit,
                })
              }
              style={[styles.previewBtn, { backgroundColor: palette.accentButton }]}
            >
              <Text style={[styles.previewBtnText, { color: palette.accentButtonText }]}>
                Add {selectedPreview.programName} manually
              </Text>
            </Pressable>
          </View>
        )}

        <View
          style={[
            styles.panel,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <Text style={[styles.panelTitle, { color: palette.ink }]}>Popular providers</Text>

          {providers.map((provider, idx) => (
            <Pressable
              key={provider.id}
              onPress={() => setSelectedPreview(provider)}
              accessibilityRole="button"
              style={({ pressed }) => [
                styles.row,
                idx > 0 && { borderTopWidth: 1, borderTopColor: palette.rule },
                pressed && { opacity: 0.72 },
              ]}
            >
              <ProviderMark providerId={provider.id} size={38} />
              <View style={styles.rowCenter}>
                <Text style={[styles.rowTitle, { color: palette.ink }]}>
                  {provider.programName}
                </Text>
                {provider.subtitle ? (
                  <Text style={[styles.rowSub, { color: palette.dim }]}>
                    {provider.subtitle}
                  </Text>
                ) : null}
              </View>
              <ChevronRightIcon color={palette.dim} size={16} />
            </Pressable>
          ))}
        </View>

        <Pressable
          onPress={() => setModal({ type: 'manual' })}
          accessibilityRole="button"
          accessibilityLabel="Add manually"
          style={({ pressed }) => [
            styles.manualBtn,
            { backgroundColor: palette.tint },
            pressed && { opacity: 0.85 },
          ]}
        >
          <Text style={[styles.manualBtnText, { color: palette.accent }]}>Add manually</Text>
          <PlusIcon color={palette.accent} size={17} />
        </Pressable>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  body: {
    paddingHorizontal: 18,
    marginTop: -20,
    gap: 14,
  },
  searchBar: {
    height: 48,
    borderRadius: 18,
    borderWidth: 1,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    fontFamily: FONT_FAMILY.regular,
  },
  previewCard: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 15,
    gap: 9,
  },
  previewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  previewTitle: {
    flex: 1,
    fontSize: 14,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
  },
  previewBody: {
    fontSize: 13,
    lineHeight: 19,
  },
  previewBtn: {
    minHeight: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
    paddingHorizontal: 14,
  },
  previewBtnText: {
    fontSize: 13.5,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  panel: {
    borderRadius: 21,
    borderWidth: 1,
    padding: 16,
  },
  panelTitle: {
    fontSize: 17,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: -0.5,
    marginBottom: 8,
  },
  row: {
    minHeight: 58,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  rowCenter: {
    flex: 1,
  },
  rowTitle: {
    fontSize: 14.5,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  rowSub: {
    fontSize: 12,
    marginTop: 2,
  },
  manualBtn: {
    height: 48,
    borderRadius: 24,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  manualBtnText: {
    fontSize: 14.5,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
});
