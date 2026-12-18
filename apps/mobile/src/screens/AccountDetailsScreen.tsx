import React, { useEffect, useRef, useState } from 'react';
import { requireOptionalNativeModule } from 'expo';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, Line, LinearGradient as SvgLinearGradient, Path, Stop } from 'react-native-svg';
import { ContinuousHeader } from '../components/ContinuousHeader';
import {
  BadgeCheckIcon,
  ClockIcon,
  EditIcon,
  ExpiriesTabIcon,
  LinkIcon,
  RefreshIcon,
  TrashIcon,
} from '../components/Icons';
import { ProviderMark } from '../components/ProviderMark';
import { TierBadge, TierBadgeIcon } from '../components/TierBadge';
import { openPartnerPortalInAppBrowser } from '../integrations/browserTransport';
import { AirIndiaBrowserPilot, airIndiaBrowserPilotEnabled } from '../integrations/air-india/AirIndiaBrowserPilot';
import {
  getPartnerIntegration,
  getProviderAutoSyncStatus,
  resolvePartnerTierBadge,
} from '../integrations/registry';
import { useWallet } from '../state/WalletContext';
import { FONT_FAMILY } from '../theme/tokens';
import { formatDisplayDate, formatMonthYearExpiry, parseSyncTimestamp } from '../utils/dates';
import { formatBalance } from '../utils/format';

interface AccountDetailsScreenProps {
  accountId: string;
  onClose: () => void;
}

const airIndiaSession = requireOptionalNativeModule<{ clear(): Promise<boolean> }>('AirIndiaSession');

export function AccountDetailsScreen({ accountId, onClose }: AccountDetailsScreenProps) {
  const insets = useSafeAreaInsets();
  const {
    palette,
    resolvedTheme,
    accounts,
    authUser,
    settings,
    sessionKind,
    isGuestMode,
    exitGuestToSignIn,
    removePersonalAccount,
    setModal,
  } = useWallet();
  const [browserBusy, setBrowserBusy] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const [removalError, setRemovalError] = useState<string | null>(null);
  const [pilotUserId, setPilotUserId] = useState<string | null>(null);
  const [browserNotice, setBrowserNotice] = useState<{
    isError: boolean;
    text: string;
  } | null>(null);

  const mountedRef = useRef(true);
  const sessionSnapshotRef = useRef({
    sessionKind,
    userId: authUser?.id ?? null,
    accounts,
  });
  sessionSnapshotRef.current = {
    sessionKind,
    userId: authUser?.id ?? null,
    accounts,
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const account = accounts.find((a) => a.id === accountId);
  const canSyncAirIndia = airIndiaBrowserPilotEnabled && sessionKind === 'authenticated' &&
    account?.providerId === 'air-india' && account.source === 'synced' && authUser;
  const partnerIntegration = account ? getPartnerIntegration(account.providerId) : undefined;
  const canCheckOfficialPortal =
    !isGuestMode &&
    sessionKind === 'authenticated' &&
    Boolean(authUser?.id) &&
    account?.source === 'manual' &&
    Boolean(partnerIntegration);

  const handleOpenOfficialPortal = async () => {
    const capturedUserId = authUser?.id ?? null;
    if (!account || !canCheckOfficialPortal || !capturedUserId || browserBusy) return;
    setBrowserBusy(true);
    setBrowserNotice(null);
    try {
      const result = await openPartnerPortalInAppBrowser(account.providerId, sessionKind);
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

  if (canSyncAirIndia && pilotUserId === canSyncAirIndia.id) {
    return (
      <AirIndiaBrowserPilot
        accountId={accountId}
        ownerId={pilotUserId}
        onClose={() => setPilotUserId(null)}
        onSynced={() => setPilotUserId(null)}
      />
    );
  }

  if (!account) {
    return (
      <View style={[styles.container, { backgroundColor: palette.bg }]}>
        <ContinuousHeader
          topInset={insets.top}
          title="Account details"
          backLabel="Back"
          onBack={onClose}
        />
        <View style={styles.missingWrap}>
          <Text style={[styles.missingText, { color: palette.dim }]}>
            This account is no longer in the active wallet.
          </Text>
        </View>
      </View>
    );
  }

  const recordedHistory = account.history ?? [account.balance];
  const removeSyncedAccount = async () => {
    if (removing || account.source !== 'synced' || !authUser) return;
    setRemoving(true);
    setRemovalError(null);
    try {
      if (account.providerId === 'air-india') {
        if (!airIndiaSession) {
          setRemovalError('Open the latest installed LibreMiles app to clear your Air India session.');
          return;
        }
        if (!await airIndiaSession.clear()) throw new Error('Session still active');
      }
      const current = sessionSnapshotRef.current;
      if (!mountedRef.current || current.userId !== authUser.id ||
          !current.accounts.some(entry => entry.id === account.id && entry.source === 'synced')) return;
      removePersonalAccount(account.id);
      onClose();
    } catch {
      setRemovalError('Couldn’t clear the browser session. Your account is still in the wallet. Please retry.');
    } finally {
      if (mountedRef.current) setRemoving(false);
    }
  };
  const hasTrend = recordedHistory.length >= 2;
  const minVal = Math.min(...recordedHistory);
  const maxVal = Math.max(...recordedHistory);
  const isFlat = maxVal === minVal;
  const range = Math.max(1, maxVal - minVal);

  const points = hasTrend
    ? recordedHistory.map((val, idx) => {
        const x = 6 + (idx / (recordedHistory.length - 1)) * 308;
        const y = isFlat ? 43 : 74 - ((val - minVal) / range) * 62;
        return { x, y };
      })
    : [];

  const linePath = points
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'}${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(' ');
  const areaPath = hasTrend ? `${linePath} L314 88 L6 88 Z` : '';

  const batches =
    account.batches && account.batches.length > 0
      ? account.batches
      : account.expiryDate
        ? [
            {
              id: 'manual-whole',
              amount: account.balance,
              unit: account.unit,
              date: account.expiryDate,
              confirmed: account.expiryConfirmed,
            },
          ]
        : [];

  const isCustomProgram = account.providerId === 'custom';
  const isConnectedAirIndia = account.providerId === 'air-india' && account.source === 'synced';
  const pointsExpiryMonthYear =
    account.pointsExpiry
      ? formatMonthYearExpiry(account.pointsExpiry.month, account.pointsExpiry.year)
      : '';
  const parsedSyncTime = isConnectedAirIndia
    ? parseSyncTimestamp(account.lastSyncedAt ?? account.updatedAt)
    : null;
  const updatedLabel = parsedSyncTime ? formatDisplayDate(parsedSyncTime.isoDate) : null;
  const tierBadge = isConnectedAirIndia
    ? resolvePartnerTierBadge(account.providerId, account.membershipTier, resolvedTheme)
    : null;
  const providerSyncStatus =
    !isGuestMode && account.source === 'manual' && !isCustomProgram
      ? getProviderAutoSyncStatus(account.providerId)
      : null;

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: palette.bg }]}
      contentContainerStyle={{ paddingBottom: Math.max(32, insets.bottom + 24) }}
      showsVerticalScrollIndicator={false}
    >
      <ContinuousHeader
        topInset={insets.top}
        title="Account details"
        backLabel="Back"
        onBack={onClose}
        compactBottom
      />

      <View style={styles.body}>
        {/* Hero Ticket Card */}
        <LinearGradient
          colors={['#0C2038', '#0F474C']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.ticket}
        >
          <ProviderMark
            providerId={account.providerId}
            programName={account.programName}
            size={40}
          />
          {isConnectedAirIndia && (
            <Text style={styles.ticketEyebrow}>Total Maharaja Points</Text>
          )}
          <Text style={styles.ticketBalance}>
            {formatBalance(account.balance, settings.hideBalances)} {account.unit}
          </Text>
          <Text style={styles.ticketMeta}>
            {account.programName} · {account.statusText}
            {updatedLabel ? ` · ${updatedLabel}` : ''}
            {!isConnectedAirIndia && account.membershipTier ? ` · ${account.membershipTier}` : ''}
          </Text>
        </LinearGradient>

        {isConnectedAirIndia && (
          <>
            {/* Points Expiry (Month & Year) */}
            <View
              style={[
                styles.panel,
                { backgroundColor: palette.surface, borderColor: palette.border },
              ]}
            >
              <View style={styles.detailCardHeader}>
                <Text style={[styles.panelTitle, styles.detailCardTitle, { color: palette.ink }]}>
                  Points expiry
                </Text>
                <View
                  style={[
                    styles.statusPill,
                    {
                      backgroundColor:
                        account.pointsExpiry && pointsExpiryMonthYear
                          ? palette.tint
                          : palette.surfaceSoft,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.statusPillText,
                      {
                        color:
                          account.pointsExpiry && pointsExpiryMonthYear
                            ? palette.accent
                            : palette.dim,
                      },
                    ]}
                  >
                    {account.pointsExpiry && pointsExpiryMonthYear ? 'Month & year' : 'Unavailable'}
                  </Text>
                </View>
              </View>

              {account.pointsExpiry && pointsExpiryMonthYear ? (
                <View style={styles.detailBody}>
                  <View
                    accessible
                    accessibilityLabel={`Points expiry, ${formatBalance(account.pointsExpiry.amount, settings.hideBalances)} ${account.unit}, ${pointsExpiryMonthYear}`}
                    style={styles.detailRow}
                  >
                    <View style={[styles.symbolTile, { backgroundColor: palette.tint }]}>
                      <ExpiriesTabIcon color={palette.accent} size={18} />
                    </View>
                    <View style={styles.detailTextCol}>
                      <Text style={[styles.detailValue, { color: palette.ink }]}>
                        {formatBalance(account.pointsExpiry.amount, settings.hideBalances)}{' '}
                        {account.unit}
                      </Text>
                      <Text style={[styles.detailSub, { color: palette.accent }]}>
                        {pointsExpiryMonthYear}
                      </Text>
                    </View>
                  </View>
                  <Text style={[styles.unknownSub, { color: palette.dim }]}>
                    Expiring amount shown by Air India by month and year. Exact day is not
                    provided, and this amount may differ from your total balance.
                  </Text>
                </View>
              ) : (
                <View style={styles.detailRow}>
                  <View style={[styles.symbolTile, { backgroundColor: palette.surfaceSoft }]}>
                    <ExpiriesTabIcon color={palette.dim} size={18} />
                  </View>
                  <View style={styles.detailTextCol}>
                    <Text style={[styles.unknownTitle, { color: palette.ink }]}>
                      No expiry details available
                    </Text>
                    <Text style={[styles.unknownSub, { color: palette.dim }]}>
                      Air India’s Points page didn’t show an expiring points amount and month/year
                      during your last sync.
                    </Text>
                  </View>
                </View>
              )}
            </View>

            {/* Current Membership Tier */}
            <View
              style={[
                styles.panel,
                { backgroundColor: palette.surface, borderColor: palette.border },
              ]}
            >
              <View style={styles.detailCardHeader}>
                <Text style={[styles.panelTitle, styles.detailCardTitle, { color: palette.ink }]}>
                  Membership tier
                </Text>
                {tierBadge ? (
                  <TierBadge providerId={account.providerId} tier={account.membershipTier} size="md" />
                ) : (
                  <View style={[styles.statusPill, { backgroundColor: palette.surfaceSoft }]}>
                    <Text style={[styles.statusPillText, { color: palette.dim }]}>Unavailable</Text>
                  </View>
                )}
              </View>

              {tierBadge ? (
                <View style={styles.detailRow}>
                  <View
                    style={[
                      styles.symbolTile,
                      { backgroundColor: tierBadge.colors?.bg ?? palette.tint },
                    ]}
                  >
                    <TierBadgeIcon
                      icon={tierBadge.icon}
                      color={tierBadge.colors?.text ?? palette.accent}
                      size={18}
                    />
                  </View>
                  <View style={styles.detailTextCol}>
                    <Text style={[styles.detailValue, { color: palette.ink }]}>
                      {tierBadge.label}
                    </Text>
                    <Text style={[styles.detailSub, { color: palette.dim }]}>
                      Current Maharaja Club tier
                    </Text>
                  </View>
                </View>
              ) : (
                <View style={styles.detailRow}>
                  <View style={[styles.symbolTile, { backgroundColor: palette.surfaceSoft }]}>
                    <BadgeCheckIcon color={palette.dim} size={18} />
                  </View>
                  <View style={styles.detailTextCol}>
                    <Text style={[styles.unknownTitle, { color: palette.ink }]}>
                      Tier unavailable
                    </Text>
                    <Text style={[styles.unknownSub, { color: palette.dim }]}>
                      Air India didn’t display an explicit current tier on Account Summary or Tier
                      Status during your last sync.
                    </Text>
                  </View>
                </View>
              )}
            </View>
          </>
        )}

        {/* Provider Status / Official Action / Quiet Edit Fallback */}
        {sessionKind === 'authenticated' && authUser && account.source === 'synced' && (
          <View style={[styles.statusCard, { backgroundColor: palette.surface, borderColor: palette.border }]}>
            {removingId === account.id ? (
              <>
                <Text accessibilityRole="header" style={[styles.panelTitle, { color: palette.ink }]}>
                  Remove {account.programName}?
                </Text>
                <Text style={[styles.statusBody, { color: palette.dim }]}>
                  {account.providerId === 'air-india'
                    ? 'This clears your Air India sign-in, balance and history from LibreMiles on this device. Your membership and points stay with Air India.'
                    : 'This removes the balance and history from LibreMiles on this device. Your membership and points stay with the provider.'}
                </Text>
                {removalError && <Text accessibilityRole="alert" style={{ color: palette.warning }}>{removalError}</Text>}
                <Pressable accessibilityRole="button" disabled={removing} onPress={() => {
                  setRemovingId(null);
                  setRemovalError(null);
                }}
                  style={[styles.quietEditBtn, { borderColor: palette.rule }]}>
                  <Text style={[styles.quietEditText, { color: palette.ink }]}>Cancel</Text>
                </Pressable>
                <Pressable accessibilityRole="button" disabled={removing} onPress={removeSyncedAccount}
                  style={[styles.quietEditBtn, { borderColor: palette.warning, backgroundColor: palette.warningTint }]}>
                  <Text style={[styles.quietEditText, { color: palette.warning }]}>
                    {removing ? 'Removing…' : 'Remove from wallet'}
                  </Text>
                </Pressable>
              </>
            ) : (
              <>
                {canSyncAirIndia && (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setPilotUserId(canSyncAirIndia.id)}
                    style={[styles.primaryPortalBtn, { backgroundColor: palette.accentButton }]}
                  >
                    <RefreshIcon color={palette.accentButtonText} size={16} />
                    <Text style={[styles.primaryPortalBtnText, { color: palette.accentButtonText }]}>Sync now</Text>
                  </Pressable>
                )}
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setRemovingId(account.id)}
                  style={[styles.quietEditBtn, { borderColor: palette.rule }]}
                >
                  <TrashIcon color={palette.warning} size={16} />
                  <Text style={[styles.quietEditText, { color: palette.warning }]}>Remove account</Text>
                </Pressable>
              </>
            )}
          </View>
        )}
        {!isGuestMode && account.source === 'manual' && (
          <View
            style={[
              styles.statusCard,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            <View style={styles.statusPillRow}>
              <View
                style={[
                  styles.statusPill,
                  {
                    backgroundColor: providerSyncStatus?.supported
                      ? palette.tint
                      : palette.surfaceSoft,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.statusPillText,
                    {
                      color: providerSyncStatus?.supported ? palette.accent : palette.dim,
                    },
                  ]}
                >
                  {providerSyncStatus ? providerSyncStatus.label : 'Custom program'}
                </Text>
              </View>
              {!providerSyncStatus?.supported ? (
                <Text style={[styles.statusInlineNote, { color: palette.dim }]}>
                  Saved locally
                </Text>
              ) : null}
            </View>

            {canCheckOfficialPortal && partnerIntegration ? (
              <>
                <Text style={[styles.statusBody, { color: palette.dim }]}>
                  {partnerIntegration.loginEntry.accountInstructions}
                </Text>

                {browserNotice ? (
                  <View
                    accessibilityLiveRegion="polite"
                    style={[
                      styles.browserNoticeBox,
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
                        styles.browserNoticeText,
                        { color: browserNotice.isError ? palette.warning : palette.dim },
                      ]}
                    >
                      {browserNotice.text}
                    </Text>
                  </View>
                ) : null}

                <Pressable
                  onPress={() => {
                    void handleOpenOfficialPortal();
                  }}
                  disabled={browserBusy}
                  accessibilityRole="button"
                  accessibilityLabel={`Open ${account.programName} website`}
                  accessibilityState={{ disabled: browserBusy, busy: browserBusy }}
                  style={({ pressed }) => [
                    styles.primaryPortalBtn,
                    { backgroundColor: palette.accentButton },
                    browserBusy && { opacity: 0.65 },
                    !browserBusy && pressed && { opacity: 0.88 },
                  ]}
                >
                  {browserBusy ? (
                    <ActivityIndicator size="small" color={palette.accentButtonText} />
                  ) : (
                    <LinkIcon color={palette.accentButtonText} size={17} />
                  )}
                  <Text style={[styles.primaryPortalBtnText, { color: palette.accentButtonText }]}>
                    {browserBusy ? 'Opening website…' : 'Open official website'}
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => setModal({ type: 'manual', accountId: account.id })}
                  accessibilityRole="button"
                  accessibilityLabel="Edit or delete saved balance"
                  style={({ pressed }) => [
                    styles.quietEditBtn,
                    { borderColor: palette.rule, backgroundColor: palette.surfaceSoft },
                    pressed && { opacity: 0.78 },
                  ]}
                >
                  <EditIcon color={palette.ink} size={15} />
                  <Text style={[styles.quietEditText, { color: palette.ink }]}>
                    Edit saved balance
                  </Text>
                </Pressable>
              </>
            ) : (
              <>
                <Text style={[styles.statusBody, { color: palette.dim }]}>
                  {isCustomProgram
                    ? 'Stored on this device. Update the balance, optional expiry date, or remove this account anytime.'
                    : 'You can update or remove this saved balance anytime.'}
                </Text>

                <Pressable
                  onPress={() => setModal({ type: 'manual', accountId: account.id })}
                  accessibilityRole="button"
                  accessibilityLabel="Edit or delete saved balance"
                  style={({ pressed }) => [
                    styles.quietEditBtn,
                    { borderColor: palette.rule, backgroundColor: palette.surfaceSoft },
                    pressed && { opacity: 0.78 },
                  ]}
                >
                  <EditIcon color={palette.ink} size={15} />
                  <Text style={[styles.quietEditText, { color: palette.ink }]}>
                    Edit balance
                  </Text>
                </Pressable>
              </>
            )}
          </View>
        )}
        {isGuestMode && (
          <View
            style={[
              styles.guestNoticeCard,
              { backgroundColor: palette.tint, borderColor: palette.border },
            ]}
          >
            <Text style={[styles.guestNoticeTitle, { color: palette.accent }]}>
              Read-only guest preview
            </Text>
            <Text style={[styles.guestNoticeSub, { color: palette.dim }]}>
              Sample accounts cannot be edited or copied. Sign in with Google to save your own
              balances.
            </Text>
            <Pressable
              onPress={exitGuestToSignIn}
              accessibilityRole="button"
              accessibilityLabel="Sign in"
              style={({ pressed }) => [
                styles.primaryPortalBtn,
                { backgroundColor: palette.accentButton, marginTop: 4 },
                pressed && { opacity: 0.88 },
              ]}
            >
              <Text style={[styles.primaryPortalBtnText, { color: palette.accentButtonText }]}>
                Back to sign-in
              </Text>
            </Pressable>
          </View>
        )}

        {/* Balance History Sparkline */}
        <View
          style={[
            styles.panel,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <Text style={[styles.panelTitle, { color: palette.ink }]}>Balance history</Text>
          {hasTrend ? (
            <>
              <View
                accessible
                accessibilityLabel={`Balance history from ${formatBalance(recordedHistory[0]!, settings.hideBalances)} to ${formatBalance(recordedHistory[recordedHistory.length - 1]!, settings.hideBalances)} ${account.unit}`}
              >
                <Svg viewBox="0 0 320 92" width="100%" height={112} style={styles.spark}>
                  <Defs>
                    <SvgLinearGradient id="sparkFill" x1="0" y1="0" x2="0" y2="1">
                      <Stop offset="0%" stopColor={palette.accent} stopOpacity="0.22" />
                      <Stop offset="100%" stopColor={palette.accent} stopOpacity="0.02" />
                    </SvgLinearGradient>
                  </Defs>
                  <Line x1="6" y1="74" x2="314" y2="74" stroke={palette.dim} strokeOpacity="0.22" strokeDasharray="4 4" />
                  <Line x1="6" y1="42" x2="314" y2="42" stroke={palette.dim} strokeOpacity="0.22" strokeDasharray="4 4" />
                  <Line x1="6" y1="12" x2="314" y2="12" stroke={palette.dim} strokeOpacity="0.22" strokeDasharray="4 4" />
                  <Path d={areaPath} fill="url(#sparkFill)" />
                  <Path d={linePath} fill="none" stroke={palette.accent} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
                </Svg>
              </View>
              {account.source === 'demo' ? (
                <View style={styles.spreadRow}>
                  <Text style={[styles.spreadLabel, { color: palette.dim }]}>Jun</Text>
                  <Text style={[styles.spreadLabel, { color: palette.dim }]}>Sep</Text>
                  <Text style={[styles.spreadLabel, { color: palette.dim }]}>Dec</Text>
                </View>
              ) : (
                <View style={styles.spreadRow}>
                  <Text style={[styles.spreadLabel, { color: palette.dim }]}>Initial</Text>
                  <Text style={[styles.spreadLabel, { color: palette.dim }]}>
                    {recordedHistory.length} updates
                  </Text>
                  <Text style={[styles.spreadLabel, { color: palette.dim }]}>Current</Text>
                </View>
              )}
            </>
          ) : (
            <View style={styles.unknownBox}>
              <Text style={[styles.unknownTitle, { color: palette.ink }]}>
                Initial balance recorded
              </Text>
              <Text style={[styles.unknownSub, { color: palette.dim }]}>
                Your balance trend will plot here as you update this account over time.
              </Text>
            </View>
          )}
        </View>

        {/* Expiry Batches */}
        {(!isConnectedAirIndia || batches.length > 0) && (
        <View
          style={[
            styles.panel,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <Text style={[styles.panelTitle, { color: palette.ink }]}>Expiry batches</Text>

          {batches.length === 0 ? (
            <View style={styles.unknownBox}>
              <Text style={[styles.unknownTitle, { color: palette.ink }]}>No expiry date set</Text>
              <Text style={[styles.unknownSub, { color: palette.dim }]}>
                An unknown expiry date is kept distinct from a confirmed expiry date.
              </Text>
            </View>
          ) : (
            batches.map((batch, idx) => (
              <View
                key={batch.id}
                style={[
                  styles.batchRow,
                  idx > 0 && { borderTopWidth: 1, borderTopColor: palette.rule },
                ]}
              >
                <View style={[styles.symbolTile, { backgroundColor: palette.tint }]}>
                  {idx < 2 ? (
                    <ExpiriesTabIcon color={palette.accent} size={18} />
                  ) : (
                    <ClockIcon color={palette.accent} size={18} />
                  )}
                </View>

                <View style={{ flex: 1 }}>
                  <Text style={[styles.batchDate, { color: palette.ink }]}>
                    {formatDisplayDate(batch.date)}
                  </Text>
                  <Text style={[styles.batchMeta, { color: palette.dim }]}>
                    {batch.confirmed ? 'Confirmed' : 'Manual calendar date'}
                  </Text>
                </View>

                <Text style={[styles.batchAmount, { color: palette.ink }]}>
                  {formatBalance(batch.amount, settings.hideBalances)} {batch.unit}
                </Text>
              </View>
            ))
          )}
        </View>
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
  missingWrap: {
    padding: 24,
  },
  missingText: {
    fontSize: 14,
  },
  ticket: {
    borderRadius: 23,
    padding: 22,
    gap: 10,
  },
  ticketEyebrow: {
    color: '#B8DCE0',
    fontSize: 12.5,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
    letterSpacing: 0.2,
    marginTop: 2,
  },
  ticketBalance: {
    color: '#FFFFFF',
    fontSize: 31,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: -1.3,
    fontVariant: ['tabular-nums'],
  },
  ticketMeta: {
    color: '#D7E8EC',
    fontSize: 13.5,
    fontFamily: FONT_FAMILY.medium,
  },
  detailCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 12,
  },
  detailCardTitle: {
    marginBottom: 0,
  },
  detailBody: {
    gap: 10,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  detailTextCol: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  detailValue: {
    fontSize: 18,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    letterSpacing: -0.5,
    fontVariant: ['tabular-nums'],
  },
  detailSub: {
    fontSize: 13.5,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  statusCard: {
    borderRadius: 21,
    borderWidth: 1,
    padding: 16,
    gap: 10,
  },
  statusPillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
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
  statusInlineNote: {
    fontSize: 12.5,
    fontFamily: FONT_FAMILY.regular,
  },
  statusBody: {
    fontSize: 13,
    lineHeight: 19,
  },
  browserNoticeBox: {
    borderRadius: 13,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  browserNoticeText: {
    fontSize: 12.5,
    lineHeight: 18,
    fontFamily: FONT_FAMILY.medium,
  },
  primaryPortalBtn: {
    minHeight: 48,
    borderRadius: 24,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 18,
    marginTop: 2,
  },
  primaryPortalBtnText: {
    fontSize: 14.5,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  quietEditBtn: {
    minHeight: 44,
    borderRadius: 22,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingHorizontal: 14,
  },
  quietEditText: {
    fontSize: 13.5,
    fontFamily: FONT_FAMILY.medium,
    fontWeight: '500',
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
    marginBottom: 10,
  },
  spark: {
    width: '100%',
    height: 112,
  },
  spreadRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  spreadLabel: {
    fontSize: 12.5,
    fontFamily: FONT_FAMILY.medium,
  },
  batchRow: {
    minHeight: 58,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  symbolTile: {
    width: 34,
    height: 34,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  batchDate: {
    fontSize: 14,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  batchMeta: {
    fontSize: 12,
    marginTop: 2,
  },
  batchAmount: {
    fontSize: 14,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  unknownBox: {
    paddingVertical: 6,
    gap: 4,
  },
  unknownTitle: {
    fontSize: 14,
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  unknownSub: {
    fontSize: 13,
    lineHeight: 19,
  },
  guestNoticeCard: {
    borderRadius: 21,
    borderWidth: 1,
    padding: 16,
    gap: 8,
  },
  guestNoticeTitle: {
    fontSize: 14.5,
    fontFamily: FONT_FAMILY.bold,
    fontWeight: '700',
  },
  guestNoticeSub: {
    fontSize: 13,
    lineHeight: 19,
  },
});
