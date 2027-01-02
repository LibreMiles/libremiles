import assert from 'node:assert/strict';
import test from 'node:test';
import { formatHistoryTimestamp, monthExpiryDayRange } from '../utils/dates';

test('history timestamps show the device timezone and the offset at the observation time', () => {
  const originalTimeZone = process.env.TZ;
  try {
    process.env.TZ = 'Asia/Kolkata';
    assert.equal(
      formatHistoryTimestamp('2026-09-02T18:45:00Z'),
      '3 Sep 2026, 00:15:00 IST (UTC+05:30)',
    );
    assert.equal(formatHistoryTimestamp('2026-09-02'), '2 Sep 2026');
    assert.equal(
      formatHistoryTimestamp('2026-09-02T09:15-05:30'),
      '2 Sep 2026, 20:15 IST (UTC+05:30)',
    );

    process.env.TZ = 'America/New_York';
    assert.equal(
      formatHistoryTimestamp('2026-09-02T14:45:00Z'),
      '2 Sep 2026, 10:45:00 EDT (UTC−04:00)',
    );
    assert.equal(
      formatHistoryTimestamp('2026-01-02T14:45:00Z'),
      '2 Jan 2026, 09:45:00 EST (UTC−05:00)',
    );

    process.env.TZ = 'UTC';
    assert.equal(
      formatHistoryTimestamp('2026-09-02T14:45:00Z'),
      '2 Sep 2026, 14:45:00 UTC',
    );
  } finally {
    if (originalTimeZone === undefined) delete process.env.TZ;
    else process.env.TZ = originalTimeZone;
  }
});

test('month-only expiry bounds use the actual last day, including leap years', () => {
  assert.deepEqual(monthExpiryDayRange(2, 2028, '2028-01-31'), {
    start: '2028-02-01',
    end: '2028-02-29',
    firstDay: 1,
    lastDay: 29,
  });
  assert.deepEqual(monthExpiryDayRange(2, 2027, '2027-02-15'), {
    start: '2027-02-01',
    end: '2027-02-28',
    firstDay: -14,
    lastDay: 13,
  });
  assert.equal(monthExpiryDayRange(13, 2028, '2028-01-31'), null);
});
