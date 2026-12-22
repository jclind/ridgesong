import { describe, expect, it } from 'vitest';
import { restoreSaid, savedSaid } from '../../src/about';
import { automaticSaid, reminderValue } from '../../src/about/reminder';
import { lessonsOn } from '../support/log';

const saved = { lessons: 3, cards: 1, streak: 3 };

describe('what About says after a code is pasted', () => {
  it('names what is saved once a code has added something', () => {
    expect(restoreSaid({ ok: true, added: 40 }, saved)).toEqual({ good: true, text: 'Restored: 3 lessons, 1 card, a 3 day streak.' });
  });

  it('says so when the code held nothing this browser lacked', () => {
    expect(restoreSaid({ ok: true, added: 0 }, saved)).toEqual({ good: true, text: 'Nothing new in that code. This browser already has it.' });
  });

  it('asks for the whole code when the text is no code', () => {
    expect(restoreSaid({ ok: false, reason: 'unreadable' }, saved)).toMatchObject({ good: false, text: expect.stringContaining('whole code') });
  });

  it('asks for a reload when a newer build made the code', () => {
    expect(restoreSaid({ ok: false, reason: 'newer-build' }, saved)).toMatchObject({ good: false, text: expect.stringContaining('Reload this page') });
  });

  it("says the browser couldn't save it when the code was read and the write failed", () => {
    expect(restoreSaid({ ok: true, added: 40 }, saved, 'write-failed')).toEqual({ good: false, text: "This browser couldn't save it. Free some storage space, then paste the code again." });
    expect(restoreSaid({ ok: false, reason: 'unreadable' }, saved, 'write-failed')).toMatchObject({ text: expect.stringContaining('whole code') });
  });

  it('asks for a reload when the code was read in a page that leaves a newer build\'s progress alone', () => {
    expect(restoreSaid({ ok: true, added: 40 }, saved, 'newer-build')).toEqual({ good: false, text: 'A newer Ridgesong saved your progress here. Reload this page, then paste the code again.' });
  });

  it('counts one of each in the singular', () => {
    expect(savedSaid({ lessons: 1, cards: 2, streak: 1 })).toBe('1 lesson, 2 cards, a 1 day streak');
  });
});

describe('what About says inside the app', () => {
  it('says this phone where the site says this browser', () => {
    expect(restoreSaid({ ok: true, added: 0 }, saved, null, 'phone').text).toBe('Nothing new in that code. This phone already has it.');
    expect(restoreSaid({ ok: true, added: 40 }, saved, 'write-failed', 'phone').text).toContain("This phone couldn't save it.");
  });
});

describe('the daily reminder\'s row and page', () => {
  const choice = { on: true, time: null, offered: [] };

  it('the row says Automatic, the time set, Off, or Off in Settings', () => {
    expect(reminderValue({ permission: 'granted', choice })).toBe('Automatic');
    expect(reminderValue({ permission: 'granted', choice: { ...choice, time: { hour: 20, minute: 0 } } })).toBe('8:00 PM');
    expect(reminderValue({ permission: 'granted', choice: { ...choice, on: false } })).toBe('Off');
    expect(reminderValue({ permission: 'not-asked', choice })).toBe('Off');
    expect(reminderValue({ permission: 'denied', choice })).toBe('Off in Settings');
  });

  it('Automatic says 5 PM until 7 days of lessons, then around when they usually play', () => {
    expect(automaticSaid(lessonsOn(0, 1, 2))).toBe("5:00 PM until you've played 7 days");
    // The log's lessons end at 17:00 UTC, which is a time of day in whatever zone the test runs in.
    expect(automaticSaid(lessonsOn(0, 1, 2, 3, 4, 5, 6))).toMatch(/^Around \d{1,2}:\d{2} [AP]M, when you usually play$/);
  });
});
