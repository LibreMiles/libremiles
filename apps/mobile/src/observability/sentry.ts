import * as Sentry from '@sentry/react-native';
import { Platform } from 'react-native';
import { APP_VERSION } from '../utils/appVersion';
import { scrubSentryEvent } from './scrubEvent';

/**
 * Error reporting to Better Stack via the Sentry SDK (issue #34).
 *
 * Errors only: no tracing, profiling, replay, screenshots or analytics.
 * Disabled unless EXPO_PUBLIC_SENTRY_DSN is set at build time — the DSN is
 * never committed to the repo. Every event passes the allowlist scrubber in
 * scrubEvent.ts before it can leave the device.
 */

let initialised = false;

export function isObservabilityEnabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return Boolean(env.EXPO_PUBLIC_SENTRY_DSN?.trim());
}

export function initObservability(): boolean {
  if (initialised) return true;
  const dsn = process.env.EXPO_PUBLIC_SENTRY_DSN?.trim();
  if (!dsn) return false;

  Sentry.init({
    dsn,
    environment: __DEV__ ? 'development' : 'production',
    release: APP_VERSION,
    // Errors only.
    tracesSampleRate: 0,
    profilesSampleRate: 0,
    enableAutoSessionTracking: false,
    attachScreenshot: false,
    attachViewHierarchy: false,
    sendDefaultPii: false,
    // Breadcrumbs can contain URLs and user actions; drop them entirely.
    beforeBreadcrumb: () => null,
    beforeSend: (event) =>
      scrubSentryEvent(
        event as unknown as Record<string, unknown>,
      ) as unknown as typeof event,
    initialScope: {
      tags: {
        service: 'mobile',
        platform: Platform.OS,
        release: APP_VERSION,
      },
    },
  });
  initialised = true;
  return true;
}

/** Capture a handled error with an optional stable error code tag. */
export function captureError(error: unknown, errorCode?: string): void {
  if (!initialised) return;
  Sentry.captureException(error, {
    tags: errorCode ? { error_code: errorCode } : undefined,
  });
}
