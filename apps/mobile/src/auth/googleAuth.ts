import { Platform } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import { AuthSessionUser } from '../types/wallet';
import { normalizeSupabaseAuthUser, parseOAuthCallbackUrl } from './callback';
import { AUTH_REDIRECT_URL } from './config';
import { getSupabaseClient } from './supabase';

try {
  WebBrowser.maybeCompleteAuthSession();
} catch {
  // Ignore on runtimes without web auth session completion
}

export type GoogleSignInResult =
  | { ok: true; user: AuthSessionUser }
  | { ok: false; cancelled: boolean; error: string | null };

export interface RestoreSessionResult {
  user: AuthSessionUser | null;
  error: string | null;
}

function toErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message.trim()) {
    return err.message.trim();
  }
  return fallback;
}

export async function restoreGoogleSession(): Promise<RestoreSessionResult> {
  const { client } = getSupabaseClient();
  if (!client) {
    return { user: null, error: null };
  }

  try {
    const { data, error } = await client.auth.getSession();
    if (error) {
      return { user: null, error: error.message };
    }
    if (!data.session?.access_token) {
      return { user: null, error: null };
    }
    return {
      user: normalizeSupabaseAuthUser(data.session.user),
      error: null,
    };
  } catch (err) {
    return {
      user: null,
      error: toErrorMessage(err, 'Could not restore Google session.'),
    };
  }
}

export function subscribeGoogleAuthChanges(
  onUserChange: (user: AuthSessionUser | null) => void
): () => void {
  const { client } = getSupabaseClient();
  if (!client) {
    return () => {};
  }

  const { data } = client.auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_OUT' || !session?.access_token) {
      onUserChange(null);
      return;
    }
    onUserChange(normalizeSupabaseAuthUser(session.user));
  });

  return () => {
    data.subscription.unsubscribe();
  };
}

export async function signInWithGoogle(): Promise<GoogleSignInResult> {
  if (Platform.OS === 'web') {
    return {
      ok: false,
      cancelled: false,
      error: 'Open LibreMiles on iOS or Android to sign in with Google.',
    };
  }

  const { client, error: configError } = getSupabaseClient();
  if (!client) {
    return {
      ok: false,
      cancelled: false,
      error: configError,
    };
  }

  try {
    const { data, error } = await client.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: AUTH_REDIRECT_URL,
        skipBrowserRedirect: true,
      },
    });

    if (error || !data?.url) {
      return {
        ok: false,
        cancelled: false,
        error: error?.message || 'Unable to start Google sign-in with Supabase.',
      };
    }

    if (!data.url.startsWith('https://')) {
      return {
        ok: false,
        cancelled: false,
        error: 'Supabase returned a non-HTTPS authorization URL.',
      };
    }

    const browserResult = await WebBrowser.openAuthSessionAsync(data.url, AUTH_REDIRECT_URL);
    if (browserResult.type === 'cancel' || browserResult.type === 'dismiss') {
      return {
        ok: false,
        cancelled: true,
        error: null,
      };
    }

    if (browserResult.type !== 'success' || !browserResult.url) {
      return {
        ok: false,
        cancelled: false,
        error: 'Google sign-in did not complete in the browser.',
      };
    }

    const callback = parseOAuthCallbackUrl(browserResult.url, AUTH_REDIRECT_URL);
    if (callback.status === 'cancelled') {
      return {
        ok: false,
        cancelled: true,
        error: null,
      };
    }
    if (callback.status === 'error') {
      return {
        ok: false,
        cancelled: false,
        error: callback.message,
      };
    }

    const { data: sessionData, error: exchangeError } = await client.auth.exchangeCodeForSession(
      callback.code
    );
    if (exchangeError) {
      return {
        ok: false,
        cancelled: false,
        error: exchangeError.message || 'Could not complete PKCE session exchange.',
      };
    }

    let user = sessionData.session?.access_token
      ? normalizeSupabaseAuthUser(sessionData.session.user ?? sessionData.user)
      : null;
    if (!user) {
      const { data: restored } = await client.auth.getSession();
      user = restored.session?.access_token
        ? normalizeSupabaseAuthUser(restored.session.user)
        : null;
    }

    if (!user) {
      return {
        ok: false,
        cancelled: false,
        error: 'Google sign-in finished without an authenticated LibreMiles user.',
      };
    }

    return { ok: true, user };
  } catch (err) {
    return {
      ok: false,
      cancelled: false,
      error: toErrorMessage(err, 'Google sign-in failed unexpectedly.'),
    };
  }
}

export async function signOutGoogle(): Promise<{ ok: boolean; error: string | null }> {
  const { client } = getSupabaseClient();
  if (!client) {
    return { ok: true, error: null };
  }

  try {
    const { error } = await client.auth.signOut({ scope: 'local' });
    if (error) {
      return { ok: false, error: error.message };
    }
    return { ok: true, error: null };
  } catch (err) {
    return {
      ok: false,
      error: toErrorMessage(err, 'Could not sign out cleanly.'),
    };
  }
}
