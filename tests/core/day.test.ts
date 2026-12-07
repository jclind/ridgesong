import { afterEach, describe, expect, it } from 'vitest';
import { addDays, calendarDay, dayOf, daysBetween, isLocalDate } from '../../src/core/day';

const at = (iso: string) => Date.parse(iso);

describe('calendarDay', () => {
  it('turns over at local midnight, not at UTC midnight', () => {
    // New York is five hours behind UTC in December.
    expect(calendarDay(at('2026-12-08T04:59:59.999Z'), 'America/New_York')).toBe('2026-12-07');
    expect(calendarDay(at('2026-12-08T05:00:00.000Z'), 'America/New_York')).toBe('2026-12-08');
  });

  it('keeps an evening answer on its own day where the offset is negative', () => {
    // 7 pm on December 7 in Los Angeles is already December 8 in UTC.
    const evening = at('2026-12-08T03:00:00Z');
    expect(new Date(evening).toISOString().slice(0, 10)).toBe('2026-12-08');
    expect(calendarDay(evening, 'America/Los_Angeles')).toBe('2026-12-07');
    expect(calendarDay(at('2026-12-08T07:59:59Z'), 'America/Los_Angeles')).toBe('2026-12-07');
    expect(calendarDay(at('2026-12-08T08:00:00Z'), 'America/Los_Angeles')).toBe('2026-12-08');
  });

  it('runs ahead of UTC where the offset is positive', () => {
    expect(calendarDay(at('2026-12-07T10:59:59Z'), 'Pacific/Auckland')).toBe('2026-12-07');
    expect(calendarDay(at('2026-12-07T11:00:00Z'), 'Pacific/Auckland')).toBe('2026-12-08');
  });

  it('holds one date through a 23-hour day when the clocks go forward', () => {
    // New York, 2025-03-09: 2 am becomes 3 am.
    expect(calendarDay(at('2025-03-09T04:59:59Z'), 'America/New_York')).toBe('2025-03-08');
    expect(calendarDay(at('2025-03-09T05:00:00Z'), 'America/New_York')).toBe('2025-03-09');
    expect(calendarDay(at('2025-03-10T03:59:59Z'), 'America/New_York')).toBe('2025-03-09');
    expect(calendarDay(at('2025-03-10T04:00:00Z'), 'America/New_York')).toBe('2025-03-10');
  });

  it('holds one date through a 25-hour day when the clocks go back', () => {
    // New York, 2025-11-02: 2 am happens twice.
    expect(calendarDay(at('2025-11-02T03:59:59Z'), 'America/New_York')).toBe('2025-11-01');
    expect(calendarDay(at('2025-11-02T04:00:00Z'), 'America/New_York')).toBe('2025-11-02');
    expect(calendarDay(at('2025-11-03T04:59:59Z'), 'America/New_York')).toBe('2025-11-02');
    expect(calendarDay(at('2025-11-03T05:00:00Z'), 'America/New_York')).toBe('2025-11-03');
  });

  it('starts the day at 1 am where the clocks change at midnight', () => {
    // Santiago, 2025-09-07: midnight does not exist, the day opens at 01:00.
    expect(calendarDay(at('2025-09-07T03:59:59Z'), 'America/Santiago')).toBe('2025-09-06');
    expect(calendarDay(at('2025-09-07T04:00:00Z'), 'America/Santiago')).toBe('2025-09-07');
  });

  it('gives two places either side of the date line dates two apart at one instant', () => {
    const instant = at('2026-12-07T10:30:00Z');
    expect(calendarDay(instant, 'Pacific/Kiritimati')).toBe('2026-12-08');
    expect(calendarDay(instant, 'Pacific/Pago_Pago')).toBe('2026-12-06');
  });

  it('skips a date a place never had', () => {
    // Samoa moved across the date line and had no 2011-12-30.
    expect(calendarDay(at('2011-12-30T09:59:59Z'), 'Pacific/Apia')).toBe('2011-12-29');
    expect(calendarDay(at('2011-12-30T10:00:00Z'), 'Pacific/Apia')).toBe('2011-12-31');
  });

  describe('with no zone given', () => {
    const before = process.env.TZ;
    afterEach(() => {
      if (before === undefined) delete process.env.TZ;
      else process.env.TZ = before;
    });

    it("uses the device's zone, and follows it when it changes with the app open", () => {
      const instant = at('2026-12-07T10:30:00Z');
      process.env.TZ = 'Pacific/Kiritimati';
      expect(calendarDay(instant)).toBe('2026-12-08');
      process.env.TZ = 'Pacific/Pago_Pago';
      expect(calendarDay(instant)).toBe('2026-12-06');
    });
  });

  it('refuses a time that is not a number of milliseconds', () => {
    expect(() => calendarDay(Number.NaN)).toThrow(RangeError);
    expect(() => calendarDay(Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });
});

describe('dayOf', () => {
  it('is the calendar day when nothing is stored yet', () => {
    expect(dayOf(at('2026-12-08T04:59:59Z'), null, 'America/New_York')).toBe('2026-12-07');
    expect(dayOf(at('2026-12-08T05:00:00Z'), null, 'America/New_York')).toBe('2026-12-08');
  });

  it('is the calendar day when the last stored day is earlier or the same', () => {
    const noon = at('2026-12-08T17:00:00Z');
    expect(dayOf(noon, '2026-12-01', 'America/New_York')).toBe('2026-12-08');
    expect(dayOf(noon, '2026-12-08', 'America/New_York')).toBe('2026-12-08');
  });

  it('moves to the new day at local midnight after a day with stored answers', () => {
    expect(dayOf(at('2026-12-08T04:59:59.999Z'), '2026-12-07', 'America/New_York')).toBe('2026-12-07');
    expect(dayOf(at('2026-12-08T05:00:00.000Z'), '2026-12-07', 'America/New_York')).toBe('2026-12-08');
  });

  it('treats today as the last stored date when the clock is set back', () => {
    // The learner answered on December 8, then set the device back to December 5.
    const setBack = at('2026-12-05T17:00:00Z');
    expect(calendarDay(setBack, 'America/New_York')).toBe('2026-12-05');
    expect(dayOf(setBack, '2026-12-08', 'America/New_York')).toBe('2026-12-08');
  });

  it('stays on the last stored date until the clock passes it again', () => {
    const last = '2026-12-08';
    expect(dayOf(at('2026-12-07T17:00:00Z'), last, 'America/New_York')).toBe('2026-12-08');
    expect(dayOf(at('2026-12-08T17:00:00Z'), last, 'America/New_York')).toBe('2026-12-08');
    expect(dayOf(at('2026-12-09T17:00:00Z'), last, 'America/New_York')).toBe('2026-12-09');
  });

  it('earns no second day from a flight east to west over the date line', () => {
    // An answer in Auckland on the 8th, then the same hour seen from Honolulu, where it is still the 7th.
    const inAuckland = at('2026-12-07T20:00:00Z');
    const stored = dayOf(inAuckland, null, 'Pacific/Auckland');
    expect(stored).toBe('2026-12-08');
    const landed = at('2026-12-08T06:00:00Z');
    expect(calendarDay(landed, 'Pacific/Honolulu')).toBe('2026-12-07');
    expect(dayOf(landed, stored, 'Pacific/Honolulu')).toBe('2026-12-08');
  });

  it('moves a day ahead at once on a flight west to east over the date line', () => {
    const inHonolulu = at('2026-12-08T06:00:00Z');
    const stored = dayOf(inHonolulu, null, 'Pacific/Honolulu');
    expect(stored).toBe('2026-12-07');
    expect(dayOf(at('2026-12-08T07:00:00Z'), stored, 'Pacific/Auckland')).toBe('2026-12-08');
  });

  it('keeps one date when 11 pm happens twice', () => {
    // Sao Paulo, 2018-02-18: midnight becomes 11 pm on the 17th. An answer given at 23:30
    // before the change is followed, an hour later, by 23:30 again, still on the 17th.
    const firstPass = at('2018-02-18T01:30:00Z');
    const secondPass = at('2018-02-18T02:30:00Z');
    expect(calendarDay(firstPass, 'America/Sao_Paulo')).toBe('2018-02-17');
    expect(calendarDay(secondPass, 'America/Sao_Paulo')).toBe('2018-02-17');
    expect(dayOf(secondPass, '2018-02-17', 'America/Sao_Paulo')).toBe('2018-02-17');
  });

  it('refuses a last stored day that is not a date', () => {
    // @ts-expect-error the type already refuses text that is not shaped like a date
    expect(() => dayOf(0, 'yesterday', 'UTC')).toThrow(RangeError);
    expect(() => dayOf(0, '2026-02-30', 'UTC')).toThrow(RangeError);
  });
});

describe('calendar arithmetic', () => {
  it('knows a real date from a made-up one', () => {
    expect(isLocalDate('2026-12-07')).toBe(true);
    expect(isLocalDate('2028-02-29')).toBe(true);
    expect(isLocalDate('2026-02-29')).toBe(false);
    expect(isLocalDate('2026-13-01')).toBe(false);
    expect(isLocalDate('2026-12-7')).toBe(false);
    expect(isLocalDate('2026-12-07T00:00:00Z')).toBe(false);
    expect(isLocalDate(20261207)).toBe(false);
  });

  it('adds days across months, years, and leap days', () => {
    expect(addDays('2026-12-07', 1)).toBe('2026-12-08');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2026-12-07', 16)).toBe('2026-12-23');
    expect(addDays('2026-12-07', 0)).toBe('2026-12-07');
  });

  it('adds a calendar day, not 24 hours, across a clock change', () => {
    expect(addDays('2025-03-08', 1)).toBe('2025-03-09');
    expect(addDays('2025-03-09', 1)).toBe('2025-03-10');
    expect(addDays('2025-11-02', 1)).toBe('2025-11-03');
  });

  it('counts the days between two dates', () => {
    expect(daysBetween('2026-12-07', '2026-12-07')).toBe(0);
    expect(daysBetween('2026-12-07', '2026-12-08')).toBe(1);
    expect(daysBetween('2026-12-08', '2026-12-07')).toBe(-1);
    expect(daysBetween('2026-01-01', '2027-01-01')).toBe(365);
    expect(daysBetween('2028-01-01', '2029-01-01')).toBe(366);
    expect(daysBetween('2025-03-08', '2025-03-10')).toBe(2);
  });

  it('orders dates the way text sorts', () => {
    const days = ['2027-01-01', '2026-12-31', '2026-02-10', '2026-12-07'];
    expect([...days].sort()).toEqual(['2026-02-10', '2026-12-07', '2026-12-31', '2027-01-01']);
  });

  it('refuses a fraction of a day and a date that is not one', () => {
    expect(() => addDays('2026-12-07', 0.5)).toThrow(RangeError);
    expect(() => addDays('2026-02-30', 1)).toThrow(RangeError);
    expect(() => daysBetween('2026-02-30', '2026-03-01')).toThrow(RangeError);
  });
});
