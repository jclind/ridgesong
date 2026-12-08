/** A backend that keeps its text in memory. The seeder plays a learner against one of these. */
import type { StorageBackend } from '../core/storage';

export interface MemoryBackend extends StorageBackend {
  /** The text under `key` right now, or `null`. */
  peek(key: string): string | null;
}

export function memoryBackend(start: Readonly<Record<string, string>> = {}): MemoryBackend {
  const texts = new Map(Object.entries(start));
  return {
    read: (key) => Promise.resolve(texts.get(key) ?? null),
    write: (key, text) => {
      texts.set(key, text);
      return Promise.resolve();
    },
    keys: (prefix) => Promise.resolve([...texts.keys()].filter((key) => key.startsWith(prefix))),
    remove: (key) => {
      texts.delete(key);
      return Promise.resolve();
    },
    peek: (key) => texts.get(key) ?? null,
  };
}
