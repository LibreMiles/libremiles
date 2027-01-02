import assert from 'node:assert/strict';
import test from 'node:test';
import { createSyncReportingPreference } from '../observability/syncReportingPreferenceState';

test('community reports default off and opt-in only follows the same account on this device', async () => {
  const rows = new Map<string, string>();
  const storage = {
    getItem: async (key: string) => rows.get(key) ?? null,
    setItem: async (key: string, value: string) => {
      rows.set(key, value);
    },
  };
  const setting = createSyncReportingPreference(storage);
  assert.equal(await setting.getSyncReportingEnabled('reader-a'), false);
  assert.equal(await setting.getSyncReportingEnabled(''), false);
  await setting.setSyncReportingEnabled('reader-a', true);
  const nextLaunch = createSyncReportingPreference(storage);
  assert.equal(await nextLaunch.getSyncReportingEnabled('reader-a'), true);
  assert.equal(await nextLaunch.getSyncReportingEnabled('reader-b'), false);
});

test('turning reporting off defeats a stale storage read and revokes attempts immediately', async () => {
  let finishRead!: (value: string) => void;
  let finishWrite!: () => void;
  const setting = createSyncReportingPreference({
    getItem: () =>
      new Promise((resolve) => {
        finishRead = resolve;
      }),
    setItem: () =>
      new Promise((resolve) => {
        finishWrite = resolve;
      }),
  });
  const signal = setting.getSyncReportingRevocationSignal('reader-a');
  const oldRead = setting.getSyncReportingEnabled('reader-a');
  const write = setting.setSyncReportingEnabled('reader-a', false);
  assert.equal(signal.aborted, true);
  finishRead('on');
  assert.equal(await oldRead, false);
  assert.equal(await setting.getSyncReportingEnabled('reader-a'), false);
  finishWrite();
  await write;
});

test('a failed opt-in stays off and cannot authorize a report', async () => {
  const setting = createSyncReportingPreference({
    getItem: async () => null,
    setItem: async () => {
      throw new Error('synthetic local storage failure');
    },
  });
  await assert.rejects(setting.setSyncReportingEnabled('reader-a', true));
  assert.equal(await setting.getSyncReportingEnabled('reader-a'), false);
});
