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
import { formatDisplayDate } from '../../utils/dates';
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
  isQatarLoginUrl,
  isQatarSummaryPath,
  QATAR_ACCOUNT_URL,
  qatarBalanceUrl,
  qatarDestination,
  qatarEntries,
  qatarRetryDelay,
  shouldAllowQatarNavigation,
} from './index';
import { buildQatarPilotScript } from './summaryScript';
import {
  type QatarBalanceIdentity,
  type QatarSummary,
  readQatarBalanceIdentity,
  readQatarSummary,
} from './sync';

export const qatarBrowserPilotEnabled = supportsPartnerBrowser('qatar-airways');

interface QatarBrowserPilotProps {
  ownerId: string;
  syncAttempt?: PartnerSyncAttempt;
  accountId?: string;
  onClose: () => void;
  onSynced: () => void;
}

const progressText = {
  opening: 'Opening Qatar Privilege Club…',
  verification:
    'Sign in on Qatar Airways using your Privilege Club number or email and password, then tap continue.',
  checking: 'Syncing your Privilege Club account information…',
  unavailable:
    'Qatar didn’t show an Avios balance on this page. Your wallet balance is unchanged.',
  saving: 'Saving your balance…',
};

export function QatarBrowserPilot({
  ownerId,
  syncAttempt,
  accountId,
  onClose,
  onSynced,
}: QatarBrowserPilotProps) {
  const { palette, resolvedTheme, authUser, saveQatarSync } = useWallet();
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
      partner: 'qatar-airways',
      outcome: 'failure',
      errorMessage: message,
      syncStep,
    });
    setError(message);
    setResult(partnerSyncFailureResult('Qatar Privilege Club', message));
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
  const balanceIdentity = useRef<
    (QatarBalanceIdentity & { path: string }) | null
  >(null);
  const [balanceUrl, setBalanceUrl] = useState<string | null>(null);
  const resumeDocumentRef = useRef<string | null>(null);
  const reportedBlockedOrigins = useRef(new Set<string>());
  const documentSerial = useRef(0);
  const authUserIdRef = useRef<string | null>(authUser?.id ?? null);
  authUserIdRef.current = authUser?.id ?? null;

  const commitHandoff = (state: PartnerAuthHandoffState) => {
    handoffRef.current = state;
    setHandoffStatus(state.status);
  };

  const decide = (signal: PartnerHandoffSignal, url?: string) => {
    const decision = reducePartnerAuthHandoff(handoffRef.current, signal, {
      accountUrl: QATAR_ACCOUNT_URL,
      allowAccountUrl: qatarDestination(QATAR_ACCOUNT_URL) === 'qatar',
      ownerMatches: authUserIdRef.current === ownerId,
      accountPage: url ? isQatarSummaryPath(url) : false,
      resumeDocument: resumeDocumentRef.current,
    });
    if (decision.state.status === 'paused') {
      balanceIdentity.current = null;
      setBalanceUrl(null);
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
    if (!isQatarLoginUrl(url)) return;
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

  // biome-ignore lint/correctness/useExhaustiveDependencies: The deadline restarts for a new balance URL or attempt, not for handlers recreated on every render.
  useEffect(() => {
    if (
      handoffStatus === 'paused' ||
      stage === 'verification' ||
      stage === 'unavailable' ||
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
          'We couldn’t find your signed-in Privilege Club account yet. Tap Retry to sign in again.',
        );
        return;
      }
      reportSyncError(
        'Qatar Privilege Club is taking too long to respond. Your balance hasn’t changed.',
      );
    }, timeoutMs);
    return () => clearTimeout(timeout);
  }, [stage, error, retryDelay, handoffStatus, ownerId, balanceUrl]);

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
        buildQatarPilotScript(undefined, balanceIdentity.current ?? undefined),
      ),
    );
  };

  const retry = () => {
    balanceIdentity.current = null;
    setBalanceUrl(null);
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
    reportedBlockedOrigins.current.clear();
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
    const delay = qatarRetryDelay(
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
        ? 'The connection to Qatar Privilege Club dropped. Check your connection and try again.'
        : `Qatar Privilege Club couldn’t load (error ${code}).`,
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
    resumeDocumentRef.current = `qatar-${handoffRef.current.sessionId}-${documentSerial.current}`;
    const decision = reducePartnerAuthHandoff(handoffRef.current, 'continue', {
      accountUrl: QATAR_ACCOUNT_URL,
      allowAccountUrl: qatarDestination(QATAR_ACCOUNT_URL) === 'qatar',
      ownerMatches: authUserIdRef.current === ownerId,
      accountPage: false,
      resumeDocument: resumeDocumentRef.current,
    });
    commitHandoff(decision.state);
    if (!decision.navigateTo) return;
    resumeUrlRef.current = decision.navigateTo;
    setStage('checking');
    if (__DEV__) console.info('[QatarPilot] Continue accepted');
  };

  const persistSummary = async (
    summary: QatarSummary,
  ): Promise<string | null> => {
    try {
      return await saveQatarSync(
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
      qatarDestination(url) !== 'qatar'
    ) {
      return;
    }

    const envelope = readPartnerPilotEnvelope(data);
    const balanceRoute = qatarBalanceUrl(url);
    const identity = balanceRoute
      ? readQatarBalanceIdentity(envelope.payload)
      : null;
    const signal = identity
      ? 'signed-in'
      : readPartnerPilotSignal(envelope.payload);
    if (!signal || signal === 'continue' || signal === 'cancel') return;
    const accountPage = isQatarSummaryPath(url);
    const handoff = handoffRef.current;
    // A queued message from before Continue must not pause the new dashboard.
    // Actual login navigations are still handled by pauseForLogin.
    if (
      handoff.status === 'resuming' &&
      envelope.document !== handoff.resumeDocument
    ) {
      if (__DEV__ && signal === 'verification') {
        console.info(
          '[QatarPilot] Ignored verification from the previous document',
        );
      }
      return;
    }
    if (__DEV__ && handoff.status === 'resuming') {
      console.info(
        '[QatarPilot] Resumed page signal:',
        signal,
        accountPage ? 'dashboard' : 'other page',
      );
    }
    const decision = reducePartnerAuthHandoff(handoff, signal, {
      accountUrl: QATAR_ACCOUNT_URL,
      allowAccountUrl: qatarDestination(QATAR_ACCOUNT_URL) === 'qatar',
      ownerMatches: authUserIdRef.current === ownerId,
      accountPage,
      messageDocument: envelope.document,
    });
    if (decision.state.status === 'paused') {
      balanceIdentity.current = null;
      setBalanceUrl(null);
      resumeUrlRef.current = null;
      resumeDocumentRef.current = null;
      webRef.current?.injectJavaScript(partnerHandoffDocumentScript('paused'));
    }
    commitHandoff(decision.state);
    if (!decision.apply) {
      if (decision.state.status === 'paused') setStage('verification');
      return;
    }

    if (identity && balanceRoute) {
      if (!balanceIdentity.current) {
        balanceIdentity.current = {
          ...identity,
          path: new URL(balanceRoute).pathname,
        };
        setBalanceUrl(balanceRoute);
        setStage('checking');
      }
      return;
    }

    if (envelope.payload === 'qatar-signed-in') {
      if (!accountRequestedRef.current && !isQatarSummaryPath(url)) {
        accountRequestedRef.current = true;
        setStage('opening');
        setAccountRequested(true);
      }
      return;
    }
    if (envelope.payload === 'qatar-checking') {
      setStage('checking');
      return;
    }
    if (envelope.payload === 'qatar-summary-unavailable') {
      setStage('unavailable');
      return;
    }

    // Only save a balance from the dedicated page opened for this dashboard identity.
    if (
      !balanceIdentity.current ||
      new URL(url).pathname !== balanceIdentity.current.path
    ) {
      return;
    }

    const summary = readQatarSummary(envelope.payload);
    if (!summary || summary.memberId !== balanceIdentity.current.memberId)
      return;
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
    const fields = partnerSummaryFields({
      balance: summary.balance,
      unit: 'Avios',
      tier: summary.tier,
      pointsExpiry: summary.pointsExpiry,
    });
    if (summary.expiryDate)
      fields.push({
        label: 'Expiry',
        value: formatDisplayDate(summary.expiryDate),
      });
    setResult(partnerSyncSuccessResult('Qatar Privilege Club', fields));
  };

  const currentUri =
    balanceUrl ??
    (accountRequested ? QATAR_ACCOUNT_URL : qatarEntries[attempt]!);

  return (
    <Modal animationType="slide" onRequestClose={close}>
      <StatusBar style={resolvedTheme === 'dark' ? 'light' : 'dark'} />
      <SafeAreaView style={[styles.container, { backgroundColor: palette.bg }]}>
        <View style={styles.header}>
          <Text style={[styles.title, { color: palette.ink }]}>
            {accountId
              ? 'Sync Qatar Privilege Club'
              : 'Connect Qatar Privilege Club'}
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
                  ? 'Connection lost. Reconnecting to Qatar Privilege Club…'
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
              balanceIdentity.current = null;
              setBalanceUrl(null);
              setStage('opening');
              accountRequestedRef.current = true;
              setAccountRequested(true);
            }}
            style={[styles.retry, { backgroundColor: palette.surfaceSoft }]}
          >
            <Text style={[styles.statusTitle, { color: palette.ink }]}>
              Open Privilege Club account
            </Text>
          </Pressable>
        )}
        {!error && blockedNavigation && (
          <Text
            accessibilityRole="alert"
            style={[styles.hint, { color: palette.warning }]}
          >
            This link opens outside Qatar Airways (www.qatarairways.com). Stay
            on Qatar Airways to continue here.
            {__DEV__ && blockedOrigin ? ` (Blocked: ${blockedOrigin})` : ''}
          </Text>
        )}
        {!error && !result && retryDelay === null && (
          <View style={[styles.webWrap, { borderTopColor: palette.border }]}>
            <PartnerWebView
              ownerId={ownerId}
              partnerId="qatar-airways"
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
              injectedJavaScript={buildQatarPilotScript(
                undefined,
                balanceIdentity.current ?? undefined,
              )}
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
                const topFrame = isTopFrame !== false;
                const decision = shouldAllowQatarNavigation(url, topFrame);
                if (!decision.allow && __DEV__) {
                  const origin = URL.canParse(url)
                    ? new URL(url).origin
                    : 'invalid URL';
                  const frame = topFrame ? 'top frame' : 'subframe';
                  const key = `${frame}: ${origin}`;
                  if (!reportedBlockedOrigins.current.has(key)) {
                    reportedBlockedOrigins.current.add(key);
                    console.warn('[QatarPilot] blocked navigation:', key);
                  }
                }
                if (topFrame) {
                  setBlockedNavigation(decision.blockedTopFrame);
                  if (decision.blockedTopFrame) {
                    setBlockedOrigin(
                      URL.canParse(url) ? new URL(url).origin : 'invalid URL',
                    );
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
          signInScope={{ ownerId, providerId: 'qatar-airways' }}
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
