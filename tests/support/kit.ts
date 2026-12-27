/**
 * The half of a sync kit that waits on the device's lock, for a test that hands the account a
 * kit of its own. Every account has a lock: the browser's, shared by its tabs, or in the app
 * the page's own. A browser with none gets no account at all.
 */
import type { SyncKit } from '../../src/account/session';
import { heldAlone, heldBehind, pageLocks, webAccount } from '../../src/account/web';
import type { WebAccountOptions } from '../../src/account/web';
import type { Account } from '../../src/core/account';
import type { SyncLocks } from '../../src/sync/sync';

/** `locks` left out: a lock of the page's own, as in the app, or for a device with one tab. */
export function lockKit(locks: SyncLocks = pageLocks(), wait = 10_000): Pick<SyncKit, 'alone' | 'behind'> {
  return {
    alone: (work) => heldAlone(locks, 'ridgesong.sync', wait, work),
    behind: (work) => heldBehind(locks, 'ridgesong.sync', wait, work),
  };
}

const shared = new WeakMap<object, SyncLocks>();
/** The one lock every tab of a browser shares. `browser` is whatever a test uses to stand for it. */
export function browserLocks(browser: object): SyncLocks {
  let locks = shared.get(browser);
  if (!locks) shared.set(browser, (locks = pageLocks()));
  return locks;
}

/** The account on a window that has a lock manager, or on the app's files. A test that hands in neither has made a mistake. */
export function openedAccount(options: WebAccountOptions): Account {
  const account = webAccount(options);
  if (!account) throw new Error('This window has no lock manager, so it has no account');
  return account;
}
