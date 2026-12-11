import { describe, expect, it } from 'vitest';
import { restoreSaid, savedSaid } from '../../src/about';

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
    expect(restoreSaid({ ok: true, added: 40 }, saved, false)).toEqual({ good: false, text: "This browser couldn't save it. Free some storage space, then paste the code again." });
    expect(restoreSaid({ ok: false, reason: 'unreadable' }, saved, false)).toMatchObject({ text: expect.stringContaining('whole code') });
  });

  it('counts one of each in the singular', () => {
    expect(savedSaid({ lessons: 1, cards: 2, streak: 1 })).toBe('1 lesson, 2 cards, a 1 day streak');
  });
});
