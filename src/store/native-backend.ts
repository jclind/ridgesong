/**
 * The iOS app's backend and store. iOS can clear a web view's `localStorage` when the
 * phone runs short of space, and it never clears the app's own files. So the text goes to
 * `localStorage` first, which is stored before `write` returns, and every write is copied
 * to a file the app owns. A key `localStorage` has lost is read back from its file.
 */
import type { StorageBackend, Store } from '../core/storage';
import { createStore } from './store';
import type { Locks } from './store';
import { webBackend } from './web-backend';

/** The app's files, one a key. The native side writes a new file and renames it over the old one. */
export interface AppFiles {
  read(key: string): Promise<string | null>;
  write(key: string, text: string): Promise<void>;
  keys(prefix: string): Promise<readonly string[]>;
  remove(key: string): Promise<void>;
}

/**
 * `fast` is read and written first, and holds the newest text, since every write reaches it
 * before the file. `files` keeps a copy that outlasts it. A copy that fails to reach a file
 * fails nothing: the next save writes the whole text again. One writer, so no `watch`.
 */
export function mirroredBackend(fast: StorageBackend, files: AppFiles, failed: (error: unknown) => void = () => {}): StorageBackend {
  return {
    async read(key) {
      const text = await fast.read(key);
      if (text !== null) return text;
      const kept = await files.read(key).catch(() => null);
      // Put it back where the next read and the journal expect it.
      if (kept !== null) await fast.write(key, kept).catch(() => {});
      return kept;
    },
    async write(key, text) {
      // `fast.write` stores the text before it returns, and the copy starts in the same call.
      const stored = fast.write(key, text);
      const copied = files.write(key, text).catch(failed);
      await stored;
      await copied;
    },
    async keys(prefix) {
      const [here, kept] = await Promise.all([fast.keys(prefix), files.keys(prefix).catch(() => [])]);
      return [...new Set([...here, ...kept])];
    },
    async remove(key) {
      await Promise.all([fast.remove(key), files.remove(key).catch(failed)]);
    },
  };
}

export interface NativeStoreOptions {
  readonly files: AppFiles;
  /** Told when a copy fails to reach its file. */
  readonly failed?: (error: unknown) => void;
}

/** The store for the page inside the iOS app. */
export function openNativeStore({ files, failed }: NativeStoreOptions): Promise<Store> {
  const locks: Locks | null = typeof navigator !== 'undefined' && navigator.locks ? { request: (name, run) => navigator.locks.request(name, run) } : null;
  return createStore({ backend: mirroredBackend(webBackend(() => window.localStorage), files, failed), now: () => Date.now(), locks });
}
