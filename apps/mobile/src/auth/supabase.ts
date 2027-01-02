import './cryptoPolyfill';
import { Platform } from 'react-native';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { validateSupabasePublicConfig } from './config';
import { createOwnerBoundAuthStorage } from './ownerBoundAuthStorage';
import { createPlatformAuthStorage } from './secureStorage';

export type SupabaseClientLookup =
  { client: SupabaseClient; error: null } | { client: null; error: string };

let cachedClient: SupabaseClient | null = null;
let cachedKey: string | null = null;
let authStorage: ReturnType<typeof createOwnerBoundAuthStorage> | null = null;

export function getOwnerBoundAuthStorage() {
  return getSupabaseClient().client ? authStorage : null;
}

// Use an in-memory PKCE session for re-authentication. A different account
// selected in Google must not replace the signed-in app's wallet session.
export function createIsolatedSupabaseAuthClient(
  purpose:
    | 'delete-account-reauth'
    | 'restore-validation' = 'delete-account-reauth',
): SupabaseClientLookup {
  const config = validateSupabasePublicConfig();
  if (!config.ok) return { client: null, error: config.error };
  const client = createClient(config.config.url, config.config.publishableKey, {
    auth: {
      storageKey: `libremiles-${purpose}`,
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      flowType: 'pkce',
    },
  });
  return { client, error: null };
}

export function getSupabaseClient(): SupabaseClientLookup {
  const configResult = validateSupabasePublicConfig();
  if (!configResult.ok) {
    return { client: null, error: configResult.error };
  }

  const cacheSignature = `${configResult.config.url}::${configResult.config.publishableKey}`;
  if (cachedClient && cachedKey === cacheSignature) {
    return { client: cachedClient, error: null };
  }

  // Pin the same project-specific key the SDK uses by default: existing
  // installations keep their login; deletion never touches a different project.
  const storageKey = `sb-${new URL(configResult.config.url).hostname.split('.')[0]}-auth-token`;
  const webLocks =
    Platform.OS === 'web' && typeof navigator !== 'undefined'
      ? navigator.locks
      : null;
  authStorage = createOwnerBoundAuthStorage(
    createPlatformAuthStorage(),
    storageKey,
    webLocks
      ? (task) => webLocks.request(`libremiles-session:${storageKey}`, task)
      : undefined,
  );
  cachedClient = createClient(
    configResult.config.url,
    configResult.config.publishableKey,
    {
      auth: {
        storageKey,
        storage: authStorage,
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: Platform.OS === 'web',
        flowType: 'pkce',
      },
    },
  );
  cachedKey = cacheSignature;

  return { client: cachedClient, error: null };
}
