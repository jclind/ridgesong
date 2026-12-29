/**
 * The iOS app's backend and store. iOS can clear a web view's `localStorage` when the
 * phone runs short of space, and it never clears the app's own files. So the text goes to
 * `localStorage` first, which is stored before `write` returns, and every write is copied
 * to a file the app owns. A key `localStorage` has lost is read back from its file.
 *
 * Neither copy is always the newer one. WebKit puts `localStorage` on disk a moment after
 * the call, so an app killed in that moment can come back with an older text there than in
 * its file, and a file write that failed leaves the file the older one. So when the two
 * differ at open, the store reads the file, `localStorage`'s text is handed over as if
 * another writer had stored it, and the store merges the two by event ID. The file is the
 * copy that lasts, so until a write has put the merged text in both, the file is what a
 * save is confirmed against.
 */
import { ERASE_KEY, STORAGE_KEY } from '../core/storage';
import type { StorageBackend, Store } from '../core/storage';
import { createStore } from './store';
import { generationFrom } from './erasure';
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
 * landed. `behind` holds, for each key whose copies differed at open, `localStorage`'s text
 * then. Until a write lands in both, a read of that key reads the file, and rejects while the
 * file can't be read, so nothing is written over it blind. `watch` hands the store that text.
 */
export function mirroredBackend(fast: StorageBackend, files: AppFiles, behind: ReadonlyMap<string, string> = new Map()): StorageBackend {
  const differs = new Map(behind);
  return {
    async read(key) {
      // The erase record in files decides the generation, even if WebKit rolled back.
      if (key === ERASE_KEY) return files.read(key);
      if (differs.has(key)) {
        // A missing file holds nothing to lose, so the key reads as `localStorage` has it.
        const file = await files.read(key);
        if (file !== null) return file;
      }
      const text = await fast.read(key);
      if (text !== null) return text;
      // A file that is there and can't be read rejects, so the store never writes over it blind.
      const lost = await files.read(key);
      // Put it back where the next read and the journal expect it.
      if (lost !== null) await fast.write(key, lost).catch(() => {});
      return lost;
    },
    async write(key, text) {
      if (key === ERASE_KEY) {
        await files.write(key, text);
        await fast.write(key, text);
        return;
      }
      // `fast.write` stores the text before it returns, and the copy starts in the same call.
      const stored = fast.write(key, text);
      const copied = files.write(key, text);
      await Promise.all([stored, copied]);
      differs.delete(key);
    },
    async keys(prefix) {
      const [here, there] = await Promise.all([fast.keys(prefix), files.keys(prefix)]);
      return [...new Set([...here, ...there])];
    },
    async remove(key) {
      await Promise.all([fast.remove(key), files.remove(key)]);
      differs.delete(key);
    },
    watch(key, changed) {
      const text = behind.get(key);
      // Handed over at once, inside the call, so the store's first pass merges it before it writes anything.
      if (text !== undefined) changed(text);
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
 * The backend at open: reads the file and `localStorage` once. With the two the same, or
 * nothing in `localStorage`, there is nothing to settle. A missing file is given
 * `localStorage`'s text, which loses nothing. Any other difference, a file that can't be read
 * included, is left for the store to settle through `behind`.
 */
export async function openMirror(fast: StorageBackend, files: AppFiles): Promise<StorageBackend> {
  let generation;
  try { generation = generationFrom(await files.read(ERASE_KEY)); }
  catch (error) {
    const backend = mirroredBackend(fast, files);
    let first = true;
    return { ...backend, read: (key) => {
      // The store must hear that this open skipped reconciliation, even if files recover now.
      if (key === ERASE_KEY && first) { first = false; return Promise.reject(error); }
      return backend.read(key);
    } };
  }
  const key = generation?.id ? `${STORAGE_KEY}.generation.${generation.id}.${STORAGE_KEY}` : STORAGE_KEY;
  const [file, here] = await Promise.all([
    files.read(key).then((text) => ({ text }), () => null),
    fast.read(key).catch(() => null),
  ]);
  if (here === null || file?.text === here) return mirroredBackend(fast, files);
  if (file?.text === null && (await files.write(key, here).then(() => true, () => false))) return mirroredBackend(fast, files);
  return mirroredBackend(fast, files, new Map([[key, here]]));
}

/** The store for the page inside the iOS app. */
export async function openNativeStore({ files, now }: NativeStoreOptions): Promise<Store> {
  const locks: Locks | null = typeof navigator !== 'undefined' && navigator.locks ? { request: (name, run) => navigator.locks.request(name, run) } : null;
  return createStore({ backend: await openMirror(webBackend(() => window.localStorage), files), now: now ?? (() => Date.now()), locks, onErase: () => window.location.reload() });
}
