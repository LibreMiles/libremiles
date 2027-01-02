import { supabaseSessionId } from './config';
import {
  isLocalDevAuthUser,
  signInWithGoogle,
  signInWithLocalDevAuth,
} from './googleAuth';
import { createIsolatedSupabaseAuthClient } from './supabase';

export interface DeletionReauthGrant {
  readonly token: string;
  readonly dispose: () => void;
}

export type DeletionReauthResult =
  | { status: 'verified'; grant: DeletionReauthGrant }
  | { status: 'cancelled' | 'wrong_account' | 'unavailable' };

export async function reauthenticateForAccountDeletion(
  ownerId: string,
  email: string,
  originalSessionId: string,
): Promise<DeletionReauthResult> {
  const { client } = createIsolatedSupabaseAuthClient();
  if (!client) return { status: 'unavailable' };
  const dispose = () => {
    void client.auth.signOut({ scope: 'local' }).catch(() => {});
  };
  try {
    const result = await (isLocalDevAuthUser(email)
      ? signInWithLocalDevAuth({ client, allowSignup: false })
      : signInWithGoogle({ client, reauthenticate: true }));
    if (!result.ok)
      return { status: result.cancelled ? 'cancelled' : 'unavailable' };
    if (result.user.id !== ownerId || result.session.user.id !== ownerId) {
      dispose();
      return { status: 'wrong_account' };
    }
    const token = result.session.access_token;
    const newSessionId = supabaseSessionId(token, ownerId);
    if (!newSessionId || newSessionId === originalSessionId) {
      dispose();
      return { status: 'unavailable' };
    }
    return { status: 'verified', grant: { token, dispose } };
  } catch {
    dispose();
    return { status: 'unavailable' };
  }
}
