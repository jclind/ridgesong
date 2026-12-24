/**
 * What sync keeps: what it knows of the server, under one key for each account, and which
 * account this device's progress has joined. Neither is saved progress.
 *
 * Losing the first costs one full pull, so it sits in the page's `localStorage` with none of
 * the store's care, and in the app a copy in a file would buy nothing.
 *
 * Losing the second while the progress is kept is worse: the device would join the next
 * account to sign in, with no question asked. On the web both are in `localStorage` and go
 * together. In the app iOS can clear `localStorage` and keep the app's files, where saved
 * progress is. So there the entry keeps the device's account in those files: `backendSyncDevice`.
 */
import type { StorageBackend } from '../core/storage';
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

/**
 * The device's account in a place that outlasts `localStorage`, under the same key. In the
 * app the entry hands this the app's own files, `AppFiles`, and never the store's mirrored
 * backend. That backend answers from `localStorage` first and writes there before the file,
 * so a file write that failed, or a `localStorage` that iOS rolled back, would leave the two
 * naming different accounts, and the wrong one could be read. A file is written whole or not
 * at all, and one that can't be read or written makes sync say `failed` and wait.
 */
export function backendSyncDevice(files: Pick<StorageBackend, 'read' | 'write'>): SyncDevice {
  return { read: () => files.read(SYNC_DEVICE_KEY), write: (account) => files.write(SYNC_DEVICE_KEY, account) };
}
