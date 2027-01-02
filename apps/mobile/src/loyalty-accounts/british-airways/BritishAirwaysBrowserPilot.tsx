import { StatusBar } from 'expo-status-bar';
import { partnerPilotStyles as styles } from '../partnerPilotStyles';
import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { WebView } from 'react-native-webview';
import { PartnerWebView } from '../PartnerWebView';
import { supportsPartnerBrowser } from '../partnerSession';
import { PartnerSyncResultModal } from '../../components/PartnerSyncResultModal';
import type { PartnerSyncAttempt } from '../../observability/syncStatusEmit';
import { useWallet } from '../../state/WalletContext';
import {
  createPartnerAuthHandoff,
  PARTNER_SIGN_IN_CONTINUE_LABEL,
  partnerContinueLoadScript,
  partnerHandoffDocumentScript,
  partnerResumeAssignment,
  readPartnerPilotEnvelope,
  reducePartnerAuthHandoff,
} from '../authHandoff';
import {
  partnerSummaryFields,
  partnerSyncFailureResult,
  partnerSyncSuccessResult,
  type PartnerSyncResult,
} from '../partnerSyncResult';
import {
  BRITISH_AIRWAYS_ACCOUNT_URL,
  britishAirwaysIntegration,
  britishAirwaysPage,
  shouldAllowBritishAirwaysNavigation,
} from './index';
import {
  buildBritishAirwaysObserver,
  readBritishAirwaysSummary,
} from './summaryScript';
import { parseBritishAirwaysExpiryDate } from './sync';
import { formatDisplayDate } from '../../utils/dates';

export const britishAirwaysBrowserPilotEnabled =
  supportsPartnerBrowser('british-airways') &&
  britishAirwaysIntegration.automaticSyncAvailable;

interface BritishAirwaysBrowserPilotProps {
  ownerId: string;
  accountId?: string;
  syncAttempt?: PartnerSyncAttempt;
  onClose: () => void;
  onSynced: () => void;
}

const observerScript = buildBritishAirwaysObserver();
const PROGRAM_NAME = 'British Airways Club';

export function BritishAirwaysBrowserPilot({
  ownerId,
  accountId,
  syncAttempt,
  onClose,
  onSynced,
}: BritishAirwaysBrowserPilotProps) {
  const { palette, resolvedTheme, authUser, saveBritishAirwaysSync } =
    useWallet();
  const [generation, setGeneration] = useState(0);
  const [status, setStatus] = useState(createPartnerAuthHandoff());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PartnerSyncResult | null>(null);
  const [blockedNavigation, setBlockedNavigation] = useState(false);
  const [blockedOrigin, setBlockedOrigin] = useState<string | null>(null);
  const webView = useRef<React.ComponentRef<typeof WebView>>(null);
  const handoff = useRef(status);
  const opened = useRef(true);
  const saving = useRef(false);
  const failed = useRef(false);
  const currentGeneration = useRef(0);
  const documentSerial = useRef(0);
  const currentOwner = useRef(authUser?.id);
  currentOwner.current = authUser?.id;

  const isCurrent = (attemptGeneration: number) =>
    opened.current &&
    currentOwner.current === ownerId &&
    currentGeneration.current === attemptGeneration;

  const fail = (message: string) => {
    failed.current = true;
    setError(message);
    setResult(partnerSyncFailureResult(PROGRAM_NAME, message));
  };

  const updateHandoff = (next: typeof status) => {
    handoff.current = next;
    setStatus(next);
  };

  useEffect(() => {
    opened.current = true;
    return () => {
      opened.current = false;
    };
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: This deadline is tied to the current attempt and stage, not to handler identities recreated on every render.
  useEffect(() => {
    if (status.status === 'paused' || busy || error || result) return;
    const timeout = setTimeout(() => {
      if (
        opened.current &&
        currentOwner.current === ownerId &&
        currentGeneration.current === generation &&
        !saving.current &&
        handoff.current.status !== 'paused'
      ) {
        fail('We couldn’t read your Avios. Check your sign-in and try again.');
      }
    }, 24000);
    return () => clearTimeout(timeout);
  }, [generation, ownerId, status.status, busy, error, result]);

  const pauseForSignIn = (url: string) => {
    if (
      !isCurrent(generation) ||
      saving.current ||
      failed.current ||
      handoff.current.status === 'paused' ||
      britishAirwaysPage(url) !== 'login'
    )
      return;
    const decision = reducePartnerAuthHandoff(handoff.current, 'verification', {
      accountUrl: BRITISH_AIRWAYS_ACCOUNT_URL,
      allowAccountUrl: true,
      ownerMatches: true,
      accountPage: false,
    });
    webView.current?.injectJavaScript(partnerHandoffDocumentScript('paused'));
    updateHandoff(decision.state);
  };

  const continueAfterSignIn = () => {
    if (!isCurrent(generation) || handoff.current.status !== 'paused') return;
    const decision = reducePartnerAuthHandoff(handoff.current, 'continue', {
      accountUrl: BRITISH_AIRWAYS_ACCOUNT_URL,
      allowAccountUrl: true,
      ownerMatches: true,
      accountPage: false,
      resumeDocument: `british-airways-${generation}-${++documentSerial.current}`,
    });
    updateHandoff(decision.state);
  };

  const resumeContinueCapture = () => {
    if (!isCurrent(generation) || saving.current || failed.current) return;
    if (
      handoff.current.status !== 'resuming' ||
      !handoff.current.resumeDocument
    )
      return;
    webView.current?.injectJavaScript(
      partnerContinueLoadScript(handoff.current.resumeDocument, observerScript),
    );
  };

  useEffect(() => {
    if (status.status === 'resuming') {
      webView.current?.injectJavaScript(
        partnerResumeAssignment(BRITISH_AIRWAYS_ACCOUNT_URL),
      );
    }
  }, [status]);

  const receive = async (url: string, data: string) => {
    if (!isCurrent(generation) || saving.current || failed.current) return;
    if (britishAirwaysPage(url) !== 'account') return;
    const envelope = readPartnerPilotEnvelope(data);
    const summary = readBritishAirwaysSummary(envelope.payload);
    if (!summary) return;
    const decision = reducePartnerAuthHandoff(handoff.current, 'summary', {
      accountUrl: BRITISH_AIRWAYS_ACCOUNT_URL,
      allowAccountUrl: true,
      ownerMatches: true,
      accountPage: true,
      messageDocument: envelope.document,
    });
    if (!decision.apply) return;
    saving.current = true;
    setBusy(true);
    updateHandoff(decision.state);
    let issue: string | null;
    try {
      issue = await saveBritishAirwaysSync(
        ownerId,
        summary,
        accountId,
        new Date().toISOString(),
        syncAttempt,
      );
    } catch {
      issue = 'LibreMiles couldn’t save your Avios balance.';
    }
    if (!isCurrent(generation)) return;
    saving.current = false;
    setBusy(false);
    if (issue) fail(issue);
    else {
      const fields = partnerSummaryFields({
        balance: summary.balance,
        unit: 'Avios',
        tier: summary.tier,
      });
      const expiryDate = parseBritishAirwaysExpiryDate(summary.expiryDate);
      if (expiryDate)
        fields.push({ label: 'Expiry', value: formatDisplayDate(expiryDate) });
      setResult(partnerSyncSuccessResult(PROGRAM_NAME, fields));
    }
  };

  const retry = () => {
    if (!isCurrent(generation) || saving.current) return;
    currentGeneration.current += 1;
    failed.current = false;
    updateHandoff(createPartnerAuthHandoff(currentGeneration.current + 1));
    setGeneration(currentGeneration.current);
    setError(null);
    setResult(null);
    setBlockedNavigation(false);
    setBlockedOrigin(null);
  };

  const close = () => {
    if (saving.current) return;
    opened.current = false;
    onClose();
  };

  const finishSuccess = () => {
    opened.current = false;
    onSynced();
  };

  return (
    <Modal animationType="slide" onRequestClose={close}>
      <SafeAreaView style={[styles.container, { backgroundColor: palette.bg }]}>
        <View style={styles.header}>
          <Text style={[styles.title, { color: palette.ink }]}>
            {accountId
              ? 'Sync British Airways Club'
              : 'Connect British Airways Club'}
          </Text>
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={close}
            style={styles.close}
          >
            <Text style={{ color: palette.ink }}>Close</Text>
          </Pressable>
          <StatusBar style={resolvedTheme === 'dark' ? 'light' : 'dark'} />
        </View>
        <View
          style={[
            styles.status,
            { backgroundColor: error ? palette.warningTint : palette.tint },
          ]}
        >
          {!error && status.status !== 'paused' && !result && (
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
                : status.status === 'paused'
                  ? 'Complete sign-in'
                  : 'Syncing account information'}
            </Text>
            <Text style={{ color: palette.ink }}>
              {error ??
                (busy
                  ? 'Saving your Avios…'
                  : status.status === 'paused'
                    ? 'Sign in on the British Airways website, then tap continue.'
                    : 'Checking your British Airways Club account… Keep LibreMiles open.')}
            </Text>
          </View>
        </View>
        {(error || status.status === 'paused') && !result && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              error ? 'Retry' : PARTNER_SIGN_IN_CONTINUE_LABEL
            }
            onPress={error ? retry : continueAfterSignIn}
            style={[styles.retry, { backgroundColor: palette.accentButton }]}
          >
            <Text
              style={[styles.statusTitle, { color: palette.accentButtonText }]}
            >
              {error ? 'Retry' : PARTNER_SIGN_IN_CONTINUE_LABEL}
            </Text>
          </Pressable>
        )}
        {!error && blockedNavigation && (
          <Text
            accessibilityRole="alert"
            style={[styles.hint, { color: palette.warning }]}
          >
            This link opens outside British Airways. Stay on the British Airways
            website to continue here.
            {__DEV__ && blockedOrigin ? ` (Blocked: ${blockedOrigin})` : ''}
          </Text>
        )}
        {!error && !result && (
          <PartnerWebView
            ownerId={ownerId}
            partnerId="british-airways"
            key={generation}
            containerStyle={[
              styles.webWrap,
              { borderTopColor: palette.border },
            ]}
            ref={webView}
            source={{ uri: BRITISH_AIRWAYS_ACCOUNT_URL }}
            originWhitelist={['*']}
            webviewDebuggingEnabled={__DEV__}
            injectedJavaScriptBeforeContentLoaded={partnerHandoffDocumentScript(
              status.status,
              status.resumeDocument,
            )}
            injectedJavaScript={observerScript}
            onLoadEnd={resumeContinueCapture}
            onShouldStartLoadWithRequest={({ url, isTopFrame }) => {
              const topFrame = isTopFrame !== false;
              const decision = shouldAllowBritishAirwaysNavigation(
                url,
                topFrame,
              );
              if (topFrame) {
                setBlockedNavigation(decision.blockedTopFrame);
                if (decision.blockedTopFrame) {
                  let origin = 'non-URL';
                  try {
                    origin = new URL(url).origin;
                  } catch {
                    origin = 'invalid URL';
                  }
                  setBlockedOrigin(origin);
                  if (__DEV__)
                    console.warn(
                      '[BritishAirwaysPilot] blocked top-frame origin:',
                      origin,
                    );
                } else {
                  setBlockedOrigin(null);
                }
              }
              if (!decision.allow) return false;
              if (!isCurrent(generation) || saving.current || failed.current)
                return true;
              if (topFrame && britishAirwaysPage(url) === 'login')
                pauseForSignIn(url);
              return true;
            }}
            onNavigationStateChange={({ url }) => {
              if (britishAirwaysPage(url) === 'login') pauseForSignIn(url);
            }}
            onMessage={({ nativeEvent }) =>
              void receive(nativeEvent.url, nativeEvent.data)
            }
            onError={() => {
              if (isCurrent(generation) && !saving.current)
                fail('British Airways couldn’t load. Try again.');
            }}
            onContentProcessDidTerminate={() => {
              if (isCurrent(generation) && !saving.current)
                fail('The British Airways page closed. Try again.');
            }}
            onRenderProcessGone={() => {
              if (isCurrent(generation) && !saving.current)
                fail('The British Airways page closed. Try again.');
            }}
            renderError={() => <View />}
          />
        )}
        <PartnerSyncResultModal
          result={result}
          onDone={result?.ok ? finishSuccess : close}
          onRetry={result && !result.ok ? retry : undefined}
          signInScope={{ ownerId, providerId: 'british-airways' }}
        />
      </SafeAreaView>
    </Modal>
  );
}
