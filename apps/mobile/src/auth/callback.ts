import type { AuthSessionUser } from '../types/wallet';
import { AUTH_REDIRECT_URL } from './config';

export type OAuthCallbackParseResult =
  | { status: 'success'; code: string }
  | { status: 'cancelled' }
  | { status: 'error'; message: string; rawError?: string };

function decodeQueryValue(raw: string): string {
  const spaced = raw.replace(/\+/g, ' ');
  try {
    return decodeURIComponent(spaced);
  } catch {
    return spaced;
  }
}

function parseParamString(segment: string): Record<string, string> {
  const params: Record<string, string> = {};
  if (!segment) return params;

  for (const pair of segment.split('&')) {
    if (!pair) continue;
    const eqIdx = pair.indexOf('=');
    const rawKey = eqIdx === -1 ? pair : pair.slice(0, eqIdx);
    const rawVal = eqIdx === -1 ? '' : pair.slice(eqIdx + 1);
    const key = decodeQueryValue(rawKey).trim();
    if (!key) continue;
    params[key] = decodeQueryValue(rawVal);
  }

  return params;
}

function normalizeCallbackBase(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  const schemeSep = trimmed.indexOf('://');
  if (schemeSep === -1) {
    return trimmed.replace(/\/+$/, '').toLowerCase();
  }
  const scheme = trimmed.slice(0, schemeSep).toLowerCase();
  const rest = trimmed.slice(schemeSep + 3).replace(/\/+$/, '');
  const slashIdx = rest.indexOf('/');
  if (slashIdx === -1) {
    return `${scheme}://${rest.toLowerCase()}`;
  }
  const authority = rest.slice(0, slashIdx).toLowerCase();
  const path = rest.slice(slashIdx);
  return `${scheme}://${authority}${path}`;
}

/**
 * Parses the OAuth callback URL returned by ASWebAuthenticationSession / Chrome Custom Tabs
 * without relying on React Native's built-in URL class (which misparses custom scheme paths/hashes).
 */
export function parseOAuthCallbackUrl(
  callbackUrl: string,
  expectedRedirectUrl = AUTH_REDIRECT_URL,
): OAuthCallbackParseResult {
  if (!callbackUrl || !callbackUrl.trim()) {
    return {
      status: 'error',
      message: 'Authentication browser did not return a callback URL.',
    };
  }

  const qIdx = callbackUrl.indexOf('?');
  const hIdx = callbackUrl.indexOf('#');
  let baseEnd = callbackUrl.length;
  if (qIdx !== -1 && qIdx < baseEnd) baseEnd = qIdx;
  if (hIdx !== -1 && hIdx < baseEnd) baseEnd = hIdx;

  const actualBase = normalizeCallbackBase(callbackUrl.slice(0, baseEnd));
  const expectedBase = normalizeCallbackBase(expectedRedirectUrl);
  if (actualBase !== expectedBase) {
    return {
      status: 'error',
      message: `Unexpected authentication callback target. Expected ${expectedRedirectUrl}.`,
    };
  }

  let querySegment = '';
  let hashSegment = '';
  if (qIdx !== -1 && (hIdx === -1 || qIdx < hIdx)) {
    querySegment =
      hIdx === -1
        ? callbackUrl.slice(qIdx + 1)
        : callbackUrl.slice(qIdx + 1, hIdx);
  }
  if (hIdx !== -1) {
    hashSegment = callbackUrl.slice(hIdx + 1);
  }

  // Some mobile redirect handlers append ?params after a fragment
  const hashQIdx = hashSegment.indexOf('?');
  const extraQuerySegment =
    hashQIdx === -1 ? '' : hashSegment.slice(hashQIdx + 1);
  const cleanHashSegment =
    hashQIdx === -1 ? hashSegment : hashSegment.slice(0, hashQIdx);

  const hashParams = parseParamString(cleanHashSegment);
  const queryParams = {
    ...parseParamString(extraQuerySegment),
    ...parseParamString(querySegment),
  };
  const params = { ...hashParams, ...queryParams };

  const errorCode = params.error?.trim();
  const errorDescription = params.error_description?.trim();
  if (errorCode || errorDescription) {
    if (errorCode === 'access_denied') {
      return { status: 'cancelled' };
    }
    return {
      status: 'error',
      message:
        errorDescription || errorCode || 'Google sign-in returned an error.',
      rawError: errorCode || errorDescription,
    };
  }

  const code = params.code?.trim();
  if (code) {
    return { status: 'success', code };
  }

  if (hashParams.access_token || queryParams.access_token) {
    return {
      status: 'error',
      message:
        'Received an OAuth token without a PKCE authorization code. Verify Supabase Google PKCE configuration.',
    };
  }

  return {
    status: 'error',
    message: 'Google sign-in callback was missing an authorization code.',
  };
}

export interface SupabaseUserLike {
  id: string;
  email?: string | null;
  user_metadata?: Record<string, unknown> | null;
}

export function normalizeSupabaseAuthUser(
  user: SupabaseUserLike | null | undefined,
): AuthSessionUser | null {
  const id = typeof user?.id === 'string' ? user.id.trim() : '';
  if (!user || !id) {
    return null;
  }

  const meta = user.user_metadata ?? {};
  const fullNameRaw =
    typeof meta.full_name === 'string'
      ? meta.full_name
      : typeof meta.name === 'string'
        ? meta.name
        : null;
  const avatarRaw =
    typeof meta.avatar_url === 'string'
      ? meta.avatar_url
      : typeof meta.picture === 'string'
        ? meta.picture
        : null;

  return {
    id,
    email:
      typeof user.email === 'string' && user.email.trim()
        ? user.email.trim()
        : null,
    fullName: fullNameRaw && fullNameRaw.trim() ? fullNameRaw.trim() : null,
    avatarUrl: avatarRaw && avatarRaw.trim() ? avatarRaw.trim() : null,
    provider: 'google',
  };
}
