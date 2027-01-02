import { Platform } from 'react-native';
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import * as WebBrowser from 'expo-web-browser';
import type { AuthSessionUser } from '../types/wallet';
import { normalizeSupabaseAuthUser, parseOAuthCallbackUrl } from './callback';
import {
  AUTH_REDIRECT_URL,
  isLocalDevAuthEnabled,
  localDevAuthErrorMessage,
} from './config';
import {
  createIsolatedSupabaseAuthClient,
  getOwnerBoundAuthStorage,
  getSupabaseClient,
} from './supabase';

try {
  WebBrowser.maybeCompleteAuthSession();
} catch {
  // Ignore on runtimes without web auth session completion
}

export type GoogleSignInResult =
  | { ok: true; user: AuthSessionUser; session: Session }
  | { ok: false; cancelled: boolean; error: string | null };

export interface RestoreSessionResult {
  session: Session | null;
  user: AuthSessionUser | null;
  error: string | null;
}

function toErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message.trim()) {
    return err.message.trim();
  }
  return fallback;
}

function isDeletedOrInvalidAuthError(err: {
  name?: string;
  status?: number;
  code?: string;
  message?: string;
}): boolean {
  if (err.name === 'AuthRetryableFetchError') {
    return false;
  }
  if (
    typeof err.status === 'number' &&
    (err.status === 0 || err.status >= 500)
  ) {
    return false;
  }
  const code = (err.code ?? '').toLowerCase();
  const message = (err.message ?? '').toLowerCase();
  if (
    code === 'user_not_found' ||
    code === 'session_not_found' ||
    code === 'session_expired' ||
    code === 'bad_jwt' ||
    code === 'invalid_jwt'
  ) {
    return true;
  }
  if (
    message.includes('user from sub claim in jwt does not exist') ||
    message.includes('user not found') ||
    message.includes('session not found') ||
    message.includes('invalid jwt')
  ) {
    return true;
  }
  return err.status === 401 || err.status === 403 || err.status === 404;
}

export async function restoreGoogleSession(): Promise<RestoreSessionResult> {
  const { client } = getSupabaseClient();
  if (!client) {
    return { session: null, user: null, error: null };
  }

  try {
    const { data, error } = await client.auth.getSession();
    if (error) {
      return { session: null, user: null, error: error.message };
    }
    if (!data.session?.access_token) {
      return { session: null, user: null, error: null };
    }

    // Validation may finish after an account switch. Never sign out the new
    // SDK session just because the captured restore token failed validation.
    const restoredToken = data.session.access_token;
    const discardRestoredSession = () =>
      getOwnerBoundAuthStorage()?.discardToken(restoredToken);

    // Even getUser(explicitJWT) can clear its client's session on
    // session_not_found. Validate on an isolated, non-persisting SDK client
    // so A's slow 401 cannot erase B's new login before our scoped discard.
    const { client: verifier } =
      createIsolatedSupabaseAuthClient('restore-validation');
    if (!verifier)
      return {
        session: null,
        user: null,
        error: 'Could not verify the saved sign-in.',
      };
    const { data: userData, error: userError } =
      await verifier.auth.getUser(restoredToken);
    if (userError) {
      if (isDeletedOrInvalidAuthError(userError)) {
        await discardRestoredSession();
        return { session: null, user: null, error: null };
      }
      // Keep cached session on transient network/offline errors.
      return {
        session: data.session,
        user: normalizeSupabaseAuthUser(data.session.user),
        error: null,
      };
    }

    if (!userData.user) {
      await discardRestoredSession();
      return { session: null, user: null, error: null };
    }

    return {
      session: data.session,
      user: normalizeSupabaseAuthUser(userData.user),
      error: null,
    };
  } catch (err) {
    return {
      session: null,
      user: null,
      error: toErrorMessage(err, 'Could not restore Google session.'),
    };
  }
}

export function subscribeGoogleAuthChanges(
  onChange: (user: AuthSessionUser | null, session: Session | null) => void,
): () => void {
  const { client } = getSupabaseClient();
  if (!client) {
    return () => {};
  }

  const { data } = client.auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_OUT' || !session?.access_token) {
      onChange(null, null);
      return;
    }
    onChange(normalizeSupabaseAuthUser(session.user), session);
  });

  return () => {
    data.subscription.unsubscribe();
  };
}

export async function signInWithGoogle(options?: {
  client: SupabaseClient;
  reauthenticate: true;
}): Promise<GoogleSignInResult> {
  if (Platform.OS === 'web') {
    return {
      ok: false,
      cancelled: false,
      error: 'Open LibreMiles on iOS or Android to sign in with Google.',
    };
  }

  const { client, error: configError } = options
    ? { client: options.client, error: null }
    : getSupabaseClient();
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
        ...(options?.reauthenticate
          ? { queryParams: { prompt: 'select_account' } }
          : {}),
      },
    });

    if (error || !data?.url) {
      return {
        ok: false,
        cancelled: false,
        error:
          error?.message || 'Unable to start Google sign-in with Supabase.',
      };
    }

    if (!data.url.startsWith('https://')) {
      return {
        ok: false,
        cancelled: false,
        error: 'Supabase returned a non-HTTPS authorization URL.',
      };
    }

    const browserResult = await WebBrowser.openAuthSessionAsync(
      data.url,
      AUTH_REDIRECT_URL,
      options?.reauthenticate ? { preferEphemeralSession: true } : undefined,
    );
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

    const callback = parseOAuthCallbackUrl(
      browserResult.url,
      AUTH_REDIRECT_URL,
    );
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

    const { data: sessionData, error: exchangeError } =
      await client.auth.exchangeCodeForSession(callback.code);
    if (exchangeError) {
      return {
        ok: false,
        cancelled: false,
        error:
          exchangeError.message || 'Could not complete PKCE session exchange.',
      };
    }

    let session: Session | null = sessionData.session;
    let user = session?.access_token
      ? normalizeSupabaseAuthUser(session.user ?? sessionData.user)
      : null;
    if (!user && !options?.reauthenticate) {
      const { data: restored } = await client.auth.getSession();
      session = restored.session;
      user = session?.access_token
        ? normalizeSupabaseAuthUser(session.user)
        : null;
    }

    if (!user || !session) {
      return {
        ok: false,
        cancelled: false,
        error:
          'Google sign-in finished without an authenticated LibreMiles user.',
      };
    }

    return { ok: true, user, session };
  } catch (err) {
    return {
      ok: false,
      cancelled: false,
      error: toErrorMessage(err, 'Google sign-in failed unexpectedly.'),
    };
  }
}

const LOCAL_DEV_AUTH_EMAIL = 'dev@libremiles.local';
const LOCAL_DEV_AUTH_PASSWORD = 'libremiles-local-dev-only';

export function isLocalDevAuthUser(email: string): boolean {
  return (
    isLocalDevAuthEnabled() && email.toLowerCase() === LOCAL_DEV_AUTH_EMAIL
  );
}

export async function signInWithLocalDevAuth(options?: {
  client: SupabaseClient;
  allowSignup: false;
}): Promise<GoogleSignInResult> {
  if (!isLocalDevAuthEnabled()) {
    return {
      ok: false,
      cancelled: false,
      error:
        'Local dev sign-in is only available when EXPO_PUBLIC_ENABLE_LOCAL_DEV_AUTH=true and EXPO_PUBLIC_SUPABASE_URL points to a local host.',
    };
  }

  const { client, error: configError } = options
    ? { client: options.client, error: null }
    : getSupabaseClient();
  if (!client) {
    return {
      ok: false,
      cancelled: false,
      error: configError,
    };
  }

  try {
    const signInResult = await client.auth.signInWithPassword({
      email: LOCAL_DEV_AUTH_EMAIL,
      password: LOCAL_DEV_AUTH_PASSWORD,
    });

    let session = signInResult.data.session;
    let rawUser = signInResult.data.user;
    let error = signInResult.error;

    if (error && options?.allowSignup !== false) {
      const signUpResult = await client.auth.signUp({
        email: LOCAL_DEV_AUTH_EMAIL,
        password: LOCAL_DEV_AUTH_PASSWORD,
        options: {
          data: {
            full_name: 'Local Dev User',
          },
        },
      });
      session = signUpResult.data.session;
      rawUser = signUpResult.data.user;
      error = signUpResult.error;
    }

    if (error) {
      return {
        ok: false,
        cancelled: false,
        error: localDevAuthErrorMessage(
          error,
          'Local dev sign-in failed. Confirm local Supabase is running with email signup enabled.',
        ),
      };
    }

    const user = session?.access_token
      ? normalizeSupabaseAuthUser(session.user ?? rawUser)
      : null;

    if (!user || !session) {
      return {
        ok: false,
        cancelled: false,
        error: 'Local dev sign-in finished without an authenticated session.',
      };
    }

    return { ok: true, user, session };
  } catch (err) {
    return {
      ok: false,
      cancelled: false,
      error: localDevAuthErrorMessage(
        err,
        'Local dev sign-in failed unexpectedly.',
      ),
    };
  }
}

export async function signOutGoogle(): Promise<{
  ok: boolean;
  error: string | null;
}> {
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

export async function signOutDeletedOwner(
  ownerId: string,
  canSignOut: () => boolean,
): Promise<boolean> {
  try {
    return (
      (await getOwnerBoundAuthStorage()?.retireOwner(ownerId, canSignOut)) ??
      false
    );
  } catch {
    return false;
  }
}
