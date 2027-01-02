import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { POPULAR_PROVIDERS } from '../data/providers';
import {
  partnerSyncExtraFields,
  partnerSyncFieldValue,
  splitPartnerBalanceValue,
  type PartnerSyncResult,
} from '../loyalty-accounts/partnerSyncResult';
import { clearOwnedPartnerStores } from '../loyalty-accounts/partnerSession';
import { getPartnerIntegration } from '../loyalty-accounts/registry';
import { useWallet } from '../state/WalletContext';
import { FONT_FAMILY, RADII } from '../theme/tokens';
import type { ProviderId } from '../types/wallet';
import { wrapGroupedNumber } from '../utils/readableText';
import { PARTNER_ACCOUNT_MISMATCH_MESSAGE } from '../utils/walletMessages';
import {
  CheckCircleIcon,
  ExpiriesTabIcon,
  RefreshIcon,
  ShieldCheckIcon,
  WarningIcon,
} from './Icons';
import { ProviderMark } from './ProviderMark';
import { TierBadge } from './TierBadge';

const PROGRAM_PROVIDER_ALIASES: Record<
  string,
  Exclude<ProviderId, 'custom'>
> = {
  'ALL Accor': 'accor',
};

function resolveResultProviderId(
  programName: string,
): Exclude<ProviderId, 'custom'> | null {
  const catalog = POPULAR_PROVIDERS.find(
    (provider) => provider.programName === programName,
  );
  if (catalog) return catalog.id;
  return PROGRAM_PROVIDER_ALIASES[programName] ?? null;
}

function displayOfficialHost(host: string): string {
  return host.replace(/^www\./, '');
}

export function PartnerSyncResultModal({
  result,
  onDone,
  onRetry,
  signInScope,
}: {
  result: PartnerSyncResult | null;
  onDone: () => void;
  onRetry?: () => void;
  signInScope?: { ownerId: string; providerId: ProviderId };
}) {
  const { palette, authUser, sessionKind } = useWallet();
  const insets = useSafeAreaInsets();
  const mismatch =
    result?.ok === false && result.message === PARTNER_ACCOUNT_MISMATCH_MESSAGE;
  const signInScopeKey =
    mismatch &&
    sessionKind === 'authenticated' &&
    authUser?.id &&
    authUser.id === signInScope?.ownerId
      ? `${signInScope.ownerId}/${signInScope.providerId}`
      : null;
  const latest = useRef({ signInScopeKey, result, onRetry });
  latest.current = { signInScopeKey, result, onRetry };
  const pending = useRef(false);
  const mounted = useRef(true);
  const [resetStatus, setResetStatus] = useState<
    'idle' | 'resetting' | 'failed'
  >('idle');
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Clear reset status whenever the result or its owner/provider scope changes.
  useEffect(() => setResetStatus('idle'), [result, signInScopeKey]);
  if (!result) return null;

  const switchAccount = async () => {
    if (
      !signInScopeKey ||
      !signInScope ||
      !onRetry ||
      pending.current ||
      latest.current.signInScopeKey !== signInScopeKey ||
      latest.current.result !== result
    )
      return;
    pending.current = true;
    setResetStatus('resetting');
    const outcome = await clearOwnedPartnerStores(
      signInScope.ownerId,
      signInScope.providerId,
    );
    pending.current = false;
    if (
      !mounted.current ||
      latest.current.signInScopeKey !== signInScopeKey ||
      latest.current.result !== result
    )
      return;
    setResetStatus(outcome === 'cleared' ? 'idle' : 'failed');
    if (outcome === 'cleared') latest.current.onRetry?.();
  };

  const providerId = resolveResultProviderId(result.programName);
  const officialHost = providerId
    ? getPartnerIntegration(providerId)?.loginEntry.officialHost
    : undefined;
  const domain = officialHost ? displayOfficialHost(officialHost) : null;
  const balanceValue = partnerSyncFieldValue(result.fields, 'Balance');
  const tierValue = partnerSyncFieldValue(result.fields, 'Tier');
  const expiryValue = partnerSyncFieldValue(result.fields, 'Expiry');
  const extraFields = partnerSyncExtraFields(result.fields);
  const balanceParts = balanceValue
    ? splitPartnerBalanceValue(balanceValue)
    : null;
  const showSuccessCard =
    result.ok &&
    Boolean(balanceValue || tierValue || expiryValue || extraFields.length);
  const showFailureFields = !result.ok && result.fields.length > 0;

  return (
    <View
      accessibilityViewIsModal
      style={[
        styles.root,
        {
          paddingTop: insets.top + 12,
          paddingBottom: Math.max(insets.bottom, 12),
        },
      ]}
    >
      <View
        style={[
          styles.sheet,
          { backgroundColor: palette.surface, borderColor: palette.border },
        ]}
      >
        <ScrollView
          bounces={false}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.header}>
            <View
              style={[
                styles.statusIcon,
                {
                  backgroundColor: result.ok
                    ? palette.tint
                    : palette.warningTint,
                },
              ]}
            >
              {result.ok ? (
                <CheckCircleIcon color={palette.accent} size={22} />
              ) : (
                <WarningIcon color={palette.warning} size={20} />
              )}
            </View>
            <View style={styles.headerText}>
              <Text style={[styles.title, { color: palette.ink }]}>
                {result.title}
              </Text>
              <Text style={[styles.subtitle, { color: palette.dim }]}>
                {result.ok ? result.message : 'Sync interrupted'}
              </Text>
            </View>
          </View>

          <View
            style={[
              styles.partnerRow,
              { backgroundColor: palette.surfaceSoft },
            ]}
          >
            {providerId ? (
              <ProviderMark
                providerId={providerId}
                programName={result.programName}
                size={36}
              />
            ) : null}
            <View style={styles.partnerText}>
              <Text style={[styles.program, { color: palette.ink }]}>
                {result.programName}
              </Text>
              {domain ? (
                <Text style={[styles.domain, { color: palette.dim }]}>
                  {domain}
                </Text>
              ) : null}
            </View>
          </View>

          {!result.ok ? (
            <Text style={[styles.message, { color: palette.ink }]}>
              {result.message}
            </Text>
          ) : null}

          {signInScopeKey && onRetry ? (
            <Text style={[styles.message, { color: palette.dim }]}>
              Use a different partner account to clear this partner’s sign-in on
              this device. Your Wallet account and history will stay unchanged.
            </Text>
          ) : null}
          {signInScopeKey && resetStatus === 'failed' ? (
            <Text
              accessibilityRole="alert"
              style={[styles.message, { color: palette.warning }]}
            >
              The sign-in couldn’t be reset. Close this screen, restart
              LibreMiles, and try again. Your Wallet account has not changed.
            </Text>
          ) : null}

          {showSuccessCard ? (
            <View
              style={[styles.balanceCard, { backgroundColor: palette.ocean }]}
            >
              <View style={styles.balanceHeader}>
                {balanceValue ? (
                  <Text
                    style={[styles.balanceKicker, { color: palette.mintBadge }]}
                  >
                    Current balance
                  </Text>
                ) : (
                  <View />
                )}
                {tierValue && providerId ? (
                  <TierBadge
                    providerId={providerId}
                    tier={tierValue}
                    size="sm"
                  />
                ) : tierValue ? (
                  <View
                    style={[
                      styles.tierFallback,
                      { backgroundColor: palette.tint },
                    ]}
                  >
                    <Text
                      style={[
                        styles.tierFallbackText,
                        { color: palette.accent },
                      ]}
                    >
                      {tierValue}
                    </Text>
                  </View>
                ) : null}
              </View>
              {balanceParts ? (
                <Text
                  accessibilityLabel={balanceValue}
                  style={[
                    styles.balanceValue,
                    {
                      color:
                        palette.mode === 'dark' ? palette.ink : palette.surface,
                    },
                  ]}
                >
                  {wrapGroupedNumber(balanceParts.amount)}
                  {balanceParts.unit ? (
                    <Text
                      style={[styles.balanceUnit, { color: palette.mintBadge }]}
                    >{` ${balanceParts.unit}`}</Text>
                  ) : null}
                </Text>
              ) : null}
              {expiryValue ? (
                <View style={styles.expiryRow}>
                  <ExpiriesTabIcon color={palette.mintBadge} size={14} />
                  <Text
                    testID="partner-sync-expiry"
                    accessible
                    accessibilityLabel={`Points expiry · ${expiryValue}`}
                    style={[
                      styles.expiryText,
                      {
                        color:
                          palette.mode === 'dark'
                            ? palette.ink
                            : palette.surface,
                      },
                    ]}
                  >
                    <Text style={styles.expiryLabel}>Points expiry</Text>
                    {` · ${expiryValue}`}
                  </Text>
                </View>
              ) : null}
              {extraFields.map((field) => (
                <View key={field.label} style={styles.extraRow}>
                  <Text
                    style={[styles.extraLabel, { color: palette.mintBadge }]}
                  >
                    {field.label}
                  </Text>
                  <Text
                    style={[
                      styles.extraValue,
                      {
                        color:
                          palette.mode === 'dark'
                            ? palette.ink
                            : palette.surface,
                      },
                    ]}
                  >
                    {field.value}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}

          {showFailureFields ? (
            <View
              style={[
                styles.savedCard,
                { backgroundColor: palette.surfaceSoft },
              ]}
            >
              <View style={styles.savedHeader}>
                <ShieldCheckIcon color={palette.accent} size={16} />
                <Text style={[styles.savedTitle, { color: palette.accent }]}>
                  Last saved balance remains available
                </Text>
              </View>
              {result.fields.map((field) => (
                <View key={field.label} style={styles.savedField}>
                  <Text style={[styles.savedLabel, { color: palette.dim }]}>
                    {field.label}
                  </Text>
                  <Text style={[styles.savedValue, { color: palette.ink }]}>
                    {field.value}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}
        </ScrollView>

        {signInScopeKey && onRetry ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Use a different partner account"
            accessibilityState={{
              disabled: resetStatus === 'resetting',
              busy: resetStatus === 'resetting',
            }}
            disabled={resetStatus === 'resetting'}
            onPress={() => void switchAccount()}
            style={[styles.primary, { backgroundColor: palette.accentButton }]}
          >
            <Text
              style={[styles.primaryText, { color: palette.accentButtonText }]}
            >
              {resetStatus === 'resetting'
                ? 'Resetting partner sign-in…'
                : 'Use a different partner account'}
            </Text>
          </Pressable>
        ) : !result.ok && onRetry && !mismatch ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Retry partner sync"
            onPress={onRetry}
            style={[styles.primary, { backgroundColor: palette.accentButton }]}
          >
            <RefreshIcon color={palette.accentButtonText} size={16} />
            <Text
              style={[styles.primaryText, { color: palette.accentButtonText }]}
            >
              Try again
            </Text>
          </Pressable>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={result.ok ? 'Done' : 'Close sync result'}
          accessibilityState={{ disabled: resetStatus === 'resetting' }}
          disabled={resetStatus === 'resetting'}
          onPress={onDone}
          style={[
            result.ok ? styles.primary : styles.secondary,
            result.ok
              ? { backgroundColor: palette.accentButton }
              : {
                  borderColor: palette.border,
                  backgroundColor: palette.surfaceSoft,
                },
          ]}
        >
          <Text
            style={[
              styles.primaryText,
              { color: result.ok ? palette.accentButtonText : palette.ink },
            ]}
          >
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
    justifyContent: 'flex-end',
    paddingHorizontal: 12,
    backgroundColor: 'rgba(15, 23, 32, 0.45)',
  },
  sheet: {
    borderRadius: RADII.sheet,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 16,
    paddingTop: 18,
    paddingBottom: 16,
    maxHeight: '92%',
    gap: 10,
  },
  content: {
    gap: 12,
    paddingBottom: 4,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  statusIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerText: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontFamily: FONT_FAMILY.bold,
    fontSize: 22,
    fontWeight: '700',
  },
  subtitle: {
    fontFamily: FONT_FAMILY.regular,
    fontSize: 13,
    lineHeight: 18,
  },
  partnerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  partnerText: {
    flex: 1,
    gap: 2,
  },
  program: {
    fontFamily: FONT_FAMILY.semiBold,
    fontSize: 16,
    fontWeight: '600',
  },
  domain: {
    fontFamily: FONT_FAMILY.regular,
    fontSize: 13,
  },
  message: {
    fontFamily: FONT_FAMILY.regular,
    fontSize: 15,
    lineHeight: 21,
  },
  balanceCard: {
    borderRadius: 18,
    padding: 16,
    gap: 10,
  },
  balanceHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  balanceKicker: {
    fontFamily: FONT_FAMILY.medium,
    fontSize: 13,
    fontWeight: '500',
    flexShrink: 1,
  },
  balanceValue: {
    fontFamily: FONT_FAMILY.bold,
    fontSize: 32,
    fontWeight: '700',
  },
  balanceUnit: {
    fontFamily: FONT_FAMILY.medium,
    fontSize: 15,
    fontWeight: '500',
  },
  expiryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  expiryText: {
    fontFamily: FONT_FAMILY.regular,
    fontSize: 13,
    flex: 1,
  },
  expiryLabel: {
    fontFamily: FONT_FAMILY.semiBold,
    fontWeight: '600',
  },
  extraRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
  },
  extraLabel: {
    fontFamily: FONT_FAMILY.regular,
    fontSize: 13,
  },
  extraValue: {
    fontFamily: FONT_FAMILY.semiBold,
    fontSize: 14,
    fontWeight: '600',
    flexShrink: 1,
    textAlign: 'right',
  },
  tierFallback: {
    borderRadius: RADII.pill,
    paddingHorizontal: 8,
    paddingVertical: 3,
    maxWidth: '55%',
  },
  tierFallbackText: {
    fontFamily: FONT_FAMILY.semiBold,
    fontSize: 11,
    fontWeight: '600',
  },
  savedCard: {
    borderRadius: 16,
    padding: 14,
    gap: 8,
  },
  savedHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  savedTitle: {
    fontFamily: FONT_FAMILY.semiBold,
    fontSize: 13,
    fontWeight: '600',
    flex: 1,
  },
  savedField: {
    gap: 2,
  },
  savedLabel: {
    fontFamily: FONT_FAMILY.regular,
    fontSize: 13,
  },
  savedValue: {
    fontFamily: FONT_FAMILY.semiBold,
    fontSize: 16,
    fontWeight: '600',
  },
  primary: {
    minHeight: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
  secondary: {
    minHeight: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
  },
  primaryText: {
    fontFamily: FONT_FAMILY.semiBold,
    fontSize: 16,
    fontWeight: '600',
  },
});
