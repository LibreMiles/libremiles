export const AUTH_REDIRECT_URL = 'libremiles://auth/callback';
export const EXPECTED_SUPABASE_URL = 'https://acjwapufyghhphvgypsb.supabase.co';

export interface SupabasePublicConfig {
  url: string;
  publishableKey: string;
}

export type SupabaseConfigResult =
  | { ok: true; config: SupabasePublicConfig }
  | { ok: false; error: string };

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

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
      if (c1 < 0 || c2 < 0 || (p3 !== '=' && c3 < 0) || (p4 !== '=' && c4 < 0)) {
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

function inspectJwtRole(token: string): string | null {
  const parts = token.split('.');
  if (parts.length !== 3 || !parts[1]) {
    return null;
  }
  const decoded = decodeBase64UrlToUtf8(parts[1]);
  if (!decoded) {
    return null;
  }
  try {
    const parsed = JSON.parse(decoded) as { role?: unknown };
    return typeof parsed.role === 'string' ? parsed.role : null;
  } catch {
    return null;
  }
}

export function validateSupabasePublicConfig(input?: {
  url?: string;
  publishableKey?: string;
}): SupabaseConfigResult {
  // Static member lookups below allow Metro/Babel to inline EXPO_PUBLIC_* values cleanly.
  const rawUrl = input ? input.url : process.env.EXPO_PUBLIC_SUPABASE_URL;
  const rawKey = input ? input.publishableKey : process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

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

  if (!/^https:\/\/[a-z0-9.-]+(?::\d+)?(?:\/.*)?$/i.test(url)) {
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
      error: 'Refusing to use a Google OAuth client secret in the mobile client.',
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
