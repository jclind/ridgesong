/**
 * Days. A day is the learner's local calendar date, written down when an event happens
 * and never worked out again later. CONTRACTS.md has the rules.
 */

/** A calendar date as the learner's device showed it, such as `2026-12-07`. */
export type LocalDate = `${number}-${number}-${number}`;

const SHAPE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;

/** Midnight UTC of a date string, used only for calendar arithmetic. NaN when the string is no real date. */
function utcMidnight(day: string): number {
  const match = SHAPE.exec(day);
  if (!match) return NaN;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const date = Number(match[3]);
  const time = Date.UTC(year, month - 1, date);
  const back = new Date(time);
  const real = back.getUTCFullYear() === year && back.getUTCMonth() === month - 1 && back.getUTCDate() === date;
  return real ? time : NaN;
}

/** True for a real calendar date written `YYYY-MM-DD`. `2026-02-30` is not one. */
export function isLocalDate(value: unknown): value is LocalDate {
  return typeof value === 'string' && !Number.isNaN(utcMidnight(value));
}

function midnightOrThrow(day: string): number {
  const time = utcMidnight(day);
  if (Number.isNaN(time)) throw new RangeError(`Not a calendar date: ${day}`);
  return time;
}

const LOCALE = 'en-US-u-ca-gregory-nu-latn';
const FIELDS = { year: 'numeric', month: '2-digit', day: '2-digit' } as const;
const zoned = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string | undefined): Intl.DateTimeFormat {
  // The device's own zone is read fresh every time. A learner can change zones with the app open.
  if (timeZone === undefined) return new Intl.DateTimeFormat(LOCALE, FIELDS);
  let formatter = zoned.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(LOCALE, { ...FIELDS, timeZone });
    zoned.set(timeZone, formatter);
  }
  return formatter;
}

/**
 * The calendar date a clock on the wall shows at the instant `at`.
 * `at` is epoch milliseconds. `timeZone` is an IANA name; leave it out for the device's zone.
 * This is the raw date. Events store `dayOf`, not this.
 */
export function calendarDay(at: number, timeZone?: string): LocalDate {
  if (!Number.isFinite(at)) throw new RangeError('Not a time');
  let year = '';
  let month = '';
  let date = '';
  for (const part of formatterFor(timeZone).formatToParts(at)) {
    if (part.type === 'year') year = part.value;
    else if (part.type === 'month') month = part.value;
    else if (part.type === 'day') date = part.value;
  }
  const day = `${year.padStart(4, '0')}-${month}-${date}`;
  if (!isLocalDate(day)) throw new RangeError(`Time is outside the supported range: ${at}`);
  return day;
}

const HOURS = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } as const;
const zonedHours = new Map<string, Intl.DateTimeFormat>();

/**
 * Minutes past midnight that a wall clock shows at the instant `at`, 0 to 1439.
 * `timeZone` is an IANA name; leave it out for the device's zone, read fresh every time.
 */
export function minuteOfDay(at: number, timeZone?: string): number {
  if (!Number.isFinite(at)) throw new RangeError('Not a time');
  let formatter = timeZone === undefined ? new Intl.DateTimeFormat(LOCALE, HOURS) : zonedHours.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(LOCALE, { ...HOURS, timeZone });
    zonedHours.set(timeZone ?? '', formatter);
  }
  let hour = 0;
  let minute = 0;
  for (const part of formatter.formatToParts(at)) {
    if (part.type === 'hour') hour = Number(part.value) % 24;
    else if (part.type === 'minute') minute = Number(part.value);
  }
  return hour * 60 + minute;
}

/**
 * The day an event belongs to: the device's local date at `at`, or the last stored date if
 * the device's date is earlier than that. A clock set back, or a flight west over the date
 * line, lands on the last stored date and earns nothing new.
 *
 * `lastStoredDay` is the latest `day` of any event already in the storage document, or
 * `null` when it holds none.
 */
export function dayOf(at: number, lastStoredDay: LocalDate | null, timeZone?: string): LocalDate {
  const device = calendarDay(at, timeZone);
  if (lastStoredDay === null) return device;
  midnightOrThrow(lastStoredDay);
  return device < lastStoredDay ? lastStoredDay : device;
}

/** The date `count` days after `day`, or before it when `count` is negative. Calendar days, not 24-hour spans. */
export function addDays(day: LocalDate, count: number): LocalDate {
  if (!Number.isInteger(count)) throw new RangeError('Day count must be a whole number');
  const moved = new Date(midnightOrThrow(day) + count * DAY_MS).toISOString().slice(0, 10);
  if (!isLocalDate(moved)) throw new RangeError(`Date is outside the supported range: ${day} + ${count}`);
  return moved;
}

/** Whole calendar days from `from` to `to`. Negative when `to` is earlier. */
export function daysBetween(from: LocalDate, to: LocalDate): number {
  return Math.round((midnightOrThrow(to) - midnightOrThrow(from)) / DAY_MS);
}
