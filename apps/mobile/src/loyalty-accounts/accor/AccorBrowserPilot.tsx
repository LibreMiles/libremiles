import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import type { WebView } from 'react-native-webview';
import { PartnerWebView } from '../PartnerWebView';
import { supportsPartnerBrowser } from '../partnerSession';
import { PartnerSyncResultModal } from '../../components/PartnerSyncResultModal';
import type { PartnerSyncAttempt } from '../../observability/syncStatusEmit';
import { useWallet } from '../../state/WalletContext';
import {
  createPartnerAuthHandoff,
  PARTNER_SIGN_IN_CONTINUE_LABEL,
  type PartnerAuthHandoffState,
  type PartnerAuthHandoffStatus,
  type PartnerHandoffSignal,
  partnerContinueLoadScript,
  partnerHandoffDocumentScript,
  partnerMayFinishWithFallback,
  partnerMaySaveSummary,
  partnerResumeAssignment,
  partnerUserHasControl,
  readPartnerPilotEnvelope,
  readPartnerPilotSignal,
  reducePartnerAuthHandoff,
} from '../authHandoff';
import {
  partnerSummaryFields,
  partnerSyncFailureResult,
  partnerSyncSuccessResult,
  type PartnerSyncResult,
} from '../partnerSyncResult';
import {
  ACCOR_ACCOUNT_URL,
  accorDestination,
  accorEntries,
  accorHandoffResumeUrl,
  accorRetryDelay,
  isAccorHandoffResumeUrl,
  isAccorLoginUrl,
  isAccorSummaryPath,
  shouldAllowAccorNavigation,
  type AccorPilotPhase,
} from './index';
import { buildAccorPilotScript } from './summaryScript';
import {
  type AccorSummary,
  type ApplyAccorSyncOptions,
  readAccorEnrichment,
  readAccorSummary,
} from './sync';

export const accorBrowserPilotEnabled = supportsPartnerBrowser('accor');

interface AccorBrowserPilotProps {
  ownerId: string;
  syncAttempt?: PartnerSyncAttempt;
  accountId?: string;
  onClose: () => void;
  onSynced: () => void;
}

const progressText = {
  opening: 'Opening ALL Accor…',
  verification:
    'Sign in on ALL Accor using your email/member number and password (Google sign-in isn’t supported in this window), then tap continue.',
  checking: 'Syncing your ALL Accor account information…',
  details: 'Syncing Reward points validity…',
  unavailable:
    'We couldn’t read your ALL Accor Reward points balance. Open your account or try again.',
  saving: 'Saving your balance…',
};

export function AccorBrowserPilot({
  ownerId,
  syncAttempt,
  accountId,
  onClose,
  onSynced,
}: AccorBrowserPilotProps) {
  const { palette, resolvedTheme, authUser, saveAccorSync } = useWallet();
  const [attempt, setAttempt] = useState(0);
  const [retryKey, setRetryKey] = useState(0);
  const [phase, setPhase] = useState<AccorPilotPhase>('primary');
  const [retryDelay, setRetryDelay] = useState<number | null>(null);
  const initialLoad = useRef(true);
  const [accountRequested, setAccountRequested] = useState(false);
  const accountRequestedRef = useRef(false);
  const [blockedNavigation, setBlockedNavigation] = useState(false);
  const [blockedOrigin, setBlockedOrigin] = useState<string | null>(null);
  const [stage, setStage] = useState<keyof typeof progressText>('opening');
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PartnerSyncResult | null>(null);
  const reportSyncError = (
    message: string,
    syncStep: 'sync' | 'save' = 'sync',
  ) => {
    syncAttempt?.report({
      partner: 'accor',
      outcome: 'failure',
      errorMessage: message,
      syncStep,
    });
    setError(message);
    setResult(partnerSyncFailureResult('ALL Accor', message));
  };
  const [handoffStatus, setHandoffStatus] =
    useState<PartnerAuthHandoffStatus>('automatic');
  const saving = stage === 'saving' && !error;
  const active = useRef(true);
  const captured = useRef(false);
  const baseSummaryRef = useRef<AccorSummary | null>(null);
  const primaryObservedAt = useRef<string | undefined>(undefined);
  const inFlight = useRef(false);
  const webRef = useRef<React.ComponentRef<typeof WebView>>(null);
  const handoffRef = useRef<PartnerAuthHandoffState>(
    createPartnerAuthHandoff(),
  );
  const resumeUrlRef = useRef<string | null>(null);
  const resumeDocumentRef = useRef<string | null>(null);
  const documentSerial = useRef(0);
  const authUserIdRef = useRef<string | null>(authUser?.id ?? null);
  authUserIdRef.current = authUser?.id ?? null;

  const commitHandoff = (state: PartnerAuthHandoffState) => {
    handoffRef.current = state;
    setHandoffStatus(state.status);
  };

  const decide = (signal: PartnerHandoffSignal, url?: string) => {
    const resumeUrl = accorHandoffResumeUrl(phase);
    const decision = reducePartnerAuthHandoff(handoffRef.current, signal, {
      accountUrl: resumeUrl,
      allowAccountUrl: accorDestination(resumeUrl) === 'accor',
      ownerMatches: authUserIdRef.current === ownerId,
      accountPage: url
        ? phase === 'loyalty'
          ? isAccorHandoffResumeUrl(url, phase)
          : isAccorSummaryPath(url)
        : false,
      resumeDocument: resumeDocumentRef.current,
    });
    if (decision.state.status === 'paused') {
      resumeUrlRef.current = null;
      resumeDocumentRef.current = null;
      webRef.current?.injectJavaScript(partnerHandoffDocumentScript('paused'));
    }
    commitHandoff(decision.state);
    return decision;
  };

  const holdReloadPause = () => {
    if (!partnerUserHasControl(handoffRef.current.status)) return;
    webRef.current?.injectJavaScript(partnerHandoffDocumentScript('paused'));
  };

  const pauseForLogin = (url: string) => {
    if (
      !active.current ||
      captured.current ||
      authUserIdRef.current !== ownerId
    )
      return;
    if (!isAccorLoginUrl(url)) return;
    if (
      handoffRef.current.status === 'paused' ||
      handoffRef.current.status === 'cancelled'
    )
      return;
    const decision = decide('verification', url);
    if (decision.state.status === 'paused') setStage('verification');
  };

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);

  useEffect(() => {
    if (retryDelay === null) return;
    const timer = setTimeout(() => {
      if (
        !active.current ||
        captured.current ||
        authUserIdRef.current !== ownerId
      )
        return;
      setAttempt((previous) => previous + 1);
      setRetryDelay(null);
    }, retryDelay);
    return () => clearTimeout(timer);
  }, [retryDelay, ownerId]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: This deadline is tied to the current attempt and stage, not to handler identities recreated on every render.
  useEffect(() => {
    if (
      handoffStatus === 'paused' ||
      stage === 'verification' ||
      stage === 'saving' ||
      error ||
      retryDelay !== null
    ) {
      return;
    }
    const timeoutMs =
      handoffStatus === 'resuming'
        ? 15000
        : phase === 'loyalty'
          ? 12000
          : 60000;
    const timeout = setTimeout(() => {
      if (
        !active.current ||
        captured.current ||
        authUserIdRef.current !== ownerId
      )
        return;
      if (
        handoffRef.current.status === 'paused' ||
        handoffRef.current.status === 'cancelled'
      )
        return;
      if (handoffRef.current.status === 'resuming') {
        reportSyncError(
          'We couldn’t find your signed-in ALL Accor account yet. Tap Retry to sign in again.',
        );
        return;
      }
      if (phase === 'loyalty' && baseSummaryRef.current) {
        finishWithFallback();
        return;
      }
      reportSyncError(
        'ALL Accor is taking too long to respond. Your balance hasn’t changed.',
      );
    }, timeoutMs);
    return () => clearTimeout(timeout);
  }, [stage, error, retryDelay, handoffStatus, ownerId, phase]);

  useEffect(() => {
    if (handoffStatus !== 'resuming') return;
    const url = resumeUrlRef.current;
    if (!url) return;
    resumeUrlRef.current = null;
    webRef.current?.injectJavaScript(partnerResumeAssignment(url));
  }, [handoffStatus]);

  const resumeContinueCapture = () => {
    if (
      !active.current ||
      captured.current ||
      authUserIdRef.current !== ownerId
    )
      return;
    if (
      handoffRef.current.status !== 'resuming' ||
      !handoffRef.current.resumeDocument
    )
      return;
    webRef.current?.injectJavaScript(
      partnerContinueLoadScript(
        handoffRef.current.resumeDocument,
        buildAccorPilotScript(phase),
      ),
    );
  };

  const retry = () => {
    setAccountRequested(false);
    accountRequestedRef.current = false;
    if (!active.current || authUserIdRef.current !== ownerId) return;
    initialLoad.current = true;
    captured.current = false;
    baseSummaryRef.current = null;
    primaryObservedAt.current = undefined;
    inFlight.current = false;
    setPhase('primary');
    resumeUrlRef.current = null;
    resumeDocumentRef.current = null;
    commitHandoff(createPartnerAuthHandoff(handoffRef.current.sessionId));
    setRetryDelay(null);
    setAttempt(0);
    setRetryKey((previous) => previous + 1);
    setBlockedNavigation(false);
    setStage('opening');
    setError(null);
    setResult(null);
  };

  const loadFailed = (code: number) => {
    if (!active.current || captured.current || inFlight.current) return;
    if (
      handoffRef.current.status === 'paused' ||
      handoffRef.current.status === 'cancelled'
    )
      return;
    if (phase === 'loyalty' && baseSummaryRef.current) {
      finishWithFallback();
      return;
    }
    const delay = accorRetryDelay(
      code,
      attempt,
      initialLoad.current && stage === 'opening',
    );
    if (delay !== null) {
      setRetryDelay(delay);
      return;
    }
    reportSyncError(
      code === -1005
        ? 'The connection to ALL Accor dropped. Check your connection and try again.'
        : `ALL Accor couldn’t load (error ${code}).`,
    );
  };

  const close = () => {
    if (captured.current && !error) {
      onSynced();
      return;
    }
    decide('cancel');
    active.current = false;
    onClose();
  };

  const continueAfterSignIn = () => {
    if (
      !active.current ||
      captured.current ||
      authUserIdRef.current !== ownerId
    )
      return;
    if (handoffRef.current.status !== 'paused') return;
    documentSerial.current += 1;
    resumeDocumentRef.current = `accor-${handoffRef.current.sessionId}-${documentSerial.current}`;
    const resumeUrl = accorHandoffResumeUrl('primary');
    const decision = reducePartnerAuthHandoff(handoffRef.current, 'continue', {
      accountUrl: resumeUrl,
      allowAccountUrl: accorDestination(resumeUrl) === 'accor',
      ownerMatches: authUserIdRef.current === ownerId,
      accountPage: false,
      resumeDocument: resumeDocumentRef.current,
    });
    commitHandoff(decision.state);
    if (!decision.navigateTo) return;
    resumeUrlRef.current = decision.navigateTo;
    setPhase('primary');
    setStage('checking');
  };

  const persistSummary = async (
    summary: AccorSummary,
    options?: ApplyAccorSyncOptions,
  ): Promise<string | null> => {
    try {
      return await saveAccorSync(
        ownerId,
        summary,
        accountId,
        options,
        syncAttempt,
      );
    } catch {
      return 'LibreMiles couldn’t save the balance. Close this window and try again.';
    }
  };

  const presentSuccess = (summary: AccorSummary) => {
    captured.current = true;
    setResult(
      partnerSyncSuccessResult(
        'ALL Accor',
        partnerSummaryFields({
          balance: summary.balance,
          unit: 'Reward points',
          tier: summary.tier,
          pointsExpiry: summary.pointsExpiry,
        }),
      ),
    );
  };

  const finishWithFallback = () => {
    if (!active.current || captured.current) return;
    if (!partnerMayFinishWithFallback(handoffRef.current.status)) return;
    const summary = baseSummaryRef.current;
    if (!summary) return;
    presentSuccess(summary);
  };

  const receive = async (url: string, data: string) => {
    if (
      !active.current ||
      captured.current ||
      inFlight.current ||
      authUserIdRef.current !== ownerId ||
      accorDestination(url) !== 'accor'
    ) {
      return;
    }

    const envelope = readPartnerPilotEnvelope(data);
    const signal = readPartnerPilotSignal(envelope.payload);
    if (!signal || signal === 'continue' || signal === 'cancel') return;
    const accountPage =
      phase === 'loyalty' || baseSummaryRef.current
        ? isAccorHandoffResumeUrl(url, phase)
        : isAccorSummaryPath(url);
    const resumeUrl = accorHandoffResumeUrl(phase);
    const decision = reducePartnerAuthHandoff(handoffRef.current, signal, {
      accountUrl: resumeUrl,
      allowAccountUrl: accorDestination(resumeUrl) === 'accor',
      ownerMatches: authUserIdRef.current === ownerId,
      accountPage,
      messageDocument: envelope.document,
    });
    if (decision.state.status === 'paused') {
      resumeUrlRef.current = null;
      resumeDocumentRef.current = null;
      webRef.current?.injectJavaScript(partnerHandoffDocumentScript('paused'));
    }
    commitHandoff(decision.state);
    if (!decision.apply) {
      if (decision.state.status === 'paused') setStage('verification');
      return;
    }

    if (envelope.payload === 'accor-signed-in') {
      if (!accountRequestedRef.current && !isAccorSummaryPath(url)) {
        accountRequestedRef.current = true;
        setStage('opening');
        setAccountRequested(true);
      }
      return;
    }
    if (envelope.payload === 'accor-checking') {
      setStage(phase === 'loyalty' ? 'details' : 'checking');
      return;
    }
    if (envelope.payload === 'accor-summary-unavailable') {
      setStage('unavailable');
      return;
    }

    if (phase === 'loyalty') {
      if (!isAccorHandoffResumeUrl(url, 'loyalty')) return;
      const enrichment = readAccorEnrichment(envelope.payload);
      const base = baseSummaryRef.current;
      if (!enrichment || !base || enrichment.page !== 'loyalty') return;
      if (
        !partnerMaySaveSummary(
          handoffRef.current.status,
          accountPage,
          handoffRef.current.resumeDocument,
          envelope.document,
        )
      ) {
        return;
      }
      if (enrichment.memberId && enrichment.memberId !== base.memberId) {
        finishWithFallback();
        return;
      }
      if (
        enrichment.balance !== undefined &&
        enrichment.balance !== base.balance
      ) {
        finishWithFallback();
        return;
      }
      const merged: AccorSummary = {
        ...base,
        tier: enrichment.tier ?? base.tier,
        pointsExpiry: enrichment.pointsExpiry ?? base.pointsExpiry,
      };
      if (!merged.pointsExpiry) {
        finishWithFallback();
        return;
      }
      inFlight.current = true;
      setStage('saving');
      const issue = await persistSummary(merged, {
        preserveSyncTimestamp: true,
        expectedLastSyncedAt: primaryObservedAt.current,
      });
      inFlight.current = false;
      if (
        !active.current ||
        captured.current ||
        authUserIdRef.current !== ownerId ||
        partnerUserHasControl(handoffRef.current.status)
      ) {
        return;
      }
      if (issue) {
        finishWithFallback();
        return;
      }
      baseSummaryRef.current = merged;
      presentSuccess(merged);
      return;
    }

    // Reauthentication must revalidate the member on the primary account page.
    if (!accountPage) {
      return;
    }

    const summary = readAccorSummary(envelope.payload);
    if (!summary) return;
    if (
      !partnerMaySaveSummary(
        handoffRef.current.status,
        accountPage,
        handoffRef.current.resumeDocument,
        envelope.document,
      )
    ) {
      return;
    }

    const base = baseSummaryRef.current;
    if (base) {
      if (
        summary.memberId !== base.memberId ||
        summary.balance !== base.balance
      ) {
        finishWithFallback();
        return;
      }
      setStage('details');
      setPhase('loyalty');
      return;
    }

    // Guard synchronously before await so duplicate valid messages cannot race.
    inFlight.current = true;
    setStage('saving');
    const observedAt = new Date().toISOString();
    const issue = await persistSummary(summary, { observedAt });
    inFlight.current = false;

    if (
      !active.current ||
      captured.current ||
      authUserIdRef.current !== ownerId ||
      partnerUserHasControl(handoffRef.current.status)
    ) {
      return;
    }

    if (issue) {
      captured.current = true;
      reportSyncError(issue, 'save');
      return;
    }

    baseSummaryRef.current = summary;
    primaryObservedAt.current = observedAt;
    if (!summary.pointsExpiry) {
      setStage('details');
      setPhase('loyalty');
      return;
    }

    presentSuccess(summary);
  };

  const currentUri =
    phase === 'loyalty'
      ? accorHandoffResumeUrl('loyalty')
      : accountRequested
        ? ACCOR_ACCOUNT_URL
        : accorEntries[attempt]!;

  return (
    <Modal animationType="slide" onRequestClose={close}>
      <StatusBar style={resolvedTheme === 'dark' ? 'light' : 'dark'} />
      <SafeAreaView style={[styles.container, { backgroundColor: palette.bg }]}>
        <View style={styles.header}>
          <Text style={[styles.title, { color: palette.ink }]}>
            {accountId ? 'Sync ALL Accor' : 'Connect ALL Accor'}
          </Text>
          <Pressable
            accessibilityRole="button"
            disabled={saving}
            onPress={close}
            style={styles.close}
          >
            <Text style={{ color: palette.ink }}>Close</Text>
          </Pressable>
        </View>
        <View
          style={[
            styles.status,
            {
              backgroundColor:
                error || stage === 'unavailable'
                  ? palette.warningTint
                  : palette.tint,
            },
          ]}
        >
          {!error && stage !== 'unavailable' && handoffStatus !== 'paused' && (
            <ActivityIndicator color={palette.accent} />
          )}
          <View
            accessible
            accessibilityLiveRegion="polite"
            style={styles.statusText}
          >
            <Text style={[styles.statusTitle, { color: palette.ink }]}>
              {error
                ? 'Update interrupted'
                : stage === 'unavailable'
                  ? 'Balance unavailable'
                  : handoffStatus === 'paused'
                    ? 'Complete sign-in'
                    : 'Syncing account information'}
            </Text>
            <Text style={{ color: palette.ink }}>
              {error ??
                (retryDelay !== null
                  ? 'Connection lost. Reconnecting to ALL Accor…'
                  : handoffStatus === 'paused'
                    ? progressText.verification
                    : progressText[stage] +
                      (stage === 'unavailable'
                        ? ''
                        : ' Keep LibreMiles open.'))}
            </Text>
          </View>
        </View>
        {(error || stage === 'unavailable') && !captured.current && (
          <Pressable
            accessibilityRole="button"
            onPress={retry}
            style={[styles.retry, { backgroundColor: palette.accentButton }]}
          >
            <Text
              style={[styles.statusTitle, { color: palette.accentButtonText }]}
            >
              Retry
            </Text>
          </Pressable>
        )}
        {!error && handoffStatus === 'paused' && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={PARTNER_SIGN_IN_CONTINUE_LABEL}
            onPress={continueAfterSignIn}
            style={[styles.retry, { backgroundColor: palette.accentButton }]}
          >
            <Text
              style={[styles.statusTitle, { color: palette.accentButtonText }]}
            >
              {PARTNER_SIGN_IN_CONTINUE_LABEL}
            </Text>
          </Pressable>
        )}
        {!error && stage === 'unavailable' && (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setStage('opening');
              accountRequestedRef.current = true;
              setAccountRequested(true);
            }}
            style={[styles.retry, { backgroundColor: palette.surfaceSoft }]}
          >
            <Text style={[styles.statusTitle, { color: palette.ink }]}>
              Open ALL Accor account
            </Text>
          </Pressable>
        )}
        {!error && blockedNavigation && (
          <Text
            accessibilityRole="alert"
            style={[styles.hint, { color: palette.warning }]}
          >
            This link opens outside ALL Accor (all.accor.com). Stay on ALL Accor
            to continue here.
            {__DEV__ && blockedOrigin ? ` (Blocked: ${blockedOrigin})` : ''}
          </Text>
        )}
        {!error && !result && retryDelay === null && (
          <View style={[styles.webWrap, { borderTopColor: palette.border }]}>
            <PartnerWebView
              ownerId={ownerId}
              partnerId="accor"
              ref={webRef}
              key={`${retryKey}-${attempt}`}
              source={{ uri: currentUri, method: 'GET' }}
              webviewDebuggingEnabled={__DEV__}
              onLoadStart={holdReloadPause}
              onLoad={() => {
                initialLoad.current = false;
                holdReloadPause();
                resumeContinueCapture();
              }}
              onNavigationStateChange={({ url }) => pauseForLogin(url)}
              originWhitelist={['*']}
              injectedJavaScriptBeforeContentLoaded={partnerHandoffDocumentScript(
                partnerUserHasControl(handoffRef.current.status)
                  ? handoffRef.current.status
                  : handoffStatus,
                handoffRef.current.resumeDocument,
              )}
              injectedJavaScript={buildAccorPilotScript(phase)}
              onMessage={({ nativeEvent }) =>
                void receive(nativeEvent.url, nativeEvent.data)
              }
              onShouldStartLoadWithRequest={({
                url,
                isTopFrame,
                navigationType,
              }) => {
                if (
                  navigationType === 'formsubmit' ||
                  navigationType === 'formresubmit'
                ) {
                  initialLoad.current = false;
                }
                const topFrame = isTopFrame === true;
                const decision = shouldAllowAccorNavigation(url, topFrame);
                if (topFrame) {
                  setBlockedNavigation(decision.blockedTopFrame);
                  if (decision.blockedTopFrame) {
                    let origin = 'non-URL';
                    try {
                      origin = new URL(url).origin;
                    } catch {
                      origin = url.split('?')[0]?.slice(0, 40) || 'unknown';
                    }
                    setBlockedOrigin(origin);
                    if (__DEV__) {
                      console.warn(
                        '[AccorPilot] blocked top-frame origin:',
                        origin,
                      );
                    }
                  } else {
                    setBlockedOrigin(null);
                  }
                  if (decision.allow) pauseForLogin(url);
                }
                return decision.allow;
              }}
              onError={({ nativeEvent }) => loadFailed(nativeEvent.code)}
              renderError={() => <View />}
            />
          </View>
        )}
        <PartnerSyncResultModal
          result={result}
          onDone={result?.ok ? onSynced : close}
          onRetry={result && !result.ok ? retry : undefined}
          signInScope={{ ownerId, providerId: 'accor' }}
        />
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 4,
    paddingBottom: 6,
  },
  title: { fontSize: 18, fontWeight: '600' },
  close: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 },
  retry: {
    marginHorizontal: 16,
    marginBottom: 12,
    minHeight: 48,
    paddingHorizontal: 20,
    borderRadius: 24,
    justifyContent: 'center',
    alignItems: 'center',
  },
  hint: { paddingHorizontal: 16, paddingBottom: 12, lineHeight: 20 },
  status: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginHorizontal: 16,
    marginBottom: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 16,
  },
  statusTitle: { fontSize: 15, fontWeight: '600' },
  statusText: { flex: 1, gap: 3 },
  webWrap: { flex: 1, borderTopWidth: StyleSheet.hairlineWidth },
});
