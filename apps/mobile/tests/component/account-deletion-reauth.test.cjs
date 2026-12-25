jest.mock('../../src/auth/googleAuth', () => ({
  isLocalDevAuthUser: () => false,
  signInWithGoogle: jest.fn(),
}));
jest.mock('../../src/auth/supabase', () => ({
  createIsolatedSupabaseAuthClient: jest.fn(),
}));

const {
  reauthenticateForAccountDeletion,
} = require('../../src/auth/accountDeletionReauth');
const { signInWithGoogle } = require('../../src/auth/googleAuth');
const { createIsolatedSupabaseAuthClient } = require('../../src/auth/supabase');

const owner = 'fbb11111-1111-4111-8111-111111111111';
const otherOwner = 'fcc22222-2222-4222-8222-222222222222';
const oldSession = 'fdd33333-3333-4333-8333-333333333333';
const freshSession = 'fee44444-4444-4444-8444-444444444444';
const email = 'synthetic@example.test';

function completed(uid, sessionId) {
  const claims = Buffer.from(
    JSON.stringify({ sub: uid, session_id: sessionId }),
  ).toString('base64url');
  const user = { id: uid, email };
  return {
    ok: true,
    user,
    session: { user, access_token: 'fixture.' + claims + '.unsigned' },
  };
}

beforeEach(() => {
  jest.resetAllMocks();
});

test('Google verification uses an isolated client and fresh same-owner session; releasing it signs out only that session', async () => {
  const isolated = { auth: { signOut: jest.fn().mockResolvedValue({}) } };
  createIsolatedSupabaseAuthClient.mockReturnValue({ client: isolated });
  const fresh = completed(owner, freshSession);
  signInWithGoogle.mockResolvedValue(fresh);
  const result = await reauthenticateForAccountDeletion(
    owner,
    email,
    oldSession,
  );
  expect(signInWithGoogle).toHaveBeenCalledWith({
    client: isolated,
    reauthenticate: true,
  });
  expect(result.status).toBe('verified');
  expect(result.grant.token).toBe(fresh.session.access_token);
  result.grant.dispose();
  expect(isolated.auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
});

test.each([
  [
    'the original session even if the token was refreshed',
    completed(owner, oldSession),
    'unavailable',
  ],
  [
    'a different account with the same email',
    completed(otherOwner, freshSession),
    'wrong_account',
  ],
  ['a cancelled provider picker', { ok: false, cancelled: true }, 'cancelled'],
])(
  'Google verification rejects %s without issuing a grant',
  async (_name, authResult, expected) => {
    const isolated = { auth: { signOut: jest.fn().mockResolvedValue({}) } };
    createIsolatedSupabaseAuthClient.mockReturnValue({ client: isolated });
    signInWithGoogle.mockResolvedValue(authResult);
    expect(
      await reauthenticateForAccountDeletion(owner, email, oldSession),
    ).toEqual({ status: expected });
  },
);
