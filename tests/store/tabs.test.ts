import { describe, expect, it } from 'vitest';
import type { EventDraft, Run } from '../../src/core/events';
import { STORAGE_KEY, STORAGE_VERSION } from '../../src/core/storage';
import { encodeDocument } from '../../src/store/codec';
import type { StoredEvent } from '../../src/store/document';
import { createStore } from '../../src/store/store';
import type { Locks } from '../../src/store/store';
import { fakeLocks, idsIn, origin, tick, unwatched, until } from '../support/origin';
import type { StorageBackend } from '../../src/core/storage';

const run: Run = { kind: 'lesson', id: 'run-1', section: '1', lesson: 'chord-1' };
const draft: EventDraft = { type: 'answer', run, questionId: 'v1:spellChord:C:1', correct: true };
const open = (tab: StorageBackend, locks: Locks | null) => createStore({ backend: tab, now: () => Date.parse('2026-12-07T15:00:00Z'), timeZone: 'America/New_York', locks });

/** Lets every `storage` event and every write it starts run out. */
async function quiet(...stores: { settled(): Promise<void> }[]): Promise<void> {
  for (let round = 0; round < 5; round++) {
    await tick();
    for (const store of stores) await store.settled();
  }
}

describe('two tabs', () => {
  it('with Web Locks, a read, merge, and write runs whole: the bad interleaving cannot happen and no event is lost', async () => {
    const home = origin();
    const locks = fakeLocks();
    const [tabA, tabB] = [home.tab(), home.tab()];
    const [storeA, storeB] = [await open(tabA, locks), await open(tabB, locks)];

    // Try for the bad interleaving: hold every read, so that both tabs would read before either writes.
    tabA.holdReads = true;
    tabB.holdReads = true;
    const eventA = storeA.record('theory', draft);
    const eventB = storeB.record('theory', draft);
    await until(() => tabA.waiting() + tabB.waiting() > 0);
    await tick();
    // Only the tab holding the lock has read. The other is still waiting for the lock, not for its read.
    expect(tabA.waiting() + tabB.waiting()).toBe(1);

    tabA.holdReads = false;
    tabB.holdReads = false;
    tabA.release();
    tabB.release();
    await quiet(storeA, storeB);

    const stored = await idsIn(home.texts.get(STORAGE_KEY));
    expect(stored).toEqual([eventA.id, eventB.id].sort());
    // No write ever dropped an event an earlier write held.
    let before: string[] = [];
    for (const write of home.writes) {
      const now = await idsIn(write.text);
      expect(now).toEqual(expect.arrayContaining(before));
      before = now;
    }
  });

  it('without Web Locks, the bad interleaving is run on purpose, both tabs read and then both write, and no event is lost', async () => {
    const home = origin();
    const [tabA, tabB] = [home.tab(), home.tab()];
    const [storeA, storeB] = [await open(tabA, null), await open(tabB, null)];

    tabA.holdReads = true;
    tabB.holdReads = true;
    // Tab B goes first and looks through the journal before tab A has recorded anything,
    // so it never learns of tab A's event. Recorded the other way round, each tab finds
    // the other's event in the journal and the order below does no damage: the next test.
    const eventB = storeB.record('theory', draft);
    await until(() => tabB.waiting() === 1);
    const eventA = storeA.record('theory', draft);
    // Tab A is reading tab B's journal entry. Let it, and hold its read of the document.
    await until(() => tabA.waiting() === 1);
    tabA.release();
    // Both tabs have read the empty store. Neither has written.
    await until(() => tabA.waiting() === 1 && tabB.waiting() === 1);
    expect(home.writes).toEqual([]);
    // Each looks once more just before it writes. Hold those reads too, so both still see nothing.
    tabA.release();
    tabB.release();
    await until(() => tabA.waiting() === 1 && tabB.waiting() === 1);
    expect(home.writes).toEqual([]);
    tabA.holdReads = false;
    tabB.holdReads = false;
    tabA.release();
    await until(() => home.writes.length === 1);
    tabB.release();
    await until(() => home.writes.length >= 2);

    // The interleaving did its damage: tab B wrote over tab A's event. Tab A's save was
    // confirmed before that, so the event's journal entry is gone too.
    expect(await idsIn(home.writes[0]?.text)).toEqual([eventA.id, eventB.id].sort());
    expect(await idsIn(home.writes[1]?.text)).toEqual([eventB.id]);

    // Tab A hears the write, sees its event is gone, and puts it back with tab B's beside it.
    await quiet(storeA, storeB);
    expect(await idsIn(home.texts.get(STORAGE_KEY))).toEqual([eventA.id, eventB.id].sort());
    expect(storeA.events('theory').map((event) => event.id).sort()).toEqual([eventA.id, eventB.id].sort());
    expect(storeB.events('theory').map((event) => event.id).sort()).toEqual([eventA.id, eventB.id].sort());
  });

  it('without Web Locks, a write gives way when the stored text changed while it was being compressed, so the common interleaving does no damage', async () => {
    const home = origin();
    const [tabA, tabB] = [home.tab(), home.tab()];
    const [storeA, storeB] = [await open(tabA, null), await open(tabB, null)];

    tabA.holdReads = true;
    tabB.holdReads = true;
    const eventA = storeA.record('theory', draft);
    const eventB = storeB.record('theory', draft);
    await until(() => tabA.waiting() === 1 && tabB.waiting() === 1);
    // Both have read the empty store. From here every read is answered as it stands.
    tabA.holdReads = false;
    tabB.holdReads = false;
    tabA.release();
    await until(() => home.writes.length === 1);
    tabB.release();
    await quiet(storeA, storeB);

    expect(await idsIn(home.texts.get(STORAGE_KEY))).toEqual([eventA.id, eventB.id].sort());
    // Tab B saw tab A's text before it wrote, and merged. No write dropped an event an earlier one held.
    let before: string[] = [];
    for (const write of home.writes) {
      const now = await idsIn(write.text);
      expect(now).toEqual(expect.arrayContaining(before));
      before = now;
    }
  });

  it('without Web Locks, an event survives when the tab that wrote it closes before it is written over: the other tab took it from what it heard', async () => {
    const home = origin();
    const [tabA, tabB] = [home.tab(), home.tab()];
    // Tab A never hears of anything and is never touched again after its one write, as if it had closed.
    const storeA = await open(unwatched(tabA), null);
    const storeB = await open(tabB, null);

    tabA.holdReads = true;
    tabB.holdReads = true;
    // Tab B looks through the journal before tab A records, as in the test above.
    const eventB = storeB.record('theory', draft);
    await until(() => tabB.waiting() === 1);
    const eventA = storeA.record('theory', draft);
    await until(() => tabA.waiting() === 1);
    tabA.release();
    await until(() => tabA.waiting() === 1 && tabB.waiting() === 1);
    tabA.release();
    tabB.release();
    // Both have looked a second time and still seen nothing.
    await until(() => tabA.waiting() === 1 && tabB.waiting() === 1);
    tabA.holdReads = false;
    tabB.holdReads = false;
    tabA.release();
    await until(() => home.writes.length === 1);
    tabB.release();
    await until(() => home.writes.length >= 2);
    // Tab B wrote over tab A's event, tab A is gone, and so is the event's journal entry.
    expect(await idsIn(home.writes[1]?.text)).toEqual([eventB.id]);
    expect([...home.texts.keys()]).toEqual([STORAGE_KEY]);

    await quiet(storeB);
    expect(await idsIn(home.texts.get(STORAGE_KEY))).toEqual([eventA.id, eventB.id].sort());
    expect(storeB.events('theory').map((event) => event.id).sort()).toEqual([eventA.id, eventB.id].sort());
  });

  it('without Web Locks, a newer build\'s text that appears between this tab\'s read and its write is left alone', async () => {
    const home = origin();
    const tab = home.tab();
    const store = await open(tab, null);
    tab.holdReads = true;
    store.record('theory', draft);
    await until(() => tab.waiting() === 1);
    // The tab has read an empty store. A newer build now saves, in a layout this build can't read.
    home.texts.set(STORAGE_KEY, 'rs2.AAAA');
    tab.holdReads = false;
    tab.release();
    await quiet(store);

    expect(home.texts.get(STORAGE_KEY)).toBe('rs2.AAAA');
    expect(home.writes).toEqual([]);
    expect(store.problem()).toBe('newer-build');
  });

  it('without Web Locks, only give-ways in a row count toward writing anyway: five that each ended with nothing left to write do not use the allowance up', async () => {
    const home = origin();
    const tab = home.tab();
    const store = await open(tab, null);
    const textOf = (events: readonly { id: string }[]) => encodeDocument({ version: STORAGE_VERSION, courses: { theory: { events: events as StoredEvent[] } } });

    // Five times over: while this tab compresses, someone else stores a text that already holds everything the tab knows.
    for (let round = 0; round < 5; round++) {
      tab.holdReads = true;
      store.record('theory', draft);
      await until(() => tab.waiting() === 1);
      home.texts.set(STORAGE_KEY, await textOf(store.events('theory')));
      tab.holdReads = false;
      tab.release();
      await quiet(store);
    }
    // Each write gave way, and the pass after it found nothing to write.
    expect(home.writes).toEqual([]);

    // Now a real clash: another tab stores an event this tab has never seen, while this tab compresses.
    const elsewhere = await open(origin().tab(), null);
    const theirs = elsewhere.record('theory', draft);
    tab.holdReads = true;
    const mine = store.record('theory', draft);
    await until(() => tab.waiting() === 1);
    const others = store.events('theory').filter((event) => event.id !== mine.id);
    home.texts.set(STORAGE_KEY, await textOf([...others, theirs]));
    tab.holdReads = false;
    tab.release();
    await quiet(store);

    // The write gave way once more, so their event was merged and not written over.
    for (const write of home.writes) expect(await idsIn(write.text)).toContain(theirs.id);
    expect(await idsIn(home.texts.get(STORAGE_KEY))).toEqual(expect.arrayContaining([mine.id, theirs.id]));
    expect(await idsIn(home.texts.get(STORAGE_KEY))).toHaveLength(7);
  });

  it('without Web Locks, an overwritten event also returns at that tab\'s next write, with no storage event to prompt it', async () => {
    const home = origin();
    const tabA = home.tab();
    const storeA = await open(unwatched(tabA), null);
    const eventA = storeA.record('theory', draft);
    await storeA.settled();

    // Another writer replaces the text, and this tab is never told.
    const tabB = home.tab();
    const storeB = await open({ ...unwatched(tabB), read: () => Promise.resolve(null) }, null);
    const eventB = storeB.record('theory', draft);
    await storeB.settled();
    expect(await idsIn(home.texts.get(STORAGE_KEY))).toEqual([eventB.id]);

    const next = storeA.record('theory', draft);
    await storeA.settled();
    expect(await idsIn(home.texts.get(STORAGE_KEY))).toEqual([eventA.id, eventB.id, next.id].sort());
  });

  it('a tab shows what another tab recorded, and tells its subscribers', async () => {
    const home = origin();
    const locks = fakeLocks();
    const [storeA, storeB] = [await open(home.tab(), locks), await open(home.tab(), locks)];
    let heard = 0;
    storeB.subscribe(() => (heard += 1));
    const eventA = storeA.record('theory', draft);
    await quiet(storeA, storeB);
    expect(storeB.events('theory')).toEqual([eventA]);
    expect(heard).toBeGreaterThan(0);
    // Reading another tab's write starts no write of its own when nothing is missing.
    expect(home.writes).toHaveLength(1);
  });

  it('twenty events from each of two tabs all reach storage, with locks and without', async () => {
    for (const locks of [fakeLocks(), null]) {
      const home = origin();
      const [storeA, storeB] = [await open(home.tab(), locks), await open(home.tab(), locks)];
      const ids: string[] = [];
      for (let index = 0; index < 20; index++) {
        ids.push(storeA.record('theory', draft).id, storeB.record('theory', draft).id);
        if (index % 3 === 0) await tick();
      }
      await quiet(storeA, storeB);
      expect(await idsIn(home.texts.get(STORAGE_KEY))).toEqual(ids.sort());
    }
  });
});


it('settles when two tabs already hold the same event ID under different courses', async () => {
  const home = origin();
  const text = (course: string) => JSON.stringify({ version: 1, courses: { [course]: { events: [{
    ...draft, id: 'shared', day: '2026-12-07', at: Date.parse('2026-12-07T15:00:00Z'),
  }] } } });
  const a = text('theory'), b = text('other');
  const tabA = home.tab(), tabB = home.tab();
  let writes = 0;
  const bounded = (tab: StorageBackend): StorageBackend => ({ ...tab, write(key, value) {
    if (key === STORAGE_KEY && ++writes > 8) return Promise.reject(new Error('tabs did not settle'));
    return tab.write(key, value);
  } });
  home.texts.set(STORAGE_KEY, a);
  const storeA = await open(bounded(tabA), null);
  home.texts.set(STORAGE_KEY, b);
  const storeB = await open(bounded(tabB), null);
  await tabA.write(STORAGE_KEY, a);
  await quiet(storeA, storeB);
  expect(writes).toBe(0);
  expect(storeA.problem()).toBeNull();
  expect(storeB.problem()).toBeNull();
  expect(await idsIn(home.texts.get(STORAGE_KEY))).toEqual(['shared']);
  expect(storeA.carried().map(({ event }) => event.id)).toEqual(['shared']);
  expect(storeB.carried().map(({ event }) => event.id)).toEqual(['shared']);
});
