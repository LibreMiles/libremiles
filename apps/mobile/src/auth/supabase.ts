import './cryptoPolyfill';
import { Platform } from 'react-native';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { validateSupabasePublicConfig } from './config';
import { createPlatformAuthStorage } from './secureStorage';

export type SupabaseClientLookup =
  | { client: SupabaseClient; error: null }
  | { client: null; error: string };

let cachedClient: SupabaseClient | null = null;
let cachedKey: string | null = null;

// Use an in-memory PKCE session for re-authentication. A different account
// selected in Google must not replace the signed-in app's wallet session.
export function createIsolatedSupabaseAuthClient(): SupabaseClientLookup {
  const config = validateSupabasePublicConfig();
  if (!config.ok) return { client: null, error: config.error };
  const client = createClient(config.config.url, config.config.publishableKey, {
    auth: {
      storageKey: 'libremiles-delete-account-reauth',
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

  cachedClient = createClient(configResult.config.url, configResult.config.publishableKey, {
    auth: {
      storage: createPlatformAuthStorage(),
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: Platform.OS === 'web',
      flowType: 'pkce',
    },
  });
  cachedKey = cacheSignature;

  return { client: cachedClient, error: null };
}
