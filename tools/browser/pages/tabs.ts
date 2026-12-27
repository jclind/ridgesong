/**
 * One tab of the two-tab check. It opens the app's real store on this browser's real
 * `localStorage`, with the browser's Web Locks or without, and lets the script outside
 * hold a write at the last moment: after the store's final read, before the text lands.
 * A page that leaves while its write is held is a page that died between an answer and
 * its save, which is what the journal is for.
 */
import { ERASE_KEY, JOURNAL_PREFIX, STORAGE_KEY } from '../../../src/core/storage';
import type { StorageBackend, Store } from '../../../src/core/storage';
import { decodeDocument } from '../../../src/store/codec';
import { STORAGE_LOCK, createStore } from '../../../src/store/store';
import type { Locks } from '../../../src/store/store';
import { webBackend } from '../../../src/store/web-backend';

const COURSE = 'theory';

interface TabHarness {
  /** Opens the store. `name` goes in front of every event ID this tab makes. */
  open(options: { name: string; locks: boolean; lockWait?: number }): Promise<void>;
  /** Records `count` answers and returns their IDs. With `spread`, waits up to that many ms between them. */
  record(count: number, spread?: number): Promise<string[]>;
  /** While on, a write of saved progress waits for `release`. */
  holdWrites(on: boolean): void;
  /** While on, this tab never clears a journal entry, as a page that died right after its save. */
  keepJournal(on: boolean): void;
  /** Writes waiting right now. */
  held(): number;
  /** Lets the waiting writes land. Returns the event IDs in storage the instant after. */
  release(): Promise<string[]>;
  erase(): Promise<boolean>;
  reloaded(): boolean;
  settled(): Promise<void>;
  /** Event IDs the store knows. */
  known(): string[];
  /** Event IDs in the text `localStorage` holds now. */
  stored(): Promise<string[]>;
  /** The IDs of the events in the journal right now, read from `localStorage`. */
  journal(): string[];
  /** How many times this tab has written saved progress. */
  writes(): number;
  /** How many `storage` events for saved progress this tab has heard. */
  heard(): number;
  problem(): string | null;
  hasLocks(): boolean;
  /** How many requests for the store's lock the browser shows as held and as waiting. */
  lockState(): Promise<{ held: number; pending: number }>;
}

declare global {
  interface Window {
    tab: TabHarness;
  }
}

let store: Store | null = null;
let hold = false;
let keep = false;
let writes = 0;
let heard = 0;
let made = 0;
let reloaded = false;
const waiting: (() => void)[] = [];
const opened = (): Store => {
  if (!store) throw new Error('open the store first');
  return store;
};

async function idsIn(text: string | null): Promise<string[]> {
  if (text === null) return [];
  const decoded = await decodeDocument(text);
  if (decoded.kind !== 'document') throw new Error(`storage holds text that is ${decoded.kind}`);
  return (decoded.document.courses[COURSE]?.events ?? []).map((event) => event.id).sort();
}

window.addEventListener('storage', (event) => {
  if (event.key === STORAGE_KEY) heard += 1;
});

window.tab = {
  async open({ name, locks, lockWait }) {
    const real = webBackend(() => window.localStorage, window);
    const gated: StorageBackend = {
      ...real,
      write(key, text) {
        if (key !== STORAGE_KEY) return real.write(key, text);
        const land = () => {
          writes += 1;
          return real.write(key, text);
        };
        if (!hold) return land();
        return new Promise((resolve, reject) => waiting.push(() => void land().then(resolve, reject)));
      },
      remove: (key) => (keep ? new Promise<void>(() => {}) : real.remove(key)),
    };
    const webLocks: Locks = { request: (lock, run) => navigator.locks.request(lock, run) };
    store = await createStore({ backend: gated, now: () => Date.now(), locks: locks ? webLocks : null, newId: () => `${name}:${++made}`, onErase: () => { reloaded = true; }, ...(lockWait === undefined ? {} : { lockWait }) });
  },
  async record(count, spread = 0) {
    const ids: string[] = [];
    for (let index = 0; index < count; index++) {
      const event = opened().record(COURSE, { type: 'answer', run: { kind: 'practice', id: 'two-tabs', section: '1' }, questionId: 'v1:spellChord:C:1', correct: true });
      ids.push(event.id);
      if (spread > 0) await new Promise((resolve) => setTimeout(resolve, Math.random() * spread));
    }
    return ids;
  },
  holdWrites(on) {
    hold = on;
  },
  keepJournal(on) {
    keep = on;
  },
  held: () => waiting.length,
  release() {
    for (const land of waiting.splice(0)) land();
    return idsIn(window.localStorage.getItem(STORAGE_KEY));
  },
  erase: () => opened().erase(),
  reloaded: () => reloaded,
  settled: () => opened().settled(),
  known: () => opened().events(COURSE).map((event) => event.id).sort(),
  stored: () => {
    const era = JSON.parse(window.localStorage.getItem(ERASE_KEY) ?? 'null') as { id: string } | null;
    return idsIn(window.localStorage.getItem(era?.id ? `ridgesong.progress.generation.${era.id}.${STORAGE_KEY}` : STORAGE_KEY));
  },
  journal() {
    const ids: string[] = [];
    for (let index = 0; index < window.localStorage.length; index++) {
      const key = window.localStorage.key(index);
      if (key?.startsWith(JOURNAL_PREFIX)) ids.push(key.slice(JOURNAL_PREFIX.length));
    }
    return ids.sort();
  },
  writes: () => writes,
  heard: () => heard,
  problem: () => opened().problem(),
  hasLocks: () => typeof navigator.locks?.request === 'function',
  async lockState() {
    const state = await navigator.locks.query();
    const ours = (list: LockInfo[] | undefined) => (list ?? []).filter((lock) => lock.name === STORAGE_LOCK).length;
    return { held: ours(state.held), pending: ours(state.pending) };
  },
};
