import { describe, expect, it } from 'vitest';
import { newId } from '../../src/core/events';
import type { ProgressEvent, Run } from '../../src/core/events';
import { ProgressPausedError, tryProgress, emptyDocument, lastStoredDay, STORAGE_KEY, STORAGE_VERSION, UNREADABLE_KEY } from '../../src/core/storage';
import type { StorageDocument } from '../../src/core/storage';
import { dayOf } from '../../src/core/day';
import type { LocalDate } from '../../src/core/day';
import { webHaptics, webReminders } from '../../src/core/web';

const run: Run = { kind: 'lesson', id: 'run000000001', section: '1', lesson: '1.2' };
const answer = (id: string, day: LocalDate, at: number): ProgressEvent => ({ id, day, at, type: 'answer', run, questionId: 'v1:spellChord:C:1', correct: true });

describe('newId', () => {
  it('is 12 URL-safe characters', () => {
    for (let i = 0; i < 200; i++) expect(newId()).toMatch(/^[A-Za-z0-9_-]{12}$/);
  });

  it('does not repeat across twenty thousand IDs', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 20_000; i++) seen.add(newId());
    expect(seen.size).toBe(20_000);
  });

  it('takes its bytes from the source it is given', () => {
    expect(newId((bytes) => bytes.fill(0))).toBe('AAAAAAAAAAAA');
    expect(newId((bytes) => bytes.fill(255))).toBe('____________');
    expect(newId((bytes) => bytes.set([251, 239, 190, 0, 16, 131, 16, 81, 135]))).toBe('----ABCDEFGH');
  });
});

describe('the storage document', () => {
  it('starts with a version and no courses', () => {
    expect(emptyDocument()).toEqual({ version: 1, courses: {} });
    expect(STORAGE_VERSION).toBe(1);
    expect(STORAGE_KEY).not.toBe(UNREADABLE_KEY);
  });

  it('holds nothing but events, and survives JSON unchanged', () => {
    const document: StorageDocument = { version: 1, courses: { theory: { events: [answer('a', '2026-12-07', 1)] } } };
    expect(Object.keys(document)).toEqual(['version', 'courses']);
    expect(Object.keys(document.courses.theory ?? {})).toEqual(['events']);
    expect(JSON.parse(JSON.stringify(document))).toEqual(document);
  });
});

describe('lastStoredDay', () => {
  it('is null for a document with no events', () => {
    expect(lastStoredDay(emptyDocument())).toBeNull();
    expect(lastStoredDay({ version: 1, courses: { theory: { events: [] } } })).toBeNull();
  });

  it("passes over the learner's name, which is in no course: its day is no day of progress", () => {
    const named = { version: 1, courses: { theory: { events: [answer('a', '2026-12-05', 3)] }, learner: { events: [answer('n', '2026-12-28', 9)] } } } as StorageDocument;
    expect(lastStoredDay(named)).toBe('2026-12-05');
    expect(lastStoredDay({ version: 1, courses: { learner: { events: [answer('n', '2026-12-28', 9)] } } } as StorageDocument)).toBeNull();
  });

  it('is the latest day in a known course, ignoring unknown courses', () => {
    const document: StorageDocument = {
      version: 1,
      courses: {
        theory: { events: [answer('a', '2026-12-05', 3), answer('b', '2026-12-08', 1), answer('c', '2026-12-06', 2)] },
        rhythm: { events: [answer('d', '2026-12-09', 0)] },
      },
    };
    expect(lastStoredDay(document)).toBe('2026-12-08');
    expect(lastStoredDay({ version: 1, courses: { theory: { events: [] }, rhythm: { events: [answer('d', '2026-12-09', 0)] } } })).toBeNull();
  });

  it('goes by the stored day, not the raw timestamp beside it', () => {
    // The second event was given with the clock set back: its day was held, its timestamp was not.
    const first = answer('a', '2026-12-08', Date.parse('2026-12-08T17:00:00Z'));
    const setBack = Date.parse('2026-12-05T17:00:00Z');
    const second = answer('b', dayOf(setBack, first.day, 'America/New_York'), setBack);
    expect(second.day).toBe('2026-12-08');
    expect(second.at).toBeLessThan(first.at);
    expect(lastStoredDay({ version: 1, courses: { theory: { events: [first, second] } } })).toBe('2026-12-08');
  });
});

describe('the web stand-ins', () => {
  it('do nothing and say reminders are unavailable', async () => {
    expect(webHaptics.tap('heavy')).toBeUndefined();
    expect(webHaptics.notify('success')).toBeUndefined();
    expect(webReminders.state()).toEqual({ permission: 'unavailable', choice: { on: false, time: null, offered: [] } });
    expect(await webReminders.request()).toBe('unavailable');
    expect(await webReminders.save({ on: true, time: null, offered: [] })).toBeUndefined();
    expect(webReminders.state().choice.on).toBe(false);
    expect(webReminders.openSettings()).toBeUndefined();
  });
});

it('stops a callback from a retired generation and still reports other errors', () => {
  let advanced = false;
  const write = () => { throw new ProgressPausedError(); };
  expect(tryProgress(() => { write(); advanced = true; })).toBe(false);
  expect(advanced).toBe(false);
  expect(() => tryProgress(() => { throw new Error('screen bug'); })).toThrow('screen bug');
});
