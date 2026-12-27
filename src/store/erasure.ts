/**
 * Erasing first closes the journal to new answers, then moves progress to a new generation.
 * A paused writer can only write its retired generation. A pending cleanup is repeatable.
 */
import { ERASE_KEY, STORAGE_KEY, SYNC_DEVICE_KEY, SYNC_PREFIX } from '../core/storage';
import type { StorageBackend } from '../core/storage';

interface Generation { readonly id: string; readonly pending?: boolean; readonly frozen?: boolean }
const generationFrom = (text: string | null): Generation | null => {
  if (text === null) return null;
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value !== 'object' || value === null || !('id' in value) || typeof value.id !== 'string') return null;
    return value as Generation;
  } catch { return null; }
};
const prefix = (id: string) => `${STORAGE_KEY}.generation.${id}.`;

export async function erasableBackend(source: StorageBackend, makeId: () => string, changed: () => void, wait: <T>(work: () => Promise<T>) => Promise<T>, fenceChanged: () => void) {
  let generation: Generation | null = null;
  let readable = true;
  try {
    generation = generationFrom(await source.read(ERASE_KEY));
    if (generation?.frozen) {
      // The eraser holds the progress lock. Once it is free, its freeze either committed or was cut short.
      await wait(async () => {
        generation = generationFrom(await source.read(ERASE_KEY));
        if (generation?.frozen) {
          generation = { id: generation.id };
          await source.write(ERASE_KEY, JSON.stringify(generation));
        }
      });
    }
  } catch { readable = false; }
  let stale = false;
  let ownFreeze = false;
  let frozen = false;
  const retire = () => {
    if (stale) return;
    stale = true;
    changed();
  };
  const keyFor = (key: string): string => generation?.id ? prefix(generation.id) + key : key;
  const hear = (text: string | null) => {
    if (stale) return false;
    const current = generationFrom(text);
    // Losing browser storage is not an erase. Put the fence back with the progress this
    // page still holds, just as the device account record is put back after a clear.
    if (current === null && generation?.id) {
      void source.write(ERASE_KEY, JSON.stringify(generation)).catch(() => {});
      return !stale;
    }
    if ((current?.id ?? '') !== (generation?.id ?? '') && !stale) {
      retire();
    }
    const wasFrozen = frozen;
    frozen = current?.frozen === true;
    if (wasFrozen !== frozen) fenceChanged();
    return !stale && (ownFreeze || !frozen);
  };
  const writable = () => {
    if (stale) return false;
    try { return source.peek ? hear(source.peek(ERASE_KEY)) : ownFreeze || !frozen; }
    catch {
      // A blocked browser store still accepts an answer in memory, as before. Its save
      // reports the failure, and no confirmed erase can start through that blocked store.
      return ownFreeze || !frozen;
    }
  };
  const clean = async () => {
    if (!generation?.id) return;
    const current = prefix(generation.id);
    const remove = async (key: string) => {
      await source.remove(key);
      // The native bridge can resolve a removal even when its file is still there.
      if (await source.read(key) !== null) throw new Error('Progress cleanup did not finish');
    };
    for (const key of await source.keys(STORAGE_KEY)) if (!key.startsWith(current)) await remove(key);
    if (generation.pending) {
      await source.write(SYNC_DEVICE_KEY, '');
      for (const key of await source.keys(SYNC_PREFIX)) await remove(key);
      generation = { id: generation.id };
      await source.write(ERASE_KEY, JSON.stringify(generation));
    }
  };
  try { await clean(); } catch { /* The pending flag keeps cleanup owed to the next open. */ }
  source.watch?.(ERASE_KEY, (text) => {
    if (text !== undefined) hear(text);
  });
  const backend: StorageBackend = {
    read: async (key) => {
      if (!readable) {
        generation = generationFrom(await source.read(ERASE_KEY));
        readable = true;
      }
      if (stale) return null;
      return source.read(keyFor(key));
    },
    write: (key, text) => writable() ? source.write(keyFor(key), text) : Promise.reject(new Error('Progress is being erased')),
    remove: (key) => source.remove(keyFor(key)),
    keys: async (start) => {
      if (stale) return [];
      const mapped = keyFor(start);
      return (await source.keys(mapped)).map((key) => start + key.slice(mapped.length));
    },
    watch(key, notify) {
      const watched = keyFor(key);
      return source.watch?.(watched, (text) => {
        // A delayed write to a retired key is never news for the active generation.
        if (!stale && watched === keyFor(key)) notify(text);
      }) ?? (() => {});
    },
  };
  return {
    backend, writable, stale: () => stale,
    async freeze() {
      ownFreeze = true;
      await source.write(ERASE_KEY, JSON.stringify({ id: generation?.id ?? '', frozen: true }));
    },
    async thaw() {
      ownFreeze = false;
      const current = generationFrom(source.peek ? source.peek(ERASE_KEY) : await source.read(ERASE_KEY));
      if ((current?.id ?? '') === (generation?.id ?? '') && current?.frozen) await source.write(ERASE_KEY, JSON.stringify({ id: generation?.id ?? '' }));
    },
    async erase() {
      const next = { id: makeId(), pending: true };
      try { await source.write(ERASE_KEY, JSON.stringify(next)); }
      catch (error) {
        // A mirrored write can commit to files before its fast copy fails.
        if (generationFrom(await source.read(ERASE_KEY))?.id !== next.id) throw error;
      }
      generation = next;
      ownFreeze = false;
    },
    clean,
  };
}
