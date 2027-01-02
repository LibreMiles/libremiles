import {
  EmiratesBrowserPilot,
  emiratesBrowserPilotEnabled,
} from '../loyalty-accounts/emirates/EmiratesBrowserPilot';
import {
  BritishAirwaysBrowserPilot,
  britishAirwaysBrowserPilotEnabled,
} from '../loyalty-accounts/british-airways/BritishAirwaysBrowserPilot';
import type React from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Platform,
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAndroidBack } from '../components/useAndroidBack';
import { ContinuousHeader } from '../components/ContinuousHeader';
import { FilterIcon, LinkIcon, SearchIcon } from '../components/Icons';
import {
  WalletSyncStatusIcon,
  walletSyncStatusTextColor,
} from '../components/WalletSyncStatusIcon';
import { ProviderMark } from '../components/ProviderMark';
import { TierBadge } from '../components/TierBadge';
import { PartnerSyncStatusLine } from '../components/PartnerSyncStatusLine';
import {
  POPULAR_PROVIDERS,
  type ProviderCatalogEntry,
  resolveProviderAccountTarget,
} from '../data/providers';
import {
  manualEntryForProvider,
  supportsManualWallet,
  addAccountDirectory,
  type SetupFilter,
} from '../data/addAccountDirectory';
import { openPartnerPortalInAppBrowser } from '../loyalty-accounts/browserTransport';
import {
  AirIndiaBrowserPilot,
  airIndiaBrowserPilotEnabled,
} from '../loyalty-accounts/air-india/AirIndiaBrowserPilot';
import {
  IndiGoBrowserPilot,
  indigoBrowserPilotEnabled,
} from '../loyalty-accounts/indigo/IndiGoBrowserPilot';
import {
  AccorBrowserPilot,
  accorBrowserPilotEnabled,
} from '../loyalty-accounts/accor/AccorBrowserPilot';
import {
  MarriottBrowserPilot,
  marriottBrowserPilotEnabled,
} from '../loyalty-accounts/marriott/MarriottBrowserPilot';
import {
  KrisFlyerBrowserPilot,
  krisflyerBrowserPilotEnabled,
} from '../loyalty-accounts/singapore-airlines/KrisFlyerBrowserPilot';
import {
  QatarBrowserPilot,
  qatarBrowserPilotEnabled,
} from '../loyalty-accounts/qatar-airways/QatarBrowserPilot';
import {
  VirginAtlanticBrowserPilot,
  virginAtlanticBrowserPilotEnabled,
} from '../loyalty-accounts/virgin-atlantic/VirginAtlanticBrowserPilot';
import {
  getPartnerIntegration,
  supportsPartnerSetup,
} from '../loyalty-accounts/registry';
import type { PartnerSyncAttempt } from '../observability/syncStatusEmit';
import { useWalletRefreshControl } from '../components/useWalletRefreshControl';
import { useWallet } from '../state/WalletContext';
import { FONT_FAMILY } from '../theme/tokens';
import type { ProviderId } from '../types/wallet';
import { formatBalance, getWalletSyncStatus } from '../utils/format';

type PilotProvider =
  | 'air-india'
  | 'indigo'
  | 'accor'
  | 'marriott'
  | 'singapore-airlines'
  | 'qatar-airways'
  | 'virgin-atlantic'
  | 'emirates'
  | 'british-airways';

const supportsPilot = (providerId: ProviderId) =>
  Platform.OS === 'android'
    ? (
        {
          'air-india': airIndiaBrowserPilotEnabled,
          indigo: indigoBrowserPilotEnabled,
          accor: accorBrowserPilotEnabled,
          marriott: marriottBrowserPilotEnabled,
          'singapore-airlines': krisflyerBrowserPilotEnabled,
          'qatar-airways': qatarBrowserPilotEnabled,
          'virgin-atlantic': virginAtlanticBrowserPilotEnabled,
          emirates: emiratesBrowserPilotEnabled,
          'british-airways': britishAirwaysBrowserPilotEnabled,
        } as Partial<Record<ProviderId, boolean>>
      )[providerId] === true
    : supportsPartnerSetup(providerId, Platform.OS);
const setupLabels: Record<SetupFilter, string> = {
  available: 'Available to add',
  connected: 'Connected',
  planned: 'Coming soon',
};

function addAccountFilterLabel(availability: SetupFilter): string {
  return availability === 'available' ? 'Filter' : setupLabels[availability];
}

interface AddAccountScreenProps {
  onClose: () => void;
  initialProviderId?: ProviderCatalogEntry['id'];
}

export function AddAccountScreen({
  onClose,
  initialProviderId,
}: AddAccountScreenProps) {
  const insets = useSafeAreaInsets();
  const {
    palette,
    personalAccounts,
    authUser,
    sessionKind,
    setModal,
    setActiveTab,
    beginPartnerSyncAttempt,
  } = useWallet();
  const refreshControl = useWalletRefreshControl(insets.top);
  const [query, setQuery] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [availability, setAvailability] = useState<SetupFilter>('available');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [requestedPreview, setSelectedPreview] =
    useState<ProviderCatalogEntry | null>(
      () =>
        POPULAR_PROVIDERS.find(
          (provider) =>
            provider.id === initialProviderId &&
            provider.setupAvailability !== 'planned' &&
            supportsPilot(provider.id),
        ) ?? null,
    );
  // Cloud restore can link the provider while this preview is open.
  const selectedPreview =
    requestedPreview &&
    !personalAccounts.some(
      (a) => a.providerId === requestedPreview.id && a.source === 'synced',
    )
      ? requestedPreview
      : null;
  const [browserBusy, setBrowserBusy] = useState(false);
  const [pilotSession, setPilotSession] = useState<{
    providerId: PilotProvider;
    userId: string;
    attempt?: PartnerSyncAttempt;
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

  // biome-ignore lint/correctness/useExhaustiveDependencies: Reset the displayed results after the list of personal accounts changes.
  useEffect(() => {
    setNowMs(Date.now());
    const timer = setInterval(() => setNowMs(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, [personalAccounts]);

  const directory = useMemo(
    () =>
      addAccountDirectory(
        POPULAR_PROVIDERS,
        personalAccounts,
        availability,
        'all',
        query,
        supportsPilot,
        supportsManualWallet(Platform.OS),
      ),
    [personalAccounts, availability, query],
  );

  const openPilot = (providerId: PilotProvider, userId: string) => {
    setPilotSession({
      providerId,
      userId,
      attempt: beginPartnerSyncAttempt(userId),
    });
  };

  const back = () => {
    if (!selectedPreview || initialProviderId) {
      onClose();
      return;
    }
    setSelectedPreview(null);
    setBrowserNotice(null);
  };
  const partnerOpen = Boolean(
    pilotSession && pilotSession.userId === authUser?.id,
  );
  useAndroidBack(sessionKind === 'authenticated' && !partnerOpen, back);

  if (sessionKind !== 'authenticated') {
    return null;
  }

  if (pilotSession && pilotSession.userId === authUser?.id) {
    if (pilotSession.providerId === 'indigo') {
      return (
        <IndiGoBrowserPilot
          ownerId={pilotSession.userId}
          syncAttempt={pilotSession.attempt}
          onClose={() => setPilotSession(null)}
          onSynced={() => {
            setActiveTab('wallet');
            onClose();
          }}
        />
      );
    }
    if (pilotSession.providerId === 'accor') {
      return (
        <AccorBrowserPilot
          ownerId={pilotSession.userId}
          syncAttempt={pilotSession.attempt}
          onClose={() => setPilotSession(null)}
          onSynced={() => {
            setActiveTab('wallet');
            onClose();
          }}
        />
      );
    }
    if (pilotSession.providerId === 'marriott') {
      return (
        <MarriottBrowserPilot
          ownerId={pilotSession.userId}
          syncAttempt={pilotSession.attempt}
          onClose={() => setPilotSession(null)}
          onSynced={() => {
            setActiveTab('wallet');
            onClose();
          }}
        />
      );
    }
    if (pilotSession.providerId === 'singapore-airlines') {
      return (
        <KrisFlyerBrowserPilot
          ownerId={pilotSession.userId}
          syncAttempt={pilotSession.attempt}
          onClose={() => setPilotSession(null)}
          onSynced={() => {
            setActiveTab('wallet');
            onClose();
          }}
        />
      );
    }
    if (pilotSession.providerId === 'qatar-airways') {
      return (
        <QatarBrowserPilot
          ownerId={pilotSession.userId}
          syncAttempt={pilotSession.attempt}
          onClose={() => setPilotSession(null)}
          onSynced={() => {
            setActiveTab('wallet');
            onClose();
          }}
        />
      );
    }
    if (pilotSession.providerId === 'virgin-atlantic') {
      return (
        <VirginAtlanticBrowserPilot
          ownerId={pilotSession.userId}
          syncAttempt={pilotSession.attempt}
          onClose={() => setPilotSession(null)}
          onSynced={() => {
            setActiveTab('wallet');
            onClose();
          }}
        />
      );
    }
    if (pilotSession.providerId === 'emirates') {
      return (
        <EmiratesBrowserPilot
          ownerId={pilotSession.userId}
          syncAttempt={pilotSession.attempt}
          onClose={() => setPilotSession(null)}
          onSynced={() => {
            setActiveTab('wallet');
            onClose();
          }}
        />
      );
    }
    if (pilotSession.providerId === 'british-airways') {
      return (
        <BritishAirwaysBrowserPilot
          ownerId={pilotSession.userId}
          syncAttempt={pilotSession.attempt}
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
        syncAttempt={pilotSession.attempt}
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
  const selectedSyncAvailable = Boolean(
    selectedPreview && supportsPilot(selectedPreview.id),
  );
  const showAirIndiaConnect =
    airIndiaBrowserPilotEnabled &&
    selectedPreview?.id === 'air-india' &&
    authUser;
  const showIndiGoConnect =
    indigoBrowserPilotEnabled && selectedPreview?.id === 'indigo' && authUser;
  const showAccorConnect =
    accorBrowserPilotEnabled && selectedPreview?.id === 'accor' && authUser;
  const showMarriottConnect =
    marriottBrowserPilotEnabled &&
    selectedPreview?.id === 'marriott' &&
    authUser;
  const showKrisFlyerConnect =
    krisflyerBrowserPilotEnabled &&
    selectedPreview?.id === 'singapore-airlines' &&
    authUser;
  const showQatarConnect =
    qatarBrowserPilotEnabled &&
    selectedPreview?.id === 'qatar-airways' &&
    authUser;
  const showEmiratesConnect =
    emiratesBrowserPilotEnabled &&
    selectedPreview?.id === 'emirates' &&
    authUser;
  const showBritishAirwaysConnect =
    britishAirwaysBrowserPilotEnabled &&
    selectedPreview?.id === 'british-airways' &&
    target?.status === 'none' &&
    authUser;
  const showVirginAtlanticConnect =
    virginAtlanticBrowserPilotEnabled &&
    selectedPreview?.id === 'virgin-atlantic' &&
    authUser;

  const handleSelectProvider = (provider: ProviderCatalogEntry) => {
    if (
      supportsManualWallet(Platform.OS) &&
      !supportsPilot(provider.id) &&
      provider.setupAvailability !== 'planned'
    ) {
      setModal(manualEntryForProvider(provider));
      return;
    }
    if (!supportsPilot(provider.id) || provider.setupAvailability === 'planned')
      return;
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
      const result = await openPartnerPortalInAppBrowser(
        provider.id,
        sessionKind,
      );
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

  const trimmedQuery = query.trim();

  return (
    <ScrollView
      ref={scrollRef}
      refreshControl={refreshControl}
      style={[styles.container, { backgroundColor: palette.bg }]}
      contentContainerStyle={{
        paddingBottom: Math.max(32, insets.bottom + 24),
      }}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      <ContinuousHeader
        topInset={insets.top}
        title="Add account"
        subtitle={
          selectedPreview
            ? 'Connect your rewards account.'
            : 'Choose a rewards program to check availability.'
        }
        backLabel="Back"
        onBack={back}
        compactBottom
      />

      <View style={styles.body}>
        {!selectedPreview && (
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
              testID="provider-search"
              accessibilityLabel="Search providers"
            />
            {query.length > 0 && (
              <Pressable
                onPress={() => setQuery('')}
                accessibilityRole="button"
                accessibilityLabel="Clear search"
                style={styles.clearSearchBtn}
              >
                <Text
                  style={[styles.clearSearchText, { color: palette.accent }]}
                >
                  Clear
                </Text>
              </Pressable>
            )}
          </View>
        )}

        {selectedPreview && target && (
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
                        backgroundColor: selectedSyncAvailable
                          ? palette.tint
                          : palette.surfaceSoft,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.statusPillText,
                        {
                          color: selectedSyncAvailable
                            ? palette.accent
                            : palette.dim,
                        },
                      ]}
                    >
                      {selectedSyncAvailable ? 'Sync supported' : 'Coming soon'}
                    </Text>
                  </View>
                </View>
                {selectedSyncAvailable && (
                  <PartnerSyncStatusLine
                    key={selectedPreview.id}
                    providerId={selectedPreview.id}
                  />
                )}
              </View>
            </View>

            <Text style={[styles.previewBody, { color: palette.dim }]}>
              {showAirIndiaConnect
                ? 'Sign in to Air India to update your Maharaja Points.'
                : showIndiGoConnect
                  ? 'Sign in to IndiGo to check your IndiGo BluChips balance.'
                  : showAccorConnect
                    ? 'Sign in to ALL Accor to check your Reward points balance.'
                    : showMarriottConnect
                      ? 'Sign in to Marriott Bonvoy to check your Points balance.'
                      : showKrisFlyerConnect
                        ? 'Sign in to Singapore Airlines to check your KrisFlyer miles balance.'
                        : selectedIntegration
                          ? selectedIntegration.loginEntry.accountInstructions
                          : 'Automatic setup for this program is coming soon.'}
            </Text>

            {target.status !== 'none' && (
              <Text style={[styles.existingHint, { color: palette.accent }]}>
                {selectedPreview.id === 'british-airways'
                  ? 'Remove any manual British Airways entries before connecting an account.'
                  : 'Connecting adds a separate synced account. Your manual balance and history stay unchanged.'}
              </Text>
            )}

            {browserNotice && (
              <View
                accessibilityLiveRegion="polite"
                style={[
                  styles.noticeBanner,
                  {
                    backgroundColor: browserNotice.isError
                      ? palette.warningTint
                      : palette.surfaceSoft,
                    borderColor: palette.border,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.noticeBannerText,
                    {
                      color: browserNotice.isError
                        ? palette.warning
                        : palette.dim,
                    },
                  ]}
                >
                  {browserNotice.text}
                </Text>
              </View>
            )}

            {showAirIndiaConnect ? (
              <Pressable
                onPress={() => openPilot('air-india', showAirIndiaConnect.id)}
                accessibilityRole="button"
                style={[
                  styles.primaryBtn,
                  { backgroundColor: palette.accentButton },
                ]}
              >
                <Text
                  style={[
                    styles.primaryBtnText,
                    { color: palette.accentButtonText },
                  ]}
                >
                  Connect Air India
                </Text>
              </Pressable>
            ) : showIndiGoConnect ? (
              <Pressable
                onPress={() => openPilot('indigo', showIndiGoConnect.id)}
                accessibilityRole="button"
                style={[
                  styles.primaryBtn,
                  { backgroundColor: palette.accentButton },
                ]}
              >
                <Text
                  style={[
                    styles.primaryBtnText,
                    { color: palette.accentButtonText },
                  ]}
                >
                  Connect IndiGo
                </Text>
              </Pressable>
            ) : showAccorConnect ? (
              <Pressable
                onPress={() => openPilot('accor', showAccorConnect.id)}
                accessibilityRole="button"
                style={[
                  styles.primaryBtn,
                  { backgroundColor: palette.accentButton },
                ]}
              >
                <Text
                  style={[
                    styles.primaryBtnText,
                    { color: palette.accentButtonText },
                  ]}
                >
                  Connect ALL Accor
                </Text>
              </Pressable>
            ) : showMarriottConnect ? (
              <Pressable
                onPress={() => openPilot('marriott', showMarriottConnect.id)}
                accessibilityRole="button"
                style={[
                  styles.primaryBtn,
                  { backgroundColor: palette.accentButton },
                ]}
              >
                <Text
                  style={[
                    styles.primaryBtnText,
                    { color: palette.accentButtonText },
                  ]}
                >
                  Connect Marriott Bonvoy
                </Text>
              </Pressable>
            ) : showKrisFlyerConnect ? (
              <Pressable
                onPress={() =>
                  openPilot('singapore-airlines', showKrisFlyerConnect.id)
                }
                accessibilityRole="button"
                style={[
                  styles.primaryBtn,
                  { backgroundColor: palette.accentButton },
                ]}
              >
                <Text
                  style={[
                    styles.primaryBtnText,
                    { color: palette.accentButtonText },
                  ]}
                >
                  Connect KrisFlyer
                </Text>
              </Pressable>
            ) : showQatarConnect ? (
              <Pressable
                onPress={() => openPilot('qatar-airways', showQatarConnect.id)}
                accessibilityRole="button"
                style={[
                  styles.primaryBtn,
                  { backgroundColor: palette.accentButton },
                ]}
              >
                <Text
                  style={[
                    styles.primaryBtnText,
                    { color: palette.accentButtonText },
                  ]}
                >
                  Connect Privilege Club
                </Text>
              </Pressable>
            ) : showVirginAtlanticConnect ? (
              <Pressable
                onPress={() =>
                  openPilot('virgin-atlantic', showVirginAtlanticConnect.id)
                }
                accessibilityRole="button"
                style={[
                  styles.primaryBtn,
                  { backgroundColor: palette.accentButton },
                ]}
              >
                <Text
                  style={[
                    styles.primaryBtnText,
                    { color: palette.accentButtonText },
                  ]}
                >
                  Connect Flying Club
                </Text>
              </Pressable>
            ) : showEmiratesConnect ? (
              <Pressable
                onPress={() => openPilot('emirates', showEmiratesConnect.id)}
                accessibilityRole="button"
                style={[
                  styles.primaryBtn,
                  { backgroundColor: palette.accentButton },
                ]}
              >
                <Text
                  style={[
                    styles.primaryBtnText,
                    { color: palette.accentButtonText },
                  ]}
                >
                  Connect Emirates Skywards
                </Text>
              </Pressable>
            ) : showBritishAirwaysConnect ? (
              <Pressable
                onPress={() =>
                  openPilot('british-airways', showBritishAirwaysConnect.id)
                }
                accessibilityRole="button"
                style={[
                  styles.primaryBtn,
                  { backgroundColor: palette.accentButton },
                ]}
              >
                <Text
                  style={[
                    styles.primaryBtnText,
                    { color: palette.accentButtonText },
                  ]}
                >
                  Connect British Airways Club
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
                accessibilityState={{
                  disabled: browserBusy,
                  busy: browserBusy,
                }}
                style={({ pressed }) => [
                  styles.primaryBtn,
                  { backgroundColor: palette.accentButton },
                  browserBusy && { opacity: 0.7 },
                  !browserBusy && pressed && { opacity: 0.88 },
                ]}
              >
                {browserBusy ? (
                  <ActivityIndicator
                    size="small"
                    color={palette.accentButtonText}
                  />
                ) : (
                  <LinkIcon color={palette.accentButtonText} size={16} />
                )}
                <Text
                  style={[
                    styles.primaryBtnText,
                    { color: palette.accentButtonText },
                  ]}
                >
                  {browserBusy ? 'Opening website…' : 'Open official website'}
                </Text>
              </Pressable>
            ) : null}
            {supportsManualWallet(Platform.OS) &&
              !personalAccounts.some(
                (a) => a.providerId === selectedPreview.id,
              ) && (
                <Pressable
                  accessibilityRole="button"
                  testID="provider-preview-manual"
                  onPress={() =>
                    setModal(manualEntryForProvider(selectedPreview))
                  }
                  style={[
                    styles.primaryBtn,
                    { backgroundColor: palette.surfaceSoft },
                  ]}
                >
                  <Text style={[styles.primaryBtnText, { color: palette.ink }]}>
                    Add manually
                  </Text>
                </Pressable>
              )}
          </View>
        )}

        {!selectedPreview && (
          <View
            style={[
              styles.panel,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            <View style={styles.panelHeaderRow}>
              <View style={styles.panelTitleRow}>
                <Text
                  style={[
                    styles.panelTitle,
                    styles.panelTitleFlush,
                    { color: palette.ink },
                  ]}
                >
                  {directory.searchFallback
                    ? 'Already in your Wallet'
                    : availability === 'connected'
                      ? 'In your Wallet'
                      : availability === 'planned'
                        ? 'Coming soon'
                        : 'Loyalty programs'}
                </Text>
                <Text style={[styles.countText, { color: palette.dim }]}>
                  {directory.rows.length}
                </Text>
              </View>

              <Pressable
                onPress={() => setShowFilters((v) => !v)}
                accessibilityRole="button"
                accessibilityLabel="Filter providers"
                accessibilityState={{ expanded: showFilters }}
                style={({ pressed }) => [
                  styles.filterBtn,
                  pressed && { opacity: 0.72 },
                ]}
              >
                <FilterIcon color={palette.accent} size={16} />
                <Text style={[styles.filterText, { color: palette.accent }]}>
                  {addAccountFilterLabel(availability)}
                </Text>
              </Pressable>
            </View>

            {showFilters && (
              <View style={styles.filterChipsRow}>
                {(['available', 'connected', 'planned'] as const)
                  .filter(
                    (option) =>
                      option !== 'planned' ||
                      !supportsManualWallet(Platform.OS) ||
                      directory.hasPlanned,
                  )
                  .map((option) => {
                    const selected = availability === option;
                    return (
                      <Pressable
                        key={option}
                        onPress={() => setAvailability(option)}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        style={[
                          styles.filterChip,
                          {
                            backgroundColor: selected
                              ? palette.tint
                              : palette.surfaceSoft,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.filterChipText,
                            { color: selected ? palette.accent : palette.dim },
                          ]}
                        >
                          {setupLabels[option]}
                        </Text>
                      </Pressable>
                    );
                  })}
              </View>
            )}

            {directory.rows.length === 0 && (
              <View style={styles.emptySearchBox}>
                <Text style={[styles.emptySearchTitle, { color: palette.ink }]}>
                  {trimmedQuery
                    ? 'No matching programs'
                    : availability === 'connected'
                      ? 'No accounts here yet'
                      : 'No programs available here'}
                </Text>
                <Text style={[styles.emptySearchSub, { color: palette.dim }]}>
                  Try another filter or search term.
                </Text>
              </View>
            )}
            {directory.rows.map((row, idx) => {
              const planned = row.kind === 'planned';
              const status =
                row.kind === 'connected'
                  ? getWalletSyncStatus(row, nowMs)
                  : null;
              const action =
                row.kind === 'connected'
                  ? 'View in Wallet'
                  : planned
                    ? 'Coming soon'
                    : supportsManualWallet(Platform.OS) &&
                        !supportsPilot(row.providerId)
                      ? 'Add manually'
                      : 'Set up';
              return (
                <View
                  key={row.key}
                  style={
                    idx > 0
                      ? { borderTopWidth: 1, borderTopColor: palette.rule }
                      : undefined
                  }
                >
                  <Pressable
                    onPress={() => {
                      if (row.kind === 'connected') {
                        setActiveTab('wallet');
                        setModal({ type: 'details', accountId: row.accountId });
                      } else if (row.kind === 'available')
                        handleSelectProvider(row.provider);
                    }}
                    testID={
                      row.kind === 'available'
                        ? `provider-add-${row.providerId}`
                        : undefined
                    }
                    disabled={planned}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: planned }}
                    accessibilityLabel={
                      row.kind === 'connected'
                        ? `${row.name}${row.count > 1 ? `, account ${row.position} of ${row.count}` : ''}, ${status?.label}, ${formatBalance(row.balance)} ${row.unit}`
                        : `${row.name}, ${action}`
                    }
                    style={({ pressed }) => [
                      styles.row,
                      pressed && { opacity: 0.72 },
                    ]}
                  >
                    <ProviderMark
                      providerId={row.providerId}
                      programName={row.name}
                      size={38}
                    />
                    <View style={styles.rowCenter}>
                      <Text style={[styles.rowTitle, { color: palette.ink }]}>
                        {row.name}
                      </Text>
                      {row.kind === 'connected' && status ? (
                        <View style={styles.statusTierRow}>
                          <View style={styles.statusRow}>
                            <WalletSyncStatusIcon
                              kind={status.kind}
                              palette={palette}
                            />
                            <Text
                              style={[
                                styles.rowSub,
                                styles.statusText,
                                {
                                  color: walletSyncStatusTextColor(
                                    status.kind,
                                    palette,
                                  ),
                                  marginTop: 0,
                                },
                              ]}
                            >
                              {row.count > 1
                                ? `Account ${row.position} of ${row.count} · ${status?.label}`
                                : status.label}
                            </Text>
                          </View>
                          {row.membershipTier?.trim() ? (
                            <TierBadge
                              providerId={row.providerId}
                              tier={row.membershipTier}
                              size="sm"
                            />
                          ) : null}
                        </View>
                      ) : null}
                    </View>
                    {row.kind === 'connected' ? (
                      <View style={styles.balanceCol}>
                        <Text
                          style={[styles.balanceValue, { color: palette.ink }]}
                        >
                          {formatBalance(row.balance)}
                        </Text>
                        <Text
                          style={[styles.balanceUnit, { color: palette.dim }]}
                        >
                          {row.unit}
                        </Text>
                      </View>
                    ) : (
                      <View
                        style={[
                          styles.setupPill,
                          {
                            borderColor: planned
                              ? palette.rule
                              : palette.accent,
                            backgroundColor: planned
                              ? palette.surfaceSoft
                              : palette.tint,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.setupPillText,
                            { color: planned ? palette.dim : palette.accent },
                          ]}
                        >
                          {action}
                        </Text>
                      </View>
                    )}
                  </Pressable>
                  {row.kind === 'connected' &&
                    row.provider &&
                    row.canOpenSetup && (
                      <View style={styles.connectedActions}>
                        <Pressable
                          onPress={() => handleSelectProvider(row.provider!)}
                          accessibilityRole="button"
                          accessibilityLabel={`Set up sync for ${row.name}`}
                          style={styles.quietFallbackBtn}
                        >
                          <Text
                            style={[
                              styles.filterText,
                              { color: palette.accent },
                            ]}
                          >
                            Set up sync
                          </Text>
                        </Pressable>
                      </View>
                    )}
                </View>
              );
            })}
            {directory.otherConnectedMatches > 0 && (
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setAvailability('connected');
                  setShowFilters(true);
                }}
                style={styles.quietFallbackBtn}
              >
                <Text style={[styles.filterText, { color: palette.accent }]}>
                  {directory.otherConnectedMatches} already in your Wallet ·
                  View
                </Text>
              </Pressable>
            )}
          </View>
        )}

        {!selectedPreview && (
          <Pressable
            onPress={() => setModal({ type: 'manual' })}
            accessibilityRole="button"
            testID="provider-custom-manual"
            accessibilityLabel="Add custom program manually"
            style={({ pressed }) => [
              styles.footerFallback,
              pressed && { opacity: 0.72 },
            ]}
          >
            <Text style={[styles.footerFallbackText, { color: palette.dim }]}>
              Program not listed?{' '}
              <Text
                style={[styles.footerFallbackLink, { color: palette.accent }]}
              >
                Add custom program manually
              </Text>
            </Text>
          </Pressable>
        )}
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
  setupPill: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewAction: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  setupPillText: {
    fontSize: 13,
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
  panelTitleFlush: {
    marginBottom: 0,
  },
  panelHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  panelTitleRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
  },
  countText: {
    fontSize: 13.5,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  filterBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 36,
    paddingLeft: 8,
  },
  filterText: {
    fontSize: 13.5,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  filterChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
    paddingBottom: 12,
  },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
  },
  filterChipText: {
    fontSize: 12.5,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  connectedActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    paddingLeft: 50,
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
  statusTierRow: {
    marginTop: 3,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 8,
    rowGap: 4,
  },
  statusRow: {
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  statusText: { flexShrink: 1 },
  balanceCol: {
    alignItems: 'flex-end',
    flexShrink: 0,
  },
  balanceValue: {
    fontSize: 16,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: -0.5,
    fontVariant: ['tabular-nums'],
  },
  balanceUnit: {
    fontSize: 12,
    fontFamily: FONT_FAMILY.regular,
    marginTop: 1,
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
