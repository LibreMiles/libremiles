export const AUTH_REDIRECT_URL = 'libremiles://auth/callback';
export const EXPECTED_SUPABASE_URL = 'https://acjwapufyghhphvgypsb.supabase.co';

export interface SupabasePublicConfig {
  url: string;
  publishableKey: string;
}

export type SupabaseConfigResult =
  { ok: true; config: SupabasePublicConfig } | { ok: false; error: string };

const BASE64_ALPHABET =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function decodeBase64UrlToUtf8(input: string): string | null {
  try {
    const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
    const bytes: number[] = [];

    for (let i = 0; i < padded.length; i += 4) {
      const c1 = BASE64_ALPHABET.indexOf(padded[i]!);
      const c2 = BASE64_ALPHABET.indexOf(padded[i + 1]!);
      const p3 = padded[i + 2]!;
      const p4 = padded[i + 3]!;
      const c3 = p3 === '=' ? 0 : BASE64_ALPHABET.indexOf(p3);
      const c4 = p4 === '=' ? 0 : BASE64_ALPHABET.indexOf(p4);
      if (
        c1 < 0 ||
        c2 < 0 ||
        (p3 !== '=' && c3 < 0) ||
        (p4 !== '=' && c4 < 0)
      ) {
        return null;
      }

      const triple = (c1 << 18) | (c2 << 12) | (c3 << 6) | c4;
      bytes.push((triple >> 16) & 0xff);
      if (p3 !== '=') bytes.push((triple >> 8) & 0xff);
      if (p4 !== '=') bytes.push(triple & 0xff);
    }

    if (typeof TextDecoder !== 'undefined') {
      return new TextDecoder().decode(new Uint8Array(bytes));
    }
    return String.fromCharCode(...bytes);
  } catch {
    return null;
  }
}

function readJwtClaims(
  token: string,
): { role?: unknown; session_id?: unknown; sub?: unknown } | null {
  const parts = token.split('.');
  if (parts.length !== 3 || !parts[1]) return null;
  const decoded = decodeBase64UrlToUtf8(parts[1]);
  if (!decoded) return null;
  try {
    const parsed: unknown = JSON.parse(decoded);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as { role?: unknown; session_id?: unknown; sub?: unknown })
      : null;
  } catch {
    return null;
  }
}

function inspectJwtRole(token: string): string | null {
  const role = readJwtClaims(token)?.role;
  return typeof role === 'string' ? role : null;
}

// This only correlates sessions in the client. Supabase verifies the bearer.
export function supabaseSessionId(
  token: string,
  ownerId: string,
): string | null {
  const claims = readJwtClaims(token);
  return claims?.sub === ownerId &&
    typeof claims.session_id === 'string' &&
    /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(claims.session_id)
    ? claims.session_id
    : null;
}

const LOCAL_SUPABASE_HOST_RE =
  /^(?:localhost|127\.0\.0\.1|10\.0\.2\.2|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})$/i;

const HTTP_OR_HTTPS_URL_RE = /^(https?):\/\/([a-z0-9.-]+)(?::\d+)?(?:\/.*)?$/i;

export function isLocalSupabaseUrl(rawUrl: string | undefined | null): boolean {
  const value = (rawUrl ?? '').trim();
  const match = HTTP_OR_HTTPS_URL_RE.exec(value);
  if (!match || !match[2]) {
    return false;
  }
  return LOCAL_SUPABASE_HOST_RE.test(match[2]);
}

const LOCAL_DEV_AUTH_UNREACHABLE =
  "Can't reach local Supabase. Start it on your Mac, then try again.";

const LOCAL_DEV_AUTH_CONNECTION_FAILURE_RE =
  /fetch failed|failed to fetch|network request failed|failed to connect|econnrefused|connectexception|networkerror/i;

function readErrorField(error: unknown, field: 'message' | 'name'): string {
  if (!error || typeof error !== 'object' || !(field in error)) {
    return '';
  }
  const value = (error as { message?: unknown; name?: unknown })[field];
  return typeof value === 'string' ? value.trim() : '';
}

export function localDevAuthErrorMessage(
  error: { message?: string | null; name?: string | null } | unknown,
  fallback = 'Local dev sign-in failed unexpectedly.',
): string {
  const name =
    error instanceof Error ? error.name : readErrorField(error, 'name');
  const message =
    error instanceof Error
      ? error.message.trim()
      : readErrorField(error, 'message');
  if (
    LOCAL_DEV_AUTH_CONNECTION_FAILURE_RE.test(name) ||
    LOCAL_DEV_AUTH_CONNECTION_FAILURE_RE.test(message)
  ) {
    return LOCAL_DEV_AUTH_UNREACHABLE;
  }
  return message || fallback;
}

export function isLocalDevAuthEnabled(input?: {
  flag?: string;
  url?: string;
}): boolean {
  const rawFlag = input
    ? input.flag
    : process.env.EXPO_PUBLIC_ENABLE_LOCAL_DEV_AUTH;
  if ((rawFlag ?? '').trim().toLowerCase() !== 'true') {
    return false;
  }
  const rawUrl = input ? input.url : process.env.EXPO_PUBLIC_SUPABASE_URL;
  return isLocalSupabaseUrl(rawUrl);
}

export function validateSupabasePublicConfig(input?: {
  url?: string;
  publishableKey?: string;
}): SupabaseConfigResult {
  // Static member lookups below allow Metro/Babel to inline EXPO_PUBLIC_* values cleanly.
  const rawUrl = input ? input.url : process.env.EXPO_PUBLIC_SUPABASE_URL;
  const rawKey = input
    ? input.publishableKey
    : process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  const url = (rawUrl ?? '').trim().replace(/\/+$/, '');
  const publishableKey = (rawKey ?? '').trim();

  const missing: string[] = [];
  if (!url) missing.push('EXPO_PUBLIC_SUPABASE_URL');
  if (!publishableKey) missing.push('EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY');
  if (missing.length > 0) {
    return {
      ok: false,
      error: `Google sign-in is unavailable in this build because ${missing.join(' and ')} ${
        missing.length === 1 ? 'is' : 'are'
      } not configured.`,
    };
  }

  const urlMatch = HTTP_OR_HTTPS_URL_RE.exec(url);
  if (!urlMatch || !urlMatch[1] || !urlMatch[2]) {
    return {
      ok: false,
      error: 'Configured EXPO_PUBLIC_SUPABASE_URL is not a valid https:// URL.',
    };
  }
  const isHttps = urlMatch[1].toLowerCase() === 'https';
  if (!isHttps && !LOCAL_SUPABASE_HOST_RE.test(urlMatch[2])) {
    return {
      ok: false,
      error: 'Configured EXPO_PUBLIC_SUPABASE_URL is not a valid https:// URL.',
    };
  }

  if (publishableKey.startsWith('sb_secret_')) {
    return {
      ok: false,
      error: 'Refusing to use a Supabase secret key in the mobile client.',
    };
  }

  if (publishableKey.startsWith('GOCSPX-')) {
    return {
      ok: false,
      error:
        'Refusing to use a Google OAuth client secret in the mobile client.',
    };
  }

  const jwtRole = inspectJwtRole(publishableKey);
  if (jwtRole && jwtRole !== 'anon') {
    return {
      ok: false,
      error: `Refusing to use non-public Supabase key role "${jwtRole}" in the mobile client.`,
    };
  }

  return {
    ok: true,
    config: { url, publishableKey },
  };
}
