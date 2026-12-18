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
