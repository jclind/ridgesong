/**
 * What sync keeps: what it knows of the server, under one key for each account, and which
 * account this device's progress has joined. Neither is saved progress.
 *
 * Losing the first costs one full pull, so it sits in the page's `localStorage` with none of
 * the store's care, and in the app a copy in a file would buy nothing.
 *
 * Losing the second while the progress is kept is worse: the device would join the next
 * account to sign in, with no question asked. On the web both are in `localStorage` and go
 * together, except under an open page: the store still holds every event and saves them
 * again, so `webSyncDevice` remembers the account in the page and puts it back too. In the
 * app iOS can clear `localStorage` and keep the app's files, where saved progress is. So
 * there the entry keeps the device's account in those files: `backendSyncDevice`.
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

/** Forgets what sync kept of the server for one account. Signing out and deleting an account do this. */
export const forgetSyncMemory = (storage: () => Storage, uid: string): Promise<void> => Promise.resolve().then(() => storage().removeItem(SYNC_PREFIX + uid));

/**
 * The device's account, with a way to forget it on purpose. Deleting an account does that, so
 * the next one to sign in joins unasked. `clear` is handed the account that was deleted and
 * forgets only that one: a device handed to somebody else since stays theirs.
 */
export type KeptDevice = SyncDevice & { clear(account: string): Promise<void> };

/**
 * What the key holds once the device's account was forgotten on purpose. A key that is gone
 * is not that: it is a `localStorage` cleared under the page, and the account is put back.
 * No account's ID is empty, and a device that holds this has joined nobody.
 */
const FORGOTTEN = '';

/** The account this page last saw each `localStorage` hold. A page has one, and a test has one for each stand-in. */
const remembered = new WeakMap<object, string>();

/**
 * The entry writes an account here itself, after the learner has said this device's progress
 * may go to it. It makes one of these for the page and hands it `window` as `events`.
 *
 * A `localStorage` cleared under an open page loses the account, and the page's store saves
 * its progress again from what it holds. So the account goes back the same way: the page
 * remembers the last one it read or wrote, and writes it again when the key is found empty,
 * at the next read and, with `events`, as soon as the page hears of the clearing. Without
 * that the progress would be back with no account on it, and the next account to sign in
 * would take it with no question asked.
 *
 * `clear` forgets the account on purpose. It writes the key with nothing in it, which no
 * page puts an account back over, and every page that reads or hears of it forgets too. It
 * looks at the key and writes it in one go, with nothing awaited between, so another tab
 * can't hand the device to somebody else in the middle.
 */
export function webSyncDevice(storage: () => Storage, events?: Pick<Window, 'addEventListener'>): KeptDevice {
  const read = (): string | null => {
    const box = storage();
    const held = box.getItem(SYNC_DEVICE_KEY);
    if (held === FORGOTTEN) {
      remembered.delete(box);
      return null;
    }
    if (held !== null) {
      remembered.set(box, held);
      return held;
    }
    const before = remembered.get(box);
    if (before === undefined) return null;
    box.setItem(SYNC_DEVICE_KEY, before);
    return before;
  };
  if (events) {
    // The page's own record looks once as it is made. A page that opens signed out reads it at no other time, and would have nothing to put back.
    try {
      read();
    } catch {
      // Blocked. The next read tries again.
    }
  }
  events?.addEventListener('storage', (event: StorageEvent) => {
    // A cleared store names no key, and another tab that removed this one names it with nothing new under it: the
    // account goes back. A tab that wrote the key, with an account or to forget one, is followed.
    if (event.key !== null && event.key !== SYNC_DEVICE_KEY) return;
    try {
      if (event.key !== null && event.newValue !== null) {
        // What that tab wrote, even if the key has gone again since.
        if (event.newValue === FORGOTTEN) remembered.delete(storage());
        else remembered.set(storage(), event.newValue);
        return;
      }
      read();
    } catch {
      // Blocked or full. The next read tries again.
    }
  });
  return {
    read: () => Promise.resolve().then(read),
    write: (account) =>
      Promise.resolve().then(() => {
        const box = storage();
        box.setItem(SYNC_DEVICE_KEY, account);
        remembered.set(box, account);
      }),
    clear: (account) =>
      Promise.resolve().then(() => {
        if (read() !== account) return;
        const box = storage();
        box.setItem(SYNC_DEVICE_KEY, FORGOTTEN);
        remembered.delete(box);
      }),
  };
}

/**
 * The device's account in a place that outlasts `localStorage`, under the same key. In the
 * app the entry hands this the app's own files, `AppFiles`, and never the store's mirrored
 * backend. That backend answers from `localStorage` first and writes there before the file,
 * so a file write that failed, or a `localStorage` that iOS rolled back, would leave the two
 * naming different accounts, and the wrong one could be read. A file is written whole or not
 * at all, and one that can't be read or written makes sync say `failed` and wait. Nothing
 * clears a file under the app, so `clear` removes it. The app has one page, and that page
 * starts no sync while it deletes an account, so nothing writes between the look and the removal.
 */
export function backendSyncDevice(files: Pick<StorageBackend, 'read' | 'write' | 'remove'>): KeptDevice {
  return {
    read: () => files.read(SYNC_DEVICE_KEY),
    write: (account) => files.write(SYNC_DEVICE_KEY, account),
    clear: async (account) => {
      if ((await files.read(SYNC_DEVICE_KEY)) === account) await files.remove(SYNC_DEVICE_KEY);
    },
  };
}
