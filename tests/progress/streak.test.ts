import { describe, expect, it, vi } from 'vitest';
import * as dayMath from '../../src/core/day';
import type { ProgressEvent } from '../../src/core/events';
import { POLICY, countsAsDayLesson, keepsTheDay, lessonDays, firstDay, streakOn } from '../../src/progress';
import type { ProgressPolicy } from '../../src/progress';
import { day, done, end, lessonsOn, range, runs } from '../support/log';

const withPolicy = (change: Partial<ProgressPolicy>): ProgressPolicy => ({ ...POLICY, ...change });

describe('the day\'s lesson', () => {
  it('a completed lesson, review lesson, or practice lesson counts as the day\'s lesson', () => {
    for (const event of [done.lesson(day(0)), done.review(day(0)), done.practice(day(0))]) {
      expect(countsAsDayLesson(event), event.run.kind).toBe(true);
      expect(streakOn([event], day(0))).toMatchObject({ current: 1, todayDone: true });
    }
  });

  it('the warm-up does not', () => {
    const event = done.warmup(day(0));
    expect(countsAsDayLesson(event)).toBe(false);
    expect(streakOn([event], day(0))).toMatchObject({ current: 0, todayDone: false });
  });

  it('counting a test can spend a freeze that not counting it left held, and the streak it keeps is the longer one', () => {
    // A checkpoint, three days off, a failed test on day 4, a review on days 5 to 10, a day off, and a review on day 12.
    const log = [done.checkpoint(day(0), 'passed'), done.test(day(4), 'failed'), ...range(5, 10).map((on) => done.review(day(on))), done.review(day(12))];
    const without = { ...POLICY, dayLesson: { ...POLICY.dayLesson, test: false } };
    // Without the test, the seventh day with a lesson is day 12: the day off before it ended the streak, and the freeze it earns is held.
    expect(streakOn(log, day(12), without)).toMatchObject({ current: 1, freezes: 1 });
    // With it, the seventh is day 10, and the freeze it earns covers day 11. The streak runs from day 4.
    expect(streakOn(log, day(12))).toMatchObject({ current: 8, freezes: 0, coveredDays: expect.arrayContaining([day(11)]) as unknown });
  });

  it('a mastery test that was finished counts, passed or failed, and whether it does is a setting', () => {
    const without = { ...POLICY, dayLesson: { ...POLICY.dayLesson, test: false } };
    for (const event of [done.test(day(0), 'passed'), done.test(day(0), 'failed')]) {
      expect(countsAsDayLesson(event), event.type === 'end' ? event.result : '').toBe(true);
      expect(streakOn([event], day(0))).toMatchObject({ current: 1, todayDone: true });
      expect(countsAsDayLesson(event, without)).toBe(false);
    }
  });

  it('a passed checkpoint counts: it is the section\'s last lesson', () => {
    expect(streakOn([done.checkpoint(day(0), 'passed')], day(0)).current).toBe(1);
  });

  it('which runs count is one setting: turn the warm-up on or the review lesson off and the streak follows', () => {
    const warmupCounts = withPolicy({ dayLesson: { ...POLICY.dayLesson, warmup: true } });
    expect(streakOn([done.warmup(day(0))], day(0), warmupCounts).current).toBe(1);
    const reviewDoesNot = withPolicy({ dayLesson: { ...POLICY.dayLesson, review: false } });
    expect(streakOn([done.review(day(0))], day(0), reviewDoesNot).current).toBe(0);
    const testCounts = withPolicy({ dayLesson: { ...POLICY.dayLesson, test: true } });
    expect(streakOn([done.test(day(0), 'failed')], day(0), testCounts).current).toBe(1);
  });

  it('answers alone are not a lesson: the run has to be finished', () => {
    const run = runs.lesson();
    const answers: ProgressEvent[] = range(1, 10).map(() => ({ id: `a${Math.random()}`, day: day(0), at: 1, type: 'answer', run, questionId: 'v1:spellChord:C:1', correct: true }));
    expect(streakOn(answers, day(0)).current).toBe(0);
    expect(streakOn([...answers, end(run, day(0))], day(0)).current).toBe(1);
  });

  it('several lessons in one day are one day', () => {
    expect(streakOn([done.lesson(day(0)), done.lesson(day(0)), done.review(day(0))], day(0)).current).toBe(1);
    expect(lessonDays([done.lesson(day(1)), done.lesson(day(0)), done.review(day(1))])).toEqual([day(0), day(1)]);
  });

  it('only the run that gave its day a lesson is the day\'s first', () => {
    const first = done.lesson(day(1));
    expect(keepsTheDay([], first)).toBe(true);
    expect(keepsTheDay(lessonsOn(0), first)).toBe(true);
    expect(keepsTheDay([first], done.lesson(day(1)))).toBe(false);
    expect(keepsTheDay([first], done.review(day(1)))).toBe(false);
    // The warm-up isn't a day's lesson, so it neither counts nor takes the place of one.
    expect(keepsTheDay([], done.warmup(day(1)))).toBe(false);
    expect(keepsTheDay([done.warmup(day(1))], done.lesson(day(1)))).toBe(true);
    // A clock set back lands the lesson on a day that has one.
    expect(keepsTheDay(lessonsOn(1, 2), done.lesson(day(1)))).toBe(false);
  });

  it('skips a run kind this build does not know, and a result it does not know', () => {
    const duel = { ...done.lesson(day(0)), run: { kind: 'duel', id: 'd' } } as unknown as ProgressEvent;
    const odd = { ...done.lesson(day(0)), result: 'won' } as unknown as ProgressEvent;
    expect(streakOn([duel, odd], day(0)).current).toBe(0);
  });
});

describe('the streak', () => {
  it('lists every day a freeze covered, and after a streak ends only the current one\'s are its own', () => {
    // Two freezes at the start cover days 1 and 2. Day 3 ends the streak, and day 4 starts another.
    const streak = streakOn(lessonsOn(0, 4), day(4));
    expect(streak).toMatchObject({ current: 1, frozenDays: [], coveredDays: [day(1), day(2)] });
  });

  it('is one a day, for each day in a row with a lesson', () => {
    expect(streakOn(lessonsOn(0, 1, 2), day(2))).toEqual({ current: 3, todayDone: true, freezes: 2, nextFreezeIn: null, frozenDays: [], coveredDays: [], best: 3 });
  });

  it("the first lesson's day is the first one, and no day after it is", () => {
    expect(firstDay([], day(0))).toBe(true);
    expect(firstDay(lessonsOn(0), day(0))).toBe(true);
    expect(firstDay(lessonsOn(0), day(1))).toBe(false);
    expect(firstDay(lessonsOn(0, 30), day(30))).toBe(false);
  });

  it('is nothing before the first lesson', () => {
    expect(streakOn([], day(0))).toEqual({ current: 0, todayDone: false, freezes: 2, nextFreezeIn: null, frozenDays: [], coveredDays: [], best: 0 });
  });

  it('today is not missed until it is over', () => {
    expect(streakOn(lessonsOn(0, 1, 2), day(3))).toMatchObject({ current: 3, todayDone: false, freezes: 2, frozenDays: [] });
  });

  it('reads the stored date strings and never the clock time beside them', () => {
    // Three lessons whose timestamps all say the same instant. Their stored days differ, and the stored days win.
    const events = lessonsOn(0, 1, 2).map((event) => ({ ...event, at: 0 }));
    expect(streakOn(events, day(2)).current).toBe(3);
    // And the other way: three timestamps on three days, all stored as one day.
    const sameDay = lessonsOn(0, 1, 2).map((event) => ({ ...event, day: day(0) }));
    expect(streakOn(sameDay, day(0)).current).toBe(1);
  });

  it('leaves out events dated after today', () => {
    expect(streakOn(lessonsOn(0, 1, 2, 3), day(1))).toMatchObject({ current: 2, todayDone: true });
  });

  it('does not care what order the log is in', () => {
    expect(streakOn(lessonsOn(2, 0, 1), day(2)).current).toBe(3);
  });

  it('remembers the longest it has been', () => {
    const events = [...lessonsOn(0, 1, 2, 3, 4), ...lessonsOn(20, 21)];
    expect(streakOn(events, day(21))).toMatchObject({ current: 2, best: 5 });
  });
});

describe('freezes', () => {
  it('two freezes at the start', () => {
    expect(streakOn([], day(0)).freezes).toBe(2);
    expect(streakOn(lessonsOn(0), day(0)).freezes).toBe(2);
    expect(streakOn(lessonsOn(0), day(0), withPolicy({ freezes: { ...POLICY.freezes, atStart: 1 } })).freezes).toBe(1);
  });

  it('a missed local day uses one automatically', () => {
    expect(streakOn(lessonsOn(0, 1, 2), day(4))).toMatchObject({ freezes: 1, frozenDays: [day(3)] });
    expect(streakOn(lessonsOn(0, 1, 2), day(5))).toMatchObject({ freezes: 0, frozenDays: [day(3), day(4)] });
  });

  it('a frozen day keeps the streak\'s number and does not raise it', () => {
    expect(streakOn(lessonsOn(0, 1, 2), day(4)).current).toBe(3);
    // Back on day 4: the frozen day 3 added nothing, so the streak is 4 and not 5.
    expect(streakOn(lessonsOn(0, 1, 2, 4), day(4))).toMatchObject({ current: 4, freezes: 1, frozenDays: [day(3)] });
  });

  it('with none left, the streak ends', () => {
    // Days 3 and 4 use both freezes. Day 5 has none to use.
    expect(streakOn(lessonsOn(0, 1, 2), day(6))).toMatchObject({ current: 0, freezes: 0, frozenDays: [], coveredDays: [day(3), day(4)], best: 3 });
    expect(streakOn(lessonsOn(0, 1, 2, 6), day(6))).toMatchObject({ current: 1, freezes: 0, todayDone: true });
  });

  it('with no streak to protect, a missed day uses nothing', () => {
    expect(streakOn(lessonsOn(0, 1, 2, 30), day(30))).toMatchObject({ current: 1, freezes: 0 });
    // The two freezes went on days 3 and 4. Days 5 to 29 had no streak and cost nothing more.
    expect(streakOn(lessonsOn(0, 1, 2, 30), day(40)).freezes).toBe(0);
  });

  it('a freeze comes back after seven days with a lesson', () => {
    // Lessons on 0 and 1, day 2 missed, then lessons on days 3 to 9: seven of them.
    const events = lessonsOn(0, 1, ...range(3, 9));
    expect(streakOn(events, day(8))).toMatchObject({ freezes: 1, nextFreezeIn: 1 });
    expect(streakOn(events, day(9))).toMatchObject({ current: 9, freezes: 2, nextFreezeIn: null });
  });

  it('the count toward the next one starts again from zero', () => {
    // Day 0, then days 1 and 2 missed: no freezes. Seven lessons bring one back, and seven more bring the other.
    const events = lessonsOn(0, ...range(3, 16));
    expect(streakOn(events, day(9))).toMatchObject({ freezes: 1, nextFreezeIn: 7 });
    expect(streakOn(events, day(15))).toMatchObject({ freezes: 1, nextFreezeIn: 1 });
    expect(streakOn(events, day(16))).toMatchObject({ freezes: 2, nextFreezeIn: null });
  });

  it('missed days pause that count: they add nothing and take nothing away', () => {
    // Day 1 missed. Lessons on 2, 3, 4 make three. Day 5 missed. Lessons on 6 to 9 make seven.
    const events = lessonsOn(0, 2, 3, 4, 6, 7, 8, 9);
    expect(streakOn(events, day(4))).toMatchObject({ freezes: 1, nextFreezeIn: 4 });
    expect(streakOn(events, day(6))).toMatchObject({ freezes: 0, nextFreezeIn: 3 });
    expect(streakOn(events, day(8))).toMatchObject({ freezes: 0, nextFreezeIn: 1 });
    expect(streakOn(events, day(9))).toMatchObject({ freezes: 1, nextFreezeIn: 7, current: 8 });
  });

  it('nothing banks while two are held', () => {
    // Twenty lessons with both freezes held. Then one missed day, and the count starts from nothing.
    const events = lessonsOn(...range(0, 19), 21);
    expect(streakOn(events, day(19))).toMatchObject({ freezes: 2, nextFreezeIn: null });
    expect(streakOn(events, day(21))).toMatchObject({ freezes: 1, nextFreezeIn: 6, current: 21 });
  });

  it('extra lessons in a day do not bring a freeze back sooner', () => {
    const events = [...lessonsOn(0, 2), ...range(1, 9).map(() => done.lesson(day(2)))];
    expect(streakOn(events, day(2))).toMatchObject({ freezes: 1, nextFreezeIn: 6 });
  });

  it('missed days are processed in date order the next time the app opens', () => {
    // Nothing since day 2, and the app opens on day 10: day 3 and day 4 each use a freeze, and day 5 ends the streak.
    expect(streakOn(lessonsOn(0, 1, 2), day(10))).toEqual({ current: 0, todayDone: false, freezes: 0, nextFreezeIn: 7, frozenDays: [], coveredDays: [day(3), day(4)], best: 3 });

    // Order decides this one. Two misses, seven lessons that earn a freeze back, then a third miss that the new freeze covers.
    // Counted out of order, three misses against two freezes would end the streak.
    const events = lessonsOn(0, ...range(3, 9), 11).reverse();
    expect(streakOn(events, day(11))).toMatchObject({ current: 9, freezes: 0, frozenDays: [day(1), day(2), day(10)] });
  });

  it('the size of the reserve and the days to earn one are settings', () => {
    const generous = withPolicy({ freezes: { atStart: 3, most: 3, lessonDaysToEarn: 2 } });
    expect(streakOn(lessonsOn(0), day(4), generous)).toMatchObject({ current: 1, freezes: 0 });
    expect(streakOn(lessonsOn(0, 4, 5), day(5), generous)).toMatchObject({ current: 3, freezes: 1, nextFreezeIn: 2 });
  });
});


it('jumps empty centuries after a streak ends', () => {
  const add = dayMath.addDays;
  let calls = 0;
  const spy = vi.spyOn(dayMath, 'addDays').mockImplementation((day, count) => {
    if (++calls > 50) throw new Error('too many day steps');
    return add(day, count);
  });
  try {
    expect(streakOn([done.lesson('1970-01-01'), done.lesson('2999-12-31')], '2999-12-31')).toMatchObject({ current: 1, best: 1 });
    expect(calls).toBeLessThan(50);
  } finally {
    spy.mockRestore();
  }
});
