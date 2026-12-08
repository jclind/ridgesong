/**
 * A lock that never comes. Chrome 158 was seen to stop handing on the lock after a page
 * that held it was reloaded while another tab waited, and a frozen tab can hold it for as
 * long as it stays frozen. A save waits `lockWait` and then goes ahead under the rules for
 * a browser with no Web Locks.
 */
import { describe, expect, it } from 'vitest';
import type { EventDraft, Run } from '../../src/core/events';
import { STORAGE_KEY } from '../../src/core/storage';
import type { StorageBackend } from '../../src/core/storage';
import { encodeDocument } from '../../src/store/codec';
import { LOCK_WAIT, createStore } from '../../src/store/store';
import type { Locks } from '../../src/store/store';
import { idsIn, origin, tick, unwatched, until } from '../support/origin';

const NOW = Date.parse('2026-12-08T15:00:00Z');
const run: Run = { kind: 'lesson', id: 'run-1', section: '1', lesson: 'chord-1' };
const answer: EventDraft = { type: 'answer', run, questionId: 'v1:spellChord:C:1', correct: true };

/** Locks that queue every request and grant one only when the test says so. */
function stuckLocks() {
  const queue: (() => Promise<unknown>)[] = [];
  let asked = 0;
  const locks: Locks = {
    request: (_name, work) =>
      new Promise((resolve, reject) => {
        asked += 1;
        queue.push(() => work().then(resolve, reject));
      }),
  };
  return { locks, asked: () => asked, waiting: () => queue.length, grant: () => queue.shift()?.() };
}

/** A backend that counts how many times anything was read through it. */
function counting(tab: StorageBackend) {
  let reads = 0;
  const backend: StorageBackend = {
    ...tab,
    read: (key) => {
      reads += 1;
      return tab.read(key);
    },
    keys: (prefix) => {
      reads += 1;
      return tab.keys(prefix);
    },
  };
  return { backend, reads: () => reads };
}

describe('a lock that is not granted', () => {
  it('waits two seconds by default', () => {
    expect(LOCK_WAIT).toBe(2000);
  });

  it('a save goes ahead without the lock after lockWait, and later saves do not ask or wait again', async () => {
    const home = origin();
    const stuck = stuckLocks();
    const store = await createStore({ backend: home.tab(), now: () => NOW, locks: stuck.locks, lockWait: 20 });
    expect(stuck.asked()).toBe(1);
    const first = store.record('theory', answer);
    await store.settled();
    expect(await idsIn(home.texts.get(STORAGE_KEY))).toEqual([first.id]);
    expect(store.problem()).toBeNull();

    const began = performance.now();
    const second = store.record('theory', answer);
    await store.settled();
    expect(await idsIn(home.texts.get(STORAGE_KEY))).toEqual([first.id, second.id].sort());
    // The one request from the start is still waiting. Nothing asked again, so nothing waited again.
    expect(stuck.asked()).toBe(1);
    expect(performance.now() - began).toBeLessThan(15);
  });

  it('the save that gives up on the lock keeps the no-lock rules: it looks again before it writes and gives way to a change', async () => {
    const home = origin();
    const tab = home.tab();
    const stuck = stuckLocks();
    // This page never hears of another tab's write, so only that second look can save the other tab's event.
    const opening = createStore({ backend: unwatched(tab), now: () => NOW, locks: stuck.locks, lockWait: 20 });
    await until(() => stuck.waiting() === 1);
    await stuck.grant();
    const store = await opening;
    const theirs = await encodeDocument({ version: 1, courses: { theory: { events: [{ id: 'theirs', day: '2026-12-08', at: NOW, type: 'end', run, result: 'completed' }] } } });

    // From here the lock is never granted. This save asks, waits, and goes ahead.
    tab.holdReads = true;
    const mine = store.record('theory', answer);
    await until(() => tab.waiting() === 1);
    expect(stuck.asked()).toBe(2);
    // It has read the empty store. Another tab saves while this one compresses.
    tab.holdReads = false;
    tab.release();
    home.texts.set(STORAGE_KEY, theirs);
    await store.settled();
    expect(await idsIn(home.texts.get(STORAGE_KEY))).toEqual([mine.id, 'theirs'].sort());
    for (const write of home.writes) expect(await idsIn(write.text)).toContain('theirs');
  });

  it('a page that holds the lock still looks again before it writes, because a tab that stopped waiting may have written', async () => {
    const home = origin();
    const tab = home.tab();
    const stuck = stuckLocks();
    // This page never hears of another tab's write, so only that second look can save the other tab's event.
    const opening = createStore({ backend: unwatched(tab), now: () => NOW, locks: stuck.locks, lockWait: 5000 });
    await until(() => stuck.waiting() === 1);
    await stuck.grant();
    const store = await opening;
    const theirs = await encodeDocument({ version: 1, courses: { theory: { events: [{ id: 'theirs', day: '2026-12-08', at: NOW, type: 'end', run, result: 'completed' }] } } });

    tab.holdReads = true;
    const mine = store.record('theory', answer);
    await until(() => stuck.waiting() === 1);
    // This page is given the lock and reads the empty store. Then it is frozen, as a page kept for the back button is.
    const granted = stuck.grant();
    await until(() => tab.waiting() === 1);
    tab.holdReads = false;
    tab.release();
    // Another tab gave up on the lock, saved, cleared its journal, and closed.
    home.texts.set(STORAGE_KEY, theirs);
    await granted;
    // It gave way, and asks for the lock again to merge what it found.
    await until(() => stuck.waiting() === 1);
    await stuck.grant();
    await store.settled();
    expect(await idsIn(home.texts.get(STORAGE_KEY))).toEqual([mine.id, 'theirs'].sort());
    for (const write of home.writes) expect(await idsIn(write.text)).toContain('theirs');
  });

  it('a page that holds the lock does not write over what a newer build saved while it was frozen', async () => {
    const home = origin();
    const tab = home.tab();
    const stuck = stuckLocks();
    const opening = createStore({ backend: unwatched(tab), now: () => NOW, locks: stuck.locks, lockWait: 5000 });
    await until(() => stuck.waiting() === 1);
    await stuck.grant();
    const store = await opening;
    const newer = await encodeDocument({ version: 2, courses: { theory: { events: [{ id: 'theirs', day: '2026-12-08', at: NOW, type: 'end', run, result: 'completed' }] } } });

    tab.holdReads = true;
    const mine = store.record('theory', answer);
    await until(() => stuck.waiting() === 1);
    const granted = stuck.grant();
    await until(() => tab.waiting() === 1);
    tab.holdReads = false;
    tab.release();
    home.texts.set(STORAGE_KEY, newer);
    await granted;
    // It gave way, and asks for the lock again to merge what it found.
    await until(() => stuck.waiting() === 1);
    await stuck.grant();
    await store.settled();
    expect(home.texts.get(STORAGE_KEY)).toBe(newer);
    expect(home.writes).toHaveLength(0);
    expect(store.problem()).toBe('newer-build');
    // The answer is still on screen and still in the journal, for the newer build to pick up.
    expect(store.events('theory').map((event) => event.id)).toContain(mine.id);
    expect(home.journal.filter((entry) => entry.did === 'remove')).toHaveLength(0);
  });

  it('a request granted long after it was given up on runs nothing, and the next save uses the lock again', async () => {
    const home = origin();
    const stuck = stuckLocks();
    const counted = counting(home.tab());
    const store = await createStore({ backend: counted.backend, now: () => NOW, locks: stuck.locks, lockWait: 20 });
    const first = store.record('theory', answer);
    await store.settled();
    const before = counted.reads();

    // The browser finally grants the old request. Nothing is read and nothing is written.
    await stuck.grant();
    await tick();
    expect(counted.reads()).toBe(before);
    expect(stuck.waiting()).toBe(0);

    const second = store.record('theory', answer);
    await until(() => stuck.asked() === 2);
    // The save is waiting for the lock again, and takes it when it is granted, well inside lockWait.
    expect(await idsIn(home.texts.get(STORAGE_KEY))).toEqual([first.id]);
    await stuck.grant();
    await store.settled();
    expect(await idsIn(home.texts.get(STORAGE_KEY))).toEqual([first.id, second.id].sort());
  });

  it('a lock granted in time is held for the whole pass, and the timer does nothing afterward', async () => {
    const home = origin();
    const stuck = stuckLocks();
    const counted = counting(home.tab());
    const opening = createStore({ backend: counted.backend, now: () => NOW, locks: stuck.locks, lockWait: 30 });
    await until(() => stuck.waiting() === 1);
    await stuck.grant();
    const store = await opening;
    const event = store.record('theory', answer);
    await until(() => stuck.waiting() === 1);
    await stuck.grant();
    await store.settled();
    const after = counted.reads();
    await new Promise((resolve) => setTimeout(resolve, 60));
    // No second pass ran when the timers came due.
    expect(counted.reads()).toBe(after);
    expect(home.writes).toHaveLength(1);
    expect(await idsIn(home.texts.get(STORAGE_KEY))).toEqual([event.id]);
    expect(stuck.asked()).toBe(2);
  });

  it('a lock that refuses the request is a failed save, and the event stays in the journal', async () => {
    for (const refuse of [() => Promise.reject(new Error('not allowed')), () => { throw new Error('not allowed'); }]) {
      const home = origin();
      const store = await createStore({ backend: home.tab(), now: () => NOW, locks: { request: refuse }, lockWait: 20 });
      expect(store.problem()).toBe('write-failed');
      const event = store.record('theory', answer);
      await store.settled();
      expect(store.events('theory')).toEqual([event]);
      expect(home.texts.has(STORAGE_KEY)).toBe(false);
      expect([...home.texts.keys()]).toHaveLength(1);
    }
  });
});
