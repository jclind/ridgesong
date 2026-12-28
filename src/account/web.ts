/**
 * The account on a page: `createAccount` wired to the window. The hint and what sync keeps of
 * the server are in `localStorage`, the sync loop comes by `import()`, its clock is the
 * page's steady one, and it is woken when the page comes back to the front or the network
 * returns.
 *
 * The account the device's progress has joined is one record, made once here, and every sync
 * and the account itself read, write, and clear that one. On the web it is `webSyncDevice`
 * on the window, which puts the account back when `localStorage` is cleared under the page.
 * In the iOS app it is `backendSyncDevice` on the app's own files, and there sync is always
 * handed a lock, the page's own, since a file answers later than `localStorage`.
 */
import { AccountError } from '../core/account';
import type { Account } from '../core/account';
import type { StorageBackend, Store } from '../core/storage';
import { SYNC_DEVICE_KEY, backendSyncDevice, forgetSyncMemory, webSyncDevice, webSyncMemory } from '../sync/memory';
import type { SyncLocks } from '../sync/sync';
import type { Server } from './server';
import { createAccount } from './session';

/** Where the ID of the account signed in on this device is kept. It is no part of saved progress or of what sync keeps. */
export const ACCOUNT_KEY = 'ridgesong.account';
/** Where the days a save to the account went wrong are kept, until something gets through. */
export const TROUBLE_KEY = 'ridgesong.account.trouble';
/** The account whose sign-out could not be finished, kept until it is. A page that is offline can't load the code that ends a session. */
export const OWED_KEY = 'ridgesong.account.leaving';
/** What a delete did before it stopped, kept until the account is deleted, signed in again, or said to stay. */
export const HALT_KEY = 'ridgesong.account.halt';

export interface WebAccountOptions {
  readonly win: Window;
  readonly store: Store;
  /** Loads the server's side. The entry hands in an `import()`, so none of it loads with the page. */
  readonly server: () => Promise<Server>;
  /**
   * Inside the iOS app, the app's own files, where saved progress is. The device's account is
   * kept there and nowhere else. Never the store's mirrored backend, which answers from
   * `localStorage` first.
   */
  readonly files?: Pick<StorageBackend, 'read' | 'write' | 'remove'>;
}

/**
 * A lock for a page that is the only one on its storage, as the app's web view is: one
 * holder at a time, in the order asked. The app hands sync this one and not the web view's
 * lock manager, which a web view may lack or refuse to answer, so sync never runs there
 * without a lock.
 */
export function pageLocks(): SyncLocks {
  const last = new Map<string, Promise<unknown>>();
  return {
    request(name, run) {
      const result = (last.get(name) ?? Promise.resolve()).then(run);
      last.set(name, result.catch(() => undefined));
      return result;
    },
  };
}

/**
 * Runs `work` holding the lock `name`, which every step of sync on this device holds while it
 * runs. So `work` starts once a step on its way is over, in this tab or another, and no step
 * starts until it ends. When the lock isn't given within `wait` ms another tab's step is still
 * running, and `work` is not run: it rejects with an `AccountError`, since what that step
 * sends could land after a delete. It rejects the same way when the lock can't be asked for.
 */
export function heldAlone<Value>(locks: SyncLocks, name: string, wait: number, work: () => Promise<Value>): Promise<Value> {
  return new Promise<Value>((resolve, reject) => {
    let waiting = true;
    const go = (): Promise<void> => {
      if (!waiting) return Promise.resolve();
      waiting = false;
      clearTimeout(timer);
      return work().then(resolve, reject);
    };
    /** The lock didn't come, or can't be asked for. */
    const refused = () => {
      if (!waiting) return;
      waiting = false;
      clearTimeout(timer);
      reject(new AccountError('failed'));
    };
    const timer = setTimeout(refused, wait);
    try {
      // Held until the work is over.
      locks.request(name, go).catch(refused);
    } catch {
      refused();
    }
  });
}

/**
 * Runs `work` holding the lock `name`, and only while holding it. It says `ran` once the work is over, and `busy`,
 * with the work not run, when the lock isn't given within `wait` ms or can't be asked for. For work that is only safe
 * when no other tab is partway through something, and that can be tried again later.
 */
export function heldBehind(locks: SyncLocks, name: string, wait: number, work: () => Promise<void>): Promise<'ran' | 'busy'> {
  return new Promise((resolve, reject) => {
    let waiting = true;
    const busy = () => {
      if (!waiting) return;
      waiting = false;
      clearTimeout(timer);
      resolve('busy');
    };
    const timer = setTimeout(busy, wait);
    const go = (): Promise<void> => {
      if (!waiting) return Promise.resolve();
      waiting = false;
      clearTimeout(timer);
      return work().then(() => resolve('ran'), reject);
    };
    try {
      locks.request(name, go).catch(busy);
    } catch {
      busy();
    }
  });
}

/** The browser's lock manager, or `null` where there is none: Safari before 15.4, and a page that was not served securely. */
function lockManager(win: Window): LockManager | null {
  try {
    return (win.navigator.locks as LockManager | undefined) ?? null;
  } catch {
    return null;
  }
}

/**
 * The account on this page, or `null` in a browser with no Web Locks. A sign-out and a delete are only safe while
 * no other tab is partway through a step of sync or a delete of its own, and the lock is what says so. A browser
 * without one gets no accounts: the entry treats it as a build that has none, and progress on the device works as
 * ever. The app never asks the web view for its lock manager. It has one page, and that page's own lock.
 */
export function webAccount({ win, store, server, files }: WebAccountOptions): Account | null {
  const manager = files ? null : lockManager(win);
  if (!files && !manager) return null;
  const locks: SyncLocks = manager ? { request: (name, run) => manager.request(name, run) } : pageLocks();
  // Reading `localStorage` itself can throw, in a browser that blocks it.
  const storage = () => win.localStorage;
  // One for the page. A second would not know what the first remembers of a cleared `localStorage`.
  const device = files ? backendSyncDevice(files) : webSyncDevice(storage, win);
  if (!files) {
    // The web's record put the account back when it heard `localStorage` was cleared. A page can miss hearing it, and
    // the try can fail. So the record is read again each time the store changes, and the account is back by the time
    // the store has saved its progress again.
    store.subscribe(() => void device.read().catch(() => {}));
  }
  return createAccount({
    store,
    server,
    sync: async () => {
      const { startSync, LOCK_WAIT, SYNC_LOCK } = await import('../sync/sync');
      // A clock a changed device clock can't move while the page is open.
      const now = () => win.performance.timeOrigin + win.performance.now();
      return {
        start: (account, remote, held) => startSync({ store, remote, account, memory: webSyncMemory(storage, account), device, now, locks: held ? null : locks }),
        alone: (work) => heldAlone(locks, SYNC_LOCK, LOCK_WAIT, work),
        behind: (work) => heldBehind(locks, SYNC_LOCK, LOCK_WAIT, work),
      };
    },
    forget: (account) => forgetSyncMemory(storage, account),
    // On the web another tab can join the device to an account, or take it from one, and this page hears it. The app has one page.
    device: files
      ? device
      : {
          ...device,
          watch(changed) {
            const heard = (event: StorageEvent) => {
              if (event.key === SYNC_DEVICE_KEY) changed();
            };
            win.addEventListener('storage', heard);
            return () => win.removeEventListener('storage', heard);
          },
        },
    owed: {
      read: () => storage().getItem(OWED_KEY),
      write: (account) => (account === null ? storage().removeItem(OWED_KEY) : storage().setItem(OWED_KEY, account)),
    },
    halt: {
      read: () => storage().getItem(HALT_KEY),
      write: (text) => (text === null ? storage().removeItem(HALT_KEY) : storage().setItem(HALT_KEY, text)),
    },
    hint: {
      read: () => storage().getItem(ACCOUNT_KEY),
      write: (account) => (account === null ? storage().removeItem(ACCOUNT_KEY) : storage().setItem(ACCOUNT_KEY, account)),
      watch(changed) {
        const heard = (event: StorageEvent) => {
          if (event.key === ACCOUNT_KEY || event.key === null) changed();
        };
        win.addEventListener('storage', heard);
        return () => win.removeEventListener('storage', heard);
      },
    },
    trouble: {
      read: () => storage().getItem(TROUBLE_KEY),
      write: (text) => (text === null ? storage().removeItem(TROUBLE_KEY) : storage().setItem(TROUBLE_KEY, text)),
      today: () => store.today(),
    },
    // Another tab changed who is signed in. This page starts over from what is saved.
    reload: () => win.location.reload(),
    wake(again) {
      const shown = () => {
        if (win.document.visibilityState === 'visible') again();
      };
      // A page the browser put back from the ones it keeps for Back and Forward heard nothing while it was away, and is not always told it is visible again.
      const back = (event: PageTransitionEvent) => {
        if (event.persisted) again();
      };
      win.document.addEventListener('visibilitychange', shown);
      win.addEventListener('online', again);
      win.addEventListener('pageshow', back);
      return () => {
        win.document.removeEventListener('visibilitychange', shown);
        win.removeEventListener('online', again);
        win.removeEventListener('pageshow', back);
      };
    },
  });
}
