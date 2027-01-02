export type DebugLogLevel = 'info' | 'warn' | 'error';

export interface DebugLogEntry {
  id: number;
  timestamp: string;
  level: DebugLogLevel;
  source: string;
  message: string;
  code?: string;
  detail?: string;
}

const MAX_DEBUG_ENTRIES = 50;

let nextEntryId = 1;
let entries: DebugLogEntry[] = [];
const listeners = new Set<() => void>();
let handlerInstalled = false;

/**
 * Flag-gated debug mode. Disabled by default so production / store builds
 * never capture or display diagnostic exceptions.
 * Enable for a test build with EXPO_PUBLIC_DEBUG_MODE=true in its env file.
 */
export function isDebugModeEnabled(
  env?: Record<string, string | undefined>,
): boolean {
  // Expo inlines the literal process.env reference in release builds.
  const setting =
    env === undefined
      ? process.env.EXPO_PUBLIC_DEBUG_MODE
      : env.EXPO_PUBLIC_DEBUG_MODE;
  const raw = setting?.trim().toLowerCase();
  return raw === 'true' || raw === '1';
}

export function redactDebugText(input: string): string {
  return (
    input
      // Redact Bearer tokens
      .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [redacted]')
      // Redact JWTs (three base64url segments)
      .replace(
        /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
        '[redacted-jwt]',
      )
      // Redact apikey / token / secret / password query or key-value fields
      .replace(
        /(apikey|api_key|access_token|refresh_token|password|secret|cookie|authorization)\s*[:=]\s*[^\s&"',;]+/gi,
        '$1=[redacted]',
      )
      // Redact email addresses
      .replace(
        /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,
        '[redacted-email]',
      )
  );
}

function notify(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function recordDebugEvent(
  level: DebugLogLevel,
  source: string,
  message: string,
  options?: {
    code?: string | null;
    detail?: string | null;
    env?: Record<string, string | undefined>;
  },
): void {
  if (!isDebugModeEnabled(options?.env)) return;
  const entry: DebugLogEntry = {
    id: nextEntryId++,
    timestamp: new Date().toISOString(),
    level,
    source: source.slice(0, 40),
    message: redactDebugText(message).slice(0, 400),
    code: options?.code
      ? redactDebugText(options.code).slice(0, 40)
      : undefined,
    detail: options?.detail
      ? redactDebugText(options.detail).slice(0, 800)
      : undefined,
  };
  entries = [entry, ...entries].slice(0, MAX_DEBUG_ENTRIES);
  notify();
}

export function recordDebugError(
  source: string,
  error: unknown,
  code?: string | null,
  env?: Record<string, string | undefined>,
): void {
  if (!isDebugModeEnabled(env)) return;
  if (error instanceof Error) {
    recordDebugEvent(
      'error',
      source,
      error.message || error.name || 'Unknown error',
      {
        code: code ?? undefined,
        detail: error.stack ?? error.name,
        env,
      },
    );
    return;
  }
  const message =
    typeof error === 'string'
      ? error
      : error &&
          typeof error === 'object' &&
          'message' in error &&
          typeof (error as { message?: unknown }).message === 'string'
        ? (error as { message: string }).message
        : String(error);
  recordDebugEvent('error', source, message, { code, env });
}

export function getDebugEntries(): readonly DebugLogEntry[] {
  return entries;
}

export function clearDebugEntries(): void {
  entries = [];
  notify();
}

export function subscribeDebugLog(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Installs a read-through global JS exception observer ONLY when debug mode is enabled.
 * Always forwards to the previous handler so normal crash/dev behavior is unchanged.
 */
export function installDebugErrorHandler(): void {
  if (handlerInstalled || !isDebugModeEnabled()) return;
  const errorUtils = (
    globalThis as {
      ErrorUtils?: {
        getGlobalHandler?: () =>
          | ((error: unknown, isFatal?: boolean) => void)
          | undefined;
        setGlobalHandler?: (
          handler: (error: unknown, isFatal?: boolean) => void,
        ) => void;
      };
    }
  ).ErrorUtils;
  if (!errorUtils?.getGlobalHandler || !errorUtils?.setGlobalHandler) return;
  handlerInstalled = true;
  const previous = errorUtils.getGlobalHandler();
  errorUtils.setGlobalHandler((error, isFatal) => {
    recordDebugError(isFatal ? 'GlobalFatal' : 'GlobalJS', error);
    if (previous) {
      previous(error, isFatal);
    }
  });
}

export function formatLastSyncedToCloud(
  iso: string | null,
  nowMs: number = Date.now(),
): string {
  if (!iso) return 'Not synced to cloud yet';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return 'Cloud sync time unknown';
  const diffSec = Math.max(0, Math.floor((nowMs - ms) / 1000));
  if (diffSec < 45) return 'Last synced to cloud just now';
  if (diffSec < 3600) {
    const mins = Math.floor(diffSec / 60);
    return `Last synced to cloud ${mins}m ago`;
  }
  if (diffSec < 86400) {
    const hrs = Math.floor(diffSec / 3600);
    return `Last synced to cloud ${hrs}h ago`;
  }
  const days = Math.floor(diffSec / 86400);
  if (days < 7) {
    return `Last synced to cloud ${days}d ago`;
  }
  return `Last synced to cloud ${new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
}
