/**
 * The device's account record (`ridgesong.sync`) as sign-in uses it, from the fourth review
 * round: `webSyncDevice` across visits and silent clears, `bare()` while another tab's save
 * is still being read, and `remove()` forgetting the record while another tab writes it.
 */
import { describe, expect, it } from 'vitest';
import { createAccount } from '../../src/account/session';
import type { Server } from '../../src/account/server';
import { ACCOUNT_KEY, heldAlone, heldBehind, pageLocks } from '../../src/account/web';
import type { Account, AccountSync } from '../../src/core/account';
import type { EventDraft, Run } from '../../src/core/events';
import { STORAGE_KEY } from '../../src/core/storage';
import { createStore } from '../../src/store/store';
import { webBackend } from '../../src/store/web-backend';
import { startSync } from '../../src/sync';
import { SYNC_DEVICE_KEY, forgetSyncMemory, webSyncDevice, webSyncMemory } from '../../src/sync/memory';
import { SYNC_LOCK } from '../../src/sync/sync';
import type { SyncLocks } from '../../src/sync/sync';
import { openedAccount } from '../support/kit';
import { fakeLocks, origin } from '../support/origin';
import { world } from '../support/servers';

const run: Run = { kind: 'lesson', id: 'run-1', section: '1', lesson: 'chord-1' };
const answer: EventDraft = { type: 'answer', run, questionId: 'v1:spellChord:C:1', correct: true };
const finished: EventDraft = { type: 'end', run, result: 'completed' };
const NOW = Date.parse('2026-12-23T15:00:00Z');

const until = async (done: () => boolean, what = 'it') => {
  for (let wait = 0; wait < 400 && !done(); wait++) await new Promise((resolve) => setTimeout(resolve, 1));
  expect(done(), what).toBe(true);
};
const rest = () => new Promise((resolve) => setTimeout(resolve, 30));
const syncOf = (account: Account): AccountSync | null => {
  const state = account.state();
  return state.status === 'signed-in' ? state.sync : null;
};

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

/** A browser origin with real `Storage` objects (one per window) and `storage` event dispatch to other windows. */
function browserOrigin(items = new Map<string, string>()) {
  const listeners = new Map<symbol, Set<(event: StorageEvent) => void>>();
  const locks = pageLocks();
  const dispatch = (from: symbol | null, event: Partial<StorageEvent>) => {
    for (const [id, set] of listeners) {
      if (id === from) continue;
      for (const fn of [...set]) fn(event as StorageEvent);
    }
  };
  const openPage = ({ blockStorageKeyWrite = false } = {}) => {
    const id = Symbol('page');
    const set = new Set<(event: StorageEvent) => void>();
    listeners.set(id, set);
    const localStorage: Storage = {
      get length() {
        return items.size;
      },
      key: (index: number) => [...items.keys()][index] ?? null,
      getItem: (key: string) => items.get(key) ?? null,
      setItem(key: string, value: string) {
        if (blockStorageKeyWrite && key === STORAGE_KEY) throw new Error('closed before save');
        const oldValue = items.get(key) ?? null;
        items.set(key, value);
        if (oldValue !== value) dispatch(id, { key, oldValue, newValue: value });
      },
      removeItem(key: string) {
        const oldValue = items.get(key) ?? null;
        if (!items.delete(key)) return;
        dispatch(id, { key, oldValue, newValue: null });
      },
      clear() {
        items.clear();
        dispatch(id, { key: null, oldValue: null, newValue: null });
      },
    };
    const win = {
      localStorage,
      navigator: { locks },
      performance: { timeOrigin: NOW, now: () => 0 },
      document: { visibilityState: 'visible', addEventListener: () => {}, removeEventListener: () => {} },
      addEventListener: (type: string, listener: (event: StorageEvent) => void) => {
        if (type === 'storage') set.add(listener);
      },
      removeEventListener: (type: string, listener: (event: StorageEvent) => void) => {
        if (type === 'storage') set.delete(listener);
      },
    } as unknown as Window;
    const openStore = () => createStore({ backend: webBackend(() => win.localStorage, win), now: () => NOW, timeZone: 'America/New_York', locks });
    return {
      win,
      openStore,
      tell: (event: Partial<StorageEvent>) => {
        for (const fn of [...set]) fn(event as StorageEvent);
      },
      close: () => void listeners.delete(id),
    };
  };
  return { items, locks, openPage };
}

describe("the device's account record across visits, cleared storage, and tabs", () => {
  it('webSyncDevice never reads ridgesong.sync on page load: clearing localStorage under a later signed-out visit lets the next account silently take the first account\'s progress', async () => {
    const w = world();
    const site = browserOrigin();

    // Visit 1: Alice records progress, signs in, syncs, signs out, and closes the tab.
    const visit1 = site.openPage();
    const store1 = await visit1.openStore();
    store1.record('theory', answer);
    await store1.settled();
    const alice = openedAccount({ win: visit1.win, store: store1, server: () => Promise.resolve(w.server(() => 'alice')) });
    expect(await alice.signIn()).toEqual({ ok: true });
    await until(() => syncOf(alice) === 'ok', 'alice synced');
    expect(site.items.get(SYNC_DEVICE_KEY)).toBe('uid-alice');
    await alice.signOut();
    visit1.close();

    // Visit 2: Page opens signed-out. Store loads Alice's progress into memory, while webSyncDevice never reads ridgesong.sync.
    const visit2 = site.openPage();
    const store2 = await visit2.openStore();
    expect(store2.carried()).toHaveLength(1);
    const who = { name: 'bob' };
    const account2 = openedAccount({ win: visit2.win, store: store2, server: () => Promise.resolve(w.server(() => who.name)) });
    expect(account2.state()).toEqual({ status: 'signed-out' });

    // localStorage is cleared under the open page (with a storage event). Store writes Alice's progress back; webSyncDevice does not restore ridgesong.sync.
    site.items.clear();
    visit2.tell({ key: null, oldValue: null, newValue: null });
    await store2.settled();
    expect(site.items.has(STORAGE_KEY)).toBe(true);

    // Bob signs in on the open page: must be asked, and must NOT receive Alice's progress!
    expect(await account2.signIn()).toEqual({ ok: true });
    await rest();
    expect(w.held('uid-bob')).toEqual([]);
    expect(site.items.get(SYNC_DEVICE_KEY)).toBe('uid-alice');
    expect(syncOf(account2)).toBe('asking');
  });

  it('clearing localStorage without a storage event under a signed-out page lets store.record() write Alice\'s progress back without restoring ridgesong.sync', async () => {
    const w = world();
    const site = browserOrigin();

    // Visit 1: Alice records progress, signs in, syncs (populating webSyncDevice's in-memory record), then signs out.
    const visit1 = site.openPage();
    const store1 = await visit1.openStore();
    store1.record('theory', answer);
    await store1.settled();
    const alice = openedAccount({ win: visit1.win, store: store1, server: () => Promise.resolve(w.server(() => 'alice')) });
    expect(await alice.signIn()).toEqual({ ok: true });
    await until(() => syncOf(alice) === 'ok', 'alice synced');
    await alice.signOut();

    // Single-tab browser Clear Site Data clears localStorage with no storage event fired on the open tab.
    site.items.clear();

    // Learner answers a question while signed out: store writes ALL of Alice's progress back to localStorage, while ridgesong.sync stays gone.
    store1.record('theory', finished);
    await store1.settled();
    visit1.close();

    // Visit 2: Bob signs in. Must be asked, and must NOT receive Alice's progress!
    const visit2 = site.openPage();
    const store2 = await visit2.openStore();
    expect(store2.carried()).toHaveLength(2);
    const bob = openedAccount({ win: visit2.win, store: store2, server: () => Promise.resolve(w.server(() => 'bob')) });
    expect(await bob.signIn()).toEqual({ ok: true });
    await rest();
    expect(w.held('uid-bob')).toEqual([]);
    expect(site.items.get(SYNC_DEVICE_KEY)).toBe('uid-alice');
    expect(syncOf(bob)).toBe('asking');
  });

  it('bare() in Tab 1 auto-joins Bob while Tab 1\'s store is still reading Tab 2\'s saved progress, bypassing Tab 2\'s asking prompt and pushing Alice\'s progress to Bob', async () => {
    const w = world();
    const storeOrigin = origin();
    const items = new Map<string, string>();
    const watchers = new Map<symbol, () => void>();
    let lockChain: Promise<unknown> = Promise.resolve();
    const locks: SyncLocks = {
      request(_name, work) {
        const result = lockChain.then(work);
        lockChain = result.catch(() => undefined);
        return result;
      },
    };
    const makeTab = async (who: string) => {
      const id = Symbol(who);
      const tabBackend = storeOrigin.tab();
      const store = await createStore({ backend: tabBackend, now: () => NOW, timeZone: 'America/New_York', locks: fakeLocks() });
      const learner = { name: who };
      const server = w.server(() => learner.name);
      const storageObj = {
        getItem: (key: string) => items.get(key) ?? null,
        setItem(key: string, value: string) {
          const prev = items.get(key) ?? null;
          items.set(key, value);
          if (key === ACCOUNT_KEY && prev !== value) for (const [other, fn] of [...watchers]) if (other !== id) fn();
        },
        removeItem(key: string) {
          const had = items.delete(key);
          if (key === ACCOUNT_KEY && had) for (const [other, fn] of [...watchers]) if (other !== id) fn();
        },
      } as unknown as Storage;
      const device = webSyncDevice(() => storageObj);
      const account = createAccount({
        store,
        server: () => Promise.resolve(server),
        sync: () =>
          Promise.resolve({
            start: (uid, remote) => startSync({ store, remote, account: uid, memory: webSyncMemory(() => storageObj, uid), device, now: () => NOW, locks }),
            alone: (work) => heldAlone(locks, SYNC_LOCK, 10_000, work),
            behind: (work) => heldBehind(locks, SYNC_LOCK, 10_000, work),
          }),
        forget: (uid) => forgetSyncMemory(() => storageObj, uid),
        device,
        hint: {
          read: () => storageObj.getItem(ACCOUNT_KEY),
          write: (uid) => (uid === null ? storageObj.removeItem(ACCOUNT_KEY) : storageObj.setItem(ACCOUNT_KEY, uid)),
          watch(changed) {
            watchers.set(id, changed);
            return () => void watchers.delete(id);
          },
        },
      });
      return { tabBackend, store, learner, server, account };
    };

    const tab1 = await makeTab('alice');
    const tab2 = await makeTab('alice');
    // Hold Tab 1's next STORAGE_KEY read (representing async decode / STORAGE_LOCK wait).
    tab1.tabBackend.holdReads = true;

    // Tab 2 signs in as Alice, records an answer, and syncs.
    await tab2.account.signIn();
    await until(() => syncOf(tab2.account) === 'ok', 'alice synced in tab2');
    tab2.store.record('theory', answer);
    await tab2.store.settled();
    await until(() => w.held('uid-alice').length === 1, 'alice pushed');

    // Tab 2 signs out Alice and signs in Bob. Tab 2 holds Alice's event, so Tab 2 asks Bob.
    await tab2.account.signOut();
    tab2.learner.name = 'bob';
    await tab2.account.signIn();
    await until(() => syncOf(tab2.account) === 'asking', 'tab2 asks bob');

    // Tab 1's auth catches up to Bob while Tab 1's store read of Alice's progress is still in flight.
    tab1.server.set('uid-bob');
    await rest();
    // Tab 1's store finishes reading Alice's progress.
    tab1.tabBackend.holdReads = false;
    tab1.tabBackend.release();
    await rest();

    // Bob never consented in Tab 2: device must still belong to Alice, and Bob must hold none of Alice's events!
    expect(w.held('uid-bob')).toEqual([]);
    expect(items.get(SYNC_DEVICE_KEY)).toBe('uid-alice');
    expect(syncOf(tab2.account)).toBe('asking');
    tab1.account.stop();
    tab2.account.stop();
  });

  it('remove() forgets ridgesong.sync only while it still names the deleted account: a delete finishing in Tab 1 leaves the claim Bob wrote meanwhile, so Charlie is asked', async () => {
    const w = world();
    // Bob already has progress on the server (from Bob's laptop).
    const bobLaptop = browserOrigin().openPage();
    const laptopStore = await bobLaptop.openStore();
    const bobEvent = laptopStore.record('theory', answer);
    await laptopStore.settled();
    const laptopAccount = openedAccount({ win: bobLaptop.win, store: laptopStore, server: () => Promise.resolve(w.server(() => 'bob')) });
    await laptopAccount.signIn();
    await until(() => syncOf(laptopAccount) === 'ok', 'bob laptop synced');

    const storeOrigin = origin();
    const items = new Map<string, string>();
    const watchers = new Map<symbol, () => void>();
    const sharedAuth = w.server(() => 'alice');
    let lockChain: Promise<unknown> = Promise.resolve();
    const locks: SyncLocks = {
      request(_name, work) {
        const result = lockChain.then(work);
        lockChain = result.catch(() => undefined);
        return result;
      },
    };
    const pauseBeforeClear = gate();

    const openTab = async (opts: { pauseDeviceClear?: boolean; who?: string } = {}) => {
      const id = Symbol('tab');
      const store = await createStore({ backend: storeOrigin.tab(), now: () => NOW, timeZone: 'America/New_York', locks: fakeLocks() });
      const learner = { name: opts.who ?? 'alice' };
      const storageObj = {
        getItem: (key: string) => items.get(key) ?? null,
        setItem(key: string, value: string) {
          const prev = items.get(key) ?? null;
          items.set(key, value);
          if (key === ACCOUNT_KEY && prev !== value) for (const [other, fn] of [...watchers]) if (other !== id) fn();
        },
        removeItem(key: string) {
          const had = items.delete(key);
          if (key === ACCOUNT_KEY && had) for (const [other, fn] of [...watchers]) if (other !== id) fn();
        },
      } as unknown as Storage;
      const baseDevice = webSyncDevice(() => storageObj);
      const device = {
        read: baseDevice.read,
        write: baseDevice.write,
        // The delete is on its way to forgetting the device's account, outside the lock, when the other tab acts.
        async clear(account: string) {
          if (opts.pauseDeviceClear) await pauseBeforeClear.hold();
          return baseDevice.clear(account);
        },
      };
      const server: Server = opts.pauseDeviceClear ? sharedAuth : w.server(() => learner.name);
      const account = createAccount({
        store,
        server: () => Promise.resolve(server),
        sync: () =>
          Promise.resolve({
            start: (uid, remote) => startSync({ store, remote, account: uid, memory: webSyncMemory(() => storageObj, uid), device, now: () => NOW, locks }),
            alone: (work) => heldAlone(locks, SYNC_LOCK, 10_000, work),
            behind: (work) => heldBehind(locks, SYNC_LOCK, 10_000, work),
          }),
        forget: (uid) => forgetSyncMemory(() => storageObj, uid),
        device,
        hint: {
          read: () => storageObj.getItem(ACCOUNT_KEY),
          write: (uid) => (uid === null ? storageObj.removeItem(ACCOUNT_KEY) : storageObj.setItem(ACCOUNT_KEY, uid)),
          watch(changed) {
            watchers.set(id, changed);
            return () => void watchers.delete(id);
          },
        },
      });
      return { store, learner, account };
    };

    const tab1 = await openTab({ pauseDeviceClear: true });

    // Alice signs in on a bare device and syncs.
    await tab1.account.signIn();
    await until(() => syncOf(tab1.account) === 'ok', 'alice synced');
    expect(items.get(SYNC_DEVICE_KEY)).toBe('uid-alice');

    // Tab 1 deletes Alice. Erase and identity.remove finish and release SYNC_LOCK, and Tab 1 goes to forget the device's account.
    const removing = tab1.account.remove();
    await pauseBeforeClear.arrived;

    // Tab 2 opens now, with the delete's mark still set. It comes back as Alice, looks, finds no session for her, and is signed out.
    const tab2 = await openTab({ who: 'bob' });
    await until(() => tab2.account.state().status === 'signed-out', 'tab 2 signed out');
    // Before the record is looked at, Tab 2 signs in as Bob. Device is bare, so Bob joins, pulls Bob's event onto the device, and signs out.
    expect(await tab2.account.signIn()).toEqual({ ok: true });
    await until(() => syncOf(tab2.account) === 'ok', 'bob synced');
    expect(tab2.store.carried().map(({ event }) => event.id)).toEqual([bobEvent.id]);
    expect(items.get(SYNC_DEVICE_KEY)).toBe('uid-bob');
    await tab2.account.signOut();

    // Tab 1 resumes. The record names Bob now, so nothing is forgotten.
    pauseBeforeClear.release();
    expect(await removing).toEqual({ ok: true });

    // Charlie signs in on Tab 2: must be asked, and must NOT receive Bob's event!
    tab2.learner.name = 'charlie';
    expect(await tab2.account.signIn()).toEqual({ ok: true });
    await rest();
    expect(w.held('uid-charlie')).toEqual([]);
    expect(items.get(SYNC_DEVICE_KEY)).toBe('uid-bob');
    expect(syncOf(tab2.account)).toBe('asking');
    tab1.account.stop();
    tab2.account.stop();
  });
});
