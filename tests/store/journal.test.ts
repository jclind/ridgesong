/**
 * The journal: each event is stored on its own, uncompressed, before `record` returns, and
 * leaves only after a save of the document that holds it is confirmed. A page can die at
 * any point and the next one loses nothing and counts nothing twice.
 */
import { describe, expect, it } from 'vitest';
import type { EventDraft, Run } from '../../src/core/events';
import { JOURNAL_PREFIX, STORAGE_KEY } from '../../src/core/storage';
import type { StorageBackend, Store } from '../../src/core/storage';
import { encodeDocument } from '../../src/store/codec';
import { createStore } from '../../src/store/store';
import type { Locks } from '../../src/store/store';
import { fakeLocks, idsIn, origin, tick, until } from '../support/origin';
import type { Origin } from '../support/origin';

const ZONE = 'America/New_York';
const NOW = Date.parse('2026-12-08T15:00:00Z');
const run: Run = { kind: 'lesson', id: 'run-1', section: '1', lesson: 'chord-1' };
const answer: EventDraft = { type: 'answer', run, questionId: 'v1:spellChord:C:1', correct: true };
const finish: EventDraft = { type: 'end', run, result: 'completed' };

const open = (backend: StorageBackend, locks: Locks | null = fakeLocks()): Promise<Store> => createStore({ backend, now: () => NOW, timeZone: ZONE, locks });
const journalKeys = (home: Origin) => [...home.texts.keys()].filter((key) => key.startsWith(JOURNAL_PREFIX)).sort();
const keyOf = (event: { id: string }) => JOURNAL_PREFIX + event.id;
const ids = (store: Store) => store.events('theory').map((event) => event.id).sort();

/** A tab whose saves of the document never land, as if the page died while compressing. Everything else works. */
function diesBeforeSaving(home: Origin): StorageBackend {
  const tab = home.tab();
  return { ...tab, write: (key, text) => (key === STORAGE_KEY ? new Promise<void>(() => {}) : tab.write(key, text)) };
}

/**
 * Web Locks for a page that dies. The browser frees a dead page's lock, so `die` frees
 * this one even though the work inside it never finishes.
 */
function mortal(shared: Locks | null): { locks: Locks | null; die: () => void } {
  let die = () => {};
  const dead = new Promise<never>((_resolve, reject) => (die = () => reject(new Error('the page is gone'))));
  dead.catch(() => undefined);
  return { locks: shared && { request: (name, run) => shared.request(name, () => Promise.race([run(), dead])) }, die: () => die() };
}

/** A tab that keeps one list of what it did to storage, in order. Saves of the document wait while `hold` is true. */
function recorded(home: Origin) {
  const tab = home.tab();
  const did: string[] = [];
  const waiting: (() => void)[] = [];
  const state = { hold: false };
  const backend: StorageBackend = {
    ...tab,
    write(key, text) {
      if (key !== STORAGE_KEY) {
        did.push(`journal ${key.slice(JOURNAL_PREFIX.length)}`);
        return tab.write(key, text);
      }
      const land = async () => {
        await tab.write(key, text);
        did.push(`save ${(await idsIn(text)).join(',')}`);
      };
      if (!state.hold) return land();
      return new Promise((resolve, reject) => waiting.push(() => void land().then(resolve, reject)));
    },
    async remove(key) {
      await tab.remove(key);
      did.push(`clear ${key.slice(JOURNAL_PREFIX.length)}`);
    },
  };
  return { backend, did, state, held: () => waiting.length, release: () => waiting.splice(0).forEach((go) => go()) };
}

describe('the journal', () => {
  it('holds an event before record returns, alone and as plain JSON, while the document is still unwritten', async () => {
    const home = origin();
    const store = await open(home.tab());
    const event = store.record('theory', answer);
    // Nothing has been awaited since the tap.
    expect(journalKeys(home)).toEqual([keyOf(event)]);
    expect(JSON.parse(home.texts.get(keyOf(event)) ?? '')).toEqual({ version: 1, course: 'theory', event });
    expect(home.writes).toEqual([]);
    await store.settled();
  });

  it('a page that dies between the answer and the save loses nothing: the next page finds the event and saves it', async () => {
    const home = origin();
    const dying = await open(diesBeforeSaving(home));
    const [first, last] = [dying.record('theory', answer), dying.record('theory', finish)];
    await tick();
    // The page is gone. The document was never written.
    expect(home.texts.has(STORAGE_KEY)).toBe(false);

    const next = await open(home.tab());
    expect(next.events('theory')).toHaveLength(2);
    expect(next.events('theory')).toEqual(expect.arrayContaining([first, last]));
    expect(next.problem()).toBeNull();
    expect(await idsIn(home.texts.get(STORAGE_KEY))).toEqual([first.id, last.id].sort());
    expect(journalKeys(home)).toEqual([]);
  });

  it('keeps an entry until the save that holds its event is confirmed, and clears it after', async () => {
    const home = origin();
    const tab = recorded(home);
    const store = await open(tab.backend);
    tab.state.hold = true;
    const event = store.record('theory', answer);
    await until(() => tab.held() === 1);
    // The save is on its way and not confirmed. The entry is still there.
    expect(journalKeys(home)).toEqual([keyOf(event)]);
    tab.state.hold = false;
    tab.release();
    await store.settled();
    expect(tab.did).toEqual([`journal ${event.id}`, `save ${event.id}`, `clear ${event.id}`]);
    expect([...home.texts.keys()]).toEqual([STORAGE_KEY]);
  });

  it('a save that fails leaves the entry, and a reload still has the event', async () => {
    const home = origin();
    const tab = home.tab();
    const failing: StorageBackend = { ...tab, write: (key, text) => (key === STORAGE_KEY ? Promise.reject(new Error('storage full')) : tab.write(key, text)) };
    const store = await open(failing);
    const event = store.record('theory', answer);
    await store.settled();
    expect(store.problem()).toBe('write-failed');
    expect(journalKeys(home)).toEqual([keyOf(event)]);

    const next = await open(home.tab());
    expect(ids(next)).toEqual([event.id]);
    expect(await idsIn(home.texts.get(STORAGE_KEY))).toEqual([event.id]);
    expect(journalKeys(home)).toEqual([]);
  });

  it('a page that dies after the save and before the journal is cleared counts nothing twice', async () => {
    const home = origin();
    const tab = home.tab();
    const diesBeforeClearing: StorageBackend = { ...tab, remove: () => new Promise<void>(() => {}) };
    const dying = await open(diesBeforeClearing);
    const event = dying.record('theory', answer);
    await until(() => home.writes.length === 1);
    // Saved, and the entry is still in the journal.
    expect(await idsIn(home.texts.get(STORAGE_KEY))).toEqual([event.id]);
    expect(journalKeys(home)).toEqual([keyOf(event)]);

    const next = await open(home.tab());
    expect(next.events('theory')).toEqual([event]);
    expect(await idsIn(home.texts.get(STORAGE_KEY))).toEqual([event.id]);
    // The document already held the event, so nothing was written. The entry was cleared.
    expect(home.writes).toHaveLength(1);
    expect(journalKeys(home)).toEqual([]);
  });

  it('an event recorded while a save is in flight keeps its entry until a later save holds it', async () => {
    const home = origin();
    const tab = recorded(home);
    const store = await open(tab.backend);
    tab.state.hold = true;
    const first = store.record('theory', answer);
    await until(() => tab.held() === 1);
    // The first save is compressed and waiting to land. It does not hold this event.
    const second = store.record('theory', finish);
    tab.release();
    await until(() => tab.did.includes(`clear ${first.id}`));
    expect(journalKeys(home)).toEqual([keyOf(second)]);
    await until(() => tab.held() === 1);
    tab.state.hold = false;
    tab.release();
    await store.settled();
    expect(tab.did).toEqual([`journal ${first.id}`, `journal ${second.id}`, `save ${first.id}`, `clear ${first.id}`, `save ${[first.id, second.id].sort().join(',')}`, `clear ${second.id}`]);
  });

  it('a removal that fails is tried again after the next confirmed save', async () => {
    const home = origin();
    const tab = home.tab();
    const state = { failRemoves: true };
    const backend: StorageBackend = { ...tab, remove: (key) => (state.failRemoves ? Promise.reject(new Error('blocked')) : tab.remove(key)) };
    const store = await open(backend);
    const first = store.record('theory', answer);
    await store.settled();
    expect(store.problem()).toBeNull();
    expect(journalKeys(home)).toEqual([keyOf(first)]);
    state.failRemoves = false;
    store.record('theory', finish);
    await store.settled();
    expect(journalKeys(home)).toEqual([]);
  });

  it('a journal that cannot be written stops nothing: the event is recorded and the document is saved', async () => {
    for (const fail of [() => Promise.reject(new Error('storage full')), () => { throw new Error('storage blocked'); }]) {
      const home = origin();
      const tab = home.tab();
      const store = await open({ ...tab, write: (key, text) => (key === STORAGE_KEY ? tab.write(key, text) : fail()) });
      const event = store.record('theory', answer);
      expect(store.events('theory')).toEqual([event]);
      await store.settled();
      expect(store.problem()).toBeNull();
      expect(await idsIn(home.texts.get(STORAGE_KEY))).toEqual([event.id]);
    }
  });

  it('merges by event ID: an event in the journal twice and in the document is one event', async () => {
    const home = origin();
    const first = await open(home.tab());
    const event = first.record('theory', answer);
    await first.settled();
    const entry = JSON.stringify({ version: 1, course: 'theory', event });
    home.texts.set(keyOf(event), entry);
    home.texts.set(`${JOURNAL_PREFIX}another-key`, entry);

    const next = await open(home.tab());
    expect(next.events('theory')).toEqual([event]);
    expect(await idsIn(home.texts.get(STORAGE_KEY))).toEqual([event.id]);
    expect(journalKeys(home)).toEqual([]);
  });

  it('leaves alone text in the journal that is no entry it can read, such as a newer build\'s', async () => {
    const home = origin();
    const event = { id: 'from-later', day: '2026-12-08', at: NOW, type: 'end', run, result: 'completed' };
    const left = { [`${JOURNAL_PREFIX}cut`]: '{"version":1,"course":"theory","eve', [`${JOURNAL_PREFIX}later`]: JSON.stringify({ version: 2, course: 'theory', event }), [`${JOURNAL_PREFIX}no-id`]: JSON.stringify({ version: 1, course: 'theory', event: { day: '2026-12-08' } }) };
    for (const [key, text] of Object.entries(left)) home.texts.set(key, text);

    const store = await open(home.tab());
    expect(store.events('theory')).toEqual([]);
    expect(store.problem()).toBeNull();
    const mine = store.record('theory', answer);
    await store.settled();
    expect(await idsIn(home.texts.get(STORAGE_KEY))).toEqual([mine.id]);
    for (const [key, text] of Object.entries(left)) expect(home.texts.get(key)).toBe(text);
  });

  it('carries a journal entry for a course or an event type this build does not know into the document', async () => {
    const home = origin();
    home.texts.set(`${JOURNAL_PREFIX}x1`, JSON.stringify({ version: 1, course: 'rhythm', event: { id: 'x1', day: '2026-12-08', at: NOW, type: 'badge' } }));
    const store = await open(home.tab());
    expect(store.events('rhythm')).toEqual([]);
    expect(await idsIn(home.texts.get(STORAGE_KEY))).toEqual(['x1']);
    expect(journalKeys(home)).toEqual([]);
  });

  it('a page that meets a newer build\'s document keeps its own events in the journal, and still has them after a reload', async () => {
    const home = origin();
    const newer = JSON.stringify({ version: 2, courses: { theory: { events: [] } }, added: 'by a newer build' });
    home.texts.set(STORAGE_KEY, newer);
    const store = await open(home.tab());
    const event = store.record('theory', answer);
    await store.settled();
    expect(store.problem()).toBe('newer-build');
    expect(home.texts.get(STORAGE_KEY)).toBe(newer);
    expect(journalKeys(home)).toEqual([keyOf(event)]);

    const next = await open(home.tab());
    expect(next.events('theory')).toEqual([event]);
    expect(next.problem()).toBe('newer-build');
    expect(home.texts.get(STORAGE_KEY)).toBe(newer);
    expect(journalKeys(home)).toEqual([keyOf(event)]);
  });

  it('a failed read of the journal stops nothing, and the entries are found the next time', async () => {
    const home = origin();
    const dying = await open(diesBeforeSaving(home));
    const event = dying.record('theory', answer);
    const tab = home.tab();
    const state = { failKeys: true };
    const store = await open({ ...tab, keys: (prefix) => (state.failKeys ? Promise.reject(new Error('blocked')) : tab.keys(prefix)) });
    expect(store.events('theory')).toEqual([]);
    expect(store.problem()).toBeNull();
    // The document is still saved while the journal can't be listed.
    const mine = store.record('theory', finish);
    await store.settled();
    expect(store.problem()).toBeNull();
    expect(await idsIn(home.texts.get(STORAGE_KEY))).toEqual([mine.id]);
    state.failKeys = false;
    const more = store.record('theory', answer);
    await store.settled();
    expect(ids(store)).toEqual([event.id, mine.id, more.id].sort());
    expect(await idsIn(home.texts.get(STORAGE_KEY))).toEqual([event.id, mine.id, more.id].sort());
    expect(journalKeys(home)).toEqual([]);
  });
});

describe('the journal and two tabs', () => {
  for (const [name, locks] of [['with Web Locks', fakeLocks], ['without Web Locks', () => null]] as const) {
    it(`${name}, a tab that is open finds what a tab that died left, the next time it saves, and tells its subscribers`, async () => {
      const home = origin();
      const shared = locks();
      const page = mortal(shared);
      const dying = await open(diesBeforeSaving(home), page.locks);
      const living = await open(home.tab(), shared);
      let told = 0;
      living.subscribe(() => (told += 1));
      const lost = dying.record('theory', answer);
      await tick();
      page.die();
      expect(ids(living)).toEqual([]);

      const mine = living.record('theory', finish);
      await living.settled();
      expect(ids(living)).toEqual([lost.id, mine.id].sort());
      expect(told).toBeGreaterThanOrEqual(2);
      expect(await idsIn(home.texts.get(STORAGE_KEY))).toEqual([lost.id, mine.id].sort());
      expect(journalKeys(home)).toEqual([]);
    });

    it(`${name}, two tabs that record at once each save both events once, and the journal ends empty`, async () => {
      const home = origin();
      const shared = locks();
      const [a, b] = [await open(home.tab(), shared), await open(home.tab(), shared)];
      const made: string[] = [];
      for (let round = 0; round < 10; round++) {
        made.push(a.record('theory', answer).id, b.record('theory', answer).id);
        if (round % 3 === 0) await tick();
      }
      for (let quiet = 0; quiet < 3; quiet++) {
        await a.settled();
        await b.settled();
        await tick();
      }
      expect(await idsIn(home.texts.get(STORAGE_KEY))).toEqual([...made].sort());
      expect(ids(a)).toEqual([...made].sort());
      expect(ids(b)).toEqual([...made].sort());
      expect(journalKeys(home)).toEqual([]);
    });

    it(`${name}, a tab clears another tab's entry only for an event its own confirmed save held`, async () => {
      const home = origin();
      const shared = locks();
      const slow = recorded(home);
      const page = mortal(shared);
      const a = await open(slow.backend, shared);
      const b = await open(diesBeforeSaving(home), page.locks);
      slow.state.hold = true;
      const first = a.record('theory', answer);
      await until(() => slow.held() === 1);
      // Tab b records while tab a's save, which lacks this event, is waiting to land. Then tab b dies.
      const theirs = b.record('theory', finish);
      await tick();
      page.die();
      slow.release();
      await until(() => slow.did.includes(`clear ${first.id}`));
      expect(journalKeys(home)).toEqual([keyOf(theirs)]);
      slow.state.hold = false;
      slow.release();
      await a.settled();
    });
  }

  it('a journal entry outlives a document written over it: the event returns from the journal at the next load', async () => {
    const home = origin();
    const dying = await open(diesBeforeSaving(home), null);
    const lost = dying.record('theory', answer);
    // Something else replaces the document with one that never held the event.
    home.texts.set(STORAGE_KEY, await encodeDocument({ version: 1, courses: { theory: { events: [] } } }));
    const next = await open(home.tab(), null);
    expect(ids(next)).toEqual([lost.id]);
    expect(await idsIn(home.texts.get(STORAGE_KEY))).toEqual([lost.id]);
  });
});
