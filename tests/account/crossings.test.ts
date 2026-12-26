/**
 * A third pass over the account across tabs, after `tabs.test.ts` and `races.test.ts`: a tab that loads the
 * server's side while another is partway through a sign-in or a delete, a delete whose last sync did not bring
 * everything, and what is asked of a session that has already ended. A second reviewer wrote these against the
 * faults they name, and each failed before its fix.
 */
import { describe, expect, it } from 'vitest';
import { createAccount } from '../../src/account/session';
import type { Server } from '../../src/account/server';
import { ACCOUNT_KEY, heldAlone, heldBehind } from '../../src/account/web';
import type { AccountSync } from '../../src/core/account';
import type { EventDraft, Run } from '../../src/core/events';
import type { Store } from '../../src/core/storage';
import { createStore } from '../../src/store/store';
import { startSync } from '../../src/sync';
import { forgetSyncMemory, webSyncDevice, webSyncMemory } from '../../src/sync/memory';
import { RemoteError } from '../../src/sync/remote';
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

/** Shared browser localStorage across tabs of one device, firing `storage` to the other tabs. */
function sharedStorage() {
  const items = new Map<string, string>();
  const watchers = new Map<symbol, (key: string | null) => void>();
  const notify = (self: symbol, key: string) => {
    for (const [id, fn] of [...watchers]) if (id !== self) fn(key);
  };
  const storage = (self: symbol): Storage =>
    ({
      getItem: (key: string) => items.get(key) ?? null,
      setItem(key: string, value: string) {
        const had = items.get(key) ?? null;
        items.set(key, value);
        if (had !== value) notify(self, key);
      },
      removeItem(key: string) {
        const had = items.has(key);
        items.delete(key);
        if (had) notify(self, key);
      },
      get length() {
        return items.size;
      },
    }) as Storage;
  return {
    items,
    storage,
    watch(self: symbol, key: string, fn: () => void) {
      const wrapped = (changed: string | null) => {
        if (changed === key || changed === null) fn();
      };
      watchers.set(self, wrapped);
      return () => void watchers.delete(self);
    },
  };
}

/** A Web Locks manager shared by tabs of one browser: one holder at a time, in the order asked. */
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
  locks?: SyncLocks;
  session?: string;
  sharedServer?: FakeServer;
  wrapServer?: (base: FakeServer) => Server;
  loadServer?: (base: Server) => Promise<Server>;
  failHintWrite?: () => boolean;
  /** How long a tab waits for the lock another tab holds, in ms. */
  lockWait?: number;
  wrapForget?: (forget: (uid: string) => Promise<void>) => (uid: string) => Promise<void>;
}

async function openTab(w: World, opts: TabOptions = {}) {
  const id = Symbol('tab');
  const browser = opts.browser ?? sharedStorage();
  const storeOrigin = opts.storeOrigin ?? origin();
  const store = await openStore(storeOrigin.tab());
  const learner = { name: opts.who ?? 'alice' };
  const baseServer = opts.sharedServer ?? w.server(() => learner.name, browser);
  if (opts.session && !opts.sharedServer) baseServer.set(opts.session);
  const server: Server = opts.wrapServer ? opts.wrapServer(baseServer) : baseServer;
  const storage = () => browser.storage(id);
  const webDevice = webSyncDevice(storage);
  const device = {
    read: webDevice.read,
    write: webDevice.write,
    clear: webDevice.clear,
  };
  const starts: string[] = [];
  const hooks = { wake: () => {} };
  const locks = opts.locks ?? null;
  /** How many times the page has loaded again. Each time, the account on it is a new one, on the same storage and the same session, as in a browser. */
  let reloads = 0;
  const make = (): ReturnType<typeof createAccount> =>
    createAccount({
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
    forget: opts.wrapForget ? opts.wrapForget((uid) => forgetSyncMemory(storage, uid)) : (uid) => forgetSyncMemory(storage, uid),
    device,
    hint: {
      read: () => storage().getItem(ACCOUNT_KEY),
      write(uid) {
        if (opts.failHintWrite?.()) throw new Error('QuotaExceededError');
        if (uid === null) storage().removeItem(ACCOUNT_KEY);
        else storage().setItem(ACCOUNT_KEY, uid);
      },
      watch: (changed) => browser.watch(id, ACCOUNT_KEY, changed),
    },
    wake(again) {
      hooks.wake = again;
      return () => {};
    },
      reload: () => {
        reloads += 1;
        // The page that loads reads the session the browser holds, whatever this tab had heard of it.
        baseServer.fresh();
        account = make();
      },
    });
  let account = make();
  const sync = (): AccountSync | null => {
    const s = account.state();
    return s.status === 'signed-in' ? s.sync : null;
  };
  return {
    browser,
    storeOrigin,
    locks,
    store,
    learner,
    server: baseServer,
    starts,
    get account() {
      return account;
    },
    reloads: () => reloads,
    sync,
    wake: () => hooks.wake(),
    ids: () => store.carried().map(({ event }) => event.id).sort(),
    synced: () => until(() => sync() === 'ok', 'sync is ok'),
  };
}

describe('a tab that loads, a delete that syncs first, and a session already over', () => {
  it('settle("loaded") in Tab 2 signs out the shared session during Tab 1\'s remove(), aborting the delete mid-erase and permanently losing half of the server\'s events', async () => {
    const w = world();
    const browser = sharedStorage();
    const storeOrigin = origin();
    const locks = sharedLocks();
    // Both tabs share one browser's Firebase Auth session (IndexedDB).
    const sharedAuth = w.server(() => 'alice');

    const tab1 = await openTab(w, {
      browser,
      storeOrigin,
      locks,
      sharedServer: sharedAuth,
      wrapServer: (base) => ({
        ...base,
        async erase(uid) {
          // First batch deletes half of Alice's events on the server, then waits before the second batch.
          const held = w.events(uid).held;
          held.splice(Math.floor(held.length / 2));
          await pauseErase.hold();
          return base.erase(uid);
        },
      }),
    });
    const pauseErase = gate();

    tab1.store.record('theory', answer);
    tab1.store.record('theory', finished);
    await tab1.account.signIn();
    await tab1.synced();

    // A second device (laptop) has also synced both events into its own `sent` list.
    const laptop = await openTab(w, { who: 'alice' });
    await laptop.account.signIn();
    await laptop.synced();
    expect(w.held('uid-alice')).toHaveLength(2);

    // Tab 1 starts Delete account: clears ridgesong.account (keep(null)) and enters erase().
    const removing = tab1.account.remove();
    await pauseErase.arrived;
    // The hint says a change is under way: no account, and not nothing.
    expect(browser.items.get(ACCOUNT_KEY)).toBe('~uid-alice');
    expect(sharedAuth.identity.current()).toBe('uid-alice');

    // While Tab 1 is mid-erase, Tab 2 opens About -> Account (calling prepare() -> load()).
    // Tab 2's settle('loaded') sees hint === null and current === 'uid-alice' and calls identity.signOut()!
    const tab2 = await openTab(w, { browser, storeOrigin, locks, sharedServer: sharedAuth });
    tab2.account.prepare();
    await rest();

    pauseErase.release();
    const result = await removing;
    await rest();

    // Either the delete succeeded (account gone), OR it failed and put back every event it erased.
    // Instead, Tab 2 killed the shared session mid-erase, leaving Alice's account alive with only 1 of 2 events and both tabs signed out.
    if (!result.ok) {
      laptop.wake();
      await rest();
      expect(w.held('uid-alice')).toEqual(laptop.ids());
    } else {
      expect(w.uidOf('alice')).not.toBe('uid-alice');
    }
    tab1.account.stop();
    tab2.account.stop();
    laptop.account.stop();
  });

  it('settle("loaded") in Tab 2 during Tab 1\'s signIn() signs out the shared session and leaves ridgesong.account naming nobody', async () => {
    const w = world();
    const browser = sharedStorage();
    const storeOrigin = origin();
    const sharedAuth = w.server(() => 'alice');
    const pauseLoad = gate();
    const pauseAfterAuth = gate();

    // Tab 2 is signed out on Account page, still loading Firebase.
    const tab2 = await openTab(w, {
      browser,
      storeOrigin,
      sharedServer: sharedAuth,
      loadServer: async (base) => {
        await pauseLoad.hold();
        return base;
      },
    });
    tab2.account.prepare();
    await pauseLoad.arrived;

    // Tab 1 signs in as Alice: way.signIn sets Firebase Auth to 'uid-alice' before keep('uid-alice') runs.
    const tab1 = await openTab(w, {
      browser,
      storeOrigin,
      sharedServer: sharedAuth,
      wrapServer: (base) => ({
        ...base,
        identity: {
          ...base.identity,
          async signIn() {
            const uid = await base.identity.signIn();
            await pauseAfterAuth.hold();
            return uid;
          },
        },
      }),
    });
    const signingIn = tab1.account.signIn();
    await pauseAfterAuth.arrived;

    // Tab 2 finishes load() while Auth is 'uid-alice' and hint is still null.
    pauseLoad.release();
    await rest();
    pauseAfterAuth.release();
    await signingIn;
    await rest();

    // Tab 1 must stay signed in (not kicked out with a dangling hint naming nobody).
    expect(tab1.account.state()).toMatchObject({ status: 'signed-in', id: 'uid-alice' });
    expect(sharedAuth.identity.current()).toBe('uid-alice');
    tab1.account.stop();
    tab2.account.stop();
  });

  it('remove() does not abort when the last sync fails with "failed", permanently losing another device\'s events from the server', async () => {
    const w = world();
    const laptop = await openTab(w, { who: 'alice' });
    laptop.store.record('theory', answer);
    await laptop.account.signIn();
    await laptop.synced();

    let failPull = false;
    const phone = await openTab(w, {
      who: 'alice',
      wrapServer: (base) => ({
        ...base,
        remote(uid) {
          const inner = base.remote(uid);
          return {
            ...inner,
            pull: (after, page) => (failPull ? Promise.reject(new RemoteError('failed')) : inner.pull(after, page)),
          };
        },
      }),
    });
    await phone.account.signIn();
    await phone.synced();

    // Laptop records a second event and pushes it (now in Laptop's `sent`).
    laptop.store.record('theory', finished);
    await until(() => w.held('uid-alice').length === 2, 'laptop pushed second event');
    expect(phone.ids()).toHaveLength(1);

    // Phone's pull now fails with 'failed' (e.g., server internal error or store write-failed), so Phone does NOT hold the second event.
    failPull = true;
    phone.server.fail.remove = 'failed';
    const result = await phone.account.remove();
    expect(result.ok).toBe(false);

    // Pull recovers; both devices sync. Because Phone erased the server without holding Laptop's event, Event 2 is permanently lost from the server.
    failPull = false;
    phone.wake();
    laptop.wake();
    await rest();
    expect(w.held('uid-alice')).toEqual(laptop.ids());
    expect(w.held('uid-alice')).toHaveLength(2);
    phone.account.stop();
    laptop.account.stop();
  });

  it('remove() sets ending = true before identity.again(), blocking an in-flight begin() from starting sync and falsely failing an online delete with "offline"', async () => {
    const w = world();
    const browser = sharedStorage();
    browser.items.set(ACCOUNT_KEY, 'uid-alice');
    browser.items.set('ridgesong.sync', 'uid-alice');

    const pauseConfirm = gate();
    const pauseAgain = gate();
    const phone = await openTab(w, {
      browser,
      who: 'alice',
      session: 'uid-alice',
      wrapServer: (base) => ({
        ...base,
        identity: {
          ...base.identity,
          async confirm() {
            await pauseConfirm.hold();
            return base.identity.confirm();
          },
          async again(uid) {
            await pauseAgain.hold();
            return base.identity.again(uid);
          },
        },
      }),
    });

    // Startup begin() is awaiting confirm(). Learner navigates to Delete and taps "Delete account".
    await pauseConfirm.arrived;
    const removing = phone.account.remove();
    await pauseAgain.arrived;

    // While the learner completes Apple re-auth, begin()'s confirm() resolves true.
    pauseConfirm.release();
    await rest();
    // Learner finishes Apple re-auth.
    pauseAgain.release();

    // Learner was online the whole time and both confirm() and again() succeeded: delete must succeed, not fail with 'offline'.
    expect(await removing).toEqual({ ok: true });
    phone.account.stop();
  });

  it('remove() runs run.sync.now() after await proving without checking theirs(was) first, pushing events after another tab already signed out', async () => {
    const w = world();
    const browser = sharedStorage();
    const storeOrigin = origin();
    const pauseAgain = gate();
    let failPush = false;

    const tab1 = await openTab(w, {
      browser,
      storeOrigin,
      who: 'alice',
      wrapServer: (base) => ({
        ...base,
        remote(uid) {
          const inner = base.remote(uid);
          return {
            ...inner,
            push: (list) => (failPush ? Promise.reject(new RemoteError('offline')) : inner.push(list)),
          };
        },
        identity: {
          ...base.identity,
          async again(uid) {
            await pauseAgain.hold();
            return base.identity.again(uid);
          },
        },
      }),
    });
    // The other tab shares the store, so it would send the unsent event itself as soon as it heard of it, signed in
    // as it still is. That is no fault, and it is not what this is about, so its pushes are held off once it has synced.
    let quiet = false;
    const tab2 = await openTab(w, {
      browser,
      storeOrigin,
      who: 'alice',
      wrapServer: (base) => ({
        ...base,
        remote(uid) {
          const inner = base.remote(uid);
          return { ...inner, push: (list) => (quiet ? Promise.reject(new RemoteError('offline')) : inner.push(list)) };
        },
      }),
    });

    tab1.store.record('theory', answer);
    await tab1.account.signIn();
    tab2.server.set('uid-alice');
    await tab1.synced();
    await tab2.synced();
    expect(w.held('uid-alice')).toHaveLength(1);
    quiet = true;

    // Tab 1 records a second event while offline (unsent).
    failPush = true;
    tab1.store.record('theory', finished);
    await until(() => tab1.sync() === 'offline', 'push failed offline');

    // Network returns; Tab 1 starts remove() and opens the Apple re-auth sheet.
    failPush = false;
    const removing = tab1.account.remove();
    await pauseAgain.arrived;

    // Meanwhile, Tab 2 signs out Alice (clears ridgesong.account). Tab 1's Auth SDK has not yet received null.
    await tab2.account.signOut();
    expect(browser.items.get(ACCOUNT_KEY)).toBeUndefined();

    // Apple re-auth resolves in Tab 1. remove() must check theirs(was) BEFORE calling run.sync.now().
    pauseAgain.release();
    expect((await removing).ok).toBe(false);
    await rest();

    // Nothing may have been pushed to Alice after Tab 2 signed out.
    expect(w.held('uid-alice')).toHaveLength(1);
    tab1.account.stop();
    tab2.account.stop();
  });

  it('woke() calls confirm() without checking identity.current() === account, so a delayed null auth event wipes Tab 2\'s new sign-in hint', async () => {
    const w = world();
    const browser = sharedStorage();
    const storeOrigin = origin();
    const tab1 = await openTab(w, { browser, storeOrigin, who: 'alice' });
    const tab2 = await openTab(w, { browser, storeOrigin, who: 'alice' });

    await tab1.account.signIn();
    tab2.server.set('uid-alice');
    await tab1.synced();
    await tab2.synced();

    // Tab 2 signs out Alice and immediately signs back in as Alice.
    await tab2.account.signOut();
    await tab2.account.signIn();
    await tab2.synced();
    expect(browser.items.get(ACCOUNT_KEY)).toBe('uid-alice');

    // Tab 1 receives the delayed null from Tab 2's sign-out (queuing settle() in inTurn),
    // and wakes before settle() runs. confirm() sees current === null, returns false, and settles 'gone'.
    tab1.server.set(null);
    tab1.wake();
    await rest();
    tab1.server.set('uid-alice');
    await rest();

    // Tab 2's new sign-in must NOT have its hint wiped or be signed out.
    expect(browser.items.get(ACCOUNT_KEY)).toBe('uid-alice');
    expect(tab2.account.state()).toMatchObject({ status: 'signed-in', id: 'uid-alice' });
    expect(tab1.account.state()).toMatchObject({ status: 'signed-in', id: 'uid-alice' });
    tab1.account.stop();
    tab2.account.stop();
  });

  it('signOut() clears hint before await load() and does not re-check readHint() afterward, killing Tab 2\'s re-sign-in and leaving a hint naming nobody', async () => {
    const w = world();
    const browser = sharedStorage();
    const storeOrigin = origin();
    const sharedAuth = w.server(() => 'alice');
    sharedAuth.set('uid-alice');
    browser.items.set(ACCOUNT_KEY, 'uid-alice');

    const pauseLoad = gate();
    // Tab 1 opened signed in on cold start (load() still pending).
    const tab1 = await openTab(w, {
      browser,
      storeOrigin,
      sharedServer: sharedAuth,
      loadServer: async (base) => {
        await pauseLoad.hold();
        return base;
      },
    });
    // Tab 2 is already loaded and signed in as Alice.
    const tab2 = await openTab(w, { browser, storeOrigin, sharedServer: sharedAuth });
    await tab2.synced();
    await pauseLoad.arrived;

    // Learner taps Sign out in Tab 1: clears ridgesong.account, then awaits load().
    const signingOut = tab1.account.signOut();
    await until(() => tab2.account.state().status === 'signed-out', 'tab2 heard hint cleared');

    // Learner signs back in as Alice in Tab 2 while Tab 1 is still loading.
    expect(await tab2.account.signIn()).toEqual({ ok: true });
    await tab2.synced();
    expect(browser.items.get(ACCOUNT_KEY)).toBe('uid-alice');

    // Tab 1's load() finishes: signOut() calls identity.signOut() without checking that the hint now names 'uid-alice' again!
    pauseLoad.release();
    await signingOut;
    await rest();

    // Tab 2's new sign-in must stay signed in, and hint and session must not be left mismatched.
    expect(sharedAuth.identity.current()).toBe('uid-alice');
    expect(tab2.account.state()).toMatchObject({ status: 'signed-in', id: 'uid-alice' });
    tab1.account.stop();
    tab2.account.stop();
  });

  it('unwritten is never cleared on hint.watch or leave(false), leaving Tab 1 permanently stuck signed-out after a single failed hint write', async () => {
    const w = world();
    const browser = sharedStorage();
    const storeOrigin = origin();
    let quotaFull = true;

    const tab1 = await openTab(w, {
      browser,
      storeOrigin,
      who: 'alice',
      failHintWrite: () => quotaFull,
    });
    const tab2 = await openTab(w, { browser, storeOrigin, who: 'alice' });

    // Tab 1 signs in as Alice while localStorage is full -> unwritten = { value: 'uid-alice' }.
    expect(await tab1.account.signIn()).toEqual({ ok: true });
    await tab1.synced();

    // Storage space is freed; Tab 2 switches from Alice to Bob and writes ridgesong.account = 'uid-bob'.
    quotaFull = false;
    tab2.learner.name = 'bob';
    expect(await tab2.account.signIn()).toEqual({ ok: true });
    tab1.server.set('uid-bob');
    await rest();

    // Tab 1 must read the new hint ('uid-bob') from localStorage and adopt Bob, not stay stuck on stale unwritten 'uid-alice'.
    expect(browser.items.get(ACCOUNT_KEY)).toBe('uid-bob');
    expect(tab1.account.state()).toMatchObject({ status: 'signed-in', id: 'uid-bob' });
    tab1.account.stop();
    tab2.account.stop();
  });

  it('await settledOf(error) runs outside got.kit.alone(erase), releasing SYNC_LOCK so Tab 2 pushes and marks events sent before Tab 1\'s timed-out delete lands', async () => {
    const w = world();
    const browser = sharedStorage();
    const storeOrigin = origin();
    const locks = sharedLocks();
    const lateDelete = gate();

    const tab1 = await openTab(w, {
      browser,
      storeOrigin,
      locks,
      who: 'alice',
      wrapServer: (base) => ({
        ...base,
        async erase(uid) {
          // Simulates eraseEvents timing out after TIME_LIMIT while its delete batch is still in flight on the server.
          const settled = lateDelete.hold().then(() => {
            w.events(uid).held.length = 0;
          });
          throw new RemoteError('offline', undefined, settled);
        },
      }),
    });
    const tab2 = await openTab(w, { browser, storeOrigin, locks, who: 'alice' });

    tab1.store.record('theory', answer);
    await tab1.account.signIn();
    tab2.server.set('uid-alice');
    await tab1.synced();
    await tab2.synced();

    // Tab 1 starts remove(): clears hint, acquires SYNC_LOCK, erase() times out and releases SYNC_LOCK while lateDelete is still in flight.
    const removing = tab1.account.remove();
    await lateDelete.arrived;

    // Tab 2 heard the mark and started over. The page that loaded came back as Alice, with nothing started for her, so no sign-in starts there.
    expect(tab2.reloads()).toBe(2);
    expect(tab2.account.state()).toMatchObject({ status: 'signed-in', id: 'uid-alice' });
    expect(await tab2.account.signIn()).toEqual({ ok: true });
    expect(tab2.server.calls.signIn).toBe(0);
    // A tab opened now finds the delete's mark and comes back as Alice the same way: it waits behind the lock to look.
    const tab3 = await openTab(w, { browser, storeOrigin, locks, who: 'alice', session: 'uid-alice' });
    expect(tab3.account.state()).toMatchObject({ status: 'signed-in', id: 'uid-alice' });
    expect(await tab3.account.signIn()).toEqual({ ok: true });
    expect(tab3.server.calls.signIn).toBe(0);
    await rest();
    // The device stays held until the late delete has landed, so no sync has sent anything or counted anything as held.
    expect(tab3.sync()).toBe('starting');
    expect(tab3.starts).toEqual([]);

    lateDelete.release();
    await removing;
    // The delete failed after it marked the account. Every tab says it didn't finish, and none starts a sync or sends anything.
    await until(() => tab1.sync() === 'leaving' && tab2.sync() === 'leaving' && tab3.sync() === 'leaving', "every tab to say the delete didn't finish");
    expect(tab3.starts).toEqual([]);
    expect(w.held('uid-alice')).toEqual([]);
    tab1.account.stop();
    tab2.account.stop();
    tab3.account.stop();
  });

  it('account.stop() while remove() awaits run.sync.now() rejects remove() with TypeError instead of resolving', async () => {
    const w = world();
    const phone = await openTab(w, { who: 'alice' });
    phone.store.record('theory', answer);
    await phone.account.signIn();
    await phone.synced();

    // Hold the last sync's push so remove() awaits run.sync.now().
    const pausePush = gate();
    phone.server.hold.push = pausePush.hold();
    phone.store.record('theory', finished);
    await pausePush.arrived;

    const removing = phone.account.remove();
    await rest();

    // Account is stopped while remove() is awaiting run.sync.now() (sets run = null).
    phone.account.stop();
    pausePush.release();

    // Contract (src/core/account.ts): remove() never rejects.
    await expect(removing).resolves.toMatchObject({ ok: false });
  });
});

describe("a sign-in in one tab while another tab's change is under way", () => {
  /** Tab 1 deleting Alice's account, held partway through the erase, with tab 2 open on the same browser. */
  async function midDelete() {
    const w = world();
    const browser = sharedStorage();
    const storeOrigin = origin();
    const locks = sharedLocks();
    const sharedAuth = w.server(() => 'alice');
    const pauseErase = gate();
    const tab1 = await openTab(w, {
      browser,
      storeOrigin,
      locks,
      sharedServer: sharedAuth,
      wrapServer: (base) => ({
        ...base,
        async erase(uid) {
          await pauseErase.hold();
          return base.erase(uid);
        },
      }),
    });
    tab1.store.record('theory', answer);
    tab1.store.record('theory', finished);
    await tab1.account.signIn();
    await tab1.synced();
    const tab2 = await openTab(w, { browser, storeOrigin, locks, sharedServer: sharedAuth });
    await rest();
    expect(w.held('uid-alice')).toHaveLength(2);
    const removing = tab1.account.remove();
    await pauseErase.arrived;
    await rest();
    // The mark is set, and tab 2 has heard of it and started over. The page that loaded came back as Alice, with nothing started for her.
    expect(browser.items.get(ACCOUNT_KEY)).toBe('~uid-alice');
    expect(tab2.reloads()).toBe(1);
    expect(tab2.account.state()).toMatchObject({ status: 'signed-in', id: 'uid-alice' });
    return { w, browser, sharedAuth, pauseErase, tab1, tab2, removing };
  }

  it("starts no sign-in while another tab's mark is set, and leaves the mark as it is", async () => {
    const { browser, sharedAuth, pauseErase, tab1, tab2, removing } = await midDelete();
    const asked = sharedAuth.calls.signIn;
    // Somebody is signed in there, as far as the page goes, so a sign-in does nothing.
    expect(await tab2.account.signIn()).toEqual({ ok: true });
    // The way in was never shown, and the marker tab 1 set is still tab 1's.
    expect(sharedAuth.calls.signIn).toBe(asked);
    expect(browser.items.get(ACCOUNT_KEY)).toBe('~uid-alice');
    pauseErase.release();
    expect(await removing).toEqual({ ok: true });
    tab1.account.stop();
    tab2.account.stop();
  });

  it("leaves a delete that then fails where it stopped: the account stands, marked, with both tabs saying it didn't finish and nothing put back", async () => {
    const { w, browser, sharedAuth, pauseErase, tab1, tab2, removing } = await midDelete();
    await tab2.account.signIn();
    // The erase goes through and the delete of the account itself does not.
    sharedAuth.fail.remove = 'offline';
    pauseErase.release();
    expect(await removing).toEqual({ ok: false, why: 'offline' });
    sharedAuth.fail.remove = null;
    // The hint names the account again, and both tabs are signed in to it with its delete to finish. What was erased stays erased.
    expect(browser.items.get(ACCOUNT_KEY)).toBe('uid-alice');
    await until(() => tab1.sync() === 'leaving' && tab2.sync() === 'leaving', "both tabs to say the delete didn't finish");
    await rest();
    expect(w.held('uid-alice')).toEqual([]);
    expect(w.marked('uid-alice')).toBe(true);
    tab1.account.stop();
    tab2.account.stop();
  });

  it('a tab opened while the delete runs comes back as the account, starts nothing, and is signed out when the delete is done', async () => {
    const { w, browser, sharedAuth, pauseErase, tab1, removing } = await midDelete();
    const storeOrigin = origin();
    const tab3 = await openTab(w, { browser, storeOrigin, ...(tab1.locks ? { locks: tab1.locks } : {}), sharedServer: sharedAuth });
    // Never a signed-out page while the account still exists, and no way to sign anybody in.
    expect(tab3.account.state()).toMatchObject({ status: 'signed-in', id: 'uid-alice' });
    expect(await tab3.account.signIn()).toEqual({ ok: true });
    await rest();
    expect(tab3.starts).toEqual([]);
    expect(browser.items.get(ACCOUNT_KEY)).toBe('~uid-alice');
    pauseErase.release();
    expect(await removing).toEqual({ ok: true });
    await until(() => tab3.account.state().status === 'signed-out', 'the new tab to follow the delete');
    expect(browser.items.get(ACCOUNT_KEY) ?? null).toBeNull();
    tab1.account.stop();
    tab3.account.stop();
  });

  it('once the other tab is done, signs in as before', async () => {
    const { browser, pauseErase, tab1, tab2, removing } = await midDelete();
    pauseErase.release();
    expect(await removing).toEqual({ ok: true });
    await rest();
    expect(browser.items.get(ACCOUNT_KEY) ?? null).toBeNull();
    expect(await tab2.account.signIn()).toEqual({ ok: true });
    tab1.account.stop();
    tab2.account.stop();
  });

  it("never cuts another tab's delete off with a sign-out: one asked for in the tab that started over is finished only when the lock is free", async () => {
    const w = world();
    const browser = sharedStorage();
    const storeOrigin = origin();
    const locks = sharedLocks();
    const sharedAuth = w.server(() => 'alice');
    const pauseErase = gate();
    const tab1 = await openTab(w, { browser, storeOrigin, locks, sharedServer: sharedAuth, wrapServer: (base) => ({ ...base, erase: async (uid) => (await pauseErase.hold(), base.erase(uid)) }) });
    tab1.store.record('theory', answer);
    await tab1.account.signIn();
    await tab1.synced();
    const tab2 = await openTab(w, { browser, storeOrigin, locks, sharedServer: sharedAuth, lockWait: 20 });
    await tab2.synced();
    const removing = tab1.account.remove();
    await pauseErase.arrived;
    await rest();
    // Tab 2 started over on the mark and is the account, with its delete to look at. The learner signs out there.
    expect(tab2.account.state()).toMatchObject({ status: 'signed-in', id: 'uid-alice' });
    await tab2.account.signOut();
    expect(tab2.account.state()).toEqual({ status: 'signed-out' });
    // The session both tabs share is still there, and so is the mark, which is tab 1's.
    expect(sharedAuth.identity.current()).toBe('uid-alice');
    expect(browser.items.get(ACCOUNT_KEY)).toBe('~uid-alice');
    expect(w.log).not.toContain('signOut');
    // So the delete runs to its end.
    pauseErase.release();
    expect(await removing).toEqual({ ok: true });
    expect(w.held('uid-alice')).toEqual([]);
    expect(w.uidOf('alice')).toBe('uid-alice-2');
    tab1.account.stop();
    tab2.account.stop();
  });

  it('never cuts a delete off with a sign-out that was already under way in another tab when the delete began', async () => {
    const w = world();
    const browser = sharedStorage();
    const storeOrigin = origin();
    const locks = sharedLocks();
    const sharedAuth = w.server(() => 'alice');
    const pauseErase = gate();
    const pauseForget = gate();
    const tab1 = await openTab(w, { browser, storeOrigin, locks, sharedServer: sharedAuth, wrapServer: (base) => ({ ...base, erase: async (uid) => (await pauseErase.hold(), base.erase(uid)) }) });
    tab1.store.record('theory', answer);
    await tab1.account.signIn();
    await tab1.synced();
    let hold = false;
    const tab2 = await openTab(w, { browser, storeOrigin, locks, sharedServer: sharedAuth, wrapForget: (forget) => async (uid) => (hold ? (await pauseForget.hold(), forget(uid)) : forget(uid)) });
    await tab2.synced();
    // The learner taps Sign out in tab 2, and it is partway when tab 1 starts deleting and sets its mark.
    hold = true;
    const leaving = tab2.account.signOut();
    await pauseForget.arrived;
    const removing = tab1.account.remove();
    await pauseErase.arrived;
    expect(browser.items.get(ACCOUNT_KEY)).toBe('~uid-alice');
    hold = false;
    pauseForget.release();
    await leaving;
    await rest();
    // The session is tab 1's to end, with the account. Tab 2 ended nothing, and started over on the mark.
    expect(w.log).not.toContain('signOut');
    expect(sharedAuth.identity.current()).toBe('uid-alice');
    expect(tab2.reloads()).toBeGreaterThan(0);
    pauseErase.release();
    expect(await removing).toEqual({ ok: true });
    expect(w.held('uid-alice')).toEqual([]);
    tab1.account.stop();
    tab2.account.stop();
  });

  it('takes a marker that was there when the page opened for one left by a tab that died: a sign-in starts, and one that fails clears it', async () => {
    const w = world();
    const browser = sharedStorage();
    browser.items.set(ACCOUNT_KEY, '~');
    const tab = await openTab(w, { browser });
    tab.server.fail.signIn = 'cancelled';
    expect(await tab.account.signIn()).toEqual({ ok: false, why: 'cancelled' });
    expect(tab.server.calls.signIn).toBe(1);
    expect(browser.items.get(ACCOUNT_KEY) ?? null).toBeNull();
    tab.server.fail.signIn = null;
    expect(await tab.account.signIn()).toEqual({ ok: true });
    expect(browser.items.get(ACCOUNT_KEY)).toBe('uid-alice');
    tab.account.stop();
  });
});
