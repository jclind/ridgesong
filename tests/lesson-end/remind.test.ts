import { describe, expect, it } from 'vitest';
import { offersReminder, reminderTime } from '../../src/lesson-end/remind';
import { NO_REMINDER } from '../../src/core/web';
import { day, lessonsOn } from '../support/log';

describe('when the streak page offers the daily reminder', () => {
  it('offers it the first time, again the same day, and once more a week later', () => {
    expect(offersReminder(NO_REMINDER, day(0))).toBe(true);
    const once = { ...NO_REMINDER, offered: [day(0)] };
    expect(offersReminder(once, day(0))).toBe(true);
    expect([1, 6].map((on) => offersReminder(once, day(on)))).toEqual([false, false]);
    expect(offersReminder(once, day(7))).toBe(true);
  });

  it('stops after the second time', () => {
    const twice = { ...NO_REMINDER, offered: [day(0), day(7)] };
    expect(offersReminder(twice, day(7))).toBe(true);
    expect([8, 14, 60].map((on) => offersReminder(twice, day(on)))).toEqual([false, false, false]);
  });

  it('says around when it comes: the time set, or Automatic\'s', () => {
    expect(reminderTime({ ...NO_REMINDER, time: { hour: 8, minute: 15 } }, [])).toBe('8:15 AM');
    expect(reminderTime(NO_REMINDER, lessonsOn(0, 1))).toBe('5:00 PM');
  });
});
