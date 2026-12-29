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
const isDocumentKey = (key: string | null) => key === STORAGE_KEY || key?.endsWith(`.${STORAGE_KEY}`) === true;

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
  /** A held network save, then up to three local checked erases. */
  signOut(): void;
  saving(): boolean;
  releaseSave(): void;
  signOutResult(): boolean | null;
  saved(): string[];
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

export function createTabHarness(win: Window): TabHarness {
  let store: Store | null = null;
  let hold = false;
  let keep = false;
  let writes = 0;
  let heard = 0;
  let made = 0;
  let reloaded = false;
  let releaseSave: (() => void) | null = null;
  let result: boolean | null = null;
  const saved = new Set<string>();
  const waiting: (() => Promise<void>)[] = [];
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

  win.addEventListener('storage', (event) => {
    if (isDocumentKey(event.key)) heard += 1;
  });

  const harness: TabHarness = {
    async open({ name, locks, lockWait }) {
      const real = webBackend(() => win.localStorage, win);
      const gated: StorageBackend = {
        ...real,
        write(key, text) {
          if (!isDocumentKey(key)) return real.write(key, text);
          const land = () => {
            writes += 1;
            return real.write(key, text);
          };
          if (!hold) return land();
          return new Promise((resolve, reject) => waiting.push(() => land().then(resolve, reject)));
        },
        remove: (key) => (keep ? new Promise<void>(() => {}) : real.remove(key)),
      };
      const webLocks: Locks = { request: (lock, run) => win.navigator.locks.request(lock, run) };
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
    async release() {
      await Promise.all(waiting.splice(0).map((land) => land()));
      return harness.stored();
    },
    erase: () => opened().erase(),
    signOut() {
      result = null;
      void (async () => {
        for (let round = 0; round < 3; round++) {
          const sending = opened().carried().map(({ event }) => event.id);
          if (round === 0) await new Promise<void>((resolve) => { releaseSave = resolve; });
          for (const id of sending) saved.add(id);
          if (await opened().erase(() => opened().carried().every(({ event }) => saved.has(event.id)))) return true;
        }
        return false;
      })().then((erased) => { result = erased; });
    },
    saving: () => releaseSave !== null,
    releaseSave() { releaseSave?.(); releaseSave = null; },
    signOutResult: () => result,
    saved: () => [...saved].sort(),
    reloaded: () => reloaded,
    settled: () => opened().settled(),
    known: () => opened().events(COURSE).map((event) => event.id).sort(),
    stored: () => {
      const era = JSON.parse(win.localStorage.getItem(ERASE_KEY) ?? 'null') as { id: string } | null;
      return idsIn(win.localStorage.getItem(era?.id ? `ridgesong.progress.generation.${era.id}.${STORAGE_KEY}` : STORAGE_KEY));
    },
    journal() {
      const ids: string[] = [];
      for (let index = 0; index < win.localStorage.length; index++) {
        const key = win.localStorage.key(index);
        const era = JSON.parse(win.localStorage.getItem(ERASE_KEY) ?? 'null') as { id: string } | null;
        const prefix = era?.id ? `${STORAGE_KEY}.generation.${era.id}.${JOURNAL_PREFIX}` : JOURNAL_PREFIX;
        if (key?.startsWith(prefix)) ids.push(key.slice(prefix.length));
      }
      return ids.sort();
    },
    writes: () => writes,
    heard: () => heard,
    problem: () => opened().problem(),
    hasLocks: () => typeof win.navigator.locks?.request === 'function',
    async lockState() {
      const state = await win.navigator.locks.query();
      const ours = (list: LockInfo[] | undefined) => (list ?? []).filter((lock) => lock.name === STORAGE_LOCK).length;
      return { held: ours(state.held), pending: ours(state.pending) };
    },
  };

  return harness;
}

if (typeof window !== 'undefined') window.tab = createTabHarness(window);
