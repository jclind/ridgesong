/**
 * Erasing moves progress to a new generation. A delayed writer can only write its retired
 * generation. A pending cleanup is repeatable.
 */
import { ERASE_KEY, STORAGE_KEY, SYNC_DEVICE_KEY, SYNC_PREFIX } from '../core/storage';
import type { StorageBackend } from '../core/storage';

interface Generation { readonly id: string; readonly pending?: boolean }
/** Missing means the original generation. Unreadable text never means generation 0. */
export const generationFrom = (text: string | null): Generation | null => {
  if (text === null) return null;
  const value: unknown = JSON.parse(text);
  if (typeof value !== 'object' || value === null || !('id' in value) || typeof value.id !== 'string') throw new Error('Progress generation is unreadable');
  return { id: value.id, ...('pending' in value && value.pending === true ? { pending: true } : {}) };
};
const prefix = (id: string) => `${STORAGE_KEY}.generation.${id}.`;

export async function erasableBackend(source: StorageBackend, makeId: () => string, changed: () => void) {
  let generation: Generation | null = null;
  let readable = true;
  try { generation = generationFrom(await source.read(ERASE_KEY)); }
  catch { readable = false; }
  let stale = false;
  const retire = () => {
    if (stale) return;
    stale = true;
    changed();
  };
  const keyFor = (key: string): string => generation?.id ? prefix(generation.id) + key : key;
  const hear = (text: string | null) => {
    if (stale) return false;
    const current = generationFrom(text);
    if ((current?.id ?? '') !== (generation?.id ?? '')) retire();
    readable = true;
    return !stale;
  };
  const writable = () => {
    if (stale) return false;
    try { return source.peek ? hear(source.peek(ERASE_KEY)) : true; }
    catch {
      readable = false;
      // Accept in memory while storage is blocked. No key is written without a known generation.
      return true;
    }
  };
  const ready = async () => {
    if (!readable) hear(await source.read(ERASE_KEY));
    if (stale) throw new Error('Progress generation changed');
  };
  const clean = async () => {
    if (!readable || !generation?.id) return;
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
      const finished = { id: generation.id };
      await source.write(ERASE_KEY, JSON.stringify(finished));
      generation = finished;
    }
  };
  try { await clean(); } catch { /* The pending flag keeps cleanup owed to the next open. */ }
  source.watch?.(ERASE_KEY, (text) => {
    if (text !== undefined) {
      try { hear(text); } catch { readable = false; }
    }
  });
  const backend: StorageBackend = {
    read: async (key) => {
      await ready();
      return source.read(keyFor(key));
    },
    write: (key, text) => {
      if (!writable() || !readable) return Promise.reject(new Error('Progress generation is unavailable'));
      return source.write(keyFor(key), text);
    },
    remove: async (key) => { await ready(); await source.remove(keyFor(key)); },
    keys: async (start) => {
      await ready();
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
    async erase() {
      const next = { id: makeId(), pending: true };
      try { await source.write(ERASE_KEY, JSON.stringify(next)); }
      catch (error) {
        // A mirrored write can commit to files before its fast copy fails.
        if (generationFrom(await source.read(ERASE_KEY))?.id !== next.id) throw error;
      }
      generation = next;
      readable = true;
    },
    clean,
  };
}
