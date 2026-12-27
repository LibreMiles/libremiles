import { forwardRef, useEffect, useState } from 'react';
import { ActivityIndicator, Platform, Text } from 'react-native';
import { WebView, type WebViewProps } from 'react-native-webview';
import { useWallet } from '../state/WalletContext';
import type { ProviderId } from '../types/wallet';
import { preparePartnerStore } from './partnerSession';

type Props = WebViewProps & { ownerId: string; partnerId: ProviderId };

const OwnedView = forwardRef<WebView<unknown>, Props>(function OwnedView(
  { ownerId, partnerId, ...props }, ref,
) {
  const [binding, setBinding] = useState<string | null | undefined>();
  useEffect(() => {
    let current = true;
    void preparePartnerStore(ownerId, partnerId).then((id) => {
      if (current) setBinding(id);
    });
    return () => { current = false; };
  }, [ownerId, partnerId]);

  if (binding === undefined) return <ActivityIndicator accessibilityLabel="Preparing private partner sign-in" />;
  if (binding === null) return (
    <Text accessibilityRole="alert">Private partner sign-in couldn’t open. Use the latest installed LibreMiles app and try again.</Text>
  );
  // nativeID stays in Fabric metadata; never put this opaque value in a URL/header/script.
  return <WebView<unknown> {...props} ref={ref} nativeID={`libremiles-partner:${binding}`}
    nativeConfig={undefined} sharedCookiesEnabled={false} useSharedProcessPool={false} />;
});

/** Auth changes unmount the old WebView before another user's source or callbacks can attach. */
export const PartnerWebView = forwardRef<WebView<unknown>, Props>(function PartnerWebView(props, ref) {
  const { authUser, sessionKind } = useWallet();
  if (Platform.OS !== 'ios' || sessionKind !== 'authenticated' || authUser?.id !== props.ownerId) return null;
  return <OwnedView key={`${props.ownerId}/${props.partnerId}/${props.incognito ? 'private' : 'saved'}`} {...props} ref={ref} />;
});
