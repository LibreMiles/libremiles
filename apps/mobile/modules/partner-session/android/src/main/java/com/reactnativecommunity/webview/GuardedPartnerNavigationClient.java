package com.reactnativecommunity.webview;

import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import com.facebook.react.bridge.WritableMap;
import java.util.concurrent.TimeUnit;

/**
 * Scoped to LibreMiles partner WebViews. Lives in the pinned RNC WebView
 * package to reuse its decision dispatch and locks without changing other views.
 */
public class GuardedPartnerNavigationClient extends RNCWebViewClient {
    @Override
    public final boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
        return !policyAllows(view, request.getUrl().toString(), request.isForMainFrame());
    }

    @Override
    @SuppressWarnings("deprecation")
    public final boolean shouldOverrideUrlLoading(WebView view, String url) {
        // An old callback never gains child-frame privileges.
        return !policyAllows(view, url, true);
    }

    @SuppressWarnings("deprecation")
    private boolean policyAllows(WebView candidate, String url, boolean topFrame) {
        if (!(candidate instanceof RNCWebView view)) return false;
        try {
            return policyAllowsRncView(view, url, topFrame);
        } catch (RuntimeException ignored) {
            // A disconnected JavaScript bridge is not approval.
            return false;
        }
    }

    @SuppressWarnings("deprecation")
    private boolean policyAllowsRncView(RNCWebView view, String url, boolean topFrame) {
        // The upstream async fallback reloads a URL as a new GET instead of
        // resuming its original request. Do not use it for partner sign-in.
        if (view.mMessagingJSModule == null ||
                view.getReactApplicationContext().getJavaScriptContextHolder().get() == 0) {
            return false;
        }

        var locks = RNCWebViewModuleImpl.shouldOverrideUrlLoadingLock;
        var decision = locks.getNewLock();
        try {
            long deadline = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(SHOULD_OVERRIDE_URL_LOADING_TIMEOUT);
            WritableMap event = createWebViewEvent(view, url);
            event.putBoolean("isTopFrame", topFrame);
            event.putDouble("lockIdentifier", decision.first);
            view.dispatchDirectShouldStartLoadWithRequest(event);
            return PartnerNavigationReply.approvedBeforeDeadline(
                    decision.second,
                    RNCWebViewModuleImpl.ShouldOverrideUrlLoadingLock.ShouldOverrideCallbackState.UNDECIDED,
                    RNCWebViewModuleImpl.ShouldOverrideUrlLoadingLock.ShouldOverrideCallbackState.DO_NOT_OVERRIDE,
                    deadline,
                    System::nanoTime);
        } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
            return false;
        } finally {
            locks.removeLock(decision.first);
        }
    }
}
