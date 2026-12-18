import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import { useWallet } from '../../state/WalletContext';
import {
  indigoDestination,
  INDIGO_DASHBOARD_URL,
  indigoEntries,
  indigoRetryDelay,
  isIndiGoSummaryPath,
  shouldAllowIndiGoNavigation,
} from './index';
import { buildIndiGoPilotScript } from './summaryScript';
import { IndiGoSummary, readIndiGoSummary } from './sync';

export const indigoBrowserPilotEnabled =
  Platform.OS === 'ios' && process.env.EXPO_PUBLIC_INDIGO_BROWSER_PILOT === '1';

interface IndiGoBrowserPilotProps {
  ownerId: string;
  accountId?: string;
  onClose: () => void;
  onSynced: () => void;
}

const progressText = {
  opening: 'Opening IndiGo…',
  verification: 'Sign in and complete verification on IndiGo.',
  checking: 'Checking your IndiGo BluChip summary…',
  unavailable:
    'We couldn’t read your IndiGo BluChip balance. Open your dashboard or try again.',
  saving: 'Saving your balance…',
};

export function IndiGoBrowserPilot({ ownerId, accountId, onClose, onSynced }: IndiGoBrowserPilotProps) {
  const { palette, authUser, saveIndiGoSync } = useWallet();
  const [attempt, setAttempt] = useState(0);
  const [retryKey, setRetryKey] = useState(0);
  const [retryDelay, setRetryDelay] = useState<number | null>(null);
  const initialLoad = useRef(true);
  const [dashboardRequested, setDashboardRequested] = useState(false);
  const dashboardRequestedRef = useRef(false);
  const [blockedNavigation, setBlockedNavigation] = useState(false);
  const [stage, setStage] = useState<keyof typeof progressText>('opening');
  const [error, setError] = useState<string | null>(null);
  const saving = stage === 'saving' && !error;
  const active = useRef(true);
  const captured = useRef(false);
  const inFlight = useRef(false);
  const authUserIdRef = useRef<string | null>(authUser?.id ?? null);
  authUserIdRef.current = authUser?.id ?? null;

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);

  useEffect(() => {
    if (retryDelay === null) return;
    const timer = setTimeout(() => {
      if (!active.current || captured.current || authUserIdRef.current !== ownerId) return;
      setAttempt((previous) => previous + 1);
      setRetryDelay(null);
    }, retryDelay);
    return () => clearTimeout(timer);
  }, [retryDelay, ownerId]);

  useEffect(() => {
    if (stage === 'verification' || stage === 'saving' || error || retryDelay !== null) return;
    const timeout = setTimeout(() => {
      if (!active.current || captured.current || authUserIdRef.current !== ownerId) return;
      setError('IndiGo is taking too long to respond. Your balance hasn’t changed.');
    }, 60000);
    return () => clearTimeout(timeout);
  }, [stage, error, retryDelay, ownerId]);

  const retry = () => {
    setDashboardRequested(false);
    dashboardRequestedRef.current = false;
    if (!active.current || authUserIdRef.current !== ownerId) return;
    initialLoad.current = true;
    captured.current = false;
    inFlight.current = false;
    setRetryDelay(null);
    setAttempt(0);
    setRetryKey((previous) => previous + 1);
    setBlockedNavigation(false);
    setStage('opening');
    setError(null);
  };

  const loadFailed = (code: number) => {
    if (!active.current || captured.current || inFlight.current) return;
    const delay = indigoRetryDelay(code, attempt, initialLoad.current && stage === 'opening');
    if (delay !== null) {
      setRetryDelay(delay);
      return;
    }
    setError(
      code === -1005
        ? 'The connection to IndiGo dropped. Check your connection and try again.'
        : `IndiGo couldn’t load (error ${code}).`
    );
  };

  const close = () => {
    if (captured.current && !error) return;
    active.current = false;
    onClose();
  };

  const persistSummary = async (summary: IndiGoSummary): Promise<string | null> => {
    try {
      return await saveIndiGoSync(ownerId, summary, accountId);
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
      indigoDestination(url) !== 'indigo'
    ) {
      return;
    }

    if (data === 'indigo-verification') {
      setStage('verification');
      return;
    }
    if (data === 'indigo-signed-in') {
      if (!dashboardRequestedRef.current && !isIndiGoSummaryPath(url)) {
        dashboardRequestedRef.current = true;
        setStage('opening');
        setDashboardRequested(true);
      }
      return;
    }
    if (data === 'indigo-checking') {
      setStage('checking');
      return;
    }
    if (data === 'indigo-summary-unavailable') {
      setStage('unavailable');
      return;
    }

    // Restrict summary messages to the known account routes.
    if (!isIndiGoSummaryPath(url)) {
      return;
    }

    const summary = readIndiGoSummary(data);
    if (!summary) return;

    // Guard synchronously before await so duplicate valid messages cannot race.
    inFlight.current = true;
    setStage('saving');
    const issue = await persistSummary(summary);
    inFlight.current = false;

    if (!active.current || captured.current || authUserIdRef.current !== ownerId) {
      return;
    }

    if (issue) {
      captured.current = true;
      setError(issue);
      return;
    }

    captured.current = true;
    onSynced();
  };

  const currentUri = dashboardRequested
    ? INDIGO_DASHBOARD_URL
    : indigoEntries[attempt]!;

  return (
    <Modal animationType="slide" onRequestClose={close}>
      <SafeAreaView style={[styles.container, { backgroundColor: palette.bg }]}>
        <View style={styles.header}>
          <Text style={[styles.title, { color: palette.ink }]}>
            {accountId ? 'Sync IndiGo' : 'Connect IndiGo'}
          </Text>
          <Pressable accessibilityRole="button" disabled={saving} onPress={close} style={styles.close}>
            <Text style={{ color: palette.ink }}>Close</Text>
          </Pressable>
        </View>
        <View
          style={[
            styles.status,
            { backgroundColor: error || stage === 'unavailable' ? palette.warningTint : palette.tint },
          ]}
        >
          {!error && stage !== 'unavailable' && <ActivityIndicator color={palette.accent} />}
          <View accessible accessibilityLiveRegion="polite" style={styles.statusText}>
            <Text style={[styles.statusTitle, { color: palette.ink }]}>
              {error ? 'Update interrupted' : stage === 'unavailable' ? 'Balance unavailable' : 'Update in progress'}
            </Text>
            <Text style={{ color: palette.ink }}>
              {error ??
                (retryDelay !== null
                  ? 'Connection lost. Reconnecting to IndiGo…'
                  : progressText[stage] + (stage === 'unavailable' ? '' : ' Keep LibreMiles open.'))}
            </Text>
          </View>
        </View>
        {(error || stage === 'unavailable') && !captured.current && (
          <Pressable
            accessibilityRole="button"
            onPress={retry}
            style={[styles.retry, { backgroundColor: palette.accentButton }]}
          >
            <Text style={[styles.statusTitle, { color: palette.accentButtonText }]}>Retry</Text>
          </Pressable>
        )}
        {!error && (stage === 'verification' || stage === 'unavailable') && (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setStage('opening');
              dashboardRequestedRef.current = true;
              setDashboardRequested(true);
            }}
            style={[styles.retry, { backgroundColor: palette.surfaceSoft }]}
          >
            <Text style={[styles.statusTitle, { color: palette.ink }]}>Open IndiGo dashboard</Text>
          </Pressable>
        )}
        {!error && blockedNavigation && (
          <Text accessibilityRole="alert" style={[styles.hint, { color: palette.warning }]}>
            This link opens outside IndiGo (www.goindigo.in). Stay on IndiGo to continue here.
          </Text>
        )}
        {!error && retryDelay === null && (
          <WebView
            key={`${retryKey}-${attempt}`}
            source={{ uri: currentUri, method: 'GET' }}
            onLoad={() => {
              initialLoad.current = false;
            }}
            originWhitelist={['*']}
            injectedJavaScript={buildIndiGoPilotScript()}
            onMessage={({ nativeEvent }) => void receive(nativeEvent.url, nativeEvent.data)}
            onShouldStartLoadWithRequest={({ url, isTopFrame, navigationType }) => {
              if (navigationType === 'formsubmit' || navigationType === 'formresubmit') {
                initialLoad.current = false;
              }
              const topFrame = isTopFrame === true;
              const decision = shouldAllowIndiGoNavigation(url, topFrame);
              if (topFrame) {
                setBlockedNavigation(decision.blockedTopFrame);
              }
              return decision.allow;
            }}
            onError={({ nativeEvent }) => loadFailed(nativeEvent.code)}
            renderError={() => <View />}
          />
        )}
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
  },
  title: { fontSize: 18, fontWeight: '600' },
  close: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 },
  retry: {
    marginHorizontal: 12,
    marginBottom: 8,
    minHeight: 48,
    borderRadius: 24,
    justifyContent: 'center',
    alignItems: 'center',
  },
  hint: { paddingHorizontal: 16, paddingBottom: 12, lineHeight: 20 },
  status: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginHorizontal: 12,
    marginBottom: 10,
    padding: 12,
    borderRadius: 16,
  },
  statusTitle: { fontSize: 15, fontWeight: '600' },
  statusText: { flex: 1, gap: 3 },
});
