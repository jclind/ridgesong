/**
 * What sync keeps in the page's `localStorage`: what it knows of the server, under one key
 * for each account, and which account this device's progress has joined. Neither is saved
 * progress. Losing the first costs one full pull, so it needs none of the store's care, and
 * in the app a copy in a file would buy nothing.
 */
import type { SyncDevice, SyncMemory } from './sync';

/** The prefix of sync's keys. The store's are under `ridgesong.progress`, and none starts with this. */
export const SYNC_PREFIX = 'ridgesong.sync.';
/** The key for the account this device has joined. No account's key is this one: an account's has the prefix's dot. */
export const SYNC_DEVICE_KEY = 'ridgesong.sync';

/** `storage` is a function because reading `window.localStorage` itself can throw, in a browser that blocks it. */
export function webSyncMemory(storage: () => Storage, uid: string): SyncMemory {
  const key = SYNC_PREFIX + uid;
  return {
    read: () => Promise.resolve().then(() => storage().getItem(key)),
    write: (text) => Promise.resolve().then(() => storage().setItem(key, text)),
  };
}

/** The entry writes an account here itself, after the learner has said this device's progress may go to it. */
export function webSyncDevice(storage: () => Storage): SyncDevice {
  return {
    read: () => Promise.resolve().then(() => storage().getItem(SYNC_DEVICE_KEY)),
    write: (account) => Promise.resolve().then(() => storage().setItem(SYNC_DEVICE_KEY, account)),
  };
}
