jest.mock('expo-web-browser', () => ({}));
jest.mock('../../src/auth/supabase', () => ({
  createIsolatedSupabaseAuthClient: jest.fn(),
  getOwnerBoundAuthStorage: jest.fn(),
  getSupabaseClient: jest.fn(),
}));
const { restoreGoogleSession } = require('../../src/auth/googleAuth');
const {
  createOwnerBoundAuthStorage,
} = require('../../src/auth/ownerBoundAuthStorage');
const {
  createIsolatedSupabaseAuthClient,
  getOwnerBoundAuthStorage,
  getSupabaseClient,
} = require('../../src/auth/supabase');

test('an old session rejected during restore cannot clear an overlapping new-owner sign-in', async () => {
  const key = 'fixture-auth';
  const oldSession = { user: { id: 'old' }, access_token: 'invalid-fixture' };
  const newSession = {
    user: { id: 'new' },
    access_token: 'replacement-fixture',
  };
  let raw = JSON.stringify(oldSession);
  const store = createOwnerBoundAuthStorage(
    {
      getItem: async () => raw,
      setItem: async (_key, value) => {
        raw = value;
      },
      removeItem: async () => {
        raw = null;
      },
    },
    key,
  );
  getOwnerBoundAuthStorage.mockReturnValue(store);
  const live = {
    auth: {
      getSession: jest
        .fn()
        .mockResolvedValue({ data: { session: oldSession } }),
      getUser: jest.fn(),
      signOut: jest.fn(),
    },
  };
  getSupabaseClient.mockReturnValue({ client: live });
  const getUser = jest.fn(async () => {
    await store.setItem(key, JSON.stringify(newSession));
    return {
      data: { user: null },
      error: { code: 'session_not_found', status: 403 },
    };
  });
  createIsolatedSupabaseAuthClient.mockReturnValue({
    client: { auth: { getUser } },
  });
  expect((await restoreGoogleSession()).user).toBeNull();
  expect(getUser).toHaveBeenCalledWith(oldSession.access_token);
  expect(live.auth.getUser).not.toHaveBeenCalled();
  expect(live.auth.signOut).not.toHaveBeenCalled();
  expect(JSON.parse(raw)).toEqual(newSession);
});
