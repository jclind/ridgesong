/**
 * Erasing moves progress to a new generation. A delayed writer can only write its retired
 * generation. A pending cleanup is repeatable.
 */
import { ERASE_KEY, STORAGE_KEY, SYNC_DEVICE_KEY, SYNC_PREFIX } from '../core/storage';
import type { StorageBackend } from '../core/storage';

interface Generation { readonly id: string; readonly pending?: boolean }
/** Missing or malformed text means the original generation. */
export const generationFrom = (text: string | null): Generation | null => {
  if (text === null) return null;
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value !== 'object' || value === null || !('id' in value) || typeof value.id !== 'string') return null;
    return { id: value.id, ...('pending' in value && value.pending === true ? { pending: true } : {}) };
  } catch { return null; }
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
    if (!readable || (current?.id ?? '') !== (generation?.id ?? '')) retire();
    else generation = current;
    readable = true;
    return !stale;
  };
  const readGeneration = async () => {
    try { return hear(await source.read(ERASE_KEY)); }
    catch (error) { readable = false; throw error; }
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
    if (!readable) await readGeneration();
    if (stale) throw new Error('Progress generation changed');
  };
  const clean = async (alone = (work: () => Promise<void>) => work()) => {
    if (!readable || !generation?.id || stale) return;
    await alone(async () => {
      if (!await readGeneration() || !generation?.id) return;
      const current = prefix(generation.id);
      const remove = async (key: string) => {
        await source.remove(key);
        // The native bridge can resolve a removal even when its file is still there.
        if (await source.read(key) !== null) throw new Error('Progress cleanup did not finish');
      };
      if (generation.pending) {
        await source.write(SYNC_DEVICE_KEY, '');
        for (const key of await source.keys(SYNC_PREFIX)) await remove(key);
        const finished = { id: generation.id };
        await source.write(ERASE_KEY, JSON.stringify(finished));
        generation = finished;
      }
      for (const key of await source.keys(STORAGE_KEY)) if (!key.startsWith(current)) await remove(key);
    });
  };
  source.watch?.(ERASE_KEY, (text) => {
    if (text === undefined) void readGeneration().catch(() => {});
    else hear(text);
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
        if (readable && !stale && watched === keyFor(key)) notify(text);
      }) ?? (() => {});
    },
  };
  return {
    backend, writable, stale: () => stale,
    async erase() {
      if (!readable || stale) throw new Error('Progress generation is unavailable');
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
