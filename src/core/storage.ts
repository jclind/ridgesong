/**
 * The storage document and the two interfaces around it: the backend that holds its text,
 * and the store that screens talk to. CONTRACTS.md has the rules.
 */
import type { LocalDate } from './day';
import type { EventDraft, EventId, ProgressEvent } from './events';

/** A course's ID, such as `theory`. The document is keyed by it. */
export type CourseId = string;

/** Course IDs this build can read. The course registry must match these. */
export const COURSE_IDS: readonly CourseId[] = ['theory', 'reading'];

export const STORAGE_VERSION = 1;

/** Everything a course stores. Append-only until an explicit erase: an event is never edited. */
export interface CourseLog {
  readonly events: readonly ProgressEvent[];
}

/**
 * The one document the app stores. It holds events and nothing worked out from them.
 * A backup code is this same document, compressed and written as text.
 */
export interface StorageDocument {
  readonly version: typeof STORAGE_VERSION;
  readonly courses: Readonly<Record<CourseId, CourseLog>>;
}

/** Where the document's text lives in a backend. */
export const STORAGE_KEY = 'ridgesong.progress';
/** Where a document that would not parse is kept, so nothing is thrown away. */
export const UNREADABLE_KEY = 'ridgesong.progress.unreadable';
/**
 * The journal. An event waits under this prefix and its own ID, as plain JSON, from the
 * moment it is recorded until a save of the document that holds it is confirmed.
 */
export const JOURNAL_PREFIX = 'ridgesong.progress.journal.';
export const JOURNAL_VERSION = 1;
/** The generation of saved progress. Retired generations are never read again. */
export const ERASE_KEY = 'ridgesong.erase';
/** Device account records, kept separately from progress. An erase forgets both. */
export const SYNC_DEVICE_KEY = 'ridgesong.sync';
export const SYNC_PREFIX = 'ridgesong.sync.';

/** One journal entry: a single event and the course it belongs to. */
export interface JournalEntry {
  readonly version: typeof JOURNAL_VERSION;
  readonly course: CourseId;
  readonly event: ProgressEvent;
}

/**
 * One stored event as sync carries it: its course, and the event as it was stored. It may be
 * one this build can't read, written by a newer build, and it is carried all the same.
 */
export interface CarriedEvent {
  readonly course: CourseId;
  readonly event: { readonly id: EventId } & Readonly<Record<string, unknown>>;
}

/** A backup code: the document, compressed and encoded as text. Restoring one merges by event ID. */
export type BackupCode = string;

/** What restoring a backup code did. `added` counts the events the code held that this browser did not. */
export type RestoreResult =
  | { readonly ok: true; readonly added: number }
  /** `unreadable`: the text is not a backup code. `newer-build`: a newer build made it, and this one won't guess at it. */
  | { readonly ok: false; readonly reason: 'unreadable' | 'newer-build' };

export function emptyDocument(): StorageDocument {
  return { version: STORAGE_VERSION, courses: {} };
}

/** The latest event day in a course this build has, or `null`. `dayOf` takes this. The learner's name is in no course, and its day is no part of it. */
export function lastStoredDay(document: StorageDocument): LocalDate | null {
  let last: LocalDate | null = null;
  for (const [course, log] of Object.entries(document.courses)) {
    if (!COURSE_IDS.includes(course)) continue;
    for (const event of log.events) if (last === null || event.day > last) last = event.day;
  }
  return last;
}

/**
 * Holds text under a key. On the web this is `localStorage`; in a native shell it is a file
 * the app owns. Text operations are async because a file is. The web also offers a synchronous peek at the generation.
 */
export interface StorageBackend {
  /** The text under `key`, or `null` when there is none. */
  read(key: string): Promise<string | null>;
  /** Web storage's immediate read of the generation, before a tap can record an answer. */
  peek?(key: string): string | null;
  /**
   * Replaces the text under `key`. Rejects when the write fails, such as a full or blocked store.
   * The write is whole or not at all: a reader never finds half of a text. A file backend
   * writes beside the file and renames over it.
   * Where the storage allows it, the text is stored before `write` returns, not only before
   * its promise resolves. The journal leans on that to save an answer inside the tap.
   */
  write(key: string, text: string): Promise<void>;
  /** Every key that starts with `prefix`, in any order. The store finds journal entries with it. */
  keys(prefix: string): Promise<readonly string[]>;
  /** Removes `key` and its text. Removing a key that isn't there is not an error. */
  remove(key: string): Promise<void>;
  /**
   * Calls `changed` when someone else, such as another tab, writes `key`. Returns a function that stops it.
   * A backend that knows the text the other writer stored passes it, because a later write
   * may already have replaced it. A backend with only one writer leaves `watch` out.
   */
  watch?(key: string, changed: (text?: string | null) => void): () => void;
}

/** Why progress is not being saved as it should. The host turns each into a notice. */
export type StoreProblem =
  /** The stored document would not parse. It was kept under `UNREADABLE_KEY` and the app started fresh. */
  | 'unreadable'
  /** A write or a read failed. Events since then live only in this page's memory. */
  | 'write-failed'
  /** A newer build wrote the stored document. This page reads it and never rewrites it, so its own events wait in the journal. */
  | 'newer-build';

/** The local erase or a retired generation stopped progress between the screen's input check and its write. */
export class ProgressPausedError extends Error {
  constructor() { super('The device is being erased. Reload the page.'); }
}

/** Stops that screen callback without hiding any other error. A stale page reloads. */
export function tryProgress(work: () => void): boolean {
  try { work(); return true; }
  catch (error) {
    if (error instanceof ProgressPausedError) return false;
    throw error;
  }
}

/** What a screen sees of saved progress, through `ctx.store`. */
export interface Store {
  /** False during the local erase step or while this page belongs to a retired generation. */
  writable(): boolean;
  /** Today, from `dayOf` with the clock and the last stored day. Every "today" in the app is this one. */
  today(): LocalDate;
  /**
   * A course's events, oldest day first. Includes events recorded in this page that are still being written.
   * Leaves out any stored event whose `type` this build doesn't know. Those stay in the stored text.
   * An event of a known type from a run kind this build doesn't know is handed over, so its
   * `run.kind` can be text outside `RunKind`. Check with `isRunKind` before reading by kind.
   */
  events(course: CourseId): readonly ProgressEvent[];
  /**
   * Adds an event. The store stamps `id`, `day`, and `at` and returns the event at once, so
   * a screen never waits on storage. The event is in the journal before this returns, and
   * the write of the document starts right away. Throws `ProgressPausedError` during an erase.
   */
  record(course: CourseId, draft: EventDraft): ProgressEvent;
  /** The learner's name, or empty text when they have given none. The newest edit stands, from this device or another. */
  name(): string;
  /**
   * Gives the learner a name, or with empty text takes it away. The name is trimmed and cut to
   * `NAME_LIMIT` characters, and is saved as an event, the way `record` saves one. Returns
   * the name that then stands, which is the one given. Saves nothing when that is the name already.
   * Throws `ProgressPausedError` during an erase.
   */
  rename(name: string): string;
  /** Resolves when every event recorded so far has been written or has failed. Never rejects. */
  settled(): Promise<void>;
  /** Everything saved so far, as a backup code. */
  backupCode(): Promise<BackupCode>;
  /** Merges a backup code into saved progress, by event ID. Restoring the same code twice adds nothing. Never rejects. */
  restore(code: BackupCode): Promise<RestoreResult>;
  /** Every stored event of every course, as stored, the ones this build can't read among them. Sync sends these. */
  carried(): readonly CarriedEvent[];
  /**
   * Merges events from elsewhere into saved progress, by event ID, as `restore` does a code.
   * Resolves to how many were new. An entry with no ID, or no course, is left out. Never rejects.
   */
  merge(events: readonly CarriedEvent[]): Promise<number>;
  /**
   * Erases every log, journal entry, and device account record. Keeps the reminder choice.
   * With `check`, drains local reads under the progress lock, then checks without yielding before
   * the generation write. False refuses the erase. Rejects only before the commit. A later open
   * finishes cleanup that stopped after the commit.
   */
  erase(check?: () => boolean): Promise<boolean>;
  /** The current problem, or `null`. */
  problem(): StoreProblem | null;
  /** Calls `changed` after events, the name, or the problem change. Returns a function that stops it. */
  subscribe(changed: () => void): () => void;
}
