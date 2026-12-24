/**
 * The account on a page: `createAccount` wired to the window. The hint and sync's own keys
 * are in `localStorage`, the sync loop comes by `import()`, its clock is the page's steady
 * one, and it is woken when the page comes back to the front or the network returns.
 */
import type { Account } from '../core/account';
import type { Store } from '../core/storage';
import { forgetSyncDevice, forgetSyncMemory, webSyncDevice, webSyncMemory } from '../sync/memory';
import type { SyncLocks } from '../sync/sync';
import type { Server } from './server';
import { createAccount } from './session';

/** Where the ID of the account signed in on this device is kept. It is no part of saved progress or of what sync keeps. */
export const ACCOUNT_KEY = 'ridgesong.account';

export interface WebAccountOptions {
  readonly win: Window;
  readonly store: Store;
  /** Loads the server's side. The entry hands in an `import()`, so none of it loads with the page. */
  readonly server: () => Promise<Server>;
}

export function webAccount({ win, store, server }: WebAccountOptions): Account {
  // Reading `localStorage` itself can throw, in a browser that blocks it.
  const storage = () => win.localStorage;
  const device = webSyncDevice(storage);
  return createAccount({
    store,
    server,
    sync: async () => {
      const { startSync } = await import('../sync/sync');
      const manager = win.navigator.locks as LockManager | undefined;
      const locks: SyncLocks | null = manager ? { request: (name, run) => manager.request(name, run) } : null;
      // A clock a changed device clock can't move while the page is open.
      const now = () => win.performance.timeOrigin + win.performance.now();
      return { start: (account, remote) => startSync({ store, remote, account, memory: webSyncMemory(storage, account), device, now, locks }) };
    },
    forget: (account) => forgetSyncMemory(storage, account),
    device: { ...device, clear: () => forgetSyncDevice(storage) },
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
    wake(again) {
      const shown = () => {
        if (win.document.visibilityState === 'visible') again();
      };
      win.document.addEventListener('visibilitychange', shown);
      win.addEventListener('online', again);
      return () => {
        win.document.removeEventListener('visibilitychange', shown);
        win.removeEventListener('online', again);
      };
    },
  });
}
