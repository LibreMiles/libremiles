import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ContinuousHeader } from '../components/ContinuousHeader';
import { ChevronRightIcon, LinkIcon, SearchIcon } from '../components/Icons';
import { ProviderMark } from '../components/ProviderMark';
import {
  POPULAR_PROVIDERS,
  ProviderCatalogEntry,
  resolveProviderAccountTarget,
} from '../data/providers';
import { openPartnerPortalInAppBrowser } from '../integrations/browserTransport';
import {
  AirIndiaBrowserPilot,
  airIndiaBrowserPilotEnabled,
} from '../integrations/air-india/AirIndiaBrowserPilot';
import {
  IndiGoBrowserPilot,
  indigoBrowserPilotEnabled,
} from '../integrations/indigo/IndiGoBrowserPilot';
import {
  getPartnerIntegration,
  getProviderAutoSyncStatus,
} from '../integrations/registry';
import { useWallet } from '../state/WalletContext';
import { FONT_FAMILY } from '../theme/tokens';
import { formatBalance } from '../utils/format';

interface AddAccountScreenProps {
  onClose: () => void;
}

export function AddAccountScreen({ onClose }: AddAccountScreenProps) {
  const insets = useSafeAreaInsets();
  const { palette, personalAccounts, authUser, sessionKind, settings, setModal, setActiveTab } = useWallet();
  const [query, setQuery] = useState('');
  const [selectedPreview, setSelectedPreview] = useState<ProviderCatalogEntry | null>(null);
  const [browserBusy, setBrowserBusy] = useState(false);
  const [pilotSession, setPilotSession] = useState<{
    providerId: 'air-india' | 'indigo';
    userId: string;
  } | null>(null);
  const [browserNotice, setBrowserNotice] = useState<{
    isError: boolean;
    text: string;
  } | null>(null);

  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const mountedRef = useRef(true);
  const sessionSnapshotRef = useRef({
    sessionKind,
    userId: authUser?.id ?? null,
    personalAccounts,
  });
  sessionSnapshotRef.current = {
    sessionKind,
    userId: authUser?.id ?? null,
    personalAccounts,
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const providers = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return POPULAR_PROVIDERS;
    return POPULAR_PROVIDERS.filter((p) => p.programName.toLowerCase().includes(q));
  }, [query]);

  if (sessionKind !== 'authenticated') {
    return null;
  }

  if (pilotSession && pilotSession.userId === authUser?.id) {
    if (pilotSession.providerId === 'indigo') {
      return (
        <IndiGoBrowserPilot
          ownerId={pilotSession.userId}
          onClose={() => setPilotSession(null)}
          onSynced={() => {
            setActiveTab('wallet');
            onClose();
          }}
        />
      );
    }
    return (
      <AirIndiaBrowserPilot
        ownerId={pilotSession.userId}
        onClose={() => setPilotSession(null)}
        onSynced={() => {
          setActiveTab('wallet');
          onClose();
        }}
      />
    );
  }

  const target = selectedPreview
    ? resolveProviderAccountTarget(personalAccounts, selectedPreview.id)
    : null;
  const selectedIntegration = selectedPreview
    ? getPartnerIntegration(selectedPreview.id)
    : undefined;
  const selectedSyncStatus = selectedPreview
    ? getProviderAutoSyncStatus(selectedPreview.id)
    : null;
  const showAirIndiaConnect = airIndiaBrowserPilotEnabled && selectedPreview?.id === 'air-india' && authUser;
  const showIndiGoConnect = indigoBrowserPilotEnabled && selectedPreview?.id === 'indigo' && authUser;

  const handleSelectProvider = (provider: ProviderCatalogEntry) => {
    setSelectedPreview(provider);
    setBrowserNotice(null);
    scrollRef.current?.scrollTo({ y: 0, animated: true });
  };

  const handleOpenOfficialPortal = async (provider: ProviderCatalogEntry) => {
    const capturedUserId = authUser?.id ?? null;
    const integration = getPartnerIntegration(provider.id);
    if (browserBusy || !integration || !capturedUserId) return;
    setBrowserBusy(true);
    setBrowserNotice(null);
    try {
      const result = await openPartnerPortalInAppBrowser(provider.id, sessionKind);
      const current = sessionSnapshotRef.current;
      if (
        !mountedRef.current ||
        current.sessionKind !== 'authenticated' ||
        current.userId !== capturedUserId
      ) {
        return;
      }

      setBrowserNotice({ isError: !result.ok, text: result.message });
    } finally {
      if (mountedRef.current) {
        setBrowserBusy(false);
      }
    }
  };

  const openManualForProvider = (provider: ProviderCatalogEntry, existingAccountId?: string) => {
    if (existingAccountId) {
      setModal({
        type: 'manual',
        accountId: existingAccountId,
      });
      return;
    }

    setModal({
      type: 'manual',
      prefillProgram: provider.programName,
      prefillProviderId: provider.id,
      prefillCategory: provider.category,
      prefillUnit: provider.defaultUnit,
    });
  };

  const trimmedQuery = query.trim();

  return (
    <ScrollView
      ref={scrollRef}
      style={[styles.container, { backgroundColor: palette.bg }]}
      contentContainerStyle={{ paddingBottom: Math.max(32, insets.bottom + 24) }}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      <ContinuousHeader
        topInset={insets.top}
        title="Add account"
        subtitle={selectedPreview ? 'Connect your rewards account.' : 'Choose a rewards program to check availability.'}
        backLabel="Back"
        onBack={selectedPreview ? () => { setSelectedPreview(null); setBrowserNotice(null); } : onClose}
        compactBottom
      />

      <View style={styles.body}>
        {!selectedPreview && <View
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
          {query.length > 0 && (
            <Pressable
              onPress={() => setQuery('')}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              style={styles.clearSearchBtn}
            >
              <Text style={[styles.clearSearchText, { color: palette.accent }]}>Clear</Text>
            </Pressable>
          )}
        </View>}

        {selectedPreview && target && selectedSyncStatus && (
          <View
            style={[
              styles.previewCard,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            <View style={styles.previewHead}>
              <ProviderMark providerId={selectedPreview.id} size={36} />
              <View style={styles.previewHeadText}>
                <Text style={[styles.previewTitle, { color: palette.ink }]}>
                  {selectedPreview.programName}
                </Text>
                <View style={styles.previewStatusRow}>
                  <View
                    style={[
                      styles.statusPill,
                      {
                        backgroundColor: selectedSyncStatus.supported
                          ? palette.tint
                          : palette.surfaceSoft,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.statusPillText,
                        {
                          color: selectedSyncStatus.supported
                            ? palette.accent
                            : palette.dim,
                        },
                      ]}
                    >
                      {selectedSyncStatus.label}
                    </Text>
                  </View>
                </View>
              </View>
            </View>

            <Text style={[styles.previewBody, { color: palette.dim }]}>
              {showAirIndiaConnect
                ? 'Sign in to Air India to update your Maharaja Points.'
                : showIndiGoConnect
                ? 'Sign in to IndiGo to check your IndiGo BluChips balance.'
                : selectedIntegration
                ? selectedIntegration.loginEntry.accountInstructions
                : 'Add or update this balance manually on this device.'}
            </Text>

            {target.status === 'single' && (
              <Text style={[styles.existingHint, { color: palette.accent }]}>
                Saved account: {formatBalance(target.account.balance, settings.hideBalances)}{' '}
                {target.account.unit}. Updating keeps this entry without duplicating it.
              </Text>
            )}

            {browserNotice && (
              <View
                accessibilityLiveRegion="polite"
                style={[
                  styles.noticeBanner,
                  {
                    backgroundColor: browserNotice.isError ? palette.warningTint : palette.surfaceSoft,
                    borderColor: palette.border,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.noticeBannerText,
                    { color: browserNotice.isError ? palette.warning : palette.dim },
                  ]}
                >
                  {browserNotice.text}
                </Text>
              </View>
            )}

            {showAirIndiaConnect ? (
              <Pressable
                onPress={() => setPilotSession({ providerId: 'air-india', userId: showAirIndiaConnect.id })}
                accessibilityRole="button"
                style={[styles.primaryBtn, { backgroundColor: palette.accentButton }]}
              >
                <Text style={[styles.primaryBtnText, { color: palette.accentButtonText }]}>
                  Connect Air India
                </Text>
              </Pressable>
            ) : showIndiGoConnect ? (
              <Pressable
                onPress={() => setPilotSession({ providerId: 'indigo', userId: showIndiGoConnect.id })}
                accessibilityRole="button"
                style={[styles.primaryBtn, { backgroundColor: palette.accentButton }]}
              >
                <Text style={[styles.primaryBtnText, { color: palette.accentButtonText }]}>
                  Connect IndiGo
                </Text>
              </Pressable>
            ) : selectedIntegration ? (
              <Pressable
                onPress={() => {
                  void handleOpenOfficialPortal(selectedPreview);
                }}
                disabled={browserBusy}
                accessibilityRole="button"
                accessibilityLabel={`Open ${selectedPreview.programName} website`}
                accessibilityState={{ disabled: browserBusy, busy: browserBusy }}
                style={({ pressed }) => [
                  styles.primaryBtn,
                  { backgroundColor: palette.accentButton },
                  browserBusy && { opacity: 0.7 },
                  !browserBusy && pressed && { opacity: 0.88 },
                ]}
              >
                {browserBusy ? (
                  <ActivityIndicator size="small" color={palette.accentButtonText} />
                ) : (
                  <LinkIcon color={palette.accentButtonText} size={16} />
                )}
                <Text style={[styles.primaryBtnText, { color: palette.accentButtonText }]}>
                  {browserBusy ? 'Opening website…' : 'Open official website'}
                </Text>
              </Pressable>
            ) : null}

            {target.status === 'multiple' ? (
              <View style={styles.multipleList}>
                <Text style={[styles.multiplePrompt, { color: palette.ink }]}>
                  You have {target.accounts.length} {selectedPreview.programName} accounts. Select
                  one to update manually:
                </Text>
                {target.accounts.map((acc) => (
                  <Pressable
                    key={acc.id}
                    onPress={() => openManualForProvider(selectedPreview, acc.id)}
                    accessibilityRole="button"
                    accessibilityLabel={`Update ${acc.programName}`}
                    style={({ pressed }) => [
                      styles.accountPickRow,
                      { backgroundColor: palette.surfaceSoft, borderColor: palette.rule },
                      pressed && { opacity: 0.8 },
                    ]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.accountPickTitle, { color: palette.ink }]}>
                        {acc.programName}
                      </Text>
                      <Text style={[styles.accountPickSub, { color: palette.dim }]}>
                        {formatBalance(acc.balance, settings.hideBalances)} {acc.unit} ·{' '}
                        {acc.statusText}
                      </Text>
                    </View>
                    <ChevronRightIcon color={palette.accent} size={16} />
                  </Pressable>
                ))}
                <Pressable
                  onPress={() => openManualForProvider(selectedPreview)}
                  accessibilityRole="button"
                  accessibilityLabel={`Add another ${selectedPreview.programName} manually`}
                  style={({ pressed }) => [styles.quietFallbackBtn, pressed && { opacity: 0.72 }]}
                >
                  <Text style={[styles.quietFallbackText, { color: palette.accent }]}>
                    Add another {selectedPreview.programName} manually
                  </Text>
                </Pressable>
              </View>
            ) : (
              <Pressable
                onPress={() =>
                  openManualForProvider(
                    selectedPreview,
                    target.status === 'single' ? target.account.id : undefined
                  )
                }
                accessibilityRole="button"
                accessibilityLabel={
                  target.status === 'single'
                    ? `Update saved ${selectedPreview.programName} manually`
                    : `Enter ${selectedPreview.programName} balance manually`
                }
                style={({ pressed }) => [
                  styles.quietFallbackBtn,
                  pressed && { opacity: 0.78 },
                ]}
              >
                <Text style={[styles.quietFallbackText, { color: palette.dim }]}>
                  {target.status === 'single'
                    ? 'Update saved balance manually'
                    : 'Enter balance manually'}
                </Text>
              </Pressable>
            )}
          </View>
        )}

        {!selectedPreview && <View
          style={[
            styles.panel,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <Text style={[styles.panelTitle, { color: palette.ink }]}>Popular providers</Text>

          {providers.length === 0 ? (
            <View style={styles.emptySearchBox}>
              <Text style={[styles.emptySearchTitle, { color: palette.ink }]}>
                No matching providers
              </Text>
              <Text style={[styles.emptySearchSub, { color: palette.dim }]}>
                If your program is not listed, you can still keep it as a custom program.
              </Text>
              <Pressable
                onPress={() =>
                  setModal({
                    type: 'manual',
                    prefillProgram: trimmedQuery || undefined,
                  })
                }
                accessibilityRole="button"
                accessibilityLabel={
                  trimmedQuery ? `Add ${trimmedQuery} manually` : 'Add custom program manually'
                }
                style={({ pressed }) => [styles.quietFallbackBtn, pressed && { opacity: 0.72 }]}
              >
                <Text style={[styles.quietFallbackText, { color: palette.accent }]}>
                  {trimmedQuery
                    ? `Add "${trimmedQuery}" as a custom program`
                    : 'Add custom program manually'}
                </Text>
              </Pressable>
            </View>
          ) : (
            providers.map((provider, idx) => {
              const available =
                provider.id === 'air-india' || (indigoBrowserPilotEnabled && provider.id === 'indigo');
              const syncStatus = getProviderAutoSyncStatus(provider.id);
              return (
                <Pressable
                  key={provider.id}
                  onPress={() => handleSelectProvider(provider)}
                  disabled={!available}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: !available }}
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
                    <Text
                      style={[
                        styles.rowSub,
                        {
                          color: syncStatus.supported ? palette.accent : palette.dim,
                          fontFamily: syncStatus.supported
                            ? FONT_FAMILY.semiBold
                            : FONT_FAMILY.regular,
                        },
                      ]}
                    >
                      {available ? syncStatus.label : 'Coming soon'}
                    </Text>
                  </View>
                  {available && <ChevronRightIcon color={palette.dim} size={16} />}
                </Pressable>
              );
            })
          )}
        </View>}

        {!selectedPreview && <Pressable
          onPress={() => setModal({ type: 'manual' })}
          accessibilityRole="button"
          accessibilityLabel="Add custom program manually"
          style={({ pressed }) => [styles.footerFallback, pressed && { opacity: 0.72 }]}
        >
          <Text style={[styles.footerFallbackText, { color: palette.dim }]}>
            Program not listed?{' '}
            <Text style={[styles.footerFallbackLink, { color: palette.accent }]}>
              Add custom program manually
            </Text>
          </Text>
        </Pressable>}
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
    minHeight: 48,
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
    paddingVertical: 10,
  },
  clearSearchBtn: {
    minHeight: 36,
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  clearSearchText: {
    fontSize: 13,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  previewCard: {
    borderRadius: 21,
    borderWidth: 1,
    padding: 16,
    gap: 11,
  },
  previewHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  previewHeadText: {
    flex: 1,
    minWidth: 0,
    gap: 5,
  },
  previewTitle: {
    fontSize: 15.5,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  previewStatusRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
  },
  statusPill: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  statusPillText: {
    fontSize: 12,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  previewBody: {
    fontSize: 13,
    lineHeight: 19,
  },
  existingHint: {
    fontSize: 12.5,
    lineHeight: 18,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  noticeBanner: {
    borderRadius: 13,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  noticeBannerText: {
    fontSize: 12.5,
    lineHeight: 18,
    fontFamily: FONT_FAMILY.medium,
  },
  primaryBtn: {
    minHeight: 46,
    borderRadius: 23,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingHorizontal: 16,
  },
  primaryBtnText: {
    fontSize: 14,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  quietFallbackBtn: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
  },
  quietFallbackText: {
    fontSize: 13.5,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  multipleList: {
    gap: 8,
    marginTop: 2,
  },
  multiplePrompt: {
    fontSize: 12.5,
    lineHeight: 18,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  accountPickRow: {
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  accountPickTitle: {
    fontSize: 13.5,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  accountPickSub: {
    fontSize: 12,
    marginTop: 2,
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
    minWidth: 0,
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
  emptySearchBox: {
    paddingVertical: 12,
    gap: 6,
    alignItems: 'flex-start',
  },
  emptySearchTitle: {
    fontSize: 14.5,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  emptySearchSub: {
    fontSize: 13,
    lineHeight: 19,
  },
  footerFallback: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  footerFallbackText: {
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
  },
  footerFallbackLink: {
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
});
