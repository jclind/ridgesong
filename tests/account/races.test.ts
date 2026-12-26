/**
 * More of the account across tabs, after `tabs.test.ts`: the orders in which the hint and the session can change,
 * what can happen at each wait inside a delete, and a store that can't show what it holds. A second reviewer wrote
 * these against the faults they name, and each failed before its fix.
 */
import { describe, expect, it } from 'vitest';
import { createAccount } from '../../src/account/session';
import type { Server } from '../../src/account/server';
import type { AccountSync } from '../../src/core/account';
import type { EventDraft, Run } from '../../src/core/events';
import { STORAGE_KEY } from '../../src/core/storage';
import type { Store } from '../../src/core/storage';
import { ACCOUNT_KEY } from '../../src/account/web';
import { SESSION_KEY, standInServer } from '../../src/dev/account';
import type { StandInPage } from '../../src/dev/account';
import { createStore } from '../../src/store/store';
import { startSync } from '../../src/sync';
import { forgetSyncMemory, webSyncDevice, webSyncMemory } from '../../src/sync/memory';
import { fakeLocks, origin } from '../support/origin';
import { world } from '../support/servers';
import type { FakeServer, World } from '../support/servers';

const run: Run = { kind: 'lesson', id: 'run-1', section: '1', lesson: 'chord-1' };
const answer: EventDraft = { type: 'answer', run, questionId: 'v1:spellChord:C:1', correct: true };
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

interface TabOptions {
  who?: string;
  browser?: ReturnType<typeof sharedStorage>;
  storeOrigin?: ReturnType<typeof origin>;
  store?: Store;
  session?: string;
  wrapServer?: (base: FakeServer) => Server;
  wrapDeviceWrite?: (write: (account: string) => Promise<void>) => (account: string) => Promise<void>;
  failHintWrite?: boolean;
  serverOverride?: Server;
}

async function openTab(w: World, opts: TabOptions = {}) {
  const id = Symbol('tab');
  const browser = opts.browser ?? sharedStorage();
  const storeOrigin = opts.storeOrigin ?? origin();
  const store = opts.store ?? (await openStore(storeOrigin.tab()));
  const learner = { name: opts.who ?? 'alice' };
  const baseServer = w.server(() => learner.name, browser);
  if (opts.session) baseServer.set(opts.session);
  const server: Server = opts.serverOverride ?? (opts.wrapServer ? opts.wrapServer(baseServer) : baseServer);
  const storage = () => browser.storage(id);
  const webDevice = webSyncDevice(storage);
  const device = {
    read: webDevice.read,
    write: opts.wrapDeviceWrite ? opts.wrapDeviceWrite(webDevice.write) : webDevice.write,
    clear: webDevice.clear,
  };
  const starts: string[] = [];
  const hooks = { wake: () => {} };
  /** How many times the page has loaded again. Each time, the account on it is a new one, on the same storage and the same session, as in a browser. */
  let reloads = 0;
  const make = (): ReturnType<typeof createAccount> =>
    createAccount({
    store,
    server: () => Promise.resolve(server),
    sync: () =>
      Promise.resolve({
        start(uid, remote) {
          starts.push(uid);
          return startSync({ store, remote, account: uid, memory: webSyncMemory(storage, uid), device, now: () => NOW });
        },
      }),
    forget: (uid) => forgetSyncMemory(storage, uid),
    device,
    hint: {
      read: () => storage().getItem(ACCOUNT_KEY),
      write(uid) {
        if (opts.failHintWrite) throw new Error('QuotaExceededError');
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

describe('the hint and the session, in every order', () => {
  it('an unprepared signed-out tab does not undo another tab\'s sign-in when the hint arrives before auth catches up', async () => {
    const w = world();
    const browser = sharedStorage();
    const storeOrigin = origin();
    // Tab 1 is open on Home (never opened Account, so prepare() was never called and loaded === null).
    const tab1 = await openTab(w, { browser, storeOrigin, who: 'alice' });
    const tab2 = await openTab(w, { browser, storeOrigin, who: 'alice' });
    expect(tab1.account.state()).toEqual({ status: 'signed-out' });

    // Tab 2 signs in. Its hint write notifies Tab 1 before Tab 1's auth session catches up.
    expect(await tab2.account.signIn()).toEqual({ ok: true });
    await rest();
    // Tab 1's auth session now catches up.
    tab1.server.set('uid-alice');
    await rest();

    expect(browser.items.get(ACCOUNT_KEY)).toBe('uid-alice');
    expect(tab2.account.state()).toMatchObject({ status: 'signed-in', id: 'uid-alice' });
    expect(tab1.account.state()).toMatchObject({ status: 'signed-in', id: 'uid-alice' });
  });

  it('signOut followed immediately by signIn as the same learner does not kill the new session', async () => {
    const w = world();
    const phone = await openTab(w, { who: 'alice' });
    phone.store.record('theory', answer);
    await phone.account.signIn();
    await phone.synced();

    // As soon as state changes to signed-out, the same learner (alice) signs back in.
    let signInResult: Promise<{ ok: boolean }> | null = null;
    const off = phone.account.subscribe(() => {
      if (!signInResult && phone.account.state().status === 'signed-out') {
        off();
        signInResult = phone.account.signIn();
      }
    });
    await phone.account.signOut();
    expect(signInResult).not.toBeNull();
    expect(await signInResult).toEqual({ ok: true });
    await rest();

    expect(phone.account.state()).toMatchObject({ status: 'signed-in', id: 'uid-alice' });
    expect(phone.server.identity.current()).toBe('uid-alice');
    expect(phone.browser.items.get(ACCOUNT_KEY)).toBe('uid-alice');
  });

  it('with standInServer (whose watch fires only on change), fresh stays true and breaks the first cross-tab account switch', async () => {
    const items = new Map<string, string>();
    const sessionListeners = new Map<symbol, (event: StorageEvent) => void>();
    const hintListeners = new Map<symbol, () => void>();
    const makePage = (self: symbol, apple: string): StandInPage => {
      const local = {
        getItem: (k: string) => items.get(k) ?? null,
        setItem(k: string, v: string) {
          items.set(k, v);
          for (const [other, fn] of [...sessionListeners]) {
            if (other !== self) fn({ key: k } as StorageEvent);
          }
          if (k === ACCOUNT_KEY) {
            for (const [other, fn] of [...hintListeners]) {
              if (other !== self) fn();
            }
          }
        },
        removeItem(k: string) {
          items.delete(k);
          for (const [other, fn] of [...sessionListeners]) {
            if (other !== self) fn({ key: k } as StorageEvent);
          }
          if (k === ACCOUNT_KEY) {
            for (const [other, fn] of [...hintListeners]) {
              if (other !== self) fn();
            }
          }
        },
      };
      const session = new Map<string, string>([['ridgesong.standin.apple', apple]]);
      return {
        localStorage: local,
        sessionStorage: {
          getItem: (k: string) => session.get(k) ?? null,
          setItem: (k: string, v: string) => void session.set(k, v),
          removeItem: (k: string) => void session.delete(k),
        },
        addEventListener(_type, fn) {
          sessionListeners.set(self, fn);
        },
        removeEventListener(_type, fn) {
          if (sessionListeners.get(self) === fn) sessionListeners.delete(self);
        },
      };
    };

    // Start already signed in as alice on both tabs (e.g. a later visit).
    items.set(SESSION_KEY, 'stand-in-alice');
    items.set(ACCOUNT_KEY, 'stand-in-alice');

    const id1 = Symbol('tab1');
    const page1 = makePage(id1, 'alice');
    const server1 = standInServer(page1);
    const store1 = await openStore();
    const device1 = webSyncDevice(() => page1.localStorage as Storage);
    const tab1 = createAccount({
      store: store1,
      server: () => Promise.resolve(server1),
      sync: () =>
        Promise.resolve({
          start: (uid, remote) => startSync({ store: store1, remote, account: uid, memory: webSyncMemory(() => page1.localStorage as Storage, uid), device: device1, now: () => NOW }),
        }),
      forget: (uid) => forgetSyncMemory(() => page1.localStorage as Storage, uid),
      device: device1,
      hint: {
        read: () => page1.localStorage.getItem(ACCOUNT_KEY),
        write: (uid) => (uid === null ? page1.localStorage.removeItem(ACCOUNT_KEY) : page1.localStorage.setItem(ACCOUNT_KEY, uid)),
        watch(changed) {
          hintListeners.set(id1, changed);
          return () => void hintListeners.delete(id1);
        },
      },
    });
    await until(() => {
      const s = tab1.state();
      return s.status === 'signed-in' && s.sync === 'ok';
    }, 'tab1 synced');

    // Later, Tab 2 switches to bob: its hint write reaches Tab 1 before Tab 1 sees SESSION_KEY change.
    items.set(ACCOUNT_KEY, 'stand-in-bob');
    hintListeners.get(id1)?.();
    await rest();

    // Tab 1 must NOT treat this live switch as initial-load mismatch: it must not clear bob's hint or call signOut().
    expect(items.get(ACCOUNT_KEY)).toBe('stand-in-bob');
    expect(items.get(SESSION_KEY)).toBe('stand-in-alice');
    tab1.stop();
  });

  it('when hint.write throws (storage full/blocked), signIn still stays signed in for this visit instead of immediately signing out', async () => {
    const w = world();
    const phone = await openTab(w, { who: 'alice', failHintWrite: true });
    expect(await phone.account.signIn()).toEqual({ ok: true });
    await rest();

    // Comment in session.ts keep(): "Not kept, the next visit starts signed out."
    // Current visit must stay signed in, not be immediately kicked back to signed-out by settle().
    expect(phone.account.state()).toMatchObject({ status: 'signed-in', id: 'uid-alice' });
  });

  it('two tabs: delayed sign-out session event in Tab 1 after Tab 2 signed out and re-signed in as the same learner does not wipe Tab 2\'s hint', async () => {
    const w = world();
    const browser = sharedStorage();
    const storeOrigin = origin();
    const tab1 = await openTab(w, { browser, storeOrigin, who: 'alice' });
    const tab2 = await openTab(w, { browser, storeOrigin, who: 'alice' });
    await tab1.account.signIn();
    tab2.server.set('uid-alice');
    await tab1.synced();
    await tab2.synced();

    // Tab 2 signs out alice and immediately signs back in as alice; localStorage already holds Tab 2's new hint 'uid-alice'.
    await tab2.account.signOut();
    await tab2.account.signIn();
    await tab2.synced();
    // Tab 1's auth SDK now delivers the delayed null from Tab 2's sign-out before delivering Tab 2's new 'uid-alice'.
    tab1.server.set(null);
    await rest();
    tab1.server.set('uid-alice');
    await rest();

    expect(browser.items.get(ACCOUNT_KEY)).toBe('uid-alice');
    expect(tab2.account.state()).toMatchObject({ status: 'signed-in', id: 'uid-alice' });
    expect(tab1.account.state()).toMatchObject({ status: 'signed-in', id: 'uid-alice' });
  });
});

describe('a delete, at each of its waits', () => {
  it('remove() does not clear another tab\'s hint when another tab switches accounts while quitAndWait / last sync is in flight', async () => {
    const w = world();
    const browser = sharedStorage();
    const storeOrigin = origin();
    const tab1 = await openTab(w, { browser, storeOrigin, who: 'alice' });
    const tab2 = await openTab(w, { browser, storeOrigin, who: 'alice' });
    tab1.store.record('theory', answer);
    await tab1.account.signIn();
    tab2.server.set('uid-alice');
    await tab1.synced();
    await tab2.synced();

    // Hold a push in Tab 1 so remove()'s run.sync.now() / quitAndWait() awaits before line 384 keep(null).
    let releasePush = () => {};
    tab1.server.hold.push = new Promise<void>((resolve) => (releasePush = resolve));
    tab1.store.record('theory', answer);
    await rest();

    const removing = tab1.account.remove();
    await rest();

    // While Tab 1's remove() is waiting on the in-flight push, Tab 2 signs out alice and signs in bob.
    await tab2.account.signOut();
    tab2.learner.name = 'bob';
    await tab2.account.signIn();
    tab1.server.set('uid-bob');
    await rest();

    releasePush();
    expect((await removing).ok).toBe(false);
    await rest();

    // Tab 1 must NOT have wiped out bob's hint or signed bob out in Tab 2.
    expect(browser.items.get(ACCOUNT_KEY)).toBe('uid-bob');
    expect(tab2.account.state()).toMatchObject({ status: 'signed-in', id: 'uid-bob' });
    expect(tab1.account.state()).toMatchObject({ status: 'signed-in', id: 'uid-bob' });
  });

  it('remove() does not overwrite another tab\'s hint back to the old account after confirm() if another tab signed someone else in during confirm()', async () => {
    const w = world();
    const browser = sharedStorage();
    const storeOrigin = origin();
    const tab1 = await openTab(w, { browser, storeOrigin, who: 'alice' });
    const tab2 = await openTab(w, { browser, storeOrigin, who: 'alice' });
    tab1.store.record('theory', answer);
    await tab1.account.signIn();
    tab2.server.set('uid-alice');
    await tab1.synced();
    await tab2.synced();

    // Erase fails offline; confirm() is held while Tab 1 checks if alice still stands.
    tab1.server.fail.erase = 'offline';
    let resolveConfirm: (there: boolean) => void = () => {};
    tab1.server.hold.confirm = new Promise<boolean>((resolve) => (resolveConfirm = resolve));

    const removing = tab1.account.remove();
    // Wait until Tab 1 has cleared the hint (putting Tab 2 into signed-out) and is awaiting confirm().
    await until(() => tab2.account.state().status === 'signed-out', 'tab2 signed out');
    await rest();

    // Tab 2 heard the delete's mark and started over. These tabs have no lock to wait behind, so a page that finds the mark can't tell a
    // delete still running from one cut short: it falls back to signed out. So does a tab opened now, and a sign-in does start
    // there, as bob, while Tab 1's confirm() is in flight.
    expect(tab2.reloads()).toBe(2);
    const tab3 = await openTab(w, { browser, storeOrigin, who: 'bob' });
    await until(() => tab3.account.state().status === 'signed-out', 'tab3 signed out');
    expect(await tab3.account.signIn()).toEqual({ ok: true });
    tab1.server.set('uid-bob');
    await rest();

    // Now Tab 1's confirm() (for alice) resolves true.
    resolveConfirm(true);
    expect(await removing).toEqual({ ok: false, why: 'offline' });
    await rest();

    // Tab 1 must NOT overwrite bob's hint with 'uid-alice' or undo Tab 2's sign-in.
    expect(browser.items.get(ACCOUNT_KEY)).toBe('uid-bob');
    expect(tab3.account.state()).toMatchObject({ status: 'signed-in', id: 'uid-bob' });
    expect(tab1.account.state()).toMatchObject({ status: 'signed-in', id: 'uid-bob' });
  });

  it('stop() called during a failing remove() does not start sync on a stopped account', async () => {
    const w = world();
    const phone = await openTab(w, { who: 'alice' });
    phone.store.record('theory', answer);
    await phone.account.signIn();
    await phone.synced();

    const pauseErase = gate();
    phone.server.fail.erase = 'offline';
    phone.server.hold.erase = pauseErase.hold();
    const startsBefore = phone.starts.length;

    const removing = phone.account.remove();
    await pauseErase.arrived;
    // Account is stopped while erase is in flight.
    phone.account.stop();
    pauseErase.release();

    await removing;
    await rest();

    // Must NOT have started a new sync on the stopped account.
    expect(phone.starts.length).toBe(startsBefore);
  });

  it('remove() deletes nothing before a sync has run in the page (e.g. after offline startup), so a failed delete can\'t lose another device\'s events', async () => {
    const w = world();
    const laptop = await openTab(w, { who: 'alice' });
    laptop.store.record('theory', answer);
    await laptop.account.signIn();
    await laptop.synced();

    // Phone was previously signed in as alice, opens while offline so begin() leaves run === null (waiting = 'offline').
    const phoneBrowser = sharedStorage();
    phoneBrowser.items.set(ACCOUNT_KEY, 'uid-alice');
    phoneBrowser.items.set('ridgesong.sync', 'uid-alice');
    const phone = await openTab(w, { browser: phoneBrowser, who: 'alice', session: 'uid-alice' });
    phone.server.fail.confirm = 'offline';
    await until(() => phone.sync() === 'offline', 'phone offline');

    // Network comes back (no wake() event fired yet), and laptop already pushed its event (in laptop's `sent`).
    phone.server.fail.confirm = null;
    phone.server.fail.remove = 'failed';
    // No sync has run in this page yet, so nothing is deleted: this device may not hold what the server does.
    expect(await phone.account.remove()).toEqual({ ok: false, why: 'offline' });
    expect(w.log).not.toContain('erase uid-alice');
    await phone.synced();

    // Now it holds the laptop's event, and the server still does.
    expect(phone.ids()).toEqual(laptop.ids());
    expect(w.held('uid-alice')).toEqual(laptop.ids());
  });

  it('a second remove() call while a delete is already running does not invoke identity.again() concurrently', async () => {
    const w = world();
    const phone = await openTab(w, { who: 'alice' });
    phone.store.record('theory', answer);
    await phone.account.signIn();
    await phone.synced();

    const pauseErase = gate();
    phone.server.hold.erase = pauseErase.hold();

    const first = phone.account.remove();
    await pauseErase.arrived;
    expect(phone.server.calls.again).toBe(1);

    // Learner navigates back and opens Delete again while first remove() is mid-erase.
    const second = phone.account.remove();
    const calls = phone.server.calls.again;
    pauseErase.release();
    await Promise.all([first, second]);
    expect(calls).toBe(1);
  });

  it('standInServer.identity.again(account) refuses when somebody else is signed in', async () => {
    const items = new Map<string, string>([[SESSION_KEY, 'stand-in-bob']]);
    const page: StandInPage = {
      localStorage: {
        getItem: (k: string) => items.get(k) ?? null,
        setItem: (k: string, v: string) => void items.set(k, v),
        removeItem: (k: string) => void items.delete(k),
      },
      sessionStorage: {
        getItem: () => null,
        setItem: () => {},
        removeItem: () => {},
      },
    };
    const server = standInServer(page);
    await expect(server.identity.again('stand-in-alice')).rejects.toMatchObject({ why: 'failed' });
  });
});

describe('a late answer, a page that wakes, and a device that only looks bare', () => {
  it('a late confirm() returning false from woke() queued while inTurn is busy does not sign out a new account that switched in first', async () => {
    const w = world();
    const browser = sharedStorage();
    const storeOrigin = origin();
    const pauseAgain = gate();
    const tab1 = await openTab(w, {
      browser,
      storeOrigin,
      who: 'alice',
      wrapServer: (base) => ({
        ...base,
        identity: {
          ...base.identity,
          async again(account: string) {
            await pauseAgain.hold();
            return base.identity.again(account);
          },
        },
      }),
    });
    const tab2 = await openTab(w, { browser, storeOrigin, who: 'alice' });
    await tab1.account.signIn();
    tab2.server.set('uid-alice');
    await tab1.synced();
    await tab2.synced();

    // Tab 1 wakes and asks confirm() about alice (held).
    let resolveConfirm: (there: boolean) => void = () => {};
    tab1.server.hold.confirm = new Promise<boolean>((resolve) => (resolveConfirm = resolve));
    tab1.wake();
    await rest();

    // Tab 1 starts remove() -> blocks inTurn awaiting again() while turn has NOT changed yet.
    const removing = tab1.account.remove();
    await pauseAgain.arrived;

    // Tab 2 switches from alice to bob (queues settle() in Tab 1 behind remove(); turn is still unchanged).
    await tab2.account.signOut();
    tab2.learner.name = 'bob';
    await tab2.account.signIn();
    tab1.server.set('uid-bob');

    // Now alice's stale confirm() resolves false -> mine === turn is still true, queueing settle('gone') behind bob's settle()!
    resolveConfirm(false);
    await rest();

    // Release again() (fails because current is now bob).
    pauseAgain.release();
    await removing;
    await rest();

    // Bob must remain signed in on both tabs, and his hint must not be wiped!
    expect(browser.items.get(ACCOUNT_KEY)).toBe('uid-bob');
    expect(tab1.account.state()).toMatchObject({ status: 'signed-in', id: 'uid-bob' });
    expect(tab2.account.state()).toMatchObject({ status: 'signed-in', id: 'uid-bob' });
  });

  it('a pending confirm() from a previous session does not block woke() for the next session', async () => {
    const w = world();
    const phone = await openTab(w, { who: 'alice' });
    await phone.account.signIn();
    await phone.synced();

    // Alice's wake confirm() hangs indefinitely on a bad network.
    phone.server.hold.confirm = new Promise<boolean>(() => {});
    phone.wake();
    await rest();

    // Learner signs out alice and signs in bob, whose initial confirm() fails offline.
    await phone.account.signOut();
    phone.learner.name = 'bob';
    phone.server.fail.confirm = 'offline';
    await phone.account.signIn();
    await until(() => phone.sync() === 'offline', 'bob offline');

    // Network returns and page wakes: bob must retry begin() and reach ok.
    phone.server.fail.confirm = null;
    phone.wake();
    await until(() => phone.sync() === 'ok', 'bob synced after wake');
  });

  it('a device holding newer-build progress (carried().length === 0, problem === newer-build) is not silently joined to a second account without asking', async () => {
    const w = world();
    const storeOrigin = origin();
    const tab = storeOrigin.tab();
    // Alice's device holds a newer build's document that this build cannot read, and belongs to uid-alice.
    await tab.write(STORAGE_KEY, 'rs2.newer-build-progress');
    const store = await openStore(tab);
    expect(store.problem()).toBe('newer-build');
    expect(store.carried()).toHaveLength(0);

    const browser = sharedStorage();
    browser.items.set('ridgesong.sync', 'uid-alice');
    const phone = await openTab(w, { browser, storeOrigin, store, who: 'bob' });
    await phone.account.signIn();
    await rest();

    // Must ask before claiming a device whose saved progress this build could not read!
    expect(browser.items.get('ridgesong.sync')).toBe('uid-alice');
    expect(phone.sync()).toBe('asking');
  });
});
