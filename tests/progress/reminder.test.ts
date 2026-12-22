import { describe, expect, it } from 'vitest';
import { minuteOfDay } from '../../src/core/day';
import type { LocalDate } from '../../src/core/day';
import type { ProgressEvent } from '../../src/core/events';
import { POLICY, automaticMinute, reminderDays } from '../../src/progress';
import { answer, day, done, end, lessonsOn, range, runs } from '../support/log';

const UTC = 'UTC';
const FIVE_PM = 17 * 60;
const SEVEN_PM = 19 * 60;
/** A lesson that ended on a day at a time, in UTC. */
const endedAt = (on: LocalDate, hour: number, minute = 0): ProgressEvent => ({ ...end(runs.lesson(), on), at: Date.parse(`${on}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00Z`) });
const kinds = (list: readonly { kind: string }[]) => list.map(({ kind }) => kind);
const section = { id: '1', lessons: [{ id: 'chord-1' }, { id: 'checkpoint' }] };

describe('the time of day', () => {
  it('is minutes past midnight on the wall clock of the zone asked for', () => {
    const at = Date.parse('2026-12-21T05:07:00Z');
    expect(minuteOfDay(at, UTC)).toBe(5 * 60 + 7);
    expect(minuteOfDay(at, 'America/New_York')).toBe(7);
    expect(minuteOfDay(Date.parse('2026-12-21T00:00:00Z'), UTC)).toBe(0);
    expect(() => minuteOfDay(NaN)).toThrow(RangeError);
  });
});

describe('the time Automatic works out to', () => {
  it('is 5 PM with 6 days of lessons, and their time from the 7th', () => {
    expect(POLICY.reminder).toMatchObject({ start: FIVE_PM, needs: 7, lookBack: 14 });
    const six = range(0, 5).map((on) => endedAt(day(on), 8, 10));
    expect(automaticMinute(six, POLICY, UTC)).toBe(FIVE_PM);
    expect(automaticMinute([...six, endedAt(day(6), 8, 10)], POLICY, UTC)).toBe(9 * 60);
  });

  it('takes each day\'s first lesson, the earlier middle of the days, and rounds down to the quarter hour', () => {
    const log = range(0, 6).flatMap((on) => [endedAt(day(on), 19, 40 + on), endedAt(day(on), 22, 0)]);
    // Days at 19:40 to 19:46: the middle is 19:43, rounded down to 19:30.
    expect(automaticMinute(log, POLICY, UTC)).toBe(19 * 60 + 30);
    // One late night doesn't move it.
    expect(automaticMinute([...log, endedAt(day(7), 23, 50)], POLICY, UTC)).toBe(19 * 60 + 30);
  });

  it('goes by the last 14 days with a lesson, so it follows a habit that moves', () => {
    const mornings = range(0, 13).map((on) => endedAt(day(on), 10, 0));
    const evenings = range(14, 27).map((on) => endedAt(day(on), 20, 0));
    expect(automaticMinute([...mornings, ...evenings], POLICY, UTC)).toBe(20 * 60);
  });

  it('is kept between 9 AM and 9 PM', () => {
    expect(automaticMinute(range(0, 6).map((on) => endedAt(day(on), 6, 0)), POLICY, UTC)).toBe(9 * 60);
    expect(automaticMinute(range(0, 6).map((on) => endedAt(day(on), 23, 30)), POLICY, UTC)).toBe(21 * 60);
  });

  it('leaves out the warm-up', () => {
    const log = [...range(0, 5).map((on) => endedAt(day(on), 8, 0)), { ...done.warmup(day(6)), at: Date.parse(`${day(6)}T08:00:00Z`) }];
    expect(automaticMinute(log, POLICY, UTC)).toBe(FIVE_PM);
  });
});

describe('the days that get a reminder', () => {
  it('are none before the first lesson', () => {
    expect(reminderDays([], day(0), 0, SEVEN_PM, [])).toEqual([]);
    expect(reminderDays([done.warmup(day(0))], day(0), 0, SEVEN_PM, [])).toEqual([]);
  });

  it('are 7 days, from tomorrow when today has its lesson', () => {
    const list = reminderDays(lessonsOn(0, 1), day(1), 8 * 60, SEVEN_PM, []);
    expect(list.map(({ day: on }) => on)).toEqual(range(2, 8).map(day));
    expect(list.every(({ minute }) => minute === SEVEN_PM)).toBe(true);
  });

  it('include today until its time has gone', () => {
    expect(reminderDays(lessonsOn(0), day(1), SEVEN_PM - 1, SEVEN_PM, [])[0]?.day).toBe(day(1));
    expect(reminderDays(lessonsOn(0), day(1), SEVEN_PM, SEVEN_PM, [])[0]?.day).toBe(day(2));
  });

  it('stay 7 when a clock set back leaves days ahead that have their lesson', () => {
    const list = reminderDays(lessonsOn(...range(0, 9)), day(0), 0, SEVEN_PM, []);
    expect(list.map(({ day: on }) => on)).toEqual(range(10, 16).map(day));
  });

  it('count the freezes down across the week, then say the streak ends, then what\'s next', () => {
    // A 3-day streak and two freezes: days 3 and 4 each use one, day 5 would end it, and from day 6 there is none.
    const list = reminderDays(lessonsOn(0, 1, 2), day(3), 0, SEVEN_PM, []);
    expect(kinds(list)).toEqual(['keeps', 'keeps', 'ends', 'next', 'next', 'next', 'next']);
    expect(list.map(({ streak }) => streak)).toEqual([3, 3, 3, 0, 0, 0, 0]);
  });

  it('name the mastery test on the first day without a lesson once it opens, and not after', () => {
    // The checkpoint was passed on day 0, so the test opens on day 4. Days 4 and 5 have a lesson.
    const log = [end(runs.lesson('chord-1'), day(0)), end(runs.checkpoint('checkpoint'), day(0), 'passed'), ...lessonsOn(1, 2, 3, 4, 5)];
    const list = reminderDays(log, day(5), 0, SEVEN_PM, [section]);
    expect(list.map(({ day: on, kind }) => [on, kind])).toEqual([[day(6), 'test'], ...range(7, 12).map((on) => [day(on), on === 7 ? 'keeps' : on === 8 ? 'ends' : 'next'])]);
    expect(list[0]).toMatchObject({ section: '1', streak: 6 });
    // From day 7, the day it was named is past.
    expect(kinds(reminderDays(log, day(7), 0, SEVEN_PM, [section]))).not.toContain('test');
  });

  it('don\'t name a test that was passed, or one for a card not won', () => {
    const won = [end(runs.lesson('chord-1'), day(0)), end(runs.checkpoint('checkpoint'), day(0), 'passed')];
    expect(kinds(reminderDays(won, day(3), 0, SEVEN_PM, [section]))).toContain('test');
    const test = runs.test();
    const passed = [...range(1, 12).map(() => answer(test, day(4))), end(test, day(4), 'passed')];
    expect(kinds(reminderDays([...won, ...passed], day(5), 0, SEVEN_PM, [section]))).not.toContain('test');
    const notWon = { ...section, lessons: [...section.lessons, { id: 'chord-2' }] };
    expect(kinds(reminderDays(won, day(3), 0, SEVEN_PM, [notWon]))).not.toContain('test');
  });
});
