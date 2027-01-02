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
  isMarriottLoginUrl,
  isMarriottSummaryPath,
  MARRIOTT_ACCOUNT_URL,
  marriottDestination,
  marriottEntries,
  marriottRetryDelay,
  shouldAllowMarriottNavigation,
} from './index';
import { buildMarriottPilotScript } from './summaryScript';
import { type MarriottSummary, readMarriottSummary } from './sync';

export const marriottBrowserPilotEnabled = supportsPartnerBrowser('marriott');

interface MarriottBrowserPilotProps {
  ownerId: string;
  syncAttempt?: PartnerSyncAttempt;
  accountId?: string;
  onClose: () => void;
  onSynced: () => void;
}

const progressText = {
  opening: 'Opening Marriott Bonvoy…',
  verification:
    'Sign in on Marriott Bonvoy using your email or member number and password, then tap continue.',
  checking: 'Syncing your Marriott Bonvoy account information…',
  unavailable:
    'We couldn’t read your Marriott Bonvoy Points balance. Open your account or try again.',
  saving: 'Saving your balance…',
};

export function MarriottBrowserPilot({
  ownerId,
  syncAttempt,
  accountId,
  onClose,
  onSynced,
}: MarriottBrowserPilotProps) {
  const { palette, resolvedTheme, authUser, saveMarriottSync } = useWallet();
  const [attempt, setAttempt] = useState(0);
  const [retryKey, setRetryKey] = useState(0);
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
      partner: 'marriott',
      outcome: 'failure',
      errorMessage: message,
      syncStep,
    });
    setError(message);
    setResult(partnerSyncFailureResult('Marriott Bonvoy', message));
  };
  const [handoffStatus, setHandoffStatus] =
    useState<PartnerAuthHandoffStatus>('automatic');
  const saving = stage === 'saving' && !error;
  const active = useRef(true);
  const captured = useRef(false);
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
    const decision = reducePartnerAuthHandoff(handoffRef.current, signal, {
      accountUrl: MARRIOTT_ACCOUNT_URL,
      allowAccountUrl: marriottDestination(MARRIOTT_ACCOUNT_URL) === 'marriott',
      ownerMatches: authUserIdRef.current === ownerId,
      accountPage: url ? isMarriottSummaryPath(url) : false,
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
    if (!isMarriottLoginUrl(url)) return;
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
    const timeoutMs = handoffStatus === 'resuming' ? 15000 : 60000;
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
          'We couldn’t find your signed-in Marriott Bonvoy account yet. Tap Retry to sign in again.',
        );
        return;
      }
      reportSyncError(
        'Marriott Bonvoy is taking too long to respond. Your balance hasn’t changed.',
      );
    }, timeoutMs);
    return () => clearTimeout(timeout);
  }, [stage, error, retryDelay, handoffStatus, ownerId]);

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
        buildMarriottPilotScript(),
      ),
    );
  };

  const retry = () => {
    setAccountRequested(false);
    accountRequestedRef.current = false;
    if (!active.current || authUserIdRef.current !== ownerId) return;
    initialLoad.current = true;
    captured.current = false;
    inFlight.current = false;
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
    const delay = marriottRetryDelay(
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
        ? 'The connection to Marriott Bonvoy dropped. Check your connection and try again.'
        : `Marriott Bonvoy couldn’t load (error ${code}).`,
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
    resumeDocumentRef.current = `marriott-${handoffRef.current.sessionId}-${documentSerial.current}`;
    const decision = reducePartnerAuthHandoff(handoffRef.current, 'continue', {
      accountUrl: MARRIOTT_ACCOUNT_URL,
      allowAccountUrl: marriottDestination(MARRIOTT_ACCOUNT_URL) === 'marriott',
      ownerMatches: authUserIdRef.current === ownerId,
      accountPage: false,
      resumeDocument: resumeDocumentRef.current,
    });
    commitHandoff(decision.state);
    if (!decision.navigateTo) return;
    resumeUrlRef.current = decision.navigateTo;
    setStage('checking');
  };

  const persistSummary = async (
    summary: MarriottSummary,
  ): Promise<string | null> => {
    try {
      return await saveMarriottSync(
        ownerId,
        summary,
        accountId,
        undefined,
        syncAttempt,
      );
    } catch {
      return 'LibreMiles couldn’t save the balance. Close this window and try again.';
    }
  };

  const receive = async (url: string, data: string) => {
    if (
      !active.current ||
      captured.current ||
      inFlight.current ||
      authUserIdRef.current !== ownerId ||
      marriottDestination(url) !== 'marriott'
    ) {
      return;
    }

    const envelope = readPartnerPilotEnvelope(data);
    const signal = readPartnerPilotSignal(envelope.payload);
    if (!signal || signal === 'continue' || signal === 'cancel') return;
    const accountPage = isMarriottSummaryPath(url);
    const decision = reducePartnerAuthHandoff(handoffRef.current, signal, {
      accountUrl: MARRIOTT_ACCOUNT_URL,
      allowAccountUrl: marriottDestination(MARRIOTT_ACCOUNT_URL) === 'marriott',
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

    if (envelope.payload === 'marriott-signed-in') {
      if (!accountRequestedRef.current && !isMarriottSummaryPath(url)) {
        accountRequestedRef.current = true;
        setStage('opening');
        setAccountRequested(true);
      }
      return;
    }
    if (envelope.payload === 'marriott-checking') {
      setStage('checking');
      return;
    }
    if (envelope.payload === 'marriott-summary-unavailable') {
      setStage('unavailable');
      return;
    }

    // Summary messages are accepted only from exact www.marriott.com summary routes.
    if (!isMarriottSummaryPath(url)) {
      return;
    }

    const summary = readMarriottSummary(envelope.payload);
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

    // Guard synchronously before await so duplicate valid messages cannot race.
    inFlight.current = true;
    setStage('saving');
    const issue = await persistSummary(summary);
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

    captured.current = true;
    setResult(
      partnerSyncSuccessResult(
        'Marriott Bonvoy',
        partnerSummaryFields({
          balance: summary.balance,
          unit: 'points',
          tier: summary.tier,
          pointsExpiry: summary.pointsExpiry,
        }),
      ),
    );
  };

  const currentUri = accountRequested
    ? MARRIOTT_ACCOUNT_URL
    : marriottEntries[attempt]!;

  return (
    <Modal animationType="slide" onRequestClose={close}>
      <StatusBar style={resolvedTheme === 'dark' ? 'light' : 'dark'} />
      <SafeAreaView style={[styles.container, { backgroundColor: palette.bg }]}>
        <View style={styles.header}>
          <Text style={[styles.title, { color: palette.ink }]}>
            {accountId ? 'Sync Marriott Bonvoy' : 'Connect Marriott Bonvoy'}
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
                  ? 'Connection lost. Reconnecting to Marriott Bonvoy…'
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
              Open Marriott Bonvoy account
            </Text>
          </Pressable>
        )}
        {!error && blockedNavigation && (
          <Text
            accessibilityRole="alert"
            style={[styles.hint, { color: palette.warning }]}
          >
            This link opens outside Marriott Bonvoy (www.marriott.com). Stay on
            Marriott Bonvoy to continue here.
            {__DEV__ && blockedOrigin ? ` (Blocked: ${blockedOrigin})` : ''}
          </Text>
        )}
        {!error && !result && retryDelay === null && (
          <View style={[styles.webWrap, { borderTopColor: palette.border }]}>
            <PartnerWebView
              ownerId={ownerId}
              partnerId="marriott"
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
              injectedJavaScript={buildMarriottPilotScript()}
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
                const decision = shouldAllowMarriottNavigation(url, topFrame);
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
                        '[MarriottPilot] blocked top-frame origin:',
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
          signInScope={{ ownerId, providerId: 'marriott' }}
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
