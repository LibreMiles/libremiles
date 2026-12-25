import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import type { PartnerSyncAttempt } from '../../observability/syncStatusEmit';
import { useWallet } from '../../state/WalletContext';
import {
  createPartnerAuthHandoff,
  PARTNER_SIGN_IN_CONTINUE_LABEL,
  partnerHandoffDocumentScript,
  partnerResumeAssignment,
  readPartnerPilotEnvelope,
  reducePartnerAuthHandoff,
} from '../authHandoff';
import { emiratesPage, emiratesPilotConfigured, EMIRATES_PROFILE_URL } from './index';
import { buildEmiratesObserver, readEmiratesSummary } from './summaryScript';

export const emiratesBrowserPilotEnabled = Platform.OS === 'ios' && emiratesPilotConfigured;

interface EmiratesBrowserPilotProps {
  ownerId: string;
  accountId?: string;
  syncAttempt?: PartnerSyncAttempt;
  onClose: () => void;
  onSynced: () => void;
}

const observerScript = buildEmiratesObserver();

export function EmiratesBrowserPilot({ ownerId, accountId, syncAttempt, onClose, onSynced }: EmiratesBrowserPilotProps) {
  const { palette, authUser, saveEmiratesSync } = useWallet();
  const [generation, setGeneration] = useState(0);
  const [status, setStatus] = useState(createPartnerAuthHandoff());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const webView = useRef<WebView<unknown>>(null);
  const handoff = useRef(status);
  const opened = useRef(true);
  const saving = useRef(false);
  const failed = useRef(false);
  const currentGeneration = useRef(0);
  const documentSerial = useRef(0);
  const currentOwner = useRef(authUser?.id);
  currentOwner.current = authUser?.id;

  const isCurrent = (attemptGeneration: number) =>
    opened.current && currentOwner.current === ownerId && currentGeneration.current === attemptGeneration;

  const fail = (message: string) => {
    failed.current = true;
    setError(message);
  };

  const updateHandoff = (next: typeof status) => {
    handoff.current = next;
    setStatus(next);
  };

  useEffect(() => {
    opened.current = true;
    return () => { opened.current = false; };
  }, []);

  useEffect(() => {
    if (status.status === 'paused' || busy || error) return;
    const timeout = setTimeout(() => {
      if (opened.current && currentOwner.current === ownerId && currentGeneration.current === generation &&
        !saving.current && handoff.current.status !== 'paused') {
        fail('We couldn’t read your Skywards Miles. Check your sign-in and try again.');
      }
    }, 24000);
    return () => clearTimeout(timeout);
  }, [generation, ownerId, status.status, busy, error]);

  const pauseForSignIn = (url: string) => {
    if (!isCurrent(generation) || saving.current || failed.current ||
      handoff.current.status === 'paused' || emiratesPage(url) !== 'login') return;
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

  useEffect(() => {
    if (status.status === 'resuming') {
      webView.current?.injectJavaScript(partnerResumeAssignment(EMIRATES_PROFILE_URL));
    }
  }, [status]);

  const receive = async (url: string, data: string) => {
    if (!isCurrent(generation) || saving.current || failed.current || emiratesPage(url) !== 'profile') return;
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
      issue = await saveEmiratesSync(ownerId, summary, accountId, new Date().toISOString(), syncAttempt);
    } catch {
      issue = 'LibreMiles couldn’t save your Skywards balance.';
    }
    if (!isCurrent(generation)) return;
    saving.current = false;
    setBusy(false);
    if (issue) fail(issue);
    else onSynced();
  };

  const retry = () => {
    currentGeneration.current += 1;
    failed.current = false;
    updateHandoff(createPartnerAuthHandoff(currentGeneration.current + 1));
    setGeneration(currentGeneration.current);
    setError(null);
  };

  const close = () => {
    if (saving.current) return;
    opened.current = false;
    onClose();
  };

  return (
    <Modal animationType="slide" onRequestClose={close}>
      <SafeAreaView style={[styles.container, { backgroundColor: palette.bg }]}>
        <View style={styles.header}>
          <Text style={[styles.title, { color: palette.ink }]}>
            {accountId ? 'Sync Emirates Skywards' : 'Connect Emirates Skywards'}
          </Text>
          <Pressable accessibilityRole="button" disabled={busy} onPress={close} style={styles.action}>
            <Text style={{ color: palette.ink }}>Close</Text>
          </Pressable>
        </View>
        <View style={[styles.status, { backgroundColor: error ? palette.warningTint : palette.tint }]}>
          <Text accessibilityLiveRegion="polite" style={{ color: palette.ink }}>
            {error ?? (busy
              ? 'Saving your Skywards Miles…'
              : status.status === 'paused'
                ? 'Sign in on the Emirates website, then tap continue.'
                : 'Checking your Emirates Skywards account…')}
          </Text>
          {error || status.status === 'paused' ? (
            <Pressable
              accessibilityRole="button"
              onPress={error ? retry : continueAfterSignIn}
              style={styles.action}
            >
              <Text style={[styles.title, { color: palette.ink }]}>
                {error ? 'Retry' : PARTNER_SIGN_IN_CONTINUE_LABEL}
              </Text>
            </Pressable>
          ) : <ActivityIndicator color={palette.accent} />}
        </View>
        {!error && (
          <WebView<unknown>
            key={generation}
            ref={webView}
            source={{ uri: EMIRATES_PROFILE_URL }}
            originWhitelist={['*']}
            injectedJavaScriptBeforeContentLoaded={partnerHandoffDocumentScript(status.status, status.resumeDocument)}
            injectedJavaScript={observerScript}
            onShouldStartLoadWithRequest={({ url, isTopFrame }) => {
              if (!isTopFrame && url === 'about:blank') return true;
              const page = emiratesPage(url);
              if (isTopFrame && page === 'login') pauseForSignIn(url);
              return page !== 'blocked';
            }}
            onNavigationStateChange={({ url }) => pauseForSignIn(url)}
            onMessage={({ nativeEvent }) => void receive(nativeEvent.url, nativeEvent.data)}
            onError={() => {
              if (isCurrent(generation) && !saving.current) fail('Emirates couldn’t load. Try again.');
            }}
            renderError={() => <View />}
          />
        )}
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16 },
  title: { fontSize: 16, fontWeight: '600' },
  status: { margin: 16, padding: 12, borderRadius: 16, gap: 8 },
  action: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 },
});
