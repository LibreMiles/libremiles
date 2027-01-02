import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addAccountDirectory,
  manualEntryForProvider,
} from '../data/addAccountDirectory';
import { POPULAR_PROVIDERS } from '../data/providers';
import {
  applySaveManualAccount,
  createDefaultUserWalletState,
} from '../data/walletStore';
import {
  mapFullAccountWriteArgs,
  parseCloudSnapshot,
  reconcileCloudWalletIntoLocal,
} from '../data/partnerBalanceObservation';
import { validateManualEntry, getUpcomingExpiries } from '../utils/format';

test('Android named setup does not imply partner sign-in, including catalog-only programs', () => {
  const hilton = POPULAR_PROVIDERS.find((p) => p.id === 'hilton')!;
  const catalog = [
    hilton,
    { ...POPULAR_PROVIDERS[0]!, setupAvailability: 'planned' as const },
  ];
  const directory = (
    manual: boolean,
    filter: 'available' | 'connected' | 'planned',
  ) => addAccountDirectory(catalog, [], filter, 'all', '', () => false, manual);
  assert.deepEqual(
    directory(true, 'available').rows.map((r) => r.providerId),
    ['hilton'],
  );
  assert.deepEqual(
    directory(true, 'planned').rows.map((r) => r.providerId),
    [catalog[1]!.id],
  );
  assert.deepEqual(directory(false, 'available').rows, []);
  assert.deepEqual(manualEntryForProvider(hilton), {
    type: 'manual',
    prefillProgram: 'Hilton Honors',
    prefillProviderId: 'hilton',
    prefillCategory: 'hotel',
    prefillUnit: 'points',
  });
});

test('manual whole-balance expiry round-trips through the cloud contract without inventing a day', () => {
  const owner = '11111111-1111-4111-8111-111111111111';
  const remote = '22222222-2222-4222-8222-222222222222';
  let state = createDefaultUserWalletState(owner);
  const input = (expiryText: string) =>
    validateManualEntry({
      programName: 'Synthetic',
      unit: 'points',
      balanceText: '60000001',
      expiryText,
    });
  for (const text of ['2032-00', '2032-13', '2032-11-31', '1999-11', '2101-01'])
    assert.equal(input(text).ok, false);
  for (const [expiry, precision] of [
    ['2032-11', 'month-year'],
    ['2032-11-30', 'day'],
    ['', 'unknown'],
  ]) {
    const data = input(expiry!);
    assert.equal(data.ok, true);
    const saved = applySaveManualAccount(state, {
      ...data.data!,
      id: state.personalAccounts[0]?.id,
    });
    const args = mapFullAccountWriteArgs(saved.saved, remote, 0);
    const row = args.p_expiries[0];
    if (precision === 'unknown') assert.deepEqual(args.p_expiries, []);
    else if (precision === 'day') {
      assert.equal(row?.expires_on, '2032-11-30');
      assert.equal(row?.expiry_month, undefined);
    } else {
      assert.equal(row?.expiry_month, 11);
      assert.equal(row?.expiry_year, 2032);
      assert.equal(row?.expires_on, undefined);
    }
    const parsed = parseCloudSnapshot(
      {
        owner_id: owner,
        accounts: [
          { ...args.p_account, id: remote, owner_id: owner, revision: 1 },
        ],
        expiries: args.p_expiries.map((e) => ({
          ...e,
          account_id: remote,
          owner_id: owner,
        })),
      },
      owner,
    );
    assert.ok(parsed.ok);
    const restored = reconcileCloudWalletIntoLocal(
      createDefaultUserWalletState(owner),
      parsed.snapshot,
      {},
      new Set(),
      false,
    );
    const items = getUpcomingExpiries(restored.personalAccounts, '2027-01-01');
    assert.equal(items[0]?.precision ?? 'unknown', precision);
    if (precision === 'month-year') {
      assert.equal(restored.personalAccounts[0]?.expiryDate, null);
      assert.deepEqual(restored.personalAccounts[0]?.pointsExpiry, {
        amount: 60000001,
        month: 11,
        year: 2032,
      });
      assert.equal(items[0]?.daysLeft, null);
    }
    state = saved.nextState;
  }
});
