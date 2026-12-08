/**
 * The store: what `ctx.store` is. It holds the document in memory, stamps each event, and
 * writes the whole document back after every change. CONTRACTS.md has the rules.
 *
 * Every write is a read, a merge, and a write, inside a lock where the browser has Web
 * Locks. The store never forgets an event it has seen, and merges all of them into every
 * write, so an event another tab overwrote returns to storage at the next write.
 */
import { dayOf } from '../core/day';
import type { LocalDate } from '../core/day';
import { newId } from '../core/events';
import type { EventDraft, ProgressEvent } from '../core/events';
import { STORAGE_KEY, STORAGE_VERSION, UNREADABLE_KEY } from '../core/storage';
import type { BackupCode, CourseId, RestoreResult, StorageBackend, Store, StoreProblem } from '../core/storage';
import { decodeDocument, encodeDocument } from './codec';
import type { Streams } from './codec';
import { countStored, emptyStored, holdsAll, inOrder, lastDayStored, mergeStored, readableEvents, withEvent } from './document';
import type { StoredDocument, StoredEvent } from './document';

/** The one part of Web Locks the store uses. The browser's own lock manager fits. */
export interface Locks {
  request<Result>(name: string, run: () => Promise<Result>): Promise<Result>;
}

/** The name every tab asks for, so only one reads and writes at a time. */
export const STORAGE_LOCK = 'ridgesong.progress';

export interface StoreOptions {
  readonly backend: StorageBackend;
  /** The device clock, epoch milliseconds. */
  readonly now: () => number;
  /** Web Locks, or `null` where the browser has none. */
  readonly locks?: Locks | null;
  /** An IANA zone for the day. Leave it out for the device's own zone. */
  readonly timeZone?: string;
  /** Makes event IDs. A test passes one it can predict. */
  readonly newId?: () => string;
  /** The compression classes. A test takes one away. */
  readonly streams?: Streams;
}

/** Opens the store and loads what is saved. The host mounts no screen until this resolves. Never rejects. */
export async function createStore(options: StoreOptions): Promise<Store> {
  const { backend, now, timeZone } = options;
  const locks = options.locks ?? null;
  const makeId = options.newId ?? (() => newId());
  const streams = options.streams ?? globalThis;

  /** Every event this page has seen: read from storage, recorded here, or restored. It only grows. */
  let known: StoredDocument = emptyStored();
  let lastDay: LocalDate | null = null;
  let cache = new Map<CourseId, readonly ProgressEvent[]>();

  let writeFailed = false;
  let unreadable = false;
  let newerBuild = false;
  let shownProblem: StoreProblem | null = null;

  const listeners = new Set<() => void>();
  const tell = () => {
    for (const changed of [...listeners]) changed();
  };
  const currentProblem = (): StoreProblem | null => (writeFailed ? 'write-failed' : newerBuild ? 'newer-build' : unreadable ? 'unreadable' : null);

  /** Takes in a document. Returns true when it held something new. */
  const learn = (document: StoredDocument): boolean => {
    const before = countStored(known);
    known = mergeStored(known, document);
    if (countStored(known) === before) return false;
    lastDay = lastDayStored(known);
    cache = new Map();
    return true;
  };

  /**
   * The stored text as this page last saw it whole: read and found to hold everything the
   * page knew, or written by the page. `count` is how many events the page knew then. While
   * the text hasn't changed there is nothing in it to learn, so it isn't decoded again.
   */
  let seen: { readonly text: string; readonly count: number } | null = null;

  const write = async (): Promise<void> => {
    const document = { ...known, version: STORAGE_VERSION };
    try {
      const text = await encodeDocument(document, streams);
      await backend.write(STORAGE_KEY, text);
      seen = { text, count: countStored(document) };
      writeFailed = false;
    } catch {
      seen = null;
      writeFailed = true;
    }
  };

  /** One read, merge, and write. Returns true when the events this page knows changed. */
  const pass = async (): Promise<boolean> => {
    let text: string | null;
    try {
      text = await backend.read(STORAGE_KEY);
    } catch {
      writeFailed = true;
      return false;
    }
    if (seen && text === seen.text) {
      if (countStored(known) === seen.count) writeFailed = false;
      else await write();
      return false;
    }
    seen = null;
    let stored = emptyStored();
    let replace = false;
    if (text !== null) {
      const decoded = await decodeDocument(text, streams);
      if (decoded.kind === 'no-decoder') {
        // The text may be a good document that this browser can't open. Leave it alone.
        writeFailed = true;
        return false;
      }
      if (decoded.kind === 'newer-build') {
        // A newer build's text in a layout this build can't read. It is theirs: nothing is copied or written.
        newerBuild = true;
        return false;
      }
      if (decoded.kind === 'unreadable') {
        try {
          await backend.write(UNREADABLE_KEY, text);
        } catch {
          // With no copy kept, the unreadable text is not written over.
          writeFailed = true;
          return false;
        }
        unreadable = true;
        replace = true;
      } else {
        stored = decoded.document;
      }
    }
    const changed = learn(stored);
    if (stored.version > STORAGE_VERSION) {
      newerBuild = true;
      return changed;
    }
    newerBuild = false;
    if (!replace && holdsAll(stored, known)) {
      if (text !== null) seen = { text, count: countStored(known) };
      writeFailed = false;
      return changed;
    }
    await write();
    return changed;
  };

  let running: Promise<void> | null = null;
  let again = false;
  const sync = (): Promise<void> => {
    if (running) {
      again = true;
      return running;
    }
    const loop = async () => {
      do {
        again = false;
        let changed = false;
        try {
          changed = await (locks ? locks.request(STORAGE_LOCK, pass) : pass());
        } catch {
          writeFailed = true;
        }
        const problem = currentProblem();
        if (changed || problem !== shownProblem) {
          shownProblem = problem;
          tell();
        }
      } while (again);
      running = null;
    };
    running = loop();
    return running;
  };

  const settled = async (): Promise<void> => {
    while (running) await running;
  };

  const today = (): LocalDate => dayOf(now(), lastDay, timeZone);

  const store: Store = {
    today,
    events(course) {
      let events = cache.get(course);
      if (!events) cache.set(course, (events = readableEvents(known, course)));
      return events;
    },
    record(course: CourseId, draft: EventDraft): ProgressEvent {
      const at = now();
      const event = { ...draft, id: makeId(), day: dayOf(at, lastDay, timeZone), at } as ProgressEvent;
      const entry = event as unknown as StoredEvent;
      known = withEvent(known, course, entry);
      lastDay = event.day;
      // The course's list is kept when the new event simply goes on its end, so a screen that reads the events after every answer doesn't pay for the whole log each time.
      const listed = cache.get(course);
      const last = listed?.[listed.length - 1];
      if (listed && (!last || inOrder(last as unknown as StoredEvent, entry) < 0)) cache.set(course, [...listed, event]);
      else cache.delete(course);
      tell();
      void sync();
      return event;
    },
    settled,
    problem: currentProblem,
    subscribe(changed) {
      listeners.add(changed);
      return () => void listeners.delete(changed);
    },
    async backupCode(): Promise<BackupCode> {
      await settled();
      return encodeDocument(known, streams);
    },
    async restore(code: BackupCode): Promise<RestoreResult> {
      const decoded = await decodeDocument(code, streams);
      if (decoded.kind === 'newer-build') return { ok: false, reason: 'newer-build' };
      if (decoded.kind !== 'document') return { ok: false, reason: 'unreadable' };
      if (decoded.document.version > STORAGE_VERSION) return { ok: false, reason: 'newer-build' };
      const before = countStored(known);
      const fresh = learn(decoded.document);
      // Counted now: the write that follows may also bring in another tab's events, and those are not the code's.
      const added = countStored(known) - before;
      if (fresh) {
        tell();
        void sync();
      }
      await settled();
      return { ok: true, added };
    },
  };

  backend.watch?.(STORAGE_KEY, () => void sync());
  await sync();
  await settled();
  return store;
}
