export interface CalendarDateParts {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_UPPER = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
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

  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null;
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

export function formatDayMonth(isoDate: string): string {
  const parts = parseCalendarDate(isoDate);
  if (!parts) return isoDate;
  return `${parts.day} ${MONTH_SHORT[parts.month - 1]}`;
}

export function getMonthChip(isoDate: string): { monthUpper: string; day: string } {
  const parts = parseCalendarDate(isoDate);
  if (!parts) return { monthUpper: '---', day: '--' };
  return {
    monthUpper: MONTH_UPPER[parts.month - 1] ?? '---',
    day: String(parts.day),
  };
}

export function formatMonthHeading(year: number, month: number): string {
  return `${MONTH_LONG[month - 1] ?? ''} ${year}`;
}

export function toUtcDayEpoch(parts: CalendarDateParts): number {
  return Math.floor(Date.UTC(parts.year, parts.month - 1, parts.day) / 86400000);
}

export function daysBetweenCalendarDates(fromIso: string, toIso: string): number | null {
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

export function addMonths(year: number, month: number, delta: number): { year: number; month: number } {
  const total = year * 12 + (month - 1) + delta;
  const nextYear = Math.floor(total / 12);
  const nextMonth = ((total % 12) + 12) % 12 + 1;
  return { year: nextYear, month: nextMonth };
}
