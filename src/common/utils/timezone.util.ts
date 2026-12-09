import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';

/**
 * Timezone conventions for the whole app:
 *  - The DB stores every instant as UTC (`timestamptz`).
 *  - The API always sends/receives UTC ISO strings on `startTime`/`endTime`.
 *  - Any human-readable string is formatted in the *clinic's* timezone, never
 *    the implicit server/browser timezone. This keeps the "add event" dropdown
 *    and the calendar table showing the exact same wall-clock time.
 *
 * Pass the clinic's `timezone` (an IANA name like "Europe/Berlin"). When it is
 * missing or invalid we fall back to UTC so we never throw on display.
 */
export const DEFAULT_TIMEZONE = 'UTC';

function safeTimezone(timezone?: string | null): string {
  return timezone && timezone.trim().length > 0 ? timezone : DEFAULT_TIMEZONE;
}

function withFallback(timezone: string | undefined | null, fn: (tz: string) => string): string {
  try {
    return fn(safeTimezone(timezone));
  } catch {
    // Bad timezone — retry in UTC.
    try {
      return fn(DEFAULT_TIMEZONE);
    } catch {
      // Bad/invalid date too: never throw from a display formatter.
      return '';
    }
  }
}

/** e.g. "29/05/2026" in the clinic's timezone. */
export function formatDateInTz(date: Date, timezone?: string | null): string {
  return withFallback(timezone, (tz) => formatInTimeZone(date, tz, 'dd/MM/yyyy'));
}

/** e.g. "14:30" (24h) in the clinic's timezone. */
export function formatTimeInTz(date: Date, timezone?: string | null): string {
  return withFallback(timezone, (tz) => formatInTimeZone(date, tz, 'HH:mm'));
}

/** e.g. "29/05/2026, 14:30" in the clinic's timezone. */
export function formatDateTimeInTz(date: Date, timezone?: string | null): string {
  return withFallback(timezone, (tz) => formatInTimeZone(date, tz, 'dd/MM/yyyy, HH:mm'));
}

/** Business timezone for CRM scheduling (tasks, confirmation calls). */
export const BUSINESS_TIMEZONE = 'Europe/Athens';

const pad2 = (n: number) => String(n).padStart(2, '0');

/**
 * Moves `workingDays` Mon-Fri days away from the calendar day `date` falls on in
 * `timezone` (negative = backwards) and returns that day at `hour:minute` wall-clock
 * time in `timezone`, as a UTC instant. DST is handled by date-fns-tz.
 *
 * e.g. appointment Monday 10:00 Athens, -2 -> previous Thursday 08:00 Athens.
 */
export function addWorkingDaysAt(
  date: Date,
  workingDays: number,
  hour = 8,
  minute = 0,
  timezone: string = BUSINESS_TIMEZONE,
): Date {
  const [y, m, d] = formatInTimeZone(date, timezone, 'yyyy-MM-dd').split('-').map(Number);
  // Walk on a pure calendar date (UTC noon keeps the arithmetic clear of DST edges)
  const cursor = new Date(Date.UTC(y, m - 1, d, 12));
  const step = workingDays < 0 ? -1 : 1;
  let remaining = Math.abs(workingDays);
  while (remaining > 0) {
    cursor.setUTCDate(cursor.getUTCDate() + step);
    const dow = cursor.getUTCDay();
    if (dow !== 0 && dow !== 6) remaining--;
  }
  const local = `${cursor.getUTCFullYear()}-${pad2(cursor.getUTCMonth() + 1)}-${pad2(cursor.getUTCDate())}T${pad2(hour)}:${pad2(minute)}:00`;
  return fromZonedTime(local, timezone);
}

/** Next working day (Mon-Fri) at 08:00 Athens, counted from `from`. */
export function nextWorkingDayAt0800(from: Date = new Date()): Date {
  return addWorkingDaysAt(from, 1, 8, 0, BUSINESS_TIMEZONE);
}

/**
 * Due date of an automatic task created right now: 08:00 Athens of today when today is a
 * working day (Mon-Fri), else 08:00 of the next working day. Automatic tasks are never due at
 * another time of day or on a weekend; tasks made by hand keep whatever time staff choose.
 */
export function automaticTaskDueDate(from: Date = new Date()): Date {
  const dow = Number(formatInTimeZone(from, BUSINESS_TIMEZONE, 'i')); // 1 = Monday ... 7 = Sunday
  return addWorkingDaysAt(from, dow >= 6 ? 1 : 0, 8, 0, BUSINESS_TIMEZONE);
}

/**
 * Due date of the automatic confirmation call: the previous WORKING day (Mon-Fri) before the
 * appointment at 08:00 Athens. Monday, Sunday and Saturday appointments are all called on Friday.
 */
export function confirmationCallDueDate(appointmentStart: Date): Date {
  return addWorkingDaysAt(appointmentStart, -1, 8, 0, BUSINESS_TIMEZONE);
}

/**
 * Parses a wall-clock date "dd/mm/yyyy" (or "yyyy-mm-dd") plus optional "HH:mm" or "h:mm AM/PM" in
 * `timezone` into a UTC instant. Returns null when the input is not a valid date.
 */
export function parseWallClockInTz(
  dateStr: string,
  timeStr?: string | null,
  timezone: string = BUSINESS_TIMEZONE,
): Date | null {
  const s = (dateStr || '').trim();
  let y: number, m: number, d: number;
  let match = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/);
  if (match) {
    d = Number(match[1]); m = Number(match[2]); y = Number(match[3]);
    // US export ("10/27/2026"): only unambiguous when the second part cannot be a month
    if (m > 12 && d <= 12) [d, m] = [m, d];
  } else if ((match = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) {
    y = Number(match[1]); m = Number(match[2]); d = Number(match[3]);
  } else {
    return null;
  }
  // Time may be given separately or embedded after the date ("27/10/2026 14:30")
  const t = (timeStr || s.slice(match[0].length) || '').trim().match(/(\d{1,2})[:.](\d{2})(?::\d{2})?\s*([ap]\.?m\.?)?/i);
  let hh = t ? Number(t[1]) : 8;
  const mm = t ? Number(t[2]) : 0;
  // 12-hour clock ("2:30 PM", "12:15 am")
  const meridiem = t?.[3]?.toLowerCase().charAt(0);
  if (meridiem && hh >= 1 && hh <= 12) hh = (hh % 12) + (meridiem === 'p' ? 12 : 0);
  if (m < 1 || m > 12 || d < 1 || d > 31 || hh > 23 || mm > 59) return null;
  const result = fromZonedTime(`${y}-${pad2(m)}-${pad2(d)}T${pad2(hh)}:${pad2(mm)}:00`, timezone);
  return isNaN(result.getTime()) ? null : result;
}

/**
 * Task / reminder date coming from a client: a value with an explicit offset ("...Z", "+02:00")
 * is an exact instant; anything else ("2026-12-10", "2026-12-10T09:30", "10/12/2026 09:30") is
 * wall-clock time in the business timezone, 08:00 when no time is given. A bare date must never
 * be read as UTC midnight, which is 02:00/03:00 in Athens.
 */
export function parseTaskDateInput(val: unknown): Date | undefined {
  if (val === null || val === undefined || val === '') return undefined;
  if (val instanceof Date) return isNaN(val.getTime()) ? undefined : val;
  const s = String(val).trim();
  if (!/(?:Z|[+-]\d{2}:?\d{2})$/i.test(s)) {
    const parsed = parseWallClockInTz(s, null, BUSINESS_TIMEZONE);
    if (parsed) return parsed;
  }
  const d = new Date(s);
  return isNaN(d.getTime()) ? undefined : d;
}
