/**
 * A stand-in for one browser's storage, shared by as many tabs as a test opens. Each tab
 * gets its own backend. A write in one tab reaches the others as a `storage` event does:
 * later, and never in the tab that wrote.
 */
import { decodeDocument } from '../../src/store/codec';
import type { StoredDocument } from '../../src/store/document';
import type { Locks } from '../../src/store/store';
import { JOURNAL_PREFIX } from '../../src/core/storage';
import type { StorageBackend } from '../../src/core/storage';

export interface Tab extends StorageBackend {
  /** Reads wait here until `release` while this is true. A waiting read has already taken its text. */
  holdReads: boolean;
  /** How many reads are waiting. */
  waiting(): number;
  /** Lets every waiting read finish. */
  release(): void;
  /** Makes every write and every removal reject while true. */
  failWrites: boolean;
  /** Makes every read, and every listing of keys, reject while true. */
  failReads: boolean;
}

export interface Origin {
  readonly texts: Map<string, string>;
  /** Every text written outside the journal, in order, with the key it went under. */
  readonly writes: { key: string; text: string }[];
  /** What happened to the journal, in order: an entry written, or an entry removed. */
  readonly journal: { key: string; did: 'write' | 'remove' }[];
  tab(): Tab;
}

export function origin(): Origin {
  const texts = new Map<string, string>();
  const writes: { key: string; text: string }[] = [];
  const journal: { key: string; did: 'write' | 'remove' }[] = [];
  const watchers = new Set<{ tab: Tab; key: string; changed: (text?: string | null) => void }>();
  return {
    texts,
    writes,
    journal,
    tab() {
      const held: (() => void)[] = [];
      const tab: Tab = {
        peek: (key) => texts.get(key) ?? null,
        holdReads: false,
        failWrites: false,
        failReads: false,
        waiting: () => held.length,
        release: () => {
          for (const go of held.splice(0)) go();
        },
        read(key) {
          if (tab.failReads) return Promise.reject(new Error('read blocked'));
          const text = texts.get(key) ?? null;
          if (!tab.holdReads) return Promise.resolve(text);
          return new Promise((resolve) => held.push(() => resolve(text)));
        },
        write(key, text) {
          if (tab.failWrites) return Promise.reject(new Error('storage full'));
          texts.set(key, text);
          if (key.startsWith(JOURNAL_PREFIX)) journal.push({ key, did: 'write' });
          else writes.push({ key, text });
          // Like a `storage` event, each carries the text that was written, even if another write has replaced it by then.
          for (const watcher of watchers) if (watcher.tab !== tab && watcher.key === key) setTimeout(() => watcher.changed(text), 0);
          return Promise.resolve();
        },
        keys(prefix) {
          if (tab.failReads) return Promise.reject(new Error('read blocked'));
          return Promise.resolve([...texts.keys()].filter((key) => key.startsWith(prefix)));
        },
        remove(key) {
          if (tab.failWrites) return Promise.reject(new Error('storage blocked'));
          if (texts.delete(key) && key.startsWith(JOURNAL_PREFIX)) journal.push({ key, did: 'remove' });
          return Promise.resolve();
        },
        watch(key, changed) {
          const watcher = { tab, key, changed };
          watchers.add(watcher);
          return () => void watchers.delete(watcher);
        },
      };
      return tab;
    },
  };
}

/** The same tab for a page that never hears of another tab's write. */
export function unwatched(tab: StorageBackend): StorageBackend {
  return { read: tab.read, write: tab.write, keys: tab.keys, remove: tab.remove };
}

/** Web Locks for a test: one holder at a time, in the order they asked. */
export function fakeLocks(): Locks {
  let last: Promise<unknown> = Promise.resolve();
  return {
    request(_name, run) {
      const result = last.then(run);
      last = result.catch(() => undefined);
      return result;
    },
  };
}

/** The event IDs in a stored text, in every course. */
export async function idsIn(text: string | undefined): Promise<string[]> {
  if (text === undefined) return [];
  const decoded = await decodeDocument(text);
  if (decoded.kind !== 'document') throw new Error(`Stored text is ${decoded.kind}`);
  return eventIds(decoded.document);
}

export function eventIds(document: StoredDocument): string[] {
  return Object.values(document.courses).flatMap((log) => log.events.map((event) => event.id)).sort();
}

/** Lets timers and promises that are already due run. */
export const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** Waits until `check` is true, for at most a second. */
export async function until(check: () => boolean): Promise<void> {
  for (let tries = 0; tries < 200 && !check(); tries++) await new Promise<void>((resolve) => setTimeout(resolve, 5));
  if (!check()) throw new Error('Timed out waiting');
}
