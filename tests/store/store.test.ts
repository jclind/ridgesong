import { describe, expect, it } from 'vitest';
import type { EventDraft, Run } from '../../src/core/events';
import { ERASE_KEY, STORAGE_KEY, UNREADABLE_KEY } from '../../src/core/storage';
import type { Store } from '../../src/core/storage';
import { STORED_PREFIX, decodeDocument, encodeDocument } from '../../src/store/codec';
import { RESTORE_LIMIT, createStore } from '../../src/store/store';
import type { StoreOptions } from '../../src/store/store';
import { nextLesson, streakOn } from '../../src/progress';
import { reviewSchedule } from '../../src/engine';
import { eventIds, fakeLocks, idsIn, origin, unwatched } from '../support/origin';
import type { Tab } from '../support/origin';

const ZONE = 'America/New_York';
const at = (text: string) => Date.parse(text);
const run: Run = { kind: 'lesson', id: 'run-1', section: '1', lesson: 'chord-1' };
const miss: EventDraft = { type: 'answer', run, questionId: 'v1:spellChord:C:1', correct: false };
const finish: EventDraft = { type: 'end', run, result: 'completed' };

/** A store on a tab, with a clock the test sets. */
async function open(tab: Tab, start: string, more: Partial<StoreOptions> = {}): Promise<{ store: Store; clock: { now: number } }> {
  const clock = { now: at(start) };
  const store = await createStore({ backend: tab, now: () => clock.now, timeZone: ZONE, locks: fakeLocks(), ...more });
  return { store, clock };
}

describe('what is stored', () => {
  it('the document is { version, courses: { theory: { events } } }', async () => {
    const home = origin();
    const { store } = await open(home.tab(), '2026-12-07T15:00:00Z');
    const event = store.record('theory', miss);
    await store.settled();
    const decoded = await decodeDocument(home.texts.get(STORAGE_KEY) ?? '');
    expect(decoded).toEqual({ kind: 'document', document: { version: 1, courses: { theory: { events: [event] } } } });
  });

  it('the event log is the only thing stored: no streak, no freezes, no attempts', async () => {
    const home = origin();
    const { store } = await open(home.tab(), '2026-12-07T15:00:00Z');
    store.record('theory', miss);
    store.record('theory', finish);
    await store.settled();
    expect([...home.texts.keys()]).toEqual([STORAGE_KEY]);
    const decoded = await decodeDocument(home.texts.get(STORAGE_KEY) ?? '');
    if (decoded.kind !== 'document') throw new Error('unreadable');
    expect(Object.keys(decoded.document)).toEqual(['version', 'courses']);
    expect(Object.keys(decoded.document.courses.theory ?? {})).toEqual(['events']);
    for (const event of decoded.document.courses.theory?.events ?? []) expect(Object.keys(event).sort()).toEqual(event.type === 'answer' ? ['at', 'correct', 'day', 'id', 'questionId', 'run', 'type'] : ['at', 'day', 'id', 'result', 'run', 'type']);
  });

  it('the text is the compressed form, and plain JSON is still read', async () => {
    const home = origin();
    const first = await open(home.tab(), '2026-12-07T15:00:00Z');
    const event = first.store.record('theory', miss);
    await first.store.settled();
    expect(home.texts.get(STORAGE_KEY)?.startsWith(STORED_PREFIX)).toBe(true);

    const plain = origin();
    plain.texts.set(STORAGE_KEY, JSON.stringify({ version: 1, courses: { theory: { events: [event] } } }));
    const second = await open(plain.tab(), '2026-12-07T15:00:00Z');
    expect(second.store.events('theory')).toEqual([event]);
    expect(second.store.problem()).toBeNull();
  });

  it('a completion survives a reload: the streak and the next lesson are worked out again from the log', async () => {
    const home = origin();
    const before = await open(home.tab(), '2026-12-07T15:00:00Z');
    before.store.record('theory', miss);
    before.store.record('theory', finish);
    await before.store.settled();

    const after = await open(home.tab(), '2026-12-07T16:00:00Z');
    expect(after.store.events('theory')).toEqual(before.store.events('theory'));
    expect(streakOn(after.store.events('theory'), after.store.today()).current).toBe(1);
    expect(nextLesson(after.store.events('theory'), { id: '1', lessons: [{ id: 'chord-1' }, { id: 'chord-5' }] })).toBe('chord-5');
  });

  it('record returns the stamped event at once, before anything is written', async () => {
    const home = origin();
    const { store } = await open(home.tab(), '2026-12-07T15:00:00Z');
    const event = store.record('theory', miss);
    expect(event).toMatchObject({ ...miss, day: '2026-12-07', at: at('2026-12-07T15:00:00Z') });
    expect(event.id).toMatch(/^[A-Za-z0-9_-]{12}$/);
    expect(store.events('theory')).toEqual([event]);
    expect(home.texts.has(STORAGE_KEY)).toBe(false);
    await store.settled();
    expect(await idsIn(home.texts.get(STORAGE_KEY))).toEqual([event.id]);
  });

  it('tells subscribers when the events change, and stops when asked', async () => {
    const home = origin();
    const { store } = await open(home.tab(), '2026-12-07T15:00:00Z');
    let calls = 0;
    const stop = store.subscribe(() => (calls += 1));
    store.record('theory', miss);
    expect(calls).toBe(1);
    stop();
    store.record('theory', finish);
    await store.settled();
    expect(calls).toBe(1);
  });

  it('a subscriber that throws stops nothing: the event is recorded and written, and the other subscribers still hear', async () => {
    const home = origin();
    const thrown: unknown[] = [];
    const { store } = await open(home.tab(), '2026-12-07T15:00:00Z', { onError: (error) => thrown.push(error) });
    let heard = 0;
    store.subscribe(() => {
      throw new Error('a screen broke');
    });
    store.subscribe(() => (heard += 1));

    const event = store.record('theory', miss);
    await store.settled();
    expect(await idsIn(home.texts.get(STORAGE_KEY))).toEqual([event.id]);
    expect(heard).toBe(1);
    expect(thrown).toHaveLength(1);

    // The same when the news comes from another tab, where a throw used to stop every later write.
    const other = await open(home.tab(), '2026-12-07T15:00:00Z');
    const theirs = other.store.record('theory', miss);
    await other.store.settled();
    for (let round = 0; round < 5; round++) await new Promise((resolve) => setTimeout(resolve, 0)).then(() => store.settled());
    expect(heard).toBe(2);
    const next = store.record('theory', finish);
    await store.settled();
    expect(await idsIn(home.texts.get(STORAGE_KEY))).toEqual([event.id, theirs.id, next.id].sort());
  });

  it('keeps each course in its own log', async () => {
    const home = origin();
    const { store } = await open(home.tab(), '2026-12-07T15:00:00Z');
    const theory = store.record('theory', miss);
    const rhythm = store.record('rhythm', finish);
    await store.settled();
    expect(store.events('theory')).toEqual([theory]);
    expect(store.events('rhythm')).toEqual([rhythm]);
    expect(store.events('nothing')).toEqual([]);
  });
});

describe('days', () => {
  it('every event stores its local date string and its timestamp at the moment it happens', async () => {
    const home = origin();
    // 03:30 UTC on the 8th is 22:30 on the 7th in New York.
    const { store, clock } = await open(home.tab(), '2026-12-08T03:30:00Z');
    const evening = store.record('theory', miss);
    expect(evening.day).toBe('2026-12-07');
    expect(evening.at).toBe(at('2026-12-08T03:30:00Z'));
    clock.now = at('2026-12-08T05:30:00Z');
    const afterMidnight = store.record('theory', miss);
    expect(afterMidnight.day).toBe('2026-12-08');
    expect(afterMidnight.at).toBe(at('2026-12-08T05:30:00Z'));
  });

  it('nothing re-buckets old events after travel: a reload in another zone reads the dates as they were stored', async () => {
    const home = origin();
    const eastern = await open(home.tab(), '2026-12-08T03:30:00Z');
    const stored = eastern.store.record('theory', finish);
    await eastern.store.settled();
    expect(stored.day).toBe('2026-12-07');

    // In Tokyo that instant was the 8th. The event keeps the 7th, and the streak reads the 7th.
    const tokyo = await open(home.tab(), '2026-12-08T03:40:00Z', { timeZone: 'Asia/Tokyo' });
    expect(tokyo.store.today()).toBe('2026-12-08');
    expect(tokyo.store.events('theory')).toEqual([stored]);
    const next = tokyo.store.record('theory', { type: 'end', run: { ...run, id: 'run-2' }, result: 'completed' });
    expect(next.day).toBe('2026-12-08');
    expect(streakOn(tokyo.store.events('theory'), tokyo.store.today()).current).toBe(2);
  });

  it('a clock set back: today stays the last stored date, the event stores that date beside the raw timestamp, and nothing new is earned', async () => {
    const home = origin();
    const { store, clock } = await open(home.tab(), '2026-12-08T17:00:00Z');
    store.record('theory', finish);
    expect(streakOn(store.events('theory'), store.today()).current).toBe(1);

    clock.now = at('2026-12-05T17:00:00Z');
    expect(store.today()).toBe('2026-12-08');
    const again = store.record('theory', { type: 'end', run: { ...run, id: 'run-2' }, result: 'completed' });
    expect(again.day).toBe('2026-12-08');
    expect(again.at).toBe(at('2026-12-05T17:00:00Z'));
    // Two lessons on what is still one day: the streak is 1, not 2.
    expect(streakOn(store.events('theory'), store.today()).current).toBe(1);
    await store.settled();

    // The held date survives a reload, because it comes from the stored events.
    const reloaded = await open(home.tab(), '2026-12-05T18:00:00Z');
    expect(reloaded.store.today()).toBe('2026-12-08');
  });

  it('a clock set back: review uses the effective date too', async () => {
    const home = origin();
    const { store, clock } = await open(home.tab(), '2026-12-08T17:00:00Z');
    store.record('theory', miss);
    clock.now = at('2026-12-05T17:00:00Z');
    const later = store.record('theory', { ...miss, correct: true });
    expect(later.day).toBe('2026-12-08');
    const answers = store.events('theory').filter((event) => event.type === 'answer');
    // Both answers are on the 8th, so the 8th is a miss day and the question is due on the 9th.
    expect(reviewSchedule(answers, store.today())).toMatchObject([{ questionId: 'v1:spellChord:C:1', dueDay: '2026-12-09', lastDay: '2026-12-08' }]);
  });

  it('the last stored date is found on load only in a known course', async () => {
    const event = (id: string, day: string) => ({ id, day, at: 1, type: 'end', run, result: 'completed' });
    for (const [theory, rhythm] of [['2026-12-08', '2026-12-03'], ['2026-12-03', '2026-12-08']] as const) {
      const home = origin();
      home.texts.set(STORAGE_KEY, JSON.stringify({ version: 1, courses: { theory: { events: [event('t', theory)] }, rhythm: { events: [event('r', rhythm)] } } }));
      const { store } = await open(home.tab(), '2026-12-05T17:00:00Z');
      const expected = theory > '2026-12-05' ? theory : '2026-12-05';
      expect(store.today()).toBe(expected);
      expect(store.record('theory', miss).day).toBe(expected);
    }
  });

  it('keeps a day\'s events in clock order when the clock runs backward inside the day, in memory and in the stored text', async () => {
    const home = origin();
    const { store, clock } = await open(home.tab(), '2026-12-08T17:00:00Z');
    const first = store.record('theory', miss);
    expect(store.events('theory')).toEqual([first]);
    clock.now -= 60_000;
    const earlier = store.record('theory', finish);
    expect(store.events('theory')).toEqual([earlier, first]);
    clock.now += 120_000;
    const last = store.record('theory', miss);
    expect(store.events('theory')).toEqual([earlier, first, last]);
    await store.settled();
    const decoded = await decodeDocument(home.texts.get(STORAGE_KEY) ?? '');
    expect(decoded.kind === 'document' && decoded.document.courses.theory?.events).toEqual([earlier, first, last]);
  });

  it('two events in the same millisecond come back in the same order every time, by ID', async () => {
    const home = origin();
    const ids = ['m', 'a', 'z', 'b'];
    const { store } = await open(home.tab(), '2026-12-08T17:00:00Z', { newId: () => ids.shift() ?? 'none' });
    for (let count = 0; count < 4; count++) {
      store.record('theory', miss);
      store.events('theory');
    }
    expect(store.events('theory').map((event) => event.id)).toEqual(['a', 'b', 'm', 'z']);
    await store.settled();
    expect((await open(home.tab(), '2026-12-08T18:00:00Z')).store.events('theory').map((event) => event.id)).toEqual(['a', 'b', 'm', 'z']);
  });

  it('the last stored date counts events in a course this build has, and in no other', async () => {
    const home = origin();
    const { store, clock } = await open(home.tab(), '2026-12-08T17:00:00Z');
    store.record('rhythm', finish);
    clock.now = at('2026-12-07T17:00:00Z');
    expect(store.record('theory', miss).day).toBe('2026-12-07');
    clock.now = at('2026-12-06T17:00:00Z');
    expect(store.record('theory', miss).day).toBe('2026-12-07');
  });
});

describe('a document that will not parse', () => {
  it.each([
    ['not JSON', 'this is not a document'],
    ['JSON of the wrong shape', '{"version":1,"courses":{"theory":{"events":"none"}}}'],
    ['compressed text cut short', 'rs1.80jNyclXKM8vyklRBAA'],
    ['an empty text', ''],
  ])('is kept under a backup key, the app starts fresh, and the learner sees a notice: %s', async (_name, corrupt) => {
    const home = origin();
    home.texts.set(STORAGE_KEY, corrupt);
    const { store } = await open(home.tab(), '2026-12-07T15:00:00Z');
    expect(store.problem()).toBe('unreadable');
    expect(home.texts.get(UNREADABLE_KEY)).toBe(corrupt);
    expect(store.events('theory')).toEqual([]);
    expect(await idsIn(home.texts.get(STORAGE_KEY))).toEqual([]);

    // Fresh means working: the next event is saved, and a reload finds it with no notice.
    const event = store.record('theory', miss);
    await store.settled();
    const reloaded = await open(home.tab(), '2026-12-07T16:00:00Z');
    expect(reloaded.store.events('theory')).toEqual([event]);
    expect(reloaded.store.problem()).toBeNull();
    expect(home.texts.get(UNREADABLE_KEY)).toBe(corrupt);
  });

  it('is not written over when the copy under the backup key cannot be made', async () => {
    const home = origin();
    home.texts.set(STORAGE_KEY, 'garbled');
    const tab = home.tab();
    tab.failWrites = true;
    const { store } = await open(tab, '2026-12-07T15:00:00Z');
    expect(store.problem()).toBe('write-failed');
    expect(home.texts.get(STORAGE_KEY)).toBe('garbled');
  });

  it('skips an entry with no ID and an entry that is not laid out as an event, and keeps the rest', async () => {
    const home = origin();
    const good = { id: 'good', day: '2026-12-07', at: 5, type: 'answer', run, questionId: 'v1:spellChord:C:1', correct: true };
    const noDay = { id: 'no-day', at: 5, type: 'answer', run, questionId: 'v1:spellChord:C:1', correct: true };
    const badResult = { id: 'bad-result', day: '2026-12-07', at: 5, type: 'end', run, result: 'won' };
    home.texts.set(STORAGE_KEY, JSON.stringify({ version: 1, courses: { theory: { events: [good, { day: '2026-12-07' }, 'text', null, noDay, badResult] } } }));
    const { store } = await open(home.tab(), '2026-12-07T15:00:00Z');
    expect(store.problem()).toBeNull();
    expect(store.events('theory')).toEqual([good]);
    // The two entries that have an ID stay in the stored text through the next write.
    store.record('theory', miss);
    await store.settled();
    expect(await idsIn(home.texts.get(STORAGE_KEY))).toEqual(expect.arrayContaining(['good', 'no-day', 'bad-result']));
  });
});

describe('a write that fails', () => {
  it('shows a notice that progress cannot be saved, keeps the events in memory, and sends them with the next write that works', async () => {
    const home = origin();
    const tab = home.tab();
    const { store } = await open(tab, '2026-12-07T15:00:00Z');
    const problems: (string | null)[] = [];
    store.subscribe(() => problems.push(store.problem()));

    tab.failWrites = true;
    const lost = store.record('theory', miss);
    await store.settled();
    expect(store.problem()).toBe('write-failed');
    expect(store.events('theory')).toEqual([lost]);
    expect(home.texts.has(STORAGE_KEY)).toBe(false);

    tab.failWrites = false;
    const next = store.record('theory', finish);
    await store.settled();
    expect(store.problem()).toBeNull();
    expect(await idsIn(home.texts.get(STORAGE_KEY))).toEqual([lost.id, next.id].sort());
    expect(problems).toContain('write-failed');
    expect(problems[problems.length - 1]).toBeNull();
  });

  it('a read that fails is the same notice, and nothing is written blind', async () => {
    const home = origin();
    const tab = home.tab();
    tab.failReads = true;
    // The generation is known. Only reads of progress fail.
    const { store } = await open({ ...tab, read: (key) => key === ERASE_KEY ? Promise.resolve(null) : tab.read(key) }, '2026-12-07T15:00:00Z');
    expect(store.problem()).toBe('write-failed');
    store.record('theory', miss);
    await store.settled();
    expect(home.writes).toEqual([]);
  });

  it('a write that failed is tried again whole, not skipped because the text looks unchanged', async () => {
    const home = origin();
    const tab = home.tab();
    const { store } = await open(tab, '2026-12-07T15:00:00Z');
    const first = store.record('theory', miss);
    await store.settled();
    tab.failWrites = true;
    const second = store.record('theory', finish);
    await store.settled();
    expect(await idsIn(home.texts.get(STORAGE_KEY))).toEqual([first.id]);
    tab.failWrites = false;
    // Another tab's write wakes this one. Its unsaved event goes out with nothing new recorded.
    const other = await open(home.tab(), '2026-12-07T15:00:00Z');
    const third = other.store.record('theory', miss);
    await other.store.settled();
    await new Promise((resolve) => setTimeout(resolve, 5));
    await store.settled();
    expect(await idsIn(home.texts.get(STORAGE_KEY))).toEqual([first.id, second.id, third.id].sort());
    expect(store.problem()).toBeNull();
  });

  it('a write that failed is tried again the next time the tab wakes, even though the stored text has not changed', async () => {
    const home = origin();
    const tab = home.tab();
    let wake = () => {};
    const backend = { ...tab, watch: (_key: string, changed: () => void) => ((wake = changed), () => {}) };
    const store = await createStore({ backend, now: () => at('2026-12-07T15:00:00Z'), timeZone: ZONE, locks: fakeLocks() });
    const first = store.record('theory', miss);
    await store.settled();
    tab.failWrites = true;
    const second = store.record('theory', finish);
    await store.settled();
    expect(store.problem()).toBe('write-failed');
    tab.failWrites = false;
    wake();
    await store.settled();
    expect(await idsIn(home.texts.get(STORAGE_KEY))).toEqual([first.id, second.id].sort());
    expect(store.problem()).toBeNull();
    // And with everything saved, a wake-up writes nothing more.
    const writes = home.writes.length;
    wake();
    await store.settled();
    expect(home.writes).toHaveLength(writes);
  });

  it('never rejects from record, settled, or restore', async () => {
    const home = origin();
    const tab = home.tab();
    tab.failWrites = true;
    const { store } = await open(tab, '2026-12-07T15:00:00Z');
    expect(() => store.record('theory', miss)).not.toThrow();
    await expect(store.settled()).resolves.toBeUndefined();
    await expect(store.restore('nonsense')).resolves.toEqual({ ok: false, reason: 'unreadable' });
  });
});

describe('a backup code', () => {
  it('is the document, compressed and encoded as text', async () => {
    const home = origin();
    const { store, clock } = await open(home.tab(), '2026-12-07T15:00:00Z');
    const first = store.record('theory', miss);
    clock.now += 1;
    const events = [first, store.record('theory', finish)];
    const code = await store.backupCode();
    expect(code).toBe(home.texts.get(STORAGE_KEY));
    expect(code).toMatch(/^rs1\.[A-Za-z0-9_-]+$/);
    expect(await decodeDocument(code)).toEqual({ kind: 'document', document: { version: 1, courses: { theory: { events } } } });
  });

  it('restored into an empty browser brings back every event, the streak, and the place on the path', async () => {
    const old = origin();
    const before = await open(old.tab(), '2026-12-07T15:00:00Z');
    before.store.record('theory', miss);
    before.store.record('theory', finish);
    const code = await before.store.backupCode();

    const fresh = origin();
    const after = await open(fresh.tab(), '2026-12-07T20:00:00Z');
    expect(after.store.events('theory')).toEqual([]);
    expect(await after.store.restore(code)).toEqual({ ok: true, added: 2 });
    expect(after.store.events('theory')).toEqual(before.store.events('theory'));
    expect(streakOn(after.store.events('theory'), after.store.today()).current).toBe(1);

    // And it is saved there, not only shown.
    const reloaded = await open(fresh.tab(), '2026-12-07T21:00:00Z');
    expect(reloaded.store.events('theory')).toEqual(before.store.events('theory'));
  });

  it('restoring merges by event ID, so pasting a code twice changes nothing', async () => {
    const old = origin();
    const before = await open(old.tab(), '2026-12-07T15:00:00Z');
    before.store.record('theory', miss);
    const code = await before.store.backupCode();

    const other = origin();
    const { store } = await open(other.tab(), '2026-12-07T20:00:00Z');
    const mine = store.record('theory', finish);
    expect(await store.restore(code)).toEqual({ ok: true, added: 1 });
    const once = home(await idsIn(other.texts.get(STORAGE_KEY)));
    expect(await store.restore(code)).toEqual({ ok: true, added: 0 });
    expect(home(await idsIn(other.texts.get(STORAGE_KEY)))).toEqual(once);
    expect(store.events('theory')).toHaveLength(2);
    expect(store.events('theory')).toContainEqual(mine);
  });

  it('counts only what the code added, not what another tab saved in the meantime', async () => {
    const home = origin();
    // This page hears of no other tab's write, so it learns of one only when it next reads.
    const tab = home.tab();
    const store = await createStore({ backend: unwatched(tab), now: () => at('2026-12-07T15:00:00Z'), timeZone: ZONE, locks: fakeLocks() });
    const other = await open(home.tab(), '2026-12-07T15:00:00Z');
    const code = await encodeDocument({ version: 1, courses: { theory: { events: [{ id: 'from-code', day: '2026-12-01', at: 1, type: 'end', run, result: 'completed' }] } } });
    // The other tab saves an event this page has not heard of yet, and the restore's own write reads it in.
    const theirs = other.store.record('theory', miss);
    await other.store.settled();
    expect(await store.restore(code)).toEqual({ ok: true, added: 1 });
    expect(store.events('theory').map((event) => event.id)).toEqual(['from-code', theirs.id]);
  });

  it('survives line breaks and spaces picked up on the way', async () => {
    const old = origin();
    const before = await open(old.tab(), '2026-12-07T15:00:00Z');
    before.store.record('theory', miss);
    const code = await before.store.backupCode();
    const wrapped = `  ${code.slice(0, 10)}\n${code.slice(10, 20)} \r\n${code.slice(20)}\n`;
    const { store } = await open(origin().tab(), '2026-12-07T20:00:00Z');
    expect(await store.restore(wrapped)).toEqual({ ok: true, added: 1 });
  });

  it('refuses a code that unpacks to more than the restore limit, and still loads a stored log that large', async () => {
    const big = { version: 1, courses: { theory: { events: [{ id: 'padded', filler: ' '.repeat(RESTORE_LIMIT + 1) }] } } };
    const code = await encodeDocument(big);
    // The code itself is small. Only what it unpacks to is large.
    expect(code.length).toBeLessThan(100_000);

    const home = origin();
    const { store } = await open(home.tab(), '2026-12-07T15:00:00Z');
    expect(await store.restore(code)).toEqual({ ok: false, reason: 'unreadable' });
    expect(await store.restore(' '.repeat(RESTORE_LIMIT + 1))).toEqual({ ok: false, reason: 'unreadable' });
    await store.settled();
    expect(home.writes).toEqual([]);

    // The limit is for pasted text. The store's own text is never called damaged for its size.
    const long = origin();
    long.texts.set(STORAGE_KEY, code);
    const { store: reopened } = await open(long.tab(), '2026-12-07T15:00:00Z');
    expect(reopened.problem()).toBeNull();
    expect(long.texts.has(UNREADABLE_KEY)).toBe(false);
    expect(await idsIn(long.texts.get(STORAGE_KEY))).toEqual(['padded']);
  });

  it('refuses text that is not a code, and a code from a newer build, and changes nothing', async () => {
    const fresh = origin();
    const { store } = await open(fresh.tab(), '2026-12-07T20:00:00Z');
    for (const bad of ['', 'hello', 'rs1.', 'rs1.!!!', 'rs1.AAAA', '{"version":1}', '[]']) expect(await store.restore(bad), bad).toEqual({ ok: false, reason: 'unreadable' });
    const newer = await encodeDocument({ version: 2, courses: { theory: { events: [{ id: 'x' }] } } });
    expect(await store.restore(newer)).toEqual({ ok: false, reason: 'newer-build' });
    expect(store.events('theory')).toEqual([]);
    expect(fresh.texts.has(STORAGE_KEY)).toBe(false);
  });
});

describe('what a merge keeps', () => {
  it('a course this build has never heard of, and an event whose type it does not know', async () => {
    const home = origin();
    const future = { id: 'future', day: '2026-12-06', at: 1, type: 'note', text: 'from a newer build' };
    const elsewhere = { id: 'else', day: '2026-12-06', at: 2, type: 'answer' };
    home.texts.set(STORAGE_KEY, JSON.stringify({ version: 1, courses: { theory: { events: [future] }, rhythm: { events: [elsewhere] } } }));
    const { store } = await open(home.tab(), '2026-12-07T15:00:00Z');
    expect(store.events('theory')).toEqual([]);
    const mine = store.record('theory', miss);
    await store.settled();
    const decoded = await decodeDocument(home.texts.get(STORAGE_KEY) ?? '');
    expect(decoded).toEqual({ kind: 'document', document: { version: 1, courses: { theory: { events: [future, mine] }, rhythm: { events: [elsewhere] } } } });
  });

  it('hands over an event from a run kind this build does not know, so review still counts its miss', async () => {
    const home = origin();
    const duel = { id: 'duel-1', day: '2026-12-06', at: 1, type: 'answer', run: { kind: 'duel', id: 'd1' }, questionId: 'v1:spellChord:C:1', correct: false };
    const duelEnd = { id: 'duel-2', day: '2026-12-06', at: 2, type: 'end', run: { kind: 'duel', id: 'd1' }, result: 'completed' };
    home.texts.set(STORAGE_KEY, JSON.stringify({ version: 1, courses: { theory: { events: [duel, duelEnd] } } }));
    const { store } = await open(home.tab(), '2026-12-07T15:00:00Z');
    expect(store.events('theory')).toEqual([duel, duelEnd]);
    const answers = store.events('theory').filter((event) => event.type === 'answer');
    expect(reviewSchedule(answers, store.today())).toMatchObject([{ questionId: 'v1:spellChord:C:1', dueDay: '2026-12-07' }]);
    // The streak reads by run kind and skips it.
    expect(streakOn(store.events('theory'), store.today()).current).toBe(0);
  });

  it('leaves out a run of a known kind that lacks what the kind carries, and keeps it in the stored text', async () => {
    const home = origin();
    const end = (id: string, run: unknown) => ({ id, day: '2026-12-07', at: 5, type: 'end', run, result: 'completed' });
    const bad = [
      end('no-lesson', { kind: 'lesson', id: 'r', section: '1' }),
      end('no-section', { kind: 'lesson', id: 'r', lesson: 'chord-1' }),
      end('bare-lesson', { kind: 'lesson', id: 'r' }),
      end('bare-checkpoint', { kind: 'checkpoint', id: 'r', section: '1', lesson: '' }),
      end('bare-practice', { kind: 'practice', id: 'r' }),
      end('bare-test', { kind: 'test', id: 'r', section: 7 }),
    ];
    const good = [end('lesson', run), end('warmup', { kind: 'warmup', id: 'w' }), end('review', { kind: 'review', id: 'v' }), end('practice', { kind: 'practice', id: 'p', section: '1' }), end('duel', { kind: 'duel', id: 'd' })];
    home.texts.set(STORAGE_KEY, JSON.stringify({ version: 1, courses: { theory: { events: [...bad, ...good] } } }));
    const { store } = await open(home.tab(), '2026-12-07T15:00:00Z');
    expect(store.events('theory').map((event) => event.id).sort()).toEqual(good.map((event) => event.id).sort());
    // So a lesson run with no lesson earns no day.
    const alone = origin();
    alone.texts.set(STORAGE_KEY, JSON.stringify({ version: 1, courses: { theory: { events: bad } } }));
    const lone = await open(alone.tab(), '2026-12-07T15:00:00Z');
    expect(streakOn(lone.store.events('theory'), lone.store.today()).current).toBe(0);
    store.record('theory', miss);
    await store.settled();
    expect(await idsIn(home.texts.get(STORAGE_KEY))).toEqual(expect.arrayContaining(bad.map((event) => event.id)));
  });

  it('reads a run start with its question list, and leaves out one whose list is not laid out as one', async () => {
    const home = origin();
    const start = (id: string, questions: unknown) => ({ id, day: '2026-12-07', at: 5, type: 'start', run, questions });
    const good = [start('plain', [{ id: 'v1:spellChord:C:1' }, { id: 'v1:nameChord:C:5:see', choices: ['1', '5'] }]), start('empty', [])];
    const bad = [start('none', undefined), start('no-id', [{ choices: ['1'] }]), start('odd-choice', [{ id: 'v1:spellChord:C:1', choices: [5] }]), start('text', 'v1:spellChord:C:1')];
    home.texts.set(STORAGE_KEY, JSON.stringify({ version: 1, courses: { theory: { events: [...good, ...bad] } } }));
    const { store } = await open(home.tab(), '2026-12-07T15:00:00Z');
    expect(store.events('theory').map((event) => event.id).sort()).toEqual(['empty', 'plain']);
    // A start made here is stamped and saved like any event, and nothing reads it as a lesson done.
    const made = store.record('theory', { type: 'start', run, questions: [{ id: 'v1:spellChord:C:5' }] });
    await store.settled();
    expect(await idsIn(home.texts.get(STORAGE_KEY))).toEqual(expect.arrayContaining([made.id, ...bad.map((event) => event.id)]));
    expect(nextLesson(store.events('theory'), { id: '1', lessons: [{ id: 'chord-1' }] })).toBe('chord-1');
    expect(streakOn(store.events('theory'), store.today()).current).toBe(0);
  });

  it('orders a log by day, then clock time, then ID', async () => {
    const home = origin();
    const make = (id: string, day: string, time: number) => ({ id, day, at: time, type: 'answer', run, questionId: 'v1:spellChord:C:1', correct: true });
    const events = [make('c', '2026-12-07', 9), make('b', '2026-12-07', 3), make('a', '2026-12-07', 3), make('z', '2026-12-06', 99)];
    home.texts.set(STORAGE_KEY, JSON.stringify({ version: 1, courses: { theory: { events } } }));
    const { store } = await open(home.tab(), '2026-12-07T15:00:00Z');
    expect(store.events('theory').map((event) => event.id)).toEqual(['z', 'a', 'b', 'c']);
  });
});

describe('a document from a newer build', () => {
  it('is read and never rewritten, and the page says its own events are not being saved', async () => {
    const home = origin();
    const theirs = { id: 'theirs', day: '2026-12-06', at: 1, type: 'end', run, result: 'completed' };
    const text = JSON.stringify({ version: 2, courses: { theory: { events: [theirs] } }, settings: { sound: true } });
    home.texts.set(STORAGE_KEY, text);
    const { store } = await open(home.tab(), '2026-12-07T15:00:00Z');
    expect(store.problem()).toBe('newer-build');
    expect(store.events('theory')).toEqual([theirs]);
    const mine = store.record('theory', miss);
    await store.settled();
    expect(store.events('theory')).toEqual([theirs, mine]);
    expect(home.texts.get(STORAGE_KEY)).toBe(text);
    expect(home.writes).toEqual([]);
  });
});

describe('a newer build\'s text in a layout this build cannot read', () => {
  it.each([
    ['a later prefix', 'rs2.AAAA'],
    ['a later version with its logs laid out another way', '{"version":2,"courses":{"theory":{"events":"packed"}}}'],
  ])('is not treated as damaged: nothing is copied, nothing is written, and the page says so: %s', async (_name, text) => {
    const home = origin();
    home.texts.set(STORAGE_KEY, text);
    const { store } = await open(home.tab(), '2026-12-07T15:00:00Z');
    expect(store.problem()).toBe('newer-build');
    const mine = store.record('theory', miss);
    await store.settled();
    expect(store.events('theory')).toEqual([mine]);
    expect(home.texts.get(STORAGE_KEY)).toBe(text);
    expect(home.texts.has(UNREADABLE_KEY)).toBe(false);
    expect(home.writes).toEqual([]);
    expect(await store.restore(text)).toEqual({ ok: false, reason: 'newer-build' });
  });
});

describe('a browser that cannot decompress', () => {
  it('leaves a compressed document alone and says progress cannot be saved', async () => {
    const home = origin();
    const first = await open(home.tab(), '2026-12-07T15:00:00Z');
    first.store.record('theory', miss);
    await first.store.settled();
    const text = home.texts.get(STORAGE_KEY);

    const old = await open(home.tab(), '2026-12-07T16:00:00Z', { streams: {} });
    expect(old.store.problem()).toBe('write-failed');
    old.store.record('theory', finish);
    await old.store.settled();
    expect(home.texts.get(STORAGE_KEY)).toBe(text);
    expect(home.texts.has(UNREADABLE_KEY)).toBe(false);
  });

  it('writes plain JSON where there is no compression at all, and reads it back', async () => {
    const home = origin();
    const { store } = await open(home.tab(), '2026-12-07T15:00:00Z', { streams: {} });
    const event = store.record('theory', miss);
    await store.settled();
    expect(JSON.parse(home.texts.get(STORAGE_KEY) ?? '')).toEqual({ version: 1, courses: { theory: { events: [event] } } });
    const again = await open(home.tab(), '2026-12-07T16:00:00Z');
    expect(again.store.events('theory')).toEqual([event]);
  });
});

function home(ids: string[]): string[] {
  return [...ids].sort();
}

describe('the support helpers', () => {
  it('list the IDs of a document', () => {
    expect(eventIds({ version: 1, courses: { a: { events: [{ id: 'b' }, { id: 'a' }] }, c: { events: [{ id: 'c' }] } } })).toEqual(['a', 'b', 'c']);
  });
});

describe('what sync sees and hands back', () => {
  it('carries every stored event of every course, one this build can\'t read among them', async () => {
    const home = origin();
    const { store } = await open(home.tab(), '2026-12-07T15:00:00Z');
    const event = store.record('theory', miss);
    const strange = { id: 'from-a-newer-build', type: 'hint', day: '2026-12-07', at: at('2026-12-07T15:00:00Z') };
    expect(await store.merge([{ course: 'theory', event: strange }, { course: 'other', event: { ...strange, id: 'elsewhere' } }])).toBe(2);
    expect(store.carried()).toEqual(expect.arrayContaining([{ course: 'theory', event }, { course: 'theory', event: strange }, { course: 'other', event: { ...strange, id: 'elsewhere' } }]));
    expect(store.carried()).toHaveLength(3);
    // Kept in the stored text, and left out of what the rules read.
    expect(store.events('theory')).toEqual([event]);
    const decoded = await decodeDocument(home.texts.get(STORAGE_KEY) ?? '');
    if (decoded.kind !== 'document') throw new Error('unreadable');
    expect(decoded.document.courses.theory?.events).toHaveLength(2);
  });

  it('merges events from elsewhere by ID, saves them, and counts only the new ones', async () => {
    const elsewhere = origin();
    const there = await open(elsewhere.tab(), '2026-12-07T15:00:00Z');
    there.store.record('theory', miss);
    there.store.record('theory', finish);
    const home = origin();
    const { store } = await open(home.tab(), '2026-12-08T15:00:00Z');
    let told = 0;
    store.subscribe(() => (told += 1));
    expect(await store.merge(there.store.carried())).toBe(2);
    expect(told).toBeGreaterThan(0);
    expect(await store.merge(there.store.carried())).toBe(0);
    expect(store.events('theory').map(({ id }) => id).sort()).toEqual(there.store.events('theory').map(({ id }) => id).sort());
    expect(await idsIn(home.texts.get(STORAGE_KEY))).toHaveLength(2);
  });

  it('tries the save again when handed events it holds only in the page, after a write that failed', async () => {
    const elsewhere = await open(origin().tab(), '2026-12-07T15:00:00Z');
    elsewhere.store.record('theory', miss);
    const home = origin();
    const tab = home.tab();
    const { store } = await open(tab, '2026-12-08T15:00:00Z');
    tab.failWrites = true;
    expect(await store.merge(elsewhere.store.carried())).toBe(1);
    expect(store.problem()).toBe('write-failed');
    tab.failWrites = false;
    expect(await store.merge(elsewhere.store.carried())).toBe(0);
    expect(store.problem()).toBeNull();
    expect(await idsIn(home.texts.get(STORAGE_KEY))).toHaveLength(1);
  });

  it('leaves out an entry with no ID or no course, and never rejects', async () => {
    const { store } = await open(origin().tab(), '2026-12-07T15:00:00Z');
    const junk = [null, 7, { course: '', event: { id: 'a' } }, { course: 'theory', event: { type: 'answer' } }, { course: 'theory' }, { event: { id: 'b' } }] as unknown as Parameters<Store['merge']>[0];
    await expect(store.merge(junk)).resolves.toBe(0);
    expect(store.carried()).toEqual([]);
  });
});


describe('dates from outside the device', () => {
  it('restores any past date, and none more than two days after the real date', async () => {
    const { store } = await open(origin().tab(), '2026-12-08T03:30:00Z');
    const events = ['1970-01-01', '2025-12-31', '2026-01-01', '2026-12-09', '2026-12-10', '2999-12-31'].map((day, i) =>
      ({ ...finish, id: `date-${i}`, day, at: 1 }));
    expect(await store.restore(JSON.stringify({ version: 1, courses: { theory: { events } } }))).toEqual({ ok: true, added: 4 });
    expect(store.events('theory').map((event) => event.day)).toEqual(['1970-01-01', '2025-12-31', '2026-01-01', '2026-12-09']);
  });

  it('unknown courses and unreadable events stay carried but never hold today ahead', async () => {
    const home = origin();
    const odd = { id: 'odd', type: 'future-type', day: '2999-12-31' };
    const foreign = { ...finish, id: 'foreign', day: '2999-12-30', at: 1 };
    home.texts.set(STORAGE_KEY, JSON.stringify({ version: 1, courses: { theory: { events: [odd] }, unknown: { events: [foreign] } } }));
    const { store } = await open(home.tab(), '2026-12-07T17:00:00Z');
    expect(store.today()).toBe('2026-12-07');
    expect(store.carried()).toHaveLength(2);
  });

  it('an event recorded in a course this build does not have never holds today ahead', async () => {
    const { store, clock } = await open(origin().tab(), '2026-12-08T17:00:00Z');
    store.record('other', finish);
    clock.now = Date.parse('2026-12-07T17:00:00Z');
    expect(store.today()).toBe('2026-12-07');
  });
});


describe('event IDs belong to the whole document', () => {
  for (const method of ['restore', 'merge'] as const) {
    it(`${method} keeps an ID already held in another course`, async () => {
      const { store } = await open(origin().tab(), '2026-12-07T17:00:00Z');
      const held = store.record('theory', finish);
      await store.settled();
      const other = { ...held, result: 'failed' };
      const added = method === 'merge'
        ? await store.merge([{ course: 'other', event: other }])
        : await store.restore(JSON.stringify({ version: 1, courses: { other: { events: [other] } } }));
      expect(added).toEqual(method === 'merge' ? 0 : { ok: true, added: 0 });
      expect(store.carried()).toEqual([{ course: 'theory', event: held }]);
    });
  }
});
