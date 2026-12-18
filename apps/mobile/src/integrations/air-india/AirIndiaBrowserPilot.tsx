import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import { useWallet } from '../../state/WalletContext';
import {
  airIndiaDestination,
  airIndiaEntries,
  airIndiaPointsUrl,
  airIndiaRetryDelay,
  airIndiaTierStatusUrl,
} from './index';
import { AirIndiaPilotPhase, buildAirIndiaPilotScript } from './summaryScript';
import { AirIndiaSummary, ApplyAirIndiaSyncOptions, readAirIndiaEnrichment, readAirIndiaSummary } from './sync';

export const airIndiaBrowserPilotEnabled =
  Platform.OS === 'ios' && process.env.EXPO_PUBLIC_AIR_INDIA_BROWSER_PILOT === '1';

interface AirIndiaBrowserPilotProps {
  ownerId: string;
  accountId?: string;
  onClose: () => void;
  onSynced: () => void;
}

const progressText = {
  opening: 'Opening Air India…',
  verification: 'Complete verification with Air India.',
  checking: 'Checking your Maharaja Points…',
  details: 'Checking points expiry and tier…',
  saving: 'Saving your balance…',
};

export function AirIndiaBrowserPilot({ ownerId, accountId, onClose, onSynced }: AirIndiaBrowserPilotProps) {
  const { palette, saveAirIndiaSync } = useWallet();
  const [attempt, setAttempt] = useState(0);
  const [phase, setPhase] = useState<AirIndiaPilotPhase>('primary');
  const [retryDelay, setRetryDelay] = useState<number | null>(null);
  const initialLoad = useRef(true);
  const [blockedNavigation, setBlockedNavigation] = useState(false);
  const [stage, setStage] = useState<keyof typeof progressText>('opening');
  const [error, setError] = useState<string | null>(null);
  const saving = stage === 'saving' && !error;
  const active = useRef(true);
  const captured = useRef(false);
  const baseSummaryRef = useRef<AirIndiaSummary | null>(null);

  const finishWithFallback = () => {
    if (!active.current || captured.current) return;
    captured.current = true;
    onSynced();
  };

  useEffect(() => {
    if (retryDelay === null) return;
    const timer = setTimeout(() => {
      if (!active.current || captured.current) return;
      setAttempt(previous => previous + 1);
      setRetryDelay(null);
    }, retryDelay);
    return () => clearTimeout(timer);
  }, [retryDelay]);

  useEffect(() => {
    if (stage === 'verification' || stage === 'saving' || error || retryDelay !== null) return;
    const timeoutMs = phase === 'primary' ? 60000 : phase === 'points' ? 12000 : 8000;
    const timeout = setTimeout(() => {
      if (!active.current || captured.current) return;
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
      setError('Air India is taking too long to respond. Your balance hasn’t changed.');
    }, timeoutMs);
    return () => clearTimeout(timeout);
  }, [stage, error, retryDelay, phase]);

  const retry = () => {
    initialLoad.current = true;
    baseSummaryRef.current = null;
    captured.current = false;
    setPhase('primary');
    setAttempt(0);
    setBlockedNavigation(false);
    setStage('opening');
    setError(null);
  };

  const loadFailed = (code: number) => {
    if (!active.current || captured.current) return;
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
    const delay = airIndiaRetryDelay(code, attempt, initialLoad.current && stage === 'opening');
    if (delay !== null) {
      setRetryDelay(delay);
      return;
    }
    setError(code === -1005
      ? 'The connection to Air India dropped. Check your connection and try again.'
      : 'Air India couldn’t load (error ' + code + ').');
  };

  const close = () => {
    if (captured.current && !error) return;
    active.current = false;
    onClose();
  };

  const persistSummary = async (
    summary: AirIndiaSummary,
    options?: ApplyAirIndiaSyncOptions
  ): Promise<string | null> => {
    try {
      return await saveAirIndiaSync(ownerId, summary, accountId, options);
    } catch {
      return 'LibreMiles couldn’t save the balance. Close this window and try again.';
    }
  };

  const receive = async (url: string, data: string) => {
    if (!active.current || captured.current || airIndiaDestination(url) !== 'air-india') return;
    if (data === 'air-india-verification' || data === 'air-india-checking') {
      if (phase !== 'primary' && baseSummaryRef.current) {
        if (data === 'air-india-verification') finishWithFallback();
        return;
      }
      setStage(data === 'air-india-verification' ? 'verification' : 'checking');
      return;
    }

    if (phase === 'primary') {
      const summary = readAirIndiaSummary(data);
      if (!summary) return;
      baseSummaryRef.current = summary;
      setStage('saving');
      const issue = await persistSummary(summary);
      if (!active.current || captured.current) return;
      if (issue) {
        captured.current = true;
        setError(issue);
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
      captured.current = true;
      onSynced();
      return;
    }

    const enrichment = readAirIndiaEnrichment(data);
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

    baseSummaryRef.current = merged;

    if (updatedOptional) {
      const issue = await persistSummary(merged, { preserveSyncTimestamp: true });
      if (!active.current || captured.current) return;
      if (issue) {
        finishWithFallback();
        return;
      }
    }

    if (phase === 'points' && !merged.tier) {
      setPhase('tier');
      return;
    }

    captured.current = true;
    onSynced();
  };

  const currentUri =
    phase === 'points'
      ? airIndiaPointsUrl
      : phase === 'tier'
        ? airIndiaTierStatusUrl
        : airIndiaEntries[attempt]!;

  return (
    <Modal animationType="slide" onRequestClose={close}>
      <SafeAreaView style={[styles.container, { backgroundColor: palette.bg }]}>
        <View style={styles.header}>
          <Text style={[styles.title, { color: palette.ink }]}>{accountId ? 'Sync Air India' : 'Connect Air India'}</Text>
          <Pressable accessibilityRole="button" disabled={saving} onPress={close} style={styles.close}>
            <Text style={{ color: palette.ink }}>Close</Text>
          </Pressable>
        </View>
        <View style={[styles.status, { backgroundColor: error ? palette.warningTint : palette.tint }]}>
          {!error && <ActivityIndicator color={palette.accent} />}
          <View accessible accessibilityLiveRegion="polite" style={styles.statusText}>
            <Text style={[styles.statusTitle, { color: palette.ink }]}>
              {error ? 'Update interrupted' : 'Update in progress'}
            </Text>
            <Text style={{ color: palette.ink }}>
              {error ?? (retryDelay !== null ? 'Connection lost. Reconnecting to Air India…'
                : progressText[stage] + ' Keep LibreMiles open.')}
            </Text>
          </View>
        </View>
        {error && !captured.current && (
          <Pressable accessibilityRole="button" onPress={retry}
            style={[styles.retry, { backgroundColor: palette.accentButton }]}>
            <Text style={[styles.statusTitle, { color: palette.accentButtonText }]}>Retry</Text>
          </Pressable>
        )}
        {!error && blockedNavigation && (
          <Text accessibilityRole="alert" style={[styles.hint, { color: palette.warning }]}>
            This link opens outside Air India. Use Email / Mobile to continue here.
          </Text>
        )}
        {!error && retryDelay === null && <WebView
          key={attempt}
          source={{ uri: currentUri, method: 'GET' }}
          onLoad={() => { initialLoad.current = false; }}
          originWhitelist={['*']}
          injectedJavaScript={buildAirIndiaPilotScript(phase)}
          onMessage={({ nativeEvent }) => void receive(nativeEvent.url, nativeEvent.data)}
          onShouldStartLoadWithRequest={({ url, isTopFrame, navigationType }) => {
            if (navigationType === 'formsubmit' || navigationType === 'formresubmit') initialLoad.current = false;
            const destination = airIndiaDestination(url);
            if (isTopFrame) {
              setBlockedNavigation(destination === 'blocked');
              if (destination === 'blocked' && phase !== 'primary' && baseSummaryRef.current) {
                finishWithFallback();
                return false;
              }
            }
            return destination === 'air-india';
          }}
          onError={({ nativeEvent }) => loadFailed(nativeEvent.code)}
          renderError={() => <View />}
        />}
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
  retry: { marginHorizontal: 12, minHeight: 48, borderRadius: 24, justifyContent: 'center', alignItems: 'center' },
  hint: { paddingHorizontal: 16, paddingBottom: 12, lineHeight: 20 },
  status: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 12, marginBottom: 10, padding: 12, borderRadius: 16 },
  statusTitle: { fontSize: 15, fontWeight: '600' },
  statusText: { flex: 1, gap: 3 },
});
