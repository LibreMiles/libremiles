import { partnerPilotStyles as styles } from '../partnerPilotStyles';
import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, Text, View } from 'react-native';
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
  airIndiaDestination,
  airIndiaHandoffResumeUrl,
  isAirIndiaHandoffResumeUrl,
  airIndiaEntries,
  airIndiaPointsUrl,
  airIndiaRetryDelay,
  airIndiaTierStatusUrl,
} from './index';
import {
  type AirIndiaPilotPhase,
  buildAirIndiaPilotScript,
} from './summaryScript';
import {
  type AirIndiaSummary,
  type ApplyAirIndiaSyncOptions,
  readAirIndiaEnrichment,
  readAirIndiaSummary,
} from './sync';

export const airIndiaBrowserPilotEnabled = supportsPartnerBrowser('air-india');

interface AirIndiaBrowserPilotProps {
  ownerId: string;
  syncAttempt?: PartnerSyncAttempt;
  accountId?: string;
  onClose: () => void;
  onSynced: () => void;
}

const progressText = {
  opening: 'Opening Air India…',
  verification: 'Sign in on Air India, then tap continue.',
  checking: 'Syncing your Air India account information…',
  details: 'Syncing points expiry and tier…',
  saving: 'Saving your balance…',
};

export function AirIndiaBrowserPilot({
  ownerId,
  syncAttempt,
  accountId,
  onClose,
  onSynced,
}: AirIndiaBrowserPilotProps) {
  const { palette, resolvedTheme, authUser, saveAirIndiaSync } = useWallet();
  const [attempt, setAttempt] = useState(0);
  const [retryKey, setRetryKey] = useState(0);
  const [phase, setPhase] = useState<AirIndiaPilotPhase>('primary');
  const [retryDelay, setRetryDelay] = useState<number | null>(null);
  const initialLoad = useRef(true);
  const [blockedNavigation, setBlockedNavigation] = useState(false);
  const [stage, setStage] = useState<keyof typeof progressText>('opening');
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PartnerSyncResult | null>(null);
  const reportSyncError = (
    message: string,
    syncStep: 'sync' | 'save' = 'sync',
  ) => {
    syncAttempt?.report({
      partner: 'air-india',
      outcome: 'failure',
      errorMessage: message,
      syncStep,
    });
    setError(message);
    setResult(partnerSyncFailureResult('Air India Maharaja Club', message));
  };
  const [handoffStatus, setHandoffStatus] =
    useState<PartnerAuthHandoffStatus>('automatic');
  const saving = stage === 'saving' && !error;
  const active = useRef(true);
  const captured = useRef(false);
  const primaryObservedAt = useRef<string | undefined>(undefined);
  const baseSummaryRef = useRef<AirIndiaSummary | null>(null);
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
    const resumeUrl = airIndiaHandoffResumeUrl(phase);
    const decision = reducePartnerAuthHandoff(handoffRef.current, signal, {
      accountUrl: resumeUrl,
      allowAccountUrl: airIndiaDestination(resumeUrl) === 'air-india',
      ownerMatches: authUserIdRef.current === ownerId,
      accountPage: url ? isAirIndiaHandoffResumeUrl(url, phase) : false,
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

  const presentSuccess = (summary: AirIndiaSummary) => {
    captured.current = true;
    setResult(
      partnerSyncSuccessResult(
        'Air India Maharaja Club',
        partnerSummaryFields({
          balance: summary.balance,
          unit: 'Maharaja Points',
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
        ? 12000
        : phase === 'primary'
          ? 60000
          : phase === 'points'
            ? 12000
            : 8000;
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
          'We couldn’t find your signed-in Air India account yet. Tap Retry to sign in again.',
        );
        return;
      }
      if (phase === 'points' && baseSummaryRef.current) {
        if (!baseSummaryRef.current.tier) {
          setPhase('tier');
          return;
        }
        finishWithFallback();
        return;
      }
      if (phase === 'tier' && baseSummaryRef.current) {
        finishWithFallback();
        return;
      }
      reportSyncError(
        'Air India is taking too long to respond. Your balance hasn’t changed.',
      );
    }, timeoutMs);
    return () => clearTimeout(timeout);
  }, [stage, error, retryDelay, phase, handoffStatus, ownerId]);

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
        buildAirIndiaPilotScript(phase),
      ),
    );
  };

  const retry = () => {
    if (!active.current || authUserIdRef.current !== ownerId) return;
    initialLoad.current = true;
    baseSummaryRef.current = null;
    captured.current = false;
    inFlight.current = false;
    resumeUrlRef.current = null;
    resumeDocumentRef.current = null;
    commitHandoff(createPartnerAuthHandoff(handoffRef.current.sessionId));
    setRetryDelay(null);
    setPhase('primary');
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
    if (phase === 'points' && baseSummaryRef.current) {
      if (!baseSummaryRef.current.tier) {
        setPhase('tier');
        return;
      }
      finishWithFallback();
      return;
    }
    if (phase === 'tier' && baseSummaryRef.current) {
      finishWithFallback();
      return;
    }
    const delay = airIndiaRetryDelay(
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
        ? 'The connection to Air India dropped. Check your connection and try again.'
        : `Air India couldn’t load (error ${code}).`,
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
    resumeDocumentRef.current = `air-india-${handoffRef.current.sessionId}-${documentSerial.current}`;
    const resumeUrl = airIndiaHandoffResumeUrl(phase);
    const decision = reducePartnerAuthHandoff(handoffRef.current, 'continue', {
      accountUrl: resumeUrl,
      allowAccountUrl: airIndiaDestination(resumeUrl) === 'air-india',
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
    summary: AirIndiaSummary,
    options?: ApplyAirIndiaSyncOptions,
  ): Promise<string | null> => {
    try {
      return await saveAirIndiaSync(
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

  const receive = async (url: string, data: string) => {
    if (
      !active.current ||
      captured.current ||
      inFlight.current ||
      authUserIdRef.current !== ownerId ||
      airIndiaDestination(url) !== 'air-india'
    ) {
      return;
    }

    const envelope = readPartnerPilotEnvelope(data);
    const signal = readPartnerPilotSignal(envelope.payload);
    if (!signal || signal === 'continue' || signal === 'cancel') return;

    const accountPage = isAirIndiaHandoffResumeUrl(url, phase);
    const resumeUrl = airIndiaHandoffResumeUrl(phase);
    const decision = reducePartnerAuthHandoff(handoffRef.current, signal, {
      accountUrl: resumeUrl,
      allowAccountUrl: airIndiaDestination(resumeUrl) === 'air-india',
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

    if (
      envelope.payload === 'air-india-verification' ||
      envelope.payload === 'air-india-checking'
    ) {
      if (phase !== 'primary' && baseSummaryRef.current) {
        return;
      }
      setStage(
        envelope.payload === 'air-india-verification'
          ? 'verification'
          : 'checking',
      );
      return;
    }

    if (phase === 'primary') {
      const summary = readAirIndiaSummary(envelope.payload);
      if (!summary) return;
      if (
        !partnerMaySaveSummary(
          handoffRef.current.status,
          isAirIndiaHandoffResumeUrl(url, 'primary'),
          handoffRef.current.resumeDocument,
          envelope.document,
        )
      ) {
        return;
      }
      baseSummaryRef.current = summary;
      inFlight.current = true;
      setStage('saving');
      primaryObservedAt.current = new Date().toISOString();
      const issue = await persistSummary(summary, {
        observedAt: primaryObservedAt.current,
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
        captured.current = true;
        reportSyncError(issue, 'save');
        return;
      }
      if (!summary.pointsExpiry) {
        setStage('details');
        setPhase('points');
        return;
      }
      if (!summary.tier) {
        setStage('details');
        setPhase('tier');
        return;
      }
      presentSuccess(summary);
      return;
    }

    const enrichment = readAirIndiaEnrichment(envelope.payload);
    const base = baseSummaryRef.current;
    if (!enrichment || !base) return;
    if (enrichment.page !== phase) return;

    if (enrichment.memberId && enrichment.memberId !== base.memberId) {
      finishWithFallback();
      return;
    }

    const merged: AirIndiaSummary = {
      ...base,
      tier: enrichment.tier ?? base.tier,
      pointsExpiry: enrichment.pointsExpiry ?? base.pointsExpiry,
    };
    const updatedOptional =
      merged.tier !== base.tier ||
      merged.pointsExpiry?.amount !== base.pointsExpiry?.amount ||
      merged.pointsExpiry?.month !== base.pointsExpiry?.month ||
      merged.pointsExpiry?.year !== base.pointsExpiry?.year;

    if (updatedOptional) {
      if (partnerUserHasControl(handoffRef.current.status)) return;
      inFlight.current = true;
      const issue = await persistSummary(
        {
          memberId: base.memberId,
          balance: base.balance,
          tier: enrichment.tier,
          pointsExpiry: enrichment.pointsExpiry,
        },
        {
          preserveSyncTimestamp: true,
          expectedLastSyncedAt: primaryObservedAt.current,
        },
      );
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
    }

    baseSummaryRef.current = merged;

    if (phase === 'points' && !merged.tier) {
      setPhase('tier');
      return;
    }

    presentSuccess(merged);
  };

  const currentUri =
    phase === 'points'
      ? airIndiaPointsUrl
      : phase === 'tier'
        ? airIndiaTierStatusUrl
        : airIndiaEntries[attempt]!;

  return (
    <Modal animationType="slide" onRequestClose={close}>
      <StatusBar style={resolvedTheme === 'dark' ? 'light' : 'dark'} />
      <SafeAreaView style={[styles.container, { backgroundColor: palette.bg }]}>
        <View style={styles.header}>
          <Text style={[styles.title, { color: palette.ink }]}>
            {accountId ? 'Sync Air India' : 'Connect Air India'}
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
            { backgroundColor: error ? palette.warningTint : palette.tint },
          ]}
        >
          {!error && handoffStatus !== 'paused' && (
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
                : handoffStatus === 'paused'
                  ? 'Complete sign-in'
                  : 'Syncing account information'}
            </Text>
            <Text style={{ color: palette.ink }}>
              {error ??
                (retryDelay !== null
                  ? 'Connection lost. Reconnecting to Air India…'
                  : handoffStatus === 'paused'
                    ? progressText.verification
                    : `${progressText[stage]} Keep LibreMiles open.`)}
            </Text>
          </View>
        </View>
        {error && !captured.current && (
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
        {!error && blockedNavigation && (
          <Text
            accessibilityRole="alert"
            style={[styles.hint, { color: palette.warning }]}
          >
            This link opens outside Air India. Use Email / Mobile to continue
            here.
          </Text>
        )}
        {!error && !result && retryDelay === null && (
          <View style={[styles.webWrap, { borderTopColor: palette.border }]}>
            <PartnerWebView
              ownerId={ownerId}
              partnerId="air-india"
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
              originWhitelist={['*']}
              injectedJavaScriptBeforeContentLoaded={partnerHandoffDocumentScript(
                partnerUserHasControl(handoffRef.current.status)
                  ? handoffRef.current.status
                  : handoffStatus,
                handoffRef.current.resumeDocument,
              )}
              injectedJavaScript={buildAirIndiaPilotScript(phase)}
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
                )
                  initialLoad.current = false;
                const allowed = airIndiaDestination(url) === 'air-india';
                if (isTopFrame) {
                  setBlockedNavigation(!allowed);
                  if (
                    !allowed &&
                    phase !== 'primary' &&
                    baseSummaryRef.current &&
                    partnerMayFinishWithFallback(handoffRef.current.status)
                  ) {
                    finishWithFallback();
                    return false;
                  }
                }
                return allowed;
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
          signInScope={{ ownerId, providerId: 'air-india' }}
        />
      </SafeAreaView>
    </Modal>
  );
}
