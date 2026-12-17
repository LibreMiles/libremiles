import assert from 'node:assert/strict';
import test from 'node:test';
import { DEMO_ACCOUNTS, DEMO_REFERENCE_TODAY, FEED_ITEMS } from '../data/fixtures';
import {
  applySaveManualAccount,
  createPersistenceQueue,
  DEFAULT_PERSISTED_STATE,
  deletePersonalAccount,
  KeyValueStore,
  loadWalletStateWithStore,
  sanitizePersistedState,
  saveWalletStateWithStore,
  upsertPersonalAccount,
} from '../data/walletStore';
import {
  buildMonthGrid,
  daysBetweenCalendarDates,
  formatDisplayDate,
  parseCalendarDate,
} from '../utils/dates';
import {
  extractExpiries,
  getNextUpcomingExpiry,
  inferProviderAndCategory,
  summarizeByUnit,
  validateManualEntry,
} from '../utils/format';

test('parseCalendarDate parses ISO and DD/MM/YYYY and rejects invalid calendar dates', () => {
  assert.deepEqual(parseCalendarDate('2026-12-31'), { year: 2026, month: 12, day: 31 });
  assert.deepEqual(parseCalendarDate('31/12/2026'), { year: 2026, month: 12, day: 31 });
  assert.deepEqual(parseCalendarDate('2024-02-29'), { year: 2024, month: 2, day: 29 });
  assert.equal(parseCalendarDate('2026-02-29'), null); // 2026 is not a leap year
  assert.equal(parseCalendarDate('2026-02-30'), null);
  assert.equal(parseCalendarDate('invalid'), null);
  assert.equal(formatDisplayDate('2026-12-31'), '31 Dec 2026');
  assert.equal(daysBetweenCalendarDates('2026-12-17', '2026-12-31'), 14);
});

test('buildMonthGrid builds Monday-first calendar for December 2026', () => {
  const cells = buildMonthGrid(2026, 12);
  // Dec 1, 2026 is Tuesday -> 1 leading blank (Monday), 31 days, 3 trailing blanks = 35 cells
  assert.equal(cells.length, 35);
  assert.equal(cells[0]?.day, null);
  assert.equal(cells[1]?.day, 1);
  assert.equal(cells[1]?.isoDate, '2026-12-01');
  assert.equal(cells[31]?.day, 31);
  assert.equal(cells[31]?.isoDate, '2026-12-31');
});

test('validateManualEntry enforces required program, integer balance, and optional calendar expiry', () => {
  const valid = validateManualEntry({
    programName: '  Singapore KrisFlyer  ',
    balanceText: '12,500',
    unit: 'miles',
    expiryText: '31/12/2026',
  });
  assert.equal(valid.ok, true);
  assert.deepEqual(valid.data, {
    programName: 'Singapore KrisFlyer',
    balance: 12500,
    unit: 'miles',
    expiryDate: '2026-12-31',
  });

  const withoutExpiry = validateManualEntry({
    programName: 'Custom Airline',
    balanceText: '0',
    unit: 'points',
    expiryText: '',
  });
  assert.equal(withoutExpiry.ok, true);
  assert.equal(withoutExpiry.data?.expiryDate, null);

  const invalid = validateManualEntry({
    programName: '',
    balanceText: '-10',
    unit: 'miles',
    expiryText: '2026-02-30',
  });
  assert.equal(invalid.ok, false);
  assert.ok(invalid.errors.programName);
  assert.ok(invalid.errors.balance);
  assert.ok(invalid.errors.expiry);
});

test('upsertPersonalAccount updates existing account in place without creating duplicates', async () => {
  const mem = new Map<string, string>();
  const store: KeyValueStore = {
    async getItem(key) {
      return mem.get(key) ?? null;
    },
    async setItem(key, value) {
      mem.set(key, value);
    },
  };

  // Initial load returns empty personal wallet
  const initial = await loadWalletStateWithStore(store);
  assert.equal(initial.ok, true);
  assert.equal(initial.state.walletMode, 'personal');
  assert.equal(initial.state.personalAccounts.length, 0);

  // Add first manual balance via applySaveManualAccount (synchronous return, not inside setState)
  const first = applySaveManualAccount(initial.state, {
    programName: 'Singapore KrisFlyer',
    balance: 12500,
    unit: 'miles',
    expiryDate: '2026-12-31',
  });
  assert.equal(first.nextState.personalAccounts.length, 1);
  assert.equal(first.nextState.hasCompletedOnboarding, true);
  assert.equal(first.nextState.walletMode, 'personal');
  assert.ok(first.saved.id);
  assert.equal(first.saved.providerId, 'singapore-airlines');
  const savedId = first.saved.id;

  // Edit the same account in place
  const edited = applySaveManualAccount(first.nextState, {
    id: savedId,
    programName: 'Singapore KrisFlyer',
    balance: 18900,
    unit: 'miles',
    expiryDate: '2027-03-31',
  });
  assert.equal(edited.nextState.personalAccounts.length, 1);
  assert.equal(edited.saved.id, savedId);
  assert.equal(edited.saved.balance, 18900);
  assert.equal(edited.saved.expiryDate, '2027-03-31');
  assert.deepEqual(edited.saved.history, [12500, 18900]);

  // Editing only expiry date preserves history without pushing duplicate balance
  const expiryOnlyEdit = applySaveManualAccount(edited.nextState, {
    id: savedId,
    programName: 'Singapore KrisFlyer',
    balance: 18900,
    unit: 'miles',
    expiryDate: '2027-06-30',
  });
  assert.deepEqual(expiryOnlyEdit.saved.history, [12500, 18900]);

  // Persist and reload
  const saveResult = await saveWalletStateWithStore(
    {
      ...edited.nextState,
      settings: { ...edited.nextState.settings, theme: 'dark' },
    },
    store
  );
  assert.equal(saveResult.ok, true);

  const reloaded = await loadWalletStateWithStore(store);
  assert.equal(reloaded.ok, true);
  assert.equal(reloaded.state.hasCompletedOnboarding, true);
  assert.equal(reloaded.state.settings.theme, 'dark');
  assert.equal(reloaded.state.personalAccounts.length, 1);
  assert.equal(reloaded.state.personalAccounts[0]?.balance, 18900);

  // Delete removes it cleanly
  const afterDelete = deletePersonalAccount(reloaded.state.personalAccounts, savedId);
  assert.equal(afterDelete.length, 0);
});

test('persistence handles read errors, corrupted JSON, write errors, and serialized queue ordering safely', async () => {
  const failingReadStore: KeyValueStore = {
    async getItem() {
      throw new Error('Disk read failure');
    },
    async setItem() {},
  };
  const failedRead = await loadWalletStateWithStore(failingReadStore);
  assert.equal(failedRead.ok, false);
  assert.equal(failedRead.error, 'Disk read failure');
  assert.deepEqual(failedRead.state, DEFAULT_PERSISTED_STATE);

  const corruptJsonStore: KeyValueStore = {
    async getItem() {
      return '{{{not-json';
    },
    async setItem() {},
  };
  const corruptRead = await loadWalletStateWithStore(corruptJsonStore);
  assert.equal(corruptRead.ok, false);
  assert.deepEqual(corruptRead.state, DEFAULT_PERSISTED_STATE);

  // Write failure + recovery + ordering in persistence queue
  let shouldFail = true;
  let persistedRaw = '';
  const errors: Array<string | null> = [];
  const flakyStore: KeyValueStore = {
    async getItem() {
      return persistedRaw || null;
    },
    async setItem(_key, value) {
      if (shouldFail) {
        throw new Error('QuotaExceededError');
      }
      // Slight delay to verify serial queue preserves final state order
      await new Promise((resolve) => setTimeout(resolve, 5));
      persistedRaw = value;
    },
  };

  const queue = createPersistenceQueue(flakyStore, (err) => errors.push(err));
  const state1 = applySaveManualAccount(DEFAULT_PERSISTED_STATE, {
    programName: 'HDFC Infinia',
    balance: 1000,
    unit: 'points',
    expiryDate: null,
  }).nextState;
  const firstWrite = await queue.enqueue(state1);
  assert.equal(firstWrite.ok, false);
  assert.equal(firstWrite.error, 'QuotaExceededError');

  shouldFail = false;
  const state2 = applySaveManualAccount(state1, {
    programName: 'Air India Maharaja Club',
    balance: 2500,
    unit: 'miles',
    expiryDate: '2027-01-15',
  }).nextState;
  const secondPromise = queue.enqueue(state1);
  const thirdPromise = queue.enqueue(state2);
  const [res2, res3] = await Promise.all([secondPromise, thirdPromise]);
  assert.equal(res2.ok, true);
  assert.equal(res3.ok, true);
  assert.deepEqual(errors, ['QuotaExceededError', null, null]);

  const reloaded = await loadWalletStateWithStore(flakyStore);
  assert.equal(reloaded.ok, true);
  assert.equal(reloaded.state.personalAccounts.length, 2);
});

test('extractExpiries and summarizeByUnit keep units separate and sort dates chronologically', () => {
  const { accounts } = upsertPersonalAccount([], {
    programName: 'HDFC Infinia',
    providerId: 'hdfc',
    category: 'card',
    balance: 50000,
    unit: 'points',
    expiryDate: null,
  });
  const second = upsertPersonalAccount(accounts, {
    programName: 'Air India Maharaja Club',
    providerId: 'air-india',
    category: 'airline',
    balance: 20000,
    unit: 'miles',
    expiryDate: '2027-02-15',
  });
  const third = upsertPersonalAccount(second.accounts, {
    programName: 'Singapore KrisFlyer',
    providerId: 'singapore-airlines',
    category: 'airline',
    balance: 10000,
    unit: 'miles',
    expiryDate: '2026-12-31',
  });

  const summaries = summarizeByUnit(third.accounts);
  assert.equal(summaries.length, 2);
  const milesSummary = summaries.find((s) => s.unit === 'miles');
  const pointsSummary = summaries.find((s) => s.unit === 'points');
  assert.equal(milesSummary?.total, 30000);
  assert.equal(pointsSummary?.total, 50000);

  const expiries = extractExpiries(third.accounts, '2026-12-17');
  assert.equal(expiries.length, 2);
  assert.equal(expiries[0]?.date, '2026-12-31');
  assert.equal(expiries[1]?.date, '2027-02-15');

  const next = getNextUpcomingExpiry(third.accounts, '2026-12-17');
  assert.equal(next?.programName, 'Singapore KrisFlyer');
  assert.equal(next?.daysLeft, 14);
});

test('inferProviderAndCategory resolves known providers and custom fallback', () => {
  assert.deepEqual(inferProviderAndCategory('Air India Maharaja Club'), {
    providerId: 'air-india',
    category: 'airline',
  });
  assert.deepEqual(inferProviderAndCategory('Marriott Bonvoy'), {
    providerId: 'marriott',
    category: 'hotel',
  });
  assert.deepEqual(inferProviderAndCategory('Local Coffee Club'), {
    providerId: 'custom',
    category: 'other',
  });
});

test('demo fixtures and state sanitization keep personal wallet separated', () => {
  assert.equal(DEMO_ACCOUNTS.length, 6);
  const krisflyer = DEMO_ACCOUNTS.find((a) => a.id === 'demo-krisflyer');
  assert.ok(krisflyer);
  if (!krisflyer) throw new Error('Expected demo-krisflyer account');
  assert.equal(krisflyer.batches?.length, 3);
  const batchSum = krisflyer.batches!.reduce((sum, b) => sum + b.amount, 0);
  assert.equal(batchSum, krisflyer.balance);

  const nextDemoExpiry = getNextUpcomingExpiry(DEMO_ACCOUNTS, DEMO_REFERENCE_TODAY);
  assert.equal(nextDemoExpiry?.amount, 4500);
  assert.equal(nextDemoExpiry?.date, '2026-12-31');
  assert.equal(nextDemoExpiry?.daysLeft, 14);

  assert.ok(FEED_ITEMS.length >= 4);

  const sanitized = sanitizePersistedState({
    hasCompletedOnboarding: true,
    walletMode: 'unknown-mode',
    personalAccounts: [{ invalid: true }],
    settings: { theme: 'dark', hideBalances: true },
  });
  assert.equal(sanitized.walletMode, 'personal');
  assert.equal(sanitized.personalAccounts.length, 0);
  assert.equal(sanitized.settings.theme, 'dark');
  assert.equal(sanitized.settings.hideBalances, true);
});
