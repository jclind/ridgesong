/**
 * The iOS app's backend and store. iOS can clear a web view's `localStorage` when the
 * phone runs short of space, and it never clears the app's own files. So the text goes to
 * `localStorage` first, which is stored before `write` returns, and every write is copied
 * to a file the app owns. A key `localStorage` has lost is read back from its file.
 *
 * Neither copy is always the newer one. WebKit puts `localStorage` on disk a moment after
 * the call, so an app killed in that moment can come back with an older text there than in
 * its file. At open the file's text is handed to the store as if another writer had stored
 * it, and the store merges the two by event ID.
 */
import { STORAGE_KEY } from '../core/storage';
import type { StorageBackend, Store } from '../core/storage';
import { createStore } from './store';
import type { Locks } from './store';
import { webBackend } from './web-backend';

/**
 * The app's files, one a key. The native side writes a new file and renames it over the
 * old one. `read` resolves `null` only for a key with no file, and rejects when a file is
 * there and can't be read.
 */
export interface AppFiles {
  read(key: string): Promise<string | null>;
  write(key: string, text: string): Promise<void>;
  keys(prefix: string): Promise<readonly string[]>;
  remove(key: string): Promise<void>;
}

/**
 * `fast` is read and written first. `files` keeps a copy that outlasts it. A write is
 * confirmed only once both have it, so the journal keeps an event until its file copy has
 * landed. `kept` is the files' text for keys whose file differed from `fast` at open, and
 * `watch` hands it to the store.
 */
export function mirroredBackend(fast: StorageBackend, files: AppFiles, kept: ReadonlyMap<string, string> = new Map()): StorageBackend {
  return {
    async read(key) {
      const text = await fast.read(key);
      if (text !== null) return text;
      // A file that is there and can't be read rejects, so the store never writes over it blind.
      const lost = await files.read(key);
      // Put it back where the next read and the journal expect it.
      if (lost !== null) await fast.write(key, lost).catch(() => {});
      return lost;
    },
    async write(key, text) {
      // `fast.write` stores the text before it returns, and the copy starts in the same call.
      const stored = fast.write(key, text);
      const copied = files.write(key, text);
      await Promise.all([stored, copied]);
    },
    async keys(prefix) {
      const [here, there] = await Promise.all([fast.keys(prefix), files.keys(prefix)]);
      return [...new Set([...here, ...there])];
    },
    async remove(key) {
      await Promise.all([fast.remove(key), files.remove(key)]);
    },
    watch(key, changed) {
      const file = kept.get(key);
      // Handed over at once, inside the call, so the store's first pass merges it before it writes anything.
      if (file !== undefined) changed(file);
      return () => {};
    },
  };
}

export interface NativeStoreOptions {
  readonly files: AppFiles;
  /** The clock the store stamps events with. Left out, it is the device clock. A dev build passes a shifted one. */
  readonly now?: (() => number) | undefined;
}

/**
 * The backend at open: reads the file and `localStorage` once, and keeps the file's text for
 * `watch` when the two differ. A file that can't be read here is left to `read`, which
 * refuses when `localStorage` has lost the key too.
 */
export async function openMirror(fast: StorageBackend, files: AppFiles): Promise<StorageBackend> {
  const [file, here] = await Promise.all([files.read(STORAGE_KEY).catch(() => null), fast.read(STORAGE_KEY).catch(() => null)]);
  // Only a file that differs from a text `localStorage` still has. With none there, `read` brings the file back itself.
  return mirroredBackend(fast, files, new Map(file !== null && here !== null && file !== here ? [[STORAGE_KEY, file]] : []));
}

/** The store for the page inside the iOS app. */
export async function openNativeStore({ files, now }: NativeStoreOptions): Promise<Store> {
  const locks: Locks | null = typeof navigator !== 'undefined' && navigator.locks ? { request: (name, run) => navigator.locks.request(name, run) } : null;
  return createStore({ backend: await openMirror(webBackend(() => window.localStorage), files), now: now ?? (() => Date.now()), locks });
}
