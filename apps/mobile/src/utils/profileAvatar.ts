import type { AuthSessionUser } from '../types/wallet';

export type ProfileAvatarDisplay =
  | { kind: 'guest' }
  | { kind: 'google-photo'; uri: string }
  | { kind: 'google-mark' };

/** Accept only strict HTTPS avatar URLs from authenticated OAuth metadata. */
export function sanitizeHttpsAvatarUrl(
  url: string | null | undefined,
): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || !parsed.hostname) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

/** Resolve whether to render the guest icon, Google account photo, or Google mark fallback. */
export function resolveProfileAvatarDisplay(params: {
  isGuestMode: boolean;
  authUser: Pick<AuthSessionUser, 'avatarUrl'> | null | undefined;
  imageLoadFailed?: boolean;
}): ProfileAvatarDisplay {
  const { isGuestMode, authUser, imageLoadFailed = false } = params;
  if (isGuestMode || !authUser) {
    return { kind: 'guest' };
  }

  const safeUri = sanitizeHttpsAvatarUrl(authUser.avatarUrl);
  if (safeUri && !imageLoadFailed) {
    return { kind: 'google-photo', uri: safeUri };
  }

  return { kind: 'google-mark' };
}
