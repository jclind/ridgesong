/**
 * Cases two outside adversarial runs found on 2026-12-22: a newer build's text that only
 * `watch` or the last read saw, a past failure hiding a newer build, a mistyped prefix, a
 * backup code after a newer build's text is gone, and an edited code whose days or times no
 * phone could give.
 */
import { describe, expect, it } from 'vitest';
import type { EventDraft, Run } from '../../src/core/events';
import { JOURNAL_PREFIX, STORAGE_KEY } from '../../src/core/storage';
import type { StorageBackend } from '../../src/core/storage';
import { decodeDocument, encodeDocument } from '../../src/store/codec';
import { createStore } from '../../src/store/store';
import { automaticMinute, POLICY, streakOn } from '../../src/progress';
import { reviewSchedule } from '../../src/engine';
import { origin } from '../support/origin';

const now = () => Date.parse('2026-12-22T15:00:00Z');
const run: Run = { kind: 'lesson', id: 'run-1', section: '1', lesson: 'chord-1' };
const miss: EventDraft = { type: 'answer', run, questionId: 'v1:spellChord:C:1', correct: false };
const open = (backend: StorageBackend) => createStore({ backend, now, timeZone: 'UTC', locks: null });

describe('a newer build\'s text', () => {
  it('handed over by watch is left alone even when the key reads an older document, and the page\'s events wait in the journal', async () => {
    const home = origin();
    const older = await encodeDocument({ version: 1, courses: { theory: { events: [] } } });
    home.texts.set(STORAGE_KEY, older);
    const tab = home.tab();
    const backend: StorageBackend = { ...tab, watch: (_key, changed) => (changed('rs2.AAAA'), () => {}) };
    const store = await open(backend);
    expect(store.problem()).toBe('newer-build');
    const mine = store.record('theory', miss);
    await store.settled();
    expect(home.texts.get(STORAGE_KEY)).toBe(older);
    expect(home.texts.has(JOURNAL_PREFIX + mine.id)).toBe(true);
  });

  it('that appears during a sixth clash in a row is not written over', async () => {
    const home = origin();
    const tab = home.tab();
    const other = home.tab();
    let compressions = 0;
    class Clashing extends CompressionStream {
      constructor(format: CompressionFormat) {
        super(format);
        compressions += 1;
        // Another tab writes while each compression runs. The sixth is a newer build.
        void other.write(STORAGE_KEY, compressions === 6 ? 'rs2.AAAA' : JSON.stringify({ version: 1, courses: { theory: { events: [{ id: `other-${compressions}` }] } } }));
      }
    }
    const store = await createStore({ backend: tab, now, timeZone: 'UTC', locks: null, streams: { CompressionStream: Clashing, DecompressionStream } });
    const mine = store.record('theory', miss);
    await store.settled();
    expect(compressions).toBe(6);
    expect(home.texts.get(STORAGE_KEY)).toBe('rs2.AAAA');
    expect(store.problem()).toBe('newer-build');
    expect(home.texts.has(JOURNAL_PREFIX + mine.id)).toBe(true);
  });

  it('read after a failed write is what the page reports, not the old failure', async () => {
    const home = origin();
    const tab = home.tab();
    const store = await open(tab);
    tab.failWrites = true;
    store.record('theory', miss);
    await store.settled();
    expect(store.problem()).toBe('write-failed');
    tab.failWrites = false;
    home.texts.set(STORAGE_KEY, 'rs2.AAAA');
    store.record('theory', miss);
    await store.settled();
    expect(store.problem()).toBe('newer-build');
  });

  it('once gone, leaves a backup code this build can restore', async () => {
    const home = origin();
    home.texts.set(STORAGE_KEY, JSON.stringify({ version: 2, courses: { theory: { events: [] } } }));
    const store = await open(home.tab());
    expect(store.problem()).toBe('newer-build');
    home.texts.delete(STORAGE_KEY);
    store.record('theory', miss);
    await store.settled();
    expect(store.problem()).toBe(null);
    const code = await store.backupCode();
    const fresh = await open(origin().tab());
    expect(await fresh.restore(code)).toEqual({ ok: true, added: 1 });
  });
});

describe('compressed text this browser cannot open', () => {
  it('handed over by watch is never written over, though the key reads a document it can open', async () => {
    const home = origin();
    const plain = JSON.stringify({ version: 1, courses: { theory: { events: [] } } });
    home.texts.set(STORAGE_KEY, plain);
    const sealed = await encodeDocument({ version: 1, courses: { theory: { events: [{ id: 'a', day: '2026-12-21', at: 1, type: 'end', run, result: 'completed' }] } } });
    const tab = home.tab();
    const backend: StorageBackend = { ...tab, watch: (_key, changed) => (changed(sealed), () => {}) };
    const store = await createStore({ backend, now, timeZone: 'UTC', locks: null, streams: {} });
    store.record('theory', miss);
    await store.settled();
    expect(store.problem()).toBe('write-failed');
    expect(home.texts.get(STORAGE_KEY)).toBe(plain);
  });
});

describe('a pasted code', () => {
  it('with the prefix rs0. or rs01. is no code, not a newer build\'s', async () => {
    expect((await decodeDocument('rs0.AAAA')).kind).toBe('unreadable');
    expect((await decodeDocument('rs01.AAAA')).kind).toBe('unreadable');
    expect((await decodeDocument('rs2.AAAA')).kind).toBe('newer-build');
  });

  it('with days and times no phone could give is carried but never counted, so the rules still run and today stays today', async () => {
    const lesson = (id: string, day: string, at: number) => ({ id, day, at, type: 'end', run: { kind: 'lesson', id: `run-${id}`, section: '1', lesson: 'chord-1' }, result: 'completed' });
    const answer = (id: string, day: string) => ({ id, day, at: 1, type: 'answer', run: { kind: 'lesson', id: `run-${id}`, section: '1', lesson: 'chord-1' }, questionId: 'v1:spellChord:C:1', correct: false });
    const edited = [
      lesson('far', '9999-12-31', 1),
      lesson('old', '0100-01-01', 1),
      answer('due', '9999-10-29'),
      ...Array.from({ length: 8 }, (_, n) => lesson(`huge-${n}`, `2026-12-${String(10 + n).padStart(2, '0')}`, n % 2 ? 1e300 : -1e20)),
    ];
    const store = await open(origin().tab());
    const code = await encodeDocument({ version: 1, courses: { theory: { events: edited } } });
    expect(await store.restore(code)).toEqual({ ok: true, added: edited.length });
    expect(store.today()).toBe('2026-12-22');
    const events = store.events('theory');
    expect(events).toEqual([]);
    expect(() => streakOn(events, store.today())).not.toThrow();
    expect(() => reviewSchedule([], store.today())).not.toThrow();
    expect(() => automaticMinute(events, POLICY, 'UTC')).not.toThrow();
    // Carried: an older build reading the same text keeps them, as it keeps anything it doesn't count.
    expect(await decodeDocument(await store.backupCode())).toMatchObject({ kind: 'document', document: { courses: { theory: { events: expect.arrayContaining([expect.objectContaining({ id: 'far' })]) } } } });
  });
});
