import { describe, expect, it } from 'vitest';
import { createAccount, deleting } from '../../src/account/session';
import type { Server } from '../../src/account/server';
import { ACCOUNT_KEY, OWED_KEY, heldAlone, heldBehind, webAccount } from '../../src/account/web';
import type { AccountSync } from '../../src/core/account';
import type { EventDraft, Run } from '../../src/core/events';
import type { Store } from '../../src/core/storage';
import { createStore } from '../../src/store/store';
import { startSync } from '../../src/sync';
import { forgetSyncMemory, webSyncDevice, webSyncMemory } from '../../src/sync/memory';
import type { SyncLocks } from '../../src/sync/sync';
import { fakeLocks, origin } from '../support/origin';
import { world } from '../support/servers';
import type { FakeServer, World } from '../support/servers';

const run: Run = { kind: 'lesson', id: 'run-1', section: '1', lesson: 'chord-1' };
const answer: EventDraft = { type: 'answer', run, questionId: 'v1:spellChord:C:1', correct: true };
const finished: EventDraft = { type: 'end', run, result: 'completed' };
const NOW = Date.parse('2026-12-23T15:00:00Z');
const openStore = (tab = origin().tab()): Promise<Store> => createStore({ backend: tab, now: () => NOW, timeZone: 'America/New_York', locks: fakeLocks() });
const until = async (done: () => boolean, what = 'it') => {
  for (let wait = 0; wait < 400 && !done(); wait++) await new Promise((resolve) => setTimeout(resolve, 1));
  expect(done(), what).toBe(true);
};
const rest = () => new Promise((resolve) => setTimeout(resolve, 30));

function gate() {
  let open!: () => void;
  let reached!: () => void;
  const arrived = new Promise<void>((resolve) => {
    reached = resolve;
  });
  const wait = new Promise<void>((resolve) => {
    open = resolve;
  });
  return {
    arrived,
    hold() {
      reached();
      return wait;
    },
    release() {
      open();
    },
  };
}

function sharedStorage() {
  const items = new Map<string, string>();
  const listeners = new Map<symbol, Set<(event: StorageEvent) => void>>();
  const dispatch = (from: symbol, event: Partial<StorageEvent>) => {
    for (const [id, set] of listeners) {
      if (id === from) continue;
      for (const fn of [...set]) fn(event as StorageEvent);
    }
  };
  const storage = (self: symbol): Storage =>
    ({
      getItem: (key: string) => items.get(key) ?? null,
      setItem(key: string, value: string) {
        const oldValue = items.get(key) ?? null;
        items.set(key, value);
        if (oldValue !== value) dispatch(self, { key, oldValue, newValue: value });
      },
      removeItem(key: string) {
        const oldValue = items.get(key) ?? null;
        if (!items.delete(key)) return;
        dispatch(self, { key, oldValue, newValue: null });
      },
      get length() {
        return items.size;
      },
    }) as Storage;
  const makeWindow = (self: symbol, locks?: LockManager) => {
    const set = new Set<(event: StorageEvent) => void>();
    listeners.set(self, set);
    const localStorage = storage(self);
    const wakeHandlers = new Set<() => void>();
    const win = {
      // The page asked to load again. These tests open the page that loads by hand.
      location: { reload() {} },
      localStorage,
      navigator: locks ? { locks } : {},
      performance: { timeOrigin: NOW, now: () => 0 },
      document: {
        visibilityState: 'visible',
        addEventListener: () => {},
        removeEventListener: () => {},
      },
      addEventListener(type: string, listener: (event: StorageEvent) => void) {
        if (type === 'storage') set.add(listener);
        if (type === 'online') wakeHandlers.add(listener as unknown as () => void);
      },
      removeEventListener(type: string, listener: (event: StorageEvent) => void) {
        if (type === 'storage') set.delete(listener);
        if (type === 'online') wakeHandlers.delete(listener as unknown as () => void);
      },
    } as unknown as Window;
    return {
      win,
      wake: () => wakeHandlers.forEach((fn) => fn()),
      close: () => void listeners.delete(self),
    };
  };
  const watch = (self: symbol, key: string, fn: () => void) => {
    const set = listeners.get(self) ?? new Set<(event: StorageEvent) => void>();
    listeners.set(self, set);
    const wrapped = (event: StorageEvent) => {
      if (event.key === key || event.key === null) fn();
    };
    set.add(wrapped);
    return () => void set.delete(wrapped);
  };
  return { items, storage, makeWindow, watch };
}

function sharedLocks(): SyncLocks {
  let last: Promise<unknown> = Promise.resolve();
  return {
    request(_name, work) {
      const result = last.then(work);
      last = result.catch(() => undefined);
      return result;
    },
  };
}

interface TabOptions {
  who?: string;
  browser?: ReturnType<typeof sharedStorage>;
  storeOrigin?: ReturnType<typeof origin>;
  locks?: SyncLocks | null;
  lockWait?: number;
  session?: string;
  sharedServer?: FakeServer;
  wrapServer?: (base: FakeServer) => Server;
  loadServer?: (base: Server) => Promise<Server>;
}

async function openTab(w: World, opts: TabOptions = {}) {
  const id = Symbol('tab');
  const browser = opts.browser ?? sharedStorage();
  const storeOrigin = opts.storeOrigin ?? origin();
  const store = await openStore(storeOrigin.tab());
  const learner = { name: opts.who ?? 'alice' };
  // The browser stands for the device: every tab of it, and a later visit, has the one session.
  const baseServer = opts.sharedServer ?? w.server(() => learner.name, browser);
  if (opts.session && !opts.sharedServer) baseServer.set(opts.session);
  const server: Server = opts.wrapServer ? opts.wrapServer(baseServer) : baseServer;
  const storage = () => browser.storage(id);
  const device = webSyncDevice(storage);
  const starts: string[] = [];
  const hooks = { wake: () => {} };
  const locks = opts.locks ?? null;
  const account = createAccount({
    store,
    server: () => (opts.loadServer ? opts.loadServer(server) : Promise.resolve(server)),
    sync: () =>
      Promise.resolve({
        start(uid, remote) {
          starts.push(uid);
          return startSync({ store, remote, account: uid, memory: webSyncMemory(storage, uid), device, now: () => NOW, locks });
        },
        ...(locks ? { alone: (work) => heldAlone(locks, 'ridgesong.sync', opts.lockWait ?? 10_000, work), behind: (work) => heldBehind(locks, 'ridgesong.sync', opts.lockWait ?? 10_000, work) } : {}),
      }),
    forget: (uid) => forgetSyncMemory(storage, uid),
    device,
    owed: {
      read: () => storage().getItem(OWED_KEY),
      write: (uid) => (uid === null ? storage().removeItem(OWED_KEY) : storage().setItem(OWED_KEY, uid)),
    },
    hint: {
      read: () => storage().getItem(ACCOUNT_KEY),
      write: (uid) => (uid === null ? storage().removeItem(ACCOUNT_KEY) : storage().setItem(ACCOUNT_KEY, uid)),
      watch: (changed) => browser.watch(id, ACCOUNT_KEY, changed),
    },
    wake(again) {
      hooks.wake = again;
      return () => {};
    },
  });
  const sync = (): AccountSync | null => {
    const s = account.state();
    return s.status === 'signed-in' ? s.sync : null;
  };
  return {
    browser,
    store,
    learner,
    server: baseServer,
    starts,
    account,
    sync,
    wake: () => hooks.wake(),
    synced: () => until(() => sync() === 'ok', 'sync is ok'),
  };
}

describe("a delete's mark, where a review found it could go wrong", () => {
  it('webAccount without Web Locks does not inspect a delete mark or start sync mid-delete', async () => {
    const w = world();
    const browser = sharedStorage();
    const storeOrigin = origin();
    const sharedAuth = w.server(() => 'alice');
    const pauseErase = gate();

    const tab1Win = browser.makeWindow(Symbol('tab1'));
    const store1 = await openStore(storeOrigin.tab());
    store1.record('theory', answer);
    await store1.settled();
    const tab1Server: Server = {
      ...sharedAuth,
      async erase(uid) {
        // Erase deletes existing events, then pauses before returning (or before identity.remove).
        await sharedAuth.erase(uid);
        await pauseErase.hold();
      },
    };
    const tab1 = webAccount({ win: tab1Win.win, store: store1, server: () => Promise.resolve(tab1Server) });
    expect(await tab1.signIn()).toEqual({ ok: true });
    await until(() => {
      const s = tab1.state();
      return s.status === 'signed-in' && s.sync === 'ok';
    }, 'tab1 synced');
    expect(w.held('uid-alice')).toHaveLength(1);

    // Tab 1 starts deleting Alice: sets ~uid-alice and pauses after erasing events.
    const removing = tab1.remove();
    await pauseErase.arrived;
    expect(browser.items.get(ACCOUNT_KEY)).toBe(deleting('uid-alice'));
    expect(w.held('uid-alice')).toEqual([]);

    // Tab 2 opens in the same browser (no navigator.locks). Per CONTRACTS.md, with no Web Locks
    // it must NOT inspect the mark, must fall back to signed-out, leave ~uid-alice intact, and start no sync.
    const tab2Win = browser.makeWindow(Symbol('tab2'));
    const store2 = await openStore(storeOrigin.tab());
    const tab2 = webAccount({ win: tab2Win.win, store: store2, server: () => Promise.resolve(sharedAuth) });
    await rest();

    expect(tab2.state()).toEqual({ status: 'signed-out' });
    expect(browser.items.get(ACCOUNT_KEY)).toBe(deleting('uid-alice'));

    pauseErase.release();
    expect(await removing).toEqual({ ok: true });
    await rest();
    // Nothing may have been pushed back onto Firestore after Tab 1's erase.
    expect(w.held('uid-alice')).toEqual([]);

    tab1Win.close();
    tab2Win.close();
  });

  it('a second tab that signs in during a delete, in a browser without Web Locks, undoes nothing: the account is marked, so it sends nothing, and nothing is left behind when the delete ends', async () => {
    const w = world();
    const browser = sharedStorage();
    const storeOrigin = origin();
    const sharedAuth = w.server(() => 'alice');
    const pauseErase = gate();
    const tab1Win = browser.makeWindow(Symbol('tab1'));
    const store1 = await openStore(storeOrigin.tab());
    store1.record('theory', answer);
    await store1.settled();
    const tab1Server: Server = {
      ...sharedAuth,
      async erase(uid) {
        await sharedAuth.erase(uid);
        await pauseErase.hold();
      },
    };
    const tab1 = webAccount({ win: tab1Win.win, store: store1, server: () => Promise.resolve(tab1Server) });
    expect(await tab1.signIn()).toEqual({ ok: true });
    await until(() => {
      const state = tab1.state();
      return state.status === 'signed-in' && state.sync === 'ok';
    }, 'tab1 synced');
    // Tab 1 has marked the account and erased its events, and is waiting to remove it.
    const removing = tab1.remove();
    await pauseErase.arrived;
    expect(w.marked('uid-alice')).toBe(true);
    expect(w.held('uid-alice')).toEqual([]);
    // Tab 2 opens on the delete's mark with no lock to wait behind, so it is signed out. The learner signs in there, to the same account.
    const tab2Win = browser.makeWindow(Symbol('tab2'));
    const store2 = await openStore(storeOrigin.tab());
    const tab2 = webAccount({ win: tab2Win.win, store: store2, server: () => Promise.resolve(sharedAuth) });
    await rest();
    expect(tab2.state()).toEqual({ status: 'signed-out' });
    expect(await tab2.signIn()).toEqual({ ok: true });
    await until(() => {
      const state = tab2.state();
      return state.status === 'signed-in' && state.sync === 'leaving';
    }, "tab2 to say the delete didn't finish");
    await rest();
    // Nothing was taken off the server's mark, and nothing was sent to the account.
    expect(w.marked('uid-alice')).toBe(true);
    expect(w.held('uid-alice')).toEqual([]);
    // Tab 1's delete runs to its end: the session is still the account's, which is all it needs. Nothing is on the server for the account it says is deleted.
    pauseErase.release();
    expect(await removing).toEqual({ ok: true });
    await rest();
    expect(w.held('uid-alice')).toEqual([]);
    expect(w.uidOf('alice')).toBe('uid-alice-2');
    expect(browser.items.has(ACCOUNT_KEY)).toBe(false);
    tab1Win.close();
    tab2Win.close();
  });

  it('webAccount without Web Locks hands over no lock to wait behind, so a page that left a mark alone never flashes signed in when it wakes', async () => {
    const w = world();
    const browser = sharedStorage();
    browser.items.set(ACCOUNT_KEY, deleting('uid-alice'));
    const auth = w.server(() => 'alice');
    auth.set('uid-alice');
    const tabWin = browser.makeWindow(Symbol('tab'));
    const tab = webAccount({ win: tabWin.win, store: await openStore(), server: () => Promise.resolve(auth) });
    await rest();
    expect(tab.state()).toEqual({ status: 'signed-out' });
    const seen: string[] = [];
    tab.subscribe(() => seen.push(tab.state().status));
    // The network comes back, twice. The session is still on the device, and the mark still names it.
    tabWin.wake();
    await rest();
    tabWin.wake();
    await rest();
    expect(seen).toEqual([]);
    expect(browser.items.get(ACCOUNT_KEY)).toBe(deleting('uid-alice'));
    tabWin.close();
  });

  it('stop() called during a failing remove() preserves the ~<id> mark so the next visit comes back as the account, with its delete to finish', async () => {
    const w = world();
    const browser = sharedStorage();
    const storeOrigin = origin();
    const locks = sharedLocks();
    const pauseErase = gate();

    const phone = await openTab(w, { browser, storeOrigin, locks, who: 'alice' });
    phone.store.record('theory', answer);
    phone.store.record('theory', finished);
    await phone.account.signIn();
    await phone.synced();
    expect(w.held('uid-alice')).toHaveLength(2);

    // Erase deletes half the events on the server, then fails offline while page stops.
    phone.server.fail.erase = 'offline';
    const baseErase = phone.server.erase.bind(phone.server);
    phone.server.erase = async (uid) => {
      await pauseErase.hold();
      return baseErase(uid);
    };

    const removing = phone.account.remove();
    await pauseErase.arrived;
    expect(browser.items.get(ACCOUNT_KEY)).toBe(deleting('uid-alice'));

    // Page teardown stops the account and aborts the in-flight erase.
    phone.account.stop();
    pauseErase.release();
    await removing;

    // Alice's account still exists on the server with half her events gone: the mark must NOT be cleared to null.
    expect(browser.items.get(ACCOUNT_KEY)).toBe(deleting('uid-alice'));

    // The next visit must open signed in as Alice. Her account is marked, so the page says the delete didn't finish, and nothing is put back.
    const next = await openTab(w, { browser, storeOrigin, locks, who: 'alice', session: 'uid-alice' });
    expect(next.account.state()).toMatchObject({ status: 'signed-in', id: 'uid-alice' });
    await until(() => next.sync() === 'leaving', "the page to say the delete didn't finish");
    expect(w.held('uid-alice')).toHaveLength(1);
    expect(next.starts).toEqual([]);
    next.account.stop();
  });

  it('resume() does not overwrite a newer account hint if another tab signs someone else in while confirm() is in flight', async () => {
    const w = world();
    const browser = sharedStorage();
    const storeOrigin = origin();
    const locks = sharedLocks();
    const sharedAuth = w.server(() => 'alice');
    sharedAuth.set('uid-alice');
    browser.items.set(ACCOUNT_KEY, deleting('uid-alice'));

    const pauseConfirm = gate();
    let holdFirstConfirm = true;
    const tab1 = await openTab(w, {
      browser,
      storeOrigin,
      locks,
      sharedServer: sharedAuth,
      wrapServer: (base) => ({
        ...base,
        identity: {
          ...base.identity,
          async confirm() {
            if (holdFirstConfirm) {
              holdFirstConfirm = false;
              await pauseConfirm.hold();
              // Alice's account still stands on the server.
              return 'stands' as const;
            }
            return base.identity.confirm();
          },
        },
      }),
    });

    // Tab 1 enters resume(), acquires SYNC_LOCK, and awaits confirm().
    await pauseConfirm.arrived;

    // Tab 2 opens on ~uid-alice (with a short lockWait so its resume() times out while Tab 1 holds the lock),
    // then the learner signs out Alice and signs in as Bob.
    const tab2Auth = w.server(() => 'bob');
    tab2Auth.set('uid-alice');
    const tab2 = await openTab(w, {
      browser,
      storeOrigin,
      locks,
      lockWait: 10,
      who: 'bob',
      sharedServer: tab2Auth,
    });
    await rest();
    await tab2.account.signOut();
    expect(await tab2.account.signIn()).toEqual({ ok: true });
    sharedAuth.set('uid-bob');
    expect(browser.items.get(ACCOUNT_KEY)).toBe('uid-bob');
    expect(tab2.account.state()).toMatchObject({ status: 'signed-in', id: 'uid-bob' });

    // Now Tab 1's stale confirm() for Alice resolves true.
    pauseConfirm.release();
    await rest();

    // Tab 1 must NOT overwrite Bob's hint with 'uid-alice' or kick Bob out of Tab 2.
    expect(browser.items.get(ACCOUNT_KEY)).toBe('uid-bob');
    expect(tab2.account.state()).toMatchObject({ status: 'signed-in', id: 'uid-bob' });
    tab1.account.stop();
    tab2.account.stop();
  });

  it('resume() checks stopped after await load() and does not call confirm() on a stopped account', async () => {
    const w = world();
    const browser = sharedStorage();
    const locks = sharedLocks();
    browser.items.set(ACCOUNT_KEY, deleting('uid-alice'));

    const pauseLoad = gate();
    const tab = await openTab(w, {
      browser,
      locks,
      who: 'alice',
      session: 'uid-alice',
      loadServer: async (base) => {
        await pauseLoad.hold();
        return base;
      },
    });
    await pauseLoad.arrived;

    tab.account.stop();
    pauseLoad.release();
    await rest();

    expect(tab.server.calls.confirm).toBe(0);
    expect(browser.items.get(ACCOUNT_KEY)).toBe(deleting('uid-alice'));
  });

  it('an offline signOut() on a ~<id> mark finishes the owed sign-out when the network returns on wake', async () => {
    const w = world();
    const browser = sharedStorage();
    const locks = sharedLocks();
    browser.items.set(ACCOUNT_KEY, deleting('uid-alice'));

    let failLoad = true;
    const tab = await openTab(w, {
      browser,
      locks,
      who: 'alice',
      session: 'uid-alice',
      loadServer: (base) => (failLoad ? Promise.reject(new Error('offline')) : Promise.resolve(base)),
    });
    await rest();
    expect(tab.account.state()).toMatchObject({ status: 'signed-in', id: 'uid-alice' });

    // Learner signs out while offline: sign-out is recorded as owed, state is signed-out.
    await tab.account.signOut();
    expect(tab.account.state()).toEqual({ status: 'signed-out' });
    expect(browser.items.get(OWED_KEY)).toBe('uid-alice');
    expect(tab.server.identity.current()).toBe('uid-alice');

    // Network returns and page wakes once: the owed sign-out must finish.
    failLoad = false;
    tab.wake();
    await rest();

    expect(tab.server.identity.current()).toBeNull();
    expect(browser.items.has(OWED_KEY)).toBe(false);
    expect(tab.account.state()).toEqual({ status: 'signed-out' });
    tab.account.stop();
  });

  it('signing out on a ~<id> mark while resume() cannot run does not sign the learner back in on wake', async () => {
    const w = world();
    const browser = sharedStorage();
    const locks = sharedLocks();
    browser.items.set(ACCOUNT_KEY, deleting('uid-alice'));

    const sharedAuth = w.server(() => 'alice');
    sharedAuth.set('uid-alice');
    sharedAuth.fail.signOut = true;

    const tab = await openTab(w, {
      browser,
      locks,
      lockWait: 10,
      sharedServer: sharedAuth,
    });
    // Hold the lock so resume() cannot look when signOut() runs.
    const holdLock = gate();
    void locks.request('ridgesong.sync', () => holdLock.hold());
    await holdLock.arrived;
    await rest();

    await tab.account.signOut();
    expect(tab.account.state()).toEqual({ status: 'signed-out' });

    // Page wakes while the lock is still held: learner already signed out and must stay signed out.
    tab.wake();
    await rest();
    expect(tab.account.state()).toEqual({ status: 'signed-out' });

    holdLock.release();
    tab.account.stop();
  });

  it('a cancelled signIn() over a stale ~<id> delete mark clears the mark instead of restoring it', async () => {
    const w = world();
    const browser = sharedStorage();
    // Stale delete mark on a browser with no Web Locks (no kit.alone).
    browser.items.set(ACCOUNT_KEY, deleting('uid-alice'));

    const tab = await openTab(w, { browser, who: 'alice' });
    await until(() => tab.account.state().status === 'signed-out', 'signed out without locks');
    expect(browser.items.get(ACCOUNT_KEY)).toBe(deleting('uid-alice'));

    tab.server.fail.signIn = 'cancelled';
    expect(await tab.account.signIn()).toEqual({ ok: false, why: 'cancelled' });
    // Like '~', a stale delete mark that was there before signIn started should be cleared on cancel, not written back.
    expect(browser.items.get(ACCOUNT_KEY) ?? null).toBeNull();
    tab.account.stop();
  });
});
