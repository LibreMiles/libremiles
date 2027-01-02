export interface CalendarDateParts {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
}

const MONTH_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];
const MONTH_UPPER = [
  'JAN',
  'FEB',
  'MAR',
  'APR',
  'MAY',
  'JUN',
  'JUL',
  'AUG',
  'SEP',
  'OCT',
  'NOV',
  'DEC',
];
const MONTH_LONG = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  if ([4, 6, 9, 11].includes(month)) return 30;
  return 31;
}

/**
 * Parse a strict calendar date string (YYYY-MM-DD or DD/MM/YYYY) without timezone shifts.
 */
export function parseCalendarDate(input: string): CalendarDateParts | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  let year: number;
  let month: number;
  let day: number;

  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  const dmyMatch = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(trimmed);

  if (isoMatch) {
    year = Number(isoMatch[1]);
    month = Number(isoMatch[2]);
    day = Number(isoMatch[3]);
  } else if (dmyMatch) {
    day = Number(dmyMatch[1]);
    month = Number(dmyMatch[2]);
    year = Number(dmyMatch[3]);
  } else {
    return null;
  }

  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day)
  )
    return null;
  if (year < 2000 || year > 2100) return null;
  if (month < 1 || month > 12) return null;
  const maxDay = daysInMonth(year, month);
  if (day < 1 || day > maxDay) return null;

  return { year, month, day };
}

export function formatIsoCalendarDate(parts: CalendarDateParts): string {
  const y = String(parts.year).padStart(4, '0');
  const m = String(parts.month).padStart(2, '0');
  const d = String(parts.day).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatDisplayDate(isoDate: string): string {
  const parts = parseCalendarDate(isoDate);
  if (!parts) return isoDate;
  return `${parts.day} ${MONTH_SHORT[parts.month - 1]} ${parts.year}`;
}

export function formatHistoryTimestamp(raw: string): string {
  const parsed = parseSyncTimestamp(raw);
  if (!parsed) return raw;
  if (parsed.kind === 'date-only') return formatDisplayDate(parsed.isoDate);
  const local = new Date(parsed.epochMs);
  const hours = String(local.getHours()).padStart(2, '0');
  const minutes = String(local.getMinutes()).padStart(2, '0');
  const seconds = STRICT_ISO_TIMESTAMP_RE.exec(raw.trim())?.[4];
  const time =
    seconds === undefined
      ? `${hours}:${minutes}`
      : `${hours}:${minutes}:${seconds}`;
  const offsetMinutes = -local.getTimezoneOffset();
  const offsetHours = String(Math.floor(Math.abs(offsetMinutes) / 60)).padStart(
    2,
    '0',
  );
  const offsetRemainder = String(Math.abs(offsetMinutes) % 60).padStart(2, '0');
  const offset =
    offsetMinutes === 0
      ? 'UTC'
      : `UTC${offsetMinutes < 0 ? '−' : '+'}${offsetHours}:${offsetRemainder}`;
  const formatter = new Intl.DateTimeFormat('en-US', { timeZoneName: 'short' });
  const zone = formatter.resolvedOptions().timeZone;
  const shortName = formatter
    .formatToParts(local)
    .find((part) => part.type === 'timeZoneName')?.value;
  const zoneCity =
    zone?.includes('/') && !zone.startsWith('Etc/')
      ? zone.split('/').at(-1)?.replace(/_/g, ' ')
      : undefined;
  // ICU commonly returns GMT+5:30 for India; use IST only for India's named timezone.
  const name =
    zone === 'Asia/Kolkata' || zone === 'Asia/Calcutta'
      ? 'IST'
      : shortName && !/^(?:GMT|UTC)[+−-]/.test(shortName)
        ? shortName
        : zoneCity;
  const timeZone = name && name !== offset ? `${name} (${offset})` : offset;
  return `${formatDisplayDate(parsed.isoDate)}, ${time} ${timeZone}`;
}

export function formatDayMonth(isoDate: string): string {
  const parts = parseCalendarDate(isoDate);
  if (!parts) return isoDate;
  return `${parts.day} ${MONTH_SHORT[parts.month - 1]}`;
}

export function getMonthChip(isoDate: string): {
  monthUpper: string;
  day: string;
} {
  const parts = parseCalendarDate(isoDate);
  if (!parts) return { monthUpper: '---', day: '--' };
  return {
    monthUpper: MONTH_UPPER[parts.month - 1] ?? '---',
    day: String(parts.day),
  };
}

export function getMonthYearChip(
  month: number,
  year: number,
): { monthUpper: string; yearText: string } {
  const monthUpper = MONTH_UPPER[month - 1];
  if (!monthUpper || !Number.isInteger(year) || year < 2000 || year > 2100) {
    return { monthUpper: '---', yearText: '----' };
  }
  return { monthUpper, yearText: String(year) };
}

export function formatMonthHeading(year: number, month: number): string {
  return `${MONTH_LONG[month - 1] ?? ''} ${year}`;
}

export function formatMonthYear(month: number, year: number): string {
  const monthLabel = MONTH_SHORT[month - 1];
  if (!monthLabel || !Number.isInteger(year) || year < 2000 || year > 2100)
    return '';
  return `${monthLabel} ${year}`;
}

export function formatMonthYearExpiry(month: number, year: number): string {
  const label = formatMonthYear(month, year);
  return label ? `In ${label}` : '';
}

export function monthYearExpiryIsoDate(
  month: number,
  year: number,
): string | null {
  if (
    !MONTH_SHORT[month - 1] ||
    !Number.isInteger(year) ||
    year < 2000 ||
    year > 2100
  ) {
    return null;
  }
  return formatIsoCalendarDate({
    year,
    month,
    day: 1,
  });
}

export function daysUntilMonthYearExpiry(
  month: number,
  year: number,
  referenceIsoDate: string,
): number | null {
  const expiryIsoDate = monthYearExpiryIsoDate(month, year);
  if (!expiryIsoDate) return null;
  const daysLeft = daysBetweenCalendarDates(referenceIsoDate, expiryIsoDate);
  if (daysLeft === null) return null;
  return Math.max(0, daysLeft);
}

/** Calendar-day range for an expiry with a known month, but no known day. */
export function monthExpiryDayRange(
  month: number,
  year: number,
  today: string,
) {
  const start = monthYearExpiryIsoDate(month, year);
  if (!start) return null;
  const end = formatIsoCalendarDate({
    year,
    month,
    day: daysInMonth(year, month),
  });
  const firstDay = daysBetweenCalendarDates(today, start);
  const lastDay = daysBetweenCalendarDates(today, end);
  if (firstDay === null || lastDay === null) return null;
  return { start, end, firstDay, lastDay };
}

export function sanitizePointsExpiry(
  raw: unknown,
  maxAmount = 50_000_000,
): { amount: number; month: number; year: number } | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const candidate = raw as {
    amount?: unknown;
    month?: unknown;
    year?: unknown;
  };
  if (
    typeof candidate.amount !== 'number' ||
    !Number.isSafeInteger(candidate.amount) ||
    candidate.amount < 0 ||
    candidate.amount > maxAmount
  ) {
    return undefined;
  }
  if (
    typeof candidate.month !== 'number' ||
    !Number.isInteger(candidate.month) ||
    candidate.month < 1 ||
    candidate.month > 12
  ) {
    return undefined;
  }
  if (
    typeof candidate.year !== 'number' ||
    !Number.isInteger(candidate.year) ||
    candidate.year < 2000 ||
    candidate.year > 2100
  ) {
    return undefined;
  }
  return {
    amount: candidate.amount,
    month: candidate.month,
    year: candidate.year,
  };
}

export function toUtcDayEpoch(parts: CalendarDateParts): number {
  return Math.floor(
    Date.UTC(parts.year, parts.month - 1, parts.day) / 86400000,
  );
}

export function daysBetweenCalendarDates(
  fromIso: string,
  toIso: string,
): number | null {
  const from = parseCalendarDate(fromIso);
  const to = parseCalendarDate(toIso);
  if (!from || !to) return null;
  return toUtcDayEpoch(to) - toUtcDayEpoch(from);
}

export function formatRelativeDays(daysLeft: number): string {
  if (daysLeft < 0) {
    const abs = Math.abs(daysLeft);
    return abs === 1 ? 'Expired 1 day ago' : `Expired ${abs} days ago`;
  }
  if (daysLeft === 0) return 'Expires today';
  if (daysLeft === 1) return '1 day left';
  return `${daysLeft} days left`;
}

export function getTodayCalendarDate(now: Date = new Date()): string {
  return formatIsoCalendarDate({
    year: now.getFullYear(),
    month: now.getMonth() + 1,
    day: now.getDate(),
  });
}

const STRICT_ISO_TIMESTAMP_RE =
  /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,6})?)?(?:Z|[+-]\d{2}:?\d{2})$/;

export type ParsedSyncTimestamp =
  | { kind: 'timestamp'; epochMs: number; isoDate: string }
  | { kind: 'date-only'; isoDate: string };

/**
 * Parse a persisted sync timestamp strictly.
 * - Full ISO timestamps with explicit timezone (Z or +/-HH:MM) return epoch milliseconds.
 * - Legacy date-only YYYY-MM-DD strings remain date-only so a time of day is never fabricated.
 */
export function parseSyncTimestamp(raw: unknown): ParsedSyncTimestamp | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const parts = parseCalendarDate(trimmed);
    return parts
      ? { kind: 'date-only', isoDate: formatIsoCalendarDate(parts) }
      : null;
  }

  const match = STRICT_ISO_TIMESTAMP_RE.exec(trimmed);
  if (!match) return null;
  const datePart = parseCalendarDate(match[1]!);
  if (!datePart) return null;
  const hour = Number(match[2]);
  const minute = Number(match[3]);
  const second = match[4] ? Number(match[4]) : 0;
  if (hour > 23 || minute > 59 || second > 59) return null;

  const epochMs = Date.parse(trimmed);
  if (!Number.isFinite(epochMs)) return null;

  return {
    kind: 'timestamp',
    epochMs,
    isoDate: getTodayCalendarDate(new Date(epochMs)),
  };
}

export function isValidIsoTimestamp(raw: unknown): raw is string {
  return parseSyncTimestamp(raw)?.kind === 'timestamp';
}

export function formatRelativeSyncTime(
  rawTimestamp: unknown,
  nowMs: number = Date.now(),
  fallbackLabel?: string,
): string | null {
  const parsed = parseSyncTimestamp(rawTimestamp);
  if (!parsed) {
    return fallbackLabel ?? null;
  }
  if (parsed.kind === 'date-only') {
    return formatRelativeSyncAgeFromDates(
      parsed.isoDate,
      getTodayCalendarDate(new Date(nowMs)),
    );
  }

  const diffMs = nowMs - parsed.epochMs;
  if (diffMs < -60_000) {
    return `Synced ${formatDisplayDate(parsed.isoDate)}`;
  }
  if (diffMs < 60_000) {
    return 'Synced just now';
  }
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 60) {
    return `Synced ${minutes} ${minutes === 1 ? 'min' : 'mins'} ago`;
  }
  const hours = Math.floor(diffMs / 3_600_000);
  if (hours < 24) {
    return `Synced ${hours} ${hours === 1 ? 'hour' : 'hours'} ago`;
  }
  const days = Math.floor(diffMs / 86_400_000);
  if (days < 30) {
    return `Synced ${days} ${days === 1 ? 'day' : 'days'} ago`;
  }
  return formatRelativeSyncAgeFromDates(
    parsed.isoDate,
    getTodayCalendarDate(new Date(nowMs)),
  );
}

function formatRelativeSyncAgeFromDates(
  fromIsoDate: string,
  toIsoDate: string,
): string {
  const from = parseCalendarDate(fromIsoDate);
  const to = parseCalendarDate(toIsoDate);
  if (!from || !to) return `Synced ${formatDisplayDate(fromIsoDate)}`;

  const dayDiff = daysBetweenCalendarDates(fromIsoDate, toIsoDate);
  if (dayDiff === null || dayDiff < 0)
    return `Synced ${formatDisplayDate(fromIsoDate)}`;
  if (dayDiff === 0) return 'Synced today';
  if (dayDiff < 30) {
    return `Synced ${dayDiff} ${dayDiff === 1 ? 'day' : 'days'} ago`;
  }

  const monthDiff = Math.max(
    0,
    (to.year - from.year) * 12 +
      (to.month - from.month) -
      (to.day < from.day ? 1 : 0),
  );
  if (monthDiff < 1) {
    return `Synced ${dayDiff} ${dayDiff === 1 ? 'day' : 'days'} ago`;
  }
  if (monthDiff < 12) {
    return `Synced ${monthDiff} ${monthDiff === 1 ? 'month' : 'months'} ago`;
  }

  const years = Math.max(1, Math.floor(monthDiff / 12));
  return `Synced ${years} ${years === 1 ? 'year' : 'years'} ago`;
}

export interface CalendarCell {
  key: string;
  day: number | null;
  isoDate: string | null;
}

/**
 * Build a Monday-first month calendar grid (M T W T F S S) matching the design reference.
 */
export function buildMonthGrid(year: number, month: number): CalendarCell[] {
  const firstDayJs = new Date(Date.UTC(year, month - 1, 1)).getUTCDay(); // 0=Sun..6=Sat
  const leadingBlanks = (firstDayJs + 6) % 7; // Mon=0..Sun=6
  const totalDays = daysInMonth(year, month);
  const cells: CalendarCell[] = [];

  for (let i = 0; i < leadingBlanks; i += 1) {
    cells.push({ key: `blank-start-${i}`, day: null, isoDate: null });
  }

  for (let day = 1; day <= totalDays; day += 1) {
    const isoDate = formatIsoCalendarDate({ year, month, day });
    cells.push({ key: isoDate, day, isoDate });
  }

  while (cells.length % 7 !== 0) {
    cells.push({ key: `blank-end-${cells.length}`, day: null, isoDate: null });
  }

  return cells;
}

export function addMonths(
  year: number,
  month: number,
  delta: number,
): { year: number; month: number } {
  const total = year * 12 + (month - 1) + delta;
  const nextYear = Math.floor(total / 12);
  const nextMonth = (((total % 12) + 12) % 12) + 1;
  return { year: nextYear, month: nextMonth };
}
