import { StatusBar } from 'expo-status-bar';
import { partnerPilotStyles as styles } from '../partnerPilotStyles';
import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  Text,
  View,
} from 'react-native';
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
  emiratesPage,
  EMIRATES_PROFILE_URL,
  shouldAllowEmiratesNavigation,
} from './index';
import { shouldStartPrivateEmiratesSignIn } from './signInRecovery';
import { buildEmiratesObserver, readEmiratesSummary } from './summaryScript';

export const emiratesBrowserPilotEnabled = supportsPartnerBrowser('emirates');

interface EmiratesBrowserPilotProps {
  ownerId: string;
  accountId?: string;
  syncAttempt?: PartnerSyncAttempt;
  onClose: () => void;
  onSynced: () => void;
}

const observerScript = buildEmiratesObserver();
const PROGRAM_NAME = 'Emirates Skywards';

export function EmiratesBrowserPilot({
  ownerId,
  accountId,
  syncAttempt,
  onClose,
  onSynced,
}: EmiratesBrowserPilotProps) {
  const { palette, resolvedTheme, authUser, saveEmiratesSync } = useWallet();
  const [generation, setGeneration] = useState(0);
  const [status, setStatus] = useState(createPartnerAuthHandoff());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PartnerSyncResult | null>(null);
  const [privateSignIn, setPrivateSignIn] = useState(false);
  const [blockedNavigation, setBlockedNavigation] = useState(false);
  const [blockedOrigin, setBlockedOrigin] = useState<string | null>(null);
  const memberInteracted = useRef(false);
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
        fail(
          'We couldn’t read your Skywards Miles. Check your sign-in and try again.',
        );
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
      emiratesPage(url) !== 'login'
    )
      return;
    const decision = reducePartnerAuthHandoff(handoff.current, 'verification', {
      accountUrl: EMIRATES_PROFILE_URL,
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
      accountUrl: EMIRATES_PROFILE_URL,
      allowAccountUrl: true,
      ownerMatches: true,
      accountPage: false,
      resumeDocument: `emirates-${generation}-${++documentSerial.current}`,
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
        partnerResumeAssignment(EMIRATES_PROFILE_URL),
      );
    }
  }, [status]);

  const receive = async (url: string, data: string) => {
    if (!isCurrent(generation) || saving.current || failed.current) return;
    if (emiratesPage(url) !== 'profile') return;
    const envelope = readPartnerPilotEnvelope(data);
    const summary = readEmiratesSummary(envelope.payload);
    if (!summary) return;
    const decision = reducePartnerAuthHandoff(handoff.current, 'summary', {
      accountUrl: EMIRATES_PROFILE_URL,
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
      issue = await saveEmiratesSync(
        ownerId,
        summary,
        accountId,
        new Date().toISOString(),
        syncAttempt,
      );
    } catch {
      issue = 'LibreMiles couldn’t save your Skywards balance.';
    }
    if (!isCurrent(generation)) return;
    saving.current = false;
    setBusy(false);
    if (issue) fail(issue);
    else {
      setResult(
        partnerSyncSuccessResult(
          PROGRAM_NAME,
          partnerSummaryFields({
            balance: summary.balance,
            unit: 'Skywards Miles',
            tier: summary.tier,
          }),
        ),
      );
    }
  };

  const retry = () => {
    if (!isCurrent(generation) || saving.current) return;
    memberInteracted.current = false;
    currentGeneration.current += 1;
    failed.current = false;
    updateHandoff(createPartnerAuthHandoff(currentGeneration.current + 1));
    setGeneration(currentGeneration.current);
    setError(null);
    setResult(null);
    setBlockedNavigation(false);
    setBlockedOrigin(null);
  };

  const handleLogin = (url: string) => {
    if (!isCurrent(generation) || saving.current || failed.current)
      return false;
    if (
      Platform.OS === 'ios' &&
      shouldStartPrivateEmiratesSignIn(
        url,
        handoff.current.status,
        privateSignIn,
        memberInteracted.current,
      )
    ) {
      setPrivateSignIn(true);
      retry();
      return false;
    }
    pauseForSignIn(url);
    return true;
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
            {accountId ? 'Sync Emirates Skywards' : 'Connect Emirates Skywards'}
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
                  ? 'Saving your Skywards Miles…'
                  : status.status === 'paused'
                    ? 'Sign in on the Emirates website, then tap continue.'
                    : 'Checking your Emirates Skywards account… Keep LibreMiles open.')}
            </Text>
            {!error && privateSignIn && status.status === 'paused' && (
              <Text style={{ color: palette.ink }}>
                This private sign-in lasts for this sync.
              </Text>
            )}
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
            This link opens outside Emirates. Stay on the Emirates website to
            continue here.
            {__DEV__ && blockedOrigin ? ` (Blocked: ${blockedOrigin})` : ''}
          </Text>
        )}
        {!error && !result && (
          <PartnerWebView
            ownerId={ownerId}
            partnerId="emirates"
            key={generation}
            containerStyle={[
              styles.webWrap,
              { borderTopColor: palette.border },
            ]}
            incognito={privateSignIn}
            ref={webView}
            source={{ uri: EMIRATES_PROFILE_URL }}
            originWhitelist={['*']}
            webviewDebuggingEnabled={__DEV__}
            injectedJavaScriptBeforeContentLoaded={partnerHandoffDocumentScript(
              status.status,
              status.resumeDocument,
            )}
            injectedJavaScript={observerScript}
            onTouchStart={() => {
              memberInteracted.current = true;
            }}
            onLoadEnd={resumeContinueCapture}
            onShouldStartLoadWithRequest={({
              url,
              isTopFrame,
              navigationType,
            }) => {
              const topFrame = isTopFrame === true;
              if (
                topFrame &&
                (navigationType === 'formsubmit' ||
                  navigationType === 'formresubmit' ||
                  navigationType === 'click')
              )
                memberInteracted.current = true;
              const decision = shouldAllowEmiratesNavigation(url, topFrame);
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
                  if (__DEV__)
                    console.warn(
                      '[EmiratesPilot] blocked top-frame origin:',
                      origin,
                    );
                } else {
                  setBlockedOrigin(null);
                }
              }
              if (!decision.allow) return false;
              if (!isCurrent(generation) || saving.current || failed.current)
                return true;
              if (topFrame && emiratesPage(url) === 'login')
                return handleLogin(url);
              return true;
            }}
            onNavigationStateChange={({ url }) => {
              if (emiratesPage(url) === 'login') handleLogin(url);
            }}
            onMessage={({ nativeEvent }) =>
              void receive(nativeEvent.url, nativeEvent.data)
            }
            onError={() => {
              if (isCurrent(generation) && !saving.current)
                fail('Emirates couldn’t load. Try again.');
            }}
            onContentProcessDidTerminate={() => {
              if (isCurrent(generation) && !saving.current)
                fail('The Emirates page closed. Try again.');
            }}
            onRenderProcessGone={() => {
              if (isCurrent(generation) && !saving.current)
                fail('The Emirates page closed. Try again.');
            }}
            renderError={() => <View />}
          />
        )}
        <PartnerSyncResultModal
          result={result}
          onDone={result?.ok ? finishSuccess : close}
          onRetry={result && !result.ok ? retry : undefined}
          signInScope={{ ownerId, providerId: 'emirates' }}
        />
      </SafeAreaView>
    </Modal>
  );
}
