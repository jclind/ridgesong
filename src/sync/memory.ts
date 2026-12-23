/**
 * Where sync keeps what it knows of the server, in the page's `localStorage` under one key
 * for each account. It is no saved progress: losing it costs one full pull, so it needs none
 * of the store's care, and in the app a copy in a file would buy nothing.
 */
import type { SyncMemory } from './sync';

/** The prefix of sync's keys. The store's are under `ridgesong.progress`, and none starts with this. */
export const SYNC_PREFIX = 'ridgesong.sync.';

/** `storage` is a function because reading `window.localStorage` itself can throw, in a browser that blocks it. */
export function webSyncMemory(storage: () => Storage, uid: string): SyncMemory {
  const key = SYNC_PREFIX + uid;
  return {
    read: () => Promise.resolve().then(() => storage().getItem(key)),
    write: (text) => Promise.resolve().then(() => storage().setItem(key, text)),
  };
}
