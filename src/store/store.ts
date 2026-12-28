/**
 * The store: what `ctx.store` is. It holds the document in memory, stamps each event, and
 * writes the whole document back after every change. CONTRACTS.md has the rules.
 *
 * Compressing the document takes a while, so each new event is first written to the
 * journal, alone and uncompressed, before `record` returns. It leaves the journal once a
 * save of the document that holds it is confirmed. A page that loads finds what a page
 * that died left there.
 *
 * Every write is a read, a merge, and a write, inside a lock where the browser has Web
 * Locks and hands the lock over within `LOCK_WAIT`. Within a generation the store never forgets an event it has seen, and merges all of them into every
 * write, so an event another tab overwrote returns to storage at the next write.
 */
import { addDays, calendarDay, dayOf, isLocalDate } from '../core/day';
import type { LocalDate } from '../core/day';
import { newId } from '../core/events';
import type { EventDraft, ProgressEvent } from '../core/events';
import { EDIT_LIMIT, LEARNER_LOG, cleanName, newestName } from '../core/name';
import type { NameEvent } from '../core/name';
import { COURSE_IDS, JOURNAL_PREFIX, ProgressPausedError, STORAGE_KEY, STORAGE_VERSION, UNREADABLE_KEY } from '../core/storage';
import type { BackupCode, CarriedEvent, CourseId, RestoreResult, StorageBackend, Store, StoreProblem } from '../core/storage';
import { decodeDocument, encodeDocument } from './codec';
import { erasableBackend } from './erasure';
import type { Streams } from './codec';
import { countStored, emptyStored, holdsAll, idsOf, inOrder, journalEntry, journalText, lastDayStored, mergeStored, readableEvents, storedFromJson, withEvent } from './document';
import type { StoredDocument, StoredEvent } from './document';

/** The one part of Web Locks the store uses. The browser's own lock manager fits. */
export interface Locks {
  request<Result>(name: string, run: () => Promise<Result>): Promise<Result>;
}

/** The name every tab asks for, so only one reads and writes at a time. */
export const STORAGE_LOCK = 'ridgesong.progress';

export interface StoreOptions {
  readonly backend: StorageBackend;
  /** Reloads a page that learns another tab erased the device. */
  readonly onErase?: () => void;
  /** The device clock, epoch milliseconds. */
  readonly now: () => number;
  /** Web Locks, or `null` where the browser has none. */
  readonly locks?: Locks | null;
  /** An IANA zone for the day. Leave it out for the device's own zone. */
  readonly timeZone?: string;
  /** How long a save waits to be given the lock before it goes ahead without it, in ms. Left out, `LOCK_WAIT`. */
  readonly lockWait?: number;
  /** Makes event IDs. A test passes one it can predict. */
  readonly newId?: () => string;
  /** The compression classes. A test takes one away. */
  readonly streams?: Streams;
  /**
   * Takes what a subscriber threw. The store goes on either way. Left out, the error is
   * thrown again from a timer, so it reaches the page's own error handling.
   */
  readonly onError?: (error: unknown) => void;
}

/**
 * How long a save waits to be given the lock, in ms. A save takes tens of milliseconds, so
 * a wait this long means the lock is not coming: a tab was frozen while it held it, or the
 * browser lost track of it. The save then goes ahead under the rules for a browser with no
 * Web Locks.
 */
export const LOCK_WAIT = 2000;

/** How many times in a row a write without Web Locks gives way to someone else's write before it goes ahead. */
const GIVE_WAY = 5;
/** The most a pasted backup code may hold once it is opened, in bytes. Two heavy years is about 2.5 MB. */
export const RESTORE_LIMIT = 16 * 1024 * 1024;

/** Opens the store and loads what is saved. The host mounts no screen until this resolves. Never rejects. */
export async function createStore(options: StoreOptions): Promise<Store> {
  const { now, timeZone } = options;
  const locks = options.locks ?? null;
  const lockWait = options.lockWait ?? LOCK_WAIT;
  const makeId = options.newId ?? (() => newId());
  const streams = options.streams ?? globalThis;

  const eraseAlone = <T>(work: () => Promise<T>): Promise<T> => {
    if (!locks) return work();
    return new Promise<T>((resolve, reject) => {
      let waiting = true;
      const timer = setTimeout(() => {
        if (!waiting) return;
        waiting = false;
        reject(new Error('The progress lock did not come'));
      }, lockWait);
      void locks.request(STORAGE_LOCK, async () => {
        if (!waiting) return;
        waiting = false;
        clearTimeout(timer);
        await work().then(resolve, reject);
      }).catch((error: unknown) => {
        if (!waiting) return;
        waiting = false;
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error('The progress lock could not be asked for'));
      });
    });
  };

  const erasable = await erasableBackend(options.backend, makeId, () => {
    reset();
    options.onErase?.();
  });
  const backend = erasable.backend;

  /** Every event seen in this generation: read from storage, recorded here, or restored. Only erase clears it. */
  let known: StoredDocument = emptyStored();
  let lastDay: LocalDate | null = null;
  let cache = new Map<CourseId, readonly ProgressEvent[]>();

  let writeFailed = false;
  let unreadable = false;
  let newerBuild = false;
  /** True once `watch` handed over a newer build's text. Such text is theirs for the life of the page, even when the key reads older. */
  let heardNewer = false;
  /** True once `watch` handed over compressed text this browser can't open. It may hold events, so nothing is written over it. */
  let heardSealed = false;
  let shownProblem: StoreProblem | null = null;

  const onError =
    options.onError ??
    ((error: unknown) => {
      setTimeout(() => {
        throw error;
      }, 0);
    });
  const listeners = new Set<() => void>();
  /** A subscriber that throws must not stop the others, the write that follows, or the loop that called. */
  const tell = () => {
    for (const changed of [...listeners]) {
      try {
        changed();
      } catch (error) {
        onError(error);
      }
    }
  };
  const currentProblem = (): StoreProblem | null => (writeFailed ? 'write-failed' : newerBuild ? 'newer-build' : unreadable ? 'unreadable' : null);
  /** The key read fine and holds a newer build's text, which this page leaves alone. */
  const leaveToNewer = () => {
    newerBuild = true;
    writeFailed = false;
  };
  const isNewer = (decoded: Awaited<ReturnType<typeof decodeDocument>>) => decoded.kind === 'newer-build' || (decoded.kind === 'document' && decoded.document.version > STORAGE_VERSION);

  /** Takes in a document. Returns true when it held something new. */
  const learn = (document: StoredDocument): boolean => {
    if (erasable.stale()) return false;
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

  /**
   * Journal keys this page knows of, each with the ID of the event under it: the page's
   * own, and any it found. A key leaves this map only when it has been removed.
   */
  const journal = new Map<string, string>();
  /** A failed journal write stays a refusal until a confirmed document save clears that entry. */
  const failedJournalWrites = new Set<string>();
  /** Journal keys whose text is no entry this build can read. They are left alone, and not read twice. */
  const foreign = new Set<string>();

  /**
   * Puts one event in the journal, now. Nothing waits on it: a backend that stores
   * synchronously, as the web's does, has the text stored before this returns. A journal
   * that can't be written changes nothing else, and the write of the document still follows.
   */
  const toJournal = (course: CourseId, event: StoredEvent): void => {
    const key = JOURNAL_PREFIX + event.id;
    journal.set(key, event.id);
    try {
      backend.write(key, journalText(course, event)).catch(() => {
        if (journal.has(key)) failedJournalWrites.add(key);
      });
    } catch {
      // A backend that throws in place of rejecting. The event is still in memory.
      failedJournalWrites.add(key);
    }
  };

  /**
   * Takes in every journal entry this page has not read yet: what a page that died before
   * its save left behind, and what another tab has recorded and not yet saved. Returns
   * true when one held an event this page didn't know.
   */
  let journalFailed = false;
  const readJournal = async (): Promise<boolean> => {
    journalFailed = false;
    let keys: readonly string[];
    try {
      keys = await backend.keys(JOURNAL_PREFIX);
    } catch {
      journalFailed = true;
      return false;
    }
    let fresh = false;
    for (const key of keys) {
      if (journal.has(key) || foreign.has(key)) continue;
      let text: string | null;
      try {
        text = await backend.read(key);
      } catch {
        journalFailed = true;
        continue;
      }
      // Gone already: whoever recorded it has saved it and cleared it.
      if (text === null) continue;
      const entry = journalEntry(text);
      // Text that is no entry this build can read stays where it is. A newer build may have written it.
      if (!entry) {
        foreign.add(key);
        continue;
      }
      journal.set(key, entry.id);
      if (learn(entry.document)) fresh = true;
    }
    return fresh;
  };

  /** The document the last confirmed save held, until the journal has been cleared of it. */
  let saved: StoredDocument | null = null;

  /**
   * Removes the journal entry of every event in `saved`, the document a confirmed save
   * holds. An entry whose event the save lacks stays. A removal that fails is tried again
   * after the next confirmed save.
   */
  const clearJournal = async (held: StoredDocument): Promise<void> => {
    if (journal.size === 0) return;
    const ids = idsOf(held);
    for (const [key, id] of [...journal]) {
      if (!ids.has(id)) continue;
      failedJournalWrites.delete(key);
      try {
        await backend.remove(key);
        journal.delete(key);
      } catch {
        // Left for the next confirmed save. Until then a reload reads it and merges by ID.
      }
    }
  };

  /** Texts another writer stored, as `watch` handed them over. Each may hold events that a later write has already replaced. */
  const heard: string[] = [];
  /** How many passes in a row ended with the write giving way. A pass that didn't give way starts the count again. */
  let gaveWay = 0;
  let yielded = false;
  let again = false;

  /**
   * Writes everything this page knows. `read` is the stored text as this pass read it.
   *
   * Compressing takes a while, and another tab can write in that time: always where there
   * is no lock, and with a lock too, when a tab stopped waiting for it while this page held
   * it frozen. So the text is read once more just before the write, lock or no lock, and if
   * it has changed the write gives way: the pass runs again and merges what the other tab
   * stored. That leaves only the gap between that second read and the write, and what
   * `watch` hands over covers it.
   */
  const write = async (read: string | null): Promise<void> => {
    const document = { ...known, version: STORAGE_VERSION };
    try {
      const text = await encodeDocument(document, streams);
      const last = await backend.read(STORAGE_KEY);
      if (last !== read) {
        if (gaveWay < GIVE_WAY) {
          gaveWay += 1;
          yielded = true;
          again = true;
          return;
        }
        if (checkedErase) {
          // Nothing failed: the erase refuses, and the pass after it saves as usual.
          eraseRefused = true;
          return;
        }
        // Past five in a row the write goes ahead, except over a newer build's text.
        if (last !== null && isNewer(await decodeDocument(last, streams))) {
          leaveToNewer();
          return;
        }
      }
      await backend.write(STORAGE_KEY, text);
      seen = { text, count: countStored(document) };
      writeFailed = false;
      // The save is confirmed. The journal is cleared of these events, and no others, once the lock is let go.
      saved = document;
    } catch {
      seen = null;
      writeFailed = true;
    }
  };

  /** One read, merge, and write. Returns true when the events this page knows changed. */
  const pass = async (): Promise<boolean> => {
    // What another tab wrote may be gone from storage by now, written over by a third. Its events are still wanted.
    let told = false;
    for (const other of heard.splice(0)) {
      const decoded = await decodeDocument(other, streams);
      // In the app, `watch` hands over the copy the key doesn't read, and it may be the only one a newer build wrote.
      if (isNewer(decoded)) heardNewer = true;
      if (decoded.kind === 'no-decoder') heardSealed = true;
      if (decoded.kind === 'document' && learn(decoded.document)) told = true;
    }
    if (await readJournal()) told = true;
    return (await readMergeWrite()) || told;
  };

  const readMergeWrite = async (): Promise<boolean> => {
    let text: string | null;
    try {
      text = await backend.read(STORAGE_KEY);
    } catch {
      writeFailed = true;
      return false;
    }
    if (heardSealed) {
      // As with stored text this browser can't open: leave it alone.
      writeFailed = true;
      return false;
    }
    if (seen && text === seen.text) {
      if (heardNewer) leaveToNewer();
      else if (countStored(known) === seen.count) {
        writeFailed = false;
        saved = known;
      } else await write(text);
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
        leaveToNewer();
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
    if (stored.version > STORAGE_VERSION || heardNewer) {
      leaveToNewer();
      return changed;
    }
    newerBuild = false;
    if (!replace && holdsAll(stored, known)) {
      if (text !== null) seen = { text, count: countStored(known) };
      writeFailed = false;
      saved = stored;
      return changed;
    }
    await write(text);
    return changed;
  };

  /** True while a request for the lock that this page stopped waiting for has still not been granted. */
  let lockStuck = false;

  /**
   * One pass, inside the lock where there is one. A pass that is not given the lock within
   * `lockWait` goes ahead without it, and so does every later pass until that request is
   * granted, which may be never.
   */
  let erasing = false;
  let checkedErase = false;
  let eraseRefused = false;
  let erased: Promise<void> = Promise.resolve();
  const guardedPass = (): Promise<boolean> => {
    if (!locks || lockStuck) return pass();
    const held = locks;
    return new Promise<boolean>((resolve, reject) => {
      let state: 'waiting' | 'running' | 'gave-up' = 'waiting';
      const timer = setTimeout(() => {
        if (state !== 'waiting') return;
        state = 'gave-up';
        lockStuck = true;
        pass().then(resolve, reject);
      }, lockWait);
      const refused = (error: unknown) => {
        if (state !== 'waiting') return;
        state = 'gave-up';
        clearTimeout(timer);
        reject(error instanceof Error ? error : new Error('The lock could not be asked for'));
      };
      try {
        held
          .request(STORAGE_LOCK, async () => {
            if (state === 'gave-up') {
              // Granted after all, long after the pass that asked went ahead. The lock works again.
              lockStuck = false;
              return;
            }
            state = 'running';
            clearTimeout(timer);
            // Held until the pass is over, whether it worked or not.
            await pass().then(resolve, reject);
          })
          .catch(refused);
      } catch (error) {
        refused(error);
      }
    });
  };

  let running: Promise<void> | null = null;
  const sync = (): Promise<void> => {
    if (erasing) { again = true; return Promise.resolve(); }
    if (running) {
      again = true;
      return running;
    }
    const loop = async () => {
      do {
        again = false;
        let changed = false;
        try {
          changed = await guardedPass();
        } catch {
          writeFailed = true;
        }
        // Outside the lock: a journal entry is one event under its own key, and removing it needs no lock.
        if (saved) {
          const held = saved;
          saved = null;
          await clearJournal(held);
        }
        // Only give-ways in a row count. One that the next pass settled, by a write or by finding nothing left to write, is forgotten.
        if (!yielded) gaveWay = 0;
        yielded = false;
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

  const reset = () => {
    known = emptyStored();
    cache.clear();
    lastDay = null;
    seen = null;
    saved = null;
    journal.clear();
    failedJournalWrites.clear();
    foreign.clear();
    heard.length = 0;
    writeFailed = unreadable = newerBuild = heardNewer = heardSealed = false;
    shownProblem = null;
    tell();
  };

  const today = (): LocalDate => dayOf(now(), lastDay, timeZone);

  const store: Store = {
    today,
    writable: () => !erasing && erasable.writable(),
    events(course) {
      let events = cache.get(course);
      if (!events) cache.set(course, (events = readableEvents(known, course)));
      return events;
    },
    record(course: CourseId, draft: EventDraft): ProgressEvent {
      if (erasing || !erasable.writable()) throw new ProgressPausedError();
      const at = now();
      const event = { ...draft, id: makeId(), day: dayOf(at, lastDay, timeZone), at } as ProgressEvent;
      const entry = event as unknown as StoredEvent;
      known = withEvent(known, course, entry);
      // Only a course this build has moves the stored day, as when the document is read.
      if (COURSE_IDS.includes(course)) lastDay = event.day;
      toJournal(course, entry);
      // The course's list is kept when the new event simply goes on its end, so a screen that reads the events after every answer doesn't pay for the whole log each time.
      const listed = cache.get(course);
      const last = listed?.[listed.length - 1];
      if (listed && (!last || inOrder(last as unknown as StoredEvent, entry) < 0)) cache.set(course, [...listed, event]);
      else cache.delete(course);
      tell();
      void sync();
      return event;
    },
    name() {
      return newestName(known.courses[LEARNER_LOG]?.events ?? [])?.name ?? '';
    },
    rename(text: string): string {
      if (erasing || !erasable.writable()) throw new ProgressPausedError();
      const name = cleanName(text);
      const newest = newestName(known.courses[LEARNER_LOG]?.events ?? []);
      if ((newest?.name ?? '') === name) return name;
      const at = now();
      // One past the highest edit this device has seen, so this one stands whatever the clocks say.
      const event: NameEvent = { type: 'name', name, edit: Math.min((newest?.edit ?? 0) + 1, EDIT_LIMIT), id: makeId(), day: dayOf(at, lastDay, timeZone), at };
      const entry = event as unknown as StoredEvent;
      known = withEvent(known, LEARNER_LOG, entry);
      // The day of a name holds no day of progress, so `lastDay` stays as it is.
      toJournal(LEARNER_LOG, entry);
      tell();
      void sync();
      // The name that stands now. It is the one just given, unless an edited code left a name no edit can count past and dated it ahead.
      return newestName(known.courses[LEARNER_LOG]?.events ?? [])?.name ?? '';
    },
    settled,
    carried() {
      return Object.entries(known.courses).flatMap(([course, log]) => log.events.map((event) => ({ course, event })));
    },
    async merge(events: readonly CarriedEvent[]): Promise<number> {
      while (erasing) await erased;
      if (!erasable.writable()) return 0;
      const courses = new Map<CourseId, unknown[]>();
      for (const item of events as readonly unknown[]) {
        if (typeof item !== 'object' || item === null) continue;
        const { course, event } = item as { course?: unknown; event?: unknown };
        if (typeof course !== 'string' || course === '') continue;
        const list = courses.get(course);
        if (list) list.push(event);
        else courses.set(course, [event]);
      }
      // Read as a document is, so an entry with no ID is left out and everything else is kept as it came.
      const document = storedFromJson({ version: STORAGE_VERSION, courses: Object.fromEntries([...courses].map(([course, list]) => [course, { events: list }])) });
      if (!document) return 0;
      const before = countStored(known);
      const fresh = learn(document);
      const added = countStored(known) - before;
      if (fresh) tell();
      // After a write that failed, events merged before are still only in the page. Sync hands them in again, and this is the try that saves them.
      if (fresh || writeFailed || failedJournalWrites.size > 0) void sync();
      await settled();
      return added;
    },
    async erase(check) {
      while (erasing) await erased;
      erasing = true;
      let release!: () => void;
      erased = new Promise<void>((resolve) => { release = resolve; });
      try {
        await settled();
        return await eraseAlone(async () => {
          checkedErase = check !== undefined;
          eraseRefused = false;
          do {
            again = false;
            await pass();
            if (eraseRefused) {
              // The count starts over, so the save that follows gives way again before it forces a write.
              gaveWay = 0;
              yielded = false;
              return false;
            }
            if (saved) {
              const held = saved;
              saved = null;
              await clearJournal(held);
            }
            if (!yielded) gaveWay = 0;
            yielded = false;
          } while (again);
          if (check && (currentProblem() !== null || journalFailed || failedJournalWrites.size > 0 || foreign.size > 0 || !check())) return false;
          if (!erasable.writable()) return false;
          // The check is local. Only the generation write can yield before it commits.
          await erasable.erase();
          reset();
          watch();
          try { await erasable.clean(); } catch { /* Committed: the next open retries cleanup. */ }
          return true;
        });
      } finally {
        erasing = false;
        checkedErase = false;
        release();
        if (again || heard.length > 0 || eraseRefused) void sync();
        eraseRefused = false;
      }
    },
    problem: currentProblem,
    subscribe(changed) {
      listeners.add(changed);
      return () => void listeners.delete(changed);
    },
    async backupCode(): Promise<BackupCode> {
      await settled();
      // A newer build's document keeps its version. This build's own is written as this build writes it.
      return encodeDocument(newerBuild ? known : { ...known, version: STORAGE_VERSION }, streams);
    },
    async restore(code: BackupCode): Promise<RestoreResult> {
      while (erasing) await erased;
      if (!erasable.writable()) return { ok: false, reason: 'unreadable' };
      const decoded = await decodeDocument(code, streams, RESTORE_LIMIT);
      if (decoded.kind === 'newer-build') return { ok: false, reason: 'newer-build' };
      if (decoded.kind !== 'document') return { ok: false, reason: 'unreadable' };
      if (decoded.document.version > STORAGE_VERSION) return { ok: false, reason: 'newer-build' };
      while (erasing) await erased;
      if (!erasable.writable()) return { ok: false, reason: 'unreadable' };
      const before = countStored(known);
      const latest = addDays(calendarDay(now(), timeZone), 2);
      // No bound on the past: a device whose clock was once far behind made honest events with
      // old days, and the server takes those too. Only a day ahead of the real one can hold
      // the app's day there.
      const document = { ...decoded.document, courses: Object.fromEntries(Object.entries(decoded.document.courses).map(([course, log]) =>
        [course, { events: log.events.filter((event) => !isLocalDate(event.day) || event.day <= latest) }],
      )) };
      const fresh = learn(document);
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

  const watch = () => backend.watch?.(STORAGE_KEY, (text) => {
    if (typeof text === 'string') heard.push(text);
    void sync();
  });
  try { await erasable.clean(eraseAlone); } catch { /* The next open retries cleanup. */ }
  watch();
  await sync();
  await settled();
  return store;
}
