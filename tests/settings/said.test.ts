import { describe, expect, it } from 'vitest';
import { ASKS_AGAIN } from '../../src/offer/words';
import { savedSaid } from '../../src/offer/saved';
import { KEEP, bringSaid, confirmMarkup, footMarkup, restoreSaid, rowMarkup } from '../../src/settings';
import { automaticSaid, reminderValue } from '../../src/settings/reminder';
import { lessonsOn } from '../support/log';

const saved = { lessons: 3, cards: 1, streak: 3 };

describe('what the backup code page says after a code is pasted', () => {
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

describe('what it says inside the app', () => {
  it('says this iPhone where the site says this browser', () => {
    expect(restoreSaid({ ok: true, added: 0 }, saved, null, 'phone').text).toBe('Nothing new in that code. This iPhone already has it.');
    expect(restoreSaid({ ok: true, added: 40 }, saved, 'write-failed', 'phone').text).toContain("This iPhone couldn't save it.");
    expect(bringSaid('phone')).toBe('Paste a backup code to bring your progress to this iPhone.');
    expect(bringSaid('browser')).toBe('Paste a backup code to bring your progress to this browser.');
  });
});

describe('the daily reminder\'s row and page', () => {
  const choice = { on: true, time: null, offered: [] };

  it("the row says Automatic, the time set, Off, or that it is off in the iPhone's own settings, which are not this page", () => {
    expect(reminderValue({ permission: 'granted', choice })).toBe('Automatic');
    expect(reminderValue({ permission: 'granted', choice: { ...choice, time: { hour: 20, minute: 0 } } })).toBe('8:00 PM');
    expect(reminderValue({ permission: 'granted', choice: { ...choice, on: false } })).toBe('Off');
    expect(reminderValue({ permission: 'not-asked', choice })).toBe('Off');
    expect(reminderValue({ permission: 'denied', choice })).toBe('Off in iPhone Settings');
  });

  it('Automatic says 5 PM until 7 days of lessons, then around when they usually play', () => {
    expect(automaticSaid(lessonsOn(0, 1, 2))).toBe("5:00 PM until you've played 7 days");
    // The log's lessons end at 17:00 UTC, which is a time of day in whatever zone the test runs in.
    expect(automaticSaid(lessonsOn(0, 1, 2, 3, 4, 5, 6))).toMatch(/^Around \d{1,2}:\d{2} [AP]M, when you usually play$/);
  });
});

describe("Settings' rows, foot, and the pages that ask once", () => {
  it('draws a row with its name, and its value before the arrow when it has one', () => {
    expect(rowMarkup('row-backup', 'Backup code', '#/settings?page=backup')).toMatch(/^<a class="row79" id="row-backup" href="#\/settings\?page=backup"><span><b>Backup code<\/b><\/span><svg class="go79"/);
    expect(rowMarkup('row-signout', 'Sign out', '#/x', 'Signed in with Apple')).toContain('<span class="val96">Signed in with Apple<svg class="go79"');
  });

  it('puts the links a learner rarely needs at the foot, small, with the build', () => {
    const foot = footMarkup([{ label: 'Credits', href: '#/credits' }, { label: 'Contact', href: 'mailto:apps@jesselind.com' }], '4c1e9a7');
    expect(foot).toBe('<p class="foot99"><a id="foot-credits" href="#/credits">Credits</a><a id="foot-contact" href="mailto:apps@jesselind.com">Contact</a><span>Build 4c1e9a7</span></p>');
  });

  it('asks once with a title, what the tap leaves and takes, and room for two buttons, and says what went wrong under them', () => {
    expect(confirmMarkup({ title: 'Sign out?', line: 'It stays.' })).toBe('<h1 class="title79">Sign out?</h1><p class="lead79">It stays.</p><div class="two99"></div>');
    expect(confirmMarkup({ title: 'Delete your account?', line: 'It goes.', said: 'It failed.' })).toContain('<div class="two99"></div><p class="said79 bad" id="said">It failed.</p>');
  });

  it('puts a note right after the first paragraph only when one is given, and escapes it', () => {
    expect(confirmMarkup({ title: 'Delete?', line: 'It goes.' })).not.toContain('id="asks"');
    expect(confirmMarkup({ title: 'Delete?', line: 'It goes.', note: ASKS_AGAIN })).toContain(`<p class="lead79">It goes.</p><p class="lead79" id="asks">${ASKS_AGAIN}</p><div class="two99">`);
    expect(confirmMarkup({ title: 'Delete?', line: 'It goes.', note: '<once & more>' })).toContain('&lt;once &amp; more&gt;');
  });

  it('says where a copied code goes back in, on the same page', () => {
    expect(KEEP).toContain('Restore from a code');
  });
});
