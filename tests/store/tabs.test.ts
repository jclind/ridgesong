import { describe, expect, it } from 'vitest';
import type { EventDraft, Run } from '../../src/core/events';
import { STORAGE_KEY } from '../../src/core/storage';
import { createStore } from '../../src/store/store';
import type { Locks } from '../../src/store/store';
import { fakeLocks, idsIn, origin, tick, until } from '../support/origin';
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
    const eventA = storeA.record('theory', draft);
    const eventB = storeB.record('theory', draft);
    // Both tabs have read the empty store. Neither has written.
    await until(() => tabA.waiting() === 1 && tabB.waiting() === 1);
    expect(home.writes).toEqual([]);
    tabA.holdReads = false;
    tabB.holdReads = false;
    tabA.release();
    await until(() => home.writes.length === 1);
    tabB.release();
    await until(() => home.writes.length >= 2);

    // The interleaving did its damage: tab B wrote over tab A's event.
    expect(await idsIn(home.writes[0]?.text)).toEqual([eventA.id]);
    expect(await idsIn(home.writes[1]?.text)).toEqual([eventB.id]);

    // Tab A hears the write, sees its event is gone, and puts it back with tab B's beside it.
    await quiet(storeA, storeB);
    expect(await idsIn(home.texts.get(STORAGE_KEY))).toEqual([eventA.id, eventB.id].sort());
    expect(storeA.events('theory').map((event) => event.id).sort()).toEqual([eventA.id, eventB.id].sort());
    expect(storeB.events('theory').map((event) => event.id).sort()).toEqual([eventA.id, eventB.id].sort());
  });

  it('without Web Locks, an overwritten event also returns at that tab\'s next write, with no storage event to prompt it', async () => {
    const home = origin();
    const tabA = home.tab();
    const storeA = await open({ read: tabA.read, write: tabA.write }, null);
    const eventA = storeA.record('theory', draft);
    await storeA.settled();

    // Another writer replaces the text, and this tab is never told.
    const tabB = home.tab();
    const storeB = await open({ read: () => Promise.resolve(null), write: tabB.write }, null);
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
