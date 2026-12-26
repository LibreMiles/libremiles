import React, { forwardRef, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, findNodeHandle, Platform, Text, View } from 'react-native';
import { WebView, type WebViewProps } from 'react-native-webview';
import { useWallet } from '../state/WalletContext';
import type { ProviderId } from '../types/wallet';
import { androidPartnerNavigationFrame } from './androidPartnerRollout';
import { bindAndroidPartnerProfile, observeAndroidPartnerMessages, supportsPartnerBrowser } from './partnerSession';

type PartnerWebViewProps = Omit<WebViewProps, 'onMessage'> & {
  ownerId: string;
  partnerId: ProviderId;
  onMessage?: (event: { nativeEvent: { url: string; data: string } }) => void;
};
type Browser = React.ComponentRef<typeof WebView>;

const IsolatedAndroidBrowser = forwardRef<Browser, PartnerWebViewProps>(function IsolatedAndroidBrowser(
  { ownerId, partnerId, onMessage, ...props }, forwarded,
) {
  const { palette } = useWallet();
  const hostRef = useRef<React.ComponentRef<typeof View>>(null);
  const messageHandler = useRef(onMessage);
  messageHandler.current = onMessage;
  useEffect(() => {
    const subscription = observeAndroidPartnerMessages(({ tag, url, data }) => {
      if (tag === findNodeHandle(hostRef.current)) messageHandler.current?.({ nativeEvent: { url, data } });
    });
    return () => subscription?.remove();
  }, []);
  const [laidOut, setLaidOut] = useState(false);
  const [result, setResult] = useState<'initializing' | 'ready' | 'unavailable'>('initializing');

  useEffect(() => {
    if (result !== 'initializing' || !laidOut) return undefined;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const bind = async (tries: number) => {
      const tag = findNodeHandle(hostRef.current);
      const answer = typeof tag !== 'number' ? 'pending' : await bindAndroidPartnerProfile(tag, ownerId, partnerId);
      if (!active) return;
      if (answer === 'pending' && tries < 30) timer = setTimeout(() => void bind(tries + 1), 50);
      else setResult(answer === 'ready' ? 'ready' : 'unavailable');
    };
    void bind(0);
    return () => {
      active = false;
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [laidOut, ownerId, partnerId, result]);

  return (
    <View ref={hostRef} collapsable={false} style={{ flex: 1 }} onLayout={() => setLaidOut(true)}>
      {result === 'unavailable' ? (
        <Text accessibilityRole="alert" style={{ color: palette.ink, padding: 16 }}>
          This device couldn’t isolate the partner sign-in. Update Android System WebView or track this program manually.
        </Text>
      ) : (
        <>
          <WebView
            ref={result === 'ready' ? forwarded : undefined}
            // No source, bridge callbacks, scripts, or site navigation before Android isolation succeeds.
            {...(result === 'ready' ? props : { javaScriptEnabled: false })}
            incognito={false}
            sharedCookiesEnabled={false}
            allowFileAccess={false}
            allowUniversalAccessFromFileURLs={false}
            mixedContentMode="never"
            saveFormDataDisabled
            webviewDebuggingEnabled={false}
            setSupportMultipleWindows={false}
            onShouldStartLoadWithRequest={result === 'ready'
              ? (request) => {
                  const frame = androidPartnerNavigationFrame(request);
                  return frame !== 'unsupported-child' &&
                    (props.onShouldStartLoadWithRequest?.({ ...request, isTopFrame: frame === 'main' }) ?? false);
                }
              : undefined}
            onRenderProcessGone={props.onRenderProcessGone ?? (() => setResult('unavailable'))}
          />
          {result === 'initializing' ? <ActivityIndicator accessibilityLabel="Preparing secure sign-in" /> : null}
        </>
      )}
    </View>
  );
});

export const PartnerWebView = forwardRef<Browser, PartnerWebViewProps>(function PartnerWebView(
  { ownerId, partnerId, ...props }, ref,
) {
  const { authUser } = useWallet();
  if (Platform.OS === 'ios') return <WebView {...props} ref={ref} />;
  if (ownerId !== authUser?.id || !supportsPartnerBrowser(partnerId)) return null;
  // Never reuse a mounted WebView if an account or partner changes.
  return <IsolatedAndroidBrowser key={`${ownerId}:${partnerId}`} ownerId={ownerId} partnerId={partnerId} {...props} ref={ref} />;
});
