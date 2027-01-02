import type React from 'react';
import { forwardRef, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  findNodeHandle,
  Platform,
  Pressable,
  Text,
  View,
} from 'react-native';
import { WebView, type WebViewProps } from 'react-native-webview';
import { useWallet } from '../state/WalletContext';
import type { ProviderId } from '../types/wallet';
import { androidPartnerNavigationFrame } from './androidPartnerRollout';
import { fixtureHtmlFor, fixtureRouteKey } from './android-smoke/fixtures';
import {
  bindAndroidPartnerProfile,
  observeAndroidPartnerKeyboardOverlap,
  observeAndroidPartnerMessages,
  observeAndroidPartnerNavigationBlocked,
  preparePartnerStore,
  supportsPartnerBrowser,
  usesIOSPartnerFixture,
} from './partnerSession';

type PartnerWebViewProps = Omit<WebViewProps, 'onMessage'> & {
  ownerId: string;
  partnerId: ProviderId;
  onMessage?: (event: { nativeEvent: { url: string; data: string } }) => void;
};
type Browser = React.ComponentRef<typeof WebView>;

const IsolatedAndroidBrowser = forwardRef<Browser, PartnerWebViewProps>(
  function IsolatedAndroidBrowser(props, ref) {
    const [attempt, setAttempt] = useState(0);
    return (
      <AndroidBrowserAttempt
        key={attempt}
        {...props}
        onRetryRenderer={() => setAttempt((previous) => previous + 1)}
        ref={ref}
      />
    );
  },
);

const AndroidBrowserAttempt = forwardRef<Browser, PartnerWebViewProps & { onRetryRenderer: () => void }>(
  function AndroidBrowserAttempt(
    { ownerId, partnerId, onMessage, onRetryRenderer, ...props },
    forwarded,
  ) {
    const { palette } = useWallet();
    const hostRef = useRef<React.ComponentRef<typeof View>>(null);
    const messageHandler = useRef(onMessage);
    messageHandler.current = onMessage;
    useEffect(() => {
      const subscription = observeAndroidPartnerMessages(
        ({ tag, url, data }) => {
          if (tag === findNodeHandle(hostRef.current))
            messageHandler.current?.({ nativeEvent: { url, data } });
        },
      );
      return () => subscription?.remove();
    }, []);
    const [keyboardOverlap, setKeyboardOverlap] = useState(0);
    useEffect(() => {
      if (partnerId !== 'air-india') return undefined;
      const subscription = observeAndroidPartnerKeyboardOverlap(({ tag, bottomInset }) => {
        if (tag === findNodeHandle(hostRef.current)) setKeyboardOverlap(bottomInset);
      });
      return () => subscription?.remove();
    }, [partnerId]);
    const [laidOut, setLaidOut] = useState(false);
    const [result, setResult] = useState<
      'initializing' | 'ready' | 'unavailable' | 'renderer-exited' | 'navigation-blocked'
    >('initializing');

    useEffect(() => {
      const subscription = observeAndroidPartnerNavigationBlocked(({ tag }) => {
        if (tag === findNodeHandle(hostRef.current)) setResult('navigation-blocked');
      });
      return () => subscription?.remove();
    }, []);

    useEffect(() => {
      if (result !== 'initializing' || !laidOut) return undefined;
      let active = true;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const bind = async (tries: number) => {
        const tag = findNodeHandle(hostRef.current);
        const answer =
          typeof tag !== 'number'
            ? 'pending'
            : await bindAndroidPartnerProfile(tag, ownerId, partnerId);
        if (!active) return;
        if (answer === 'pending' && tries < 30)
          timer = setTimeout(() => void bind(tries + 1), 50);
        else setResult(answer === 'ready' ? 'ready' : 'unavailable');
      };
      void bind(0);
      return () => {
        active = false;
        if (timer !== undefined) clearTimeout(timer);
      };
    }, [laidOut, ownerId, partnerId, result]);

    return (
      <View
        ref={hostRef}
        collapsable={false}
        style={{ flex: 1, paddingBottom: keyboardOverlap }}
        onLayout={() => setLaidOut(true)}
      >
        {result === 'renderer-exited' || result === 'navigation-blocked' ? (
          <View style={{ padding: 16, gap: 12 }}>
            <Text accessibilityRole="alert" style={{ color: palette.ink }}>
              {result === 'navigation-blocked'
                ? 'This page isn’t an approved sign-in page for this partner.'
                : 'The partner sign-in page closed unexpectedly.'}
            </Text>
            <Pressable accessibilityRole="button" onPress={onRetryRenderer} style={{ alignSelf: 'flex-start', paddingVertical: 10 }}>
              <Text style={{ color: palette.accent }}>Retry partner sign-in</Text>
            </Pressable>
          </View>
        ) : result === 'unavailable' ? (
          <Text
            accessibilityRole="alert"
            style={{ color: palette.ink, padding: 16 }}
          >
            This device couldn’t isolate the partner sign-in. Update Android
            System WebView or track this program manually.
          </Text>
        ) : (
          <>
            <WebView
              ref={result === 'ready' ? forwarded : undefined}
              // No source, bridge callbacks, scripts, or site navigation before Android isolation succeeds.
              {...(result === 'ready' ? props : { javaScriptEnabled: false })}
              importantForAccessibility="yes"
              incognito={false}
              sharedCookiesEnabled={false}
              allowFileAccess={false}
              allowUniversalAccessFromFileURLs={false}
              mixedContentMode="never"
              saveFormDataDisabled
              webviewDebuggingEnabled={false}
              setSupportMultipleWindows={false}
              onShouldStartLoadWithRequest={
                result === 'ready'
                  ? (request) => {
                      const frame = androidPartnerNavigationFrame(request);
                      return (
                        frame !== 'unsupported-child' &&
                        (props.onShouldStartLoadWithRequest?.({
                          ...request,
                          isTopFrame: frame === 'main',
                        }) ??
                          false)
                      );
                    }
                  : undefined
              }
              onRenderProcessGone={(event) => {
                // The old WebView is unusable. A retry mounts a fresh host and
                // goes through owner/profile binding again before any load.
                setResult((old) => old === 'navigation-blocked' ? old : 'renderer-exited');
                if (result === 'ready') props.onRenderProcessGone?.(event);
              }}
            />
            {result === 'initializing' ? (
              <ActivityIndicator accessibilityLabel="Preparing secure sign-in" />
            ) : null}
          </>
        )}
      </View>
    );
  },
);

const IsolatedIOSBrowser = forwardRef<Browser, PartnerWebViewProps>(
  function IsolatedIOSBrowser({ ownerId, partnerId, ...props }, ref) {
    const [binding, setBinding] = useState<string | null | undefined>();
    const fixtureMode = usesIOSPartnerFixture();
    const initialUrl =
      typeof props.source === 'object' && props.source && 'uri' in props.source
        ? String(props.source.uri ?? '')
        : '';
    const [fixtureUrl, setFixtureUrl] = useState(initialUrl);
    const fixtureDocumentLoadRef = useRef<string | null>(null);
    useEffect(() => {
      let current = true;
      void preparePartnerStore(ownerId, partnerId).then((id) => {
        if (current) setBinding(id);
      });
      return () => {
        current = false;
      };
    }, [ownerId, partnerId]);

    if (binding === undefined)
      return (
        <ActivityIndicator accessibilityLabel="Preparing private partner sign-in" />
      );
    if (binding === null)
      return (
        <Text accessibilityRole="alert">
          Private partner sign-in couldn’t open right now. Close this screen and
          try again later.
        </Text>
      );
    const fixtureHtml = fixtureMode
      ? fixtureHtmlFor(partnerId, fixtureUrl)
      : null;
    // nativeID stays in Fabric metadata; never put this opaque value in a URL/header/script.
    return (
      <WebView<unknown>
        {...props}
        ref={ref}
        nativeID={`libremiles-partner:${binding}`}
        nativeConfig={undefined}
        sharedCookiesEnabled={false}
        useSharedProcessPool={false}
        source={
          fixtureMode
            ? {
                html:
                  fixtureHtml ??
                  '<!doctype html><title>Unavailable synthetic route</title><h1>Unavailable synthetic route</h1>',
                baseUrl: fixtureUrl || initialUrl,
              }
            : props.source
        }
        onShouldStartLoadWithRequest={
          fixtureMode
            ? (request) => {
                const allowed =
                  props.onShouldStartLoadWithRequest?.(request) ?? true;
                if (!allowed) return false;
                const next = fixtureRouteKey(request.url);
                if (next && fixtureHtmlFor(partnerId, next)) {
                  const current = fixtureRouteKey(fixtureUrl);
                  if (next !== current) {
                    fixtureDocumentLoadRef.current = null;
                    setFixtureUrl(next);
                    return false;
                  }
                  // Allow the injected HTML document once; later same-route loads would hit the live origin.
                  if (fixtureDocumentLoadRef.current !== next) {
                    fixtureDocumentLoadRef.current = next;
                    return allowed;
                  }
                  return false;
                }
                // Smoke fixtures never fall through to a live partner origin.
                return request.url === 'about:blank';
              }
            : props.onShouldStartLoadWithRequest
        }
      />
    );
  },
);

/** Never hand a browser to another account, even during the auth transition. */
export const PartnerWebView = forwardRef<Browser, PartnerWebViewProps>(
  function PartnerWebView({ ownerId, partnerId, ...props }, ref) {
    const { authUser, sessionKind } = useWallet();
    if (
      sessionKind !== 'authenticated' ||
      ownerId !== authUser?.id ||
      !supportsPartnerBrowser(partnerId)
    )
      return null;
    const scope = `${ownerId}/${partnerId}`;
    if (Platform.OS === 'ios') {
      return (
        <IsolatedIOSBrowser
          key={`${scope}/${props.incognito ? 'private' : 'saved'}`}
          ownerId={ownerId}
          partnerId={partnerId}
          {...props}
          ref={ref}
        />
      );
    }
    return (
      <IsolatedAndroidBrowser
        key={scope}
        ownerId={ownerId}
        partnerId={partnerId}
        {...props}
        ref={ref}
      />
    );
  },
);
