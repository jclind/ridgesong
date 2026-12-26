/**
 * The account across tabs of one browser, and at the moments one thing is under way when another starts. Each tab is
 * an account of its own on storage the tabs share, with the web's own keys, so a write in one reaches the others as a
 * `storage` event does. A second reviewer wrote these against the faults they name, and each failed before its fix.
 */
import { describe, expect, it } from 'vitest';
import { createAccount } from '../../src/account/session';
import type { Server } from '../../src/account/server';
import type { Account, AccountSync } from '../../src/core/account';
import type { EventDraft, Run } from '../../src/core/events';
import type { Store } from '../../src/core/storage';
import { createStore } from '../../src/store/store';
import { startSync } from '../../src/sync';
import { forgetSyncMemory, webSyncDevice, webSyncMemory } from '../../src/sync/memory';
import { fakeLocks, origin } from '../support/origin';
import { browserLocks, lockKit } from '../support/kit';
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

/** Shared browser localStorage across tabs of one device, firing `storage` to the other tabs for `ridgesong.account` (matching `web.ts`). */
function sharedStorage(maxHintEvents = 20) {
  const items = new Map<string, string>();
  const watchers = new Map<symbol, () => void>();
  let hintEvents = 0;
  const notify = (self: symbol, key: string) => {
    if (key !== 'ridgesong.account') return;
    if (hintEvents >= maxHintEvents) return;
    hintEvents += 1;
    for (const [id, fn] of [...watchers]) if (id !== self) fn();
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
    hintEvents: () => hintEvents,
    storage,
    watch(self: symbol, fn: () => void) {
      watchers.set(self, fn);
      return () => void watchers.delete(self);
    },
  };
}

interface TabOptions {
  who?: string;
  browser?: ReturnType<typeof sharedStorage>;
  storeOrigin?: ReturnType<typeof origin>;
  wrapServer?: (base: FakeServer) => Server;
  wrapDeviceWrite?: (write: (account: string) => Promise<void>) => (account: string) => Promise<void>;
  wrapForget?: (forget: (uid: string) => Promise<void>) => (uid: string) => Promise<void>;
  useWebDevice?: boolean;
}

async function openTab(w: World, opts: TabOptions = {}) {
  const id = Symbol('tab');
  const browser = opts.browser ?? sharedStorage();
  const storeOrigin = opts.storeOrigin ?? origin();
  const store = await openStore(storeOrigin.tab());
  const learner = { name: opts.who ?? 'alice' };
  const baseServer = w.server(() => learner.name, browser);
  const server: Server = opts.wrapServer ? opts.wrapServer(baseServer) : baseServer;
  const storage = () => browser.storage(id);
  const webDevice = webSyncDevice(storage);
  const rawWrite = opts.useWebDevice ? webDevice.write : (account: string) => Promise.resolve(void storage().setItem('ridgesong.sync', account));
  const device = {
    read: opts.useWebDevice ? webDevice.read : () => Promise.resolve(storage().getItem('ridgesong.sync')),
    write: opts.wrapDeviceWrite ? opts.wrapDeviceWrite(rawWrite) : rawWrite,
    clear: opts.useWebDevice ? webDevice.clear : (account: string) => Promise.resolve(void (storage().getItem('ridgesong.sync') === account && storage().removeItem('ridgesong.sync'))),
  };
  const starts: string[] = [];
  const hooks = { wake: () => {} };
  const rawForget = (uid: string) => forgetSyncMemory(storage, uid);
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
        ...lockKit(browserLocks(browser)),
      }),
    forget: opts.wrapForget ? opts.wrapForget(rawForget) : rawForget,
    device,
    hint: {
      read: () => storage().getItem('ridgesong.account'),
      write: (uid) => (uid === null ? storage().removeItem('ridgesong.account') : storage().setItem('ridgesong.account', uid)),
      watch: (changed) => browser.watch(id, changed),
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

const states = (account: Account) => {
  const seen: string[] = [];
  account.subscribe(() => {
    const s = account.state();
    seen.push(s.status === 'signed-in' ? `signed-in ${s.sync}` : s.status);
  });
  return seen;
};

describe('two tabs, and one account after another', () => {
  it('two tabs: hint arriving before auth updates does not sign out the tab that just signed in', async () => {
    const w = world();
    const browser = sharedStorage();
    const storeOrigin = origin();
    const tab1 = await openTab(w, { browser, storeOrigin, who: 'alice' });
    const tab2 = await openTab(w, { browser, storeOrigin, who: 'alice' });
    // Tab 1 opened Account page, so its server code is loaded while signed out.
    tab1.account.prepare();
    await rest();
    expect(tab1.account.state()).toEqual({ status: 'signed-out' });

    // Tab 2 signs in. Its localStorage write fires Tab 1's hint.watch before Tab 1's Auth SDK hears from IndexedDB.
    expect(await tab2.account.signIn()).toEqual({ ok: true });
    await rest();
    // Now Tab 1's Auth SDK catches up with Tab 2's sign-in.
    tab1.server.set('uid-alice');
    await rest();

    expect(browser.items.get('ridgesong.account')).toBe('uid-alice');
    expect(tab2.account.state()).toMatchObject({ status: 'signed-in', id: 'uid-alice' });
    expect(tab1.account.state()).toMatchObject({ status: 'signed-in', id: 'uid-alice' });
    expect(tab1.server.identity.current()).toBe('uid-alice');
  });

  it('two tabs: hint arriving before auth updates on an account switch does not clobber the hint or restart the signed-out account', async () => {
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

    // Tab 2 signs out Alice and signs in Bob while Tab 1's Auth SDK has not yet updated from Alice.
    await tab2.account.signOut();
    tab2.learner.name = 'bob';
    await tab2.account.signIn();
    await rest();

    // Tab 1 starts over on each of Tab 2's changes. It must NOT overwrite the hint back to Alice, ping-pong with Tab 2, or restart Alice's sync.
    expect(tab1.reloads()).toBe(2);
    // Tab 2 started over once, when Tab 1 first signed in, and not again: nothing Tab 1 did since was a change of its own.
    expect(tab2.reloads()).toBe(1);
    expect(tab1.account.state()).toMatchObject({ status: 'signed-in', id: 'uid-bob' });
    tab1.account.stop();
    tab2.account.stop();
    expect(browser.hintEvents()).toBeLessThan(10);
    expect(browser.items.get('ridgesong.account')).toBe('uid-bob');
    expect(tab1.starts).toEqual(['uid-alice', 'uid-bob']);
    expect(tab2.account.state()).toMatchObject({ status: 'signed-in', id: 'uid-bob' });
  });

  it('deleting an unjoined second account (in asking state) does not clear the first account\'s device claim', async () => {
    const w = world();
    const phone = await openTab(w, { who: 'alice' });
    phone.store.record('theory', answer);
    await phone.account.signIn();
    await phone.synced();
    await phone.account.signOut();

    // Bob signs in on Alice's device and is asked, but does NOT join.
    phone.learner.name = 'bob';
    await phone.account.signIn();
    await until(() => phone.sync() === 'asking', 'asking');

    // Bob deletes his own account without ever joining this device.
    expect(await phone.account.remove()).toEqual({ ok: true });

    // Charlie signs in next: must still be asked, and must NOT receive Alice's events!
    phone.learner.name = 'charlie';
    await phone.account.signIn();
    await rest();
    expect(w.held('uid-charlie')).toEqual([]);
    expect(phone.browser.items.get('ridgesong.sync')).toBe('uid-alice');
    expect(phone.sync()).toBe('asking');
  });

  it('a join meant for Bob does not silently join Charlie if the account switches first: the page that was asked is gone, and the one that loads asks Charlie', async () => {
    const w = world();
    const browser = sharedStorage();
    const storeOrigin = origin();
    const tab1 = await openTab(w, { browser, storeOrigin, who: 'alice' });
    tab1.store.record('theory', answer);
    await tab1.account.signIn();
    await tab1.synced();
    await tab1.account.signOut();

    // Bob signs in -> asking.
    tab1.learner.name = 'bob';
    await tab1.account.signIn();
    await until(() => tab1.sync() === 'asking', 'bob asking');
    const asked = tab1.account;

    // Another tab switches from Bob to Charlie: the session and then the hint change, and Tab 1 starts over.
    tab1.server.set('uid-charlie');
    browser.storage(Symbol('tab2')).setItem('ridgesong.account', 'uid-charlie');
    expect(tab1.reloads()).toBe(1);

    // Meanwhile the learner's tap on "Add it" (meant for Bob!) lands on the page that was asked.
    await asked.join();
    await rest();

    // Charlie was never asked and never consented! Alice's events must NOT reach Charlie.
    expect(w.held('uid-charlie')).toEqual([]);
    expect(browser.items.get('ridgesong.sync')).toBe('uid-alice');
    // The page that loaded asks Charlie.
    await until(() => tab1.sync() === 'asking', 'charlie asking');
    expect(tab1.account.state()).toMatchObject({ id: 'uid-charlie' });
  });

  it('quick signOut followed by signIn does not let signOut kill the new session', async () => {
    const w = world();
    const phone = await openTab(w, { who: 'alice' });
    phone.store.record('theory', answer);
    await phone.account.signIn();
    await phone.synced();

    // As soon as state reports signed-out during signOut, sign in as Bob.
    phone.learner.name = 'bob';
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

    // Must remain signed in as Bob, not kicked back to signed-out!
    expect(phone.account.state()).toMatchObject({ status: 'signed-in', id: 'uid-bob' });
    expect(phone.server.identity.current()).toBe('uid-bob');
  });
});

describe('a delete crossed by something else', () => {
  it('woke() during remove() after erase does not push events back onto a deleted account', async () => {
    const w = world();
    const pauseRemove = gate();
    const phone = await openTab(w, {
      who: 'alice',
      wrapServer: (base) => ({
        ...base,
        identity: {
          ...base.identity,
          async remove(account: string) {
            await pauseRemove.hold();
            return base.identity.remove(account);
          },
        },
      }),
    });
    phone.store.record('theory', answer);
    phone.store.record('theory', { type: 'end', run, result: 'completed' });
    await phone.account.signIn();
    await phone.synced();
    expect(w.held('uid-alice')).toHaveLength(2);

    const removing = phone.account.remove();
    await pauseRemove.arrived;
    // Erase has finished; identity.remove() is in flight. Page wakes (visibilitychange / online).
    phone.wake();
    await rest();
    pauseRemove.release();

    expect(await removing).toEqual({ ok: true });
    expect(phone.account.state()).toEqual({ status: 'signed-out' });
    // The account is deleted: its events on the server must be empty!
    expect(w.held('uid-alice')).toEqual([]);
  });

  it('woke() during an erase that fails partway starts no sync: the account is marked, and nothing is sent back to it', async () => {
    const w = world();
    const pauseErase = gate();
    const phone = await openTab(w, {
      who: 'alice',
      wrapServer: (base) => ({
        ...base,
        async erase(uid) {
          await pauseErase.hold();
          return base.erase(uid);
        },
      }),
    });
    phone.store.record('theory', answer);
    phone.store.record('theory', { type: 'end', run, result: 'completed' });
    await phone.account.signIn();
    await phone.synced();
    phone.server.fail.erase = 'offline';

    const removing = phone.account.remove();
    await pauseErase.arrived;
    // Page wakes while erase is in flight. No sync starts for an account that is being deleted.
    phone.wake();
    await rest();
    pauseErase.release();

    expect(await removing).toEqual({ ok: false, why: 'offline' });
    expect(phone.sync()).toBe('leaving');
    phone.wake();
    await rest();
    // Contract: there is no way back from the mark. What the erase took stays gone, and nothing starts.
    expect(w.held('uid-alice')).toHaveLength(1);
    expect(phone.starts).toEqual(['uid-alice']);
  });

  it('a sign-out in another tab during erase is not mistaken for a completed delete', async () => {
    const w = world();
    const pauseErase = gate();
    const phone = await openTab(w, {
      who: 'alice',
      wrapServer: (base) => ({
        ...base,
        async erase(uid) {
          await pauseErase.hold();
          return base.erase(uid);
        },
      }),
    });
    phone.store.record('theory', answer);
    await phone.account.signIn();
    await phone.synced();

    const removing = phone.account.remove();
    await pauseErase.arrived;
    // Another tab signed out Alice before erase ran: Alice's account and events still exist on the server!
    phone.server.set(null);
    pauseErase.release();

    const result = await removing;
    expect(result.ok).toBe(false);
    // Alice's events are still on the server, and device must still belong to Alice.
    expect(w.held('uid-alice')).toEqual(phone.ids());
    expect(phone.browser.items.get('ridgesong.sync')).toBe('uid-alice');
  });

  it('an account switch in another tab during erase does not delete the other account', async () => {
    const w = world();
    const pauseRemove = gate();
    const phone = await openTab(w, {
      who: 'alice',
      wrapServer: (base) => ({
        ...base,
        identity: {
          ...base.identity,
          async remove(account: string) {
            await pauseRemove.hold();
            return base.identity.remove(account);
          },
        },
      }),
    });
    phone.store.record('theory', answer);
    await phone.account.signIn();
    await phone.synced();

    const removing = phone.account.remove();
    await pauseRemove.arrived;
    // Another tab signed out Alice and signed in Bob while Alice's erase was running.
    phone.server.set('uid-bob');
    pauseRemove.release();

    await removing;
    // Bob's account must NOT have been deleted!
    expect(w.uidOf('bob')).toBe('uid-bob');
  });

  it("a delete that fails after the mark puts nothing back, and the device that tried holds what every device had sent", async () => {
    const w = world();
    const phone = await openTab(w, { who: 'alice' });
    const laptop = await openTab(w, { who: 'alice' });
    phone.store.record('theory', answer);
    await phone.account.signIn();
    await phone.synced();
    await laptop.account.signIn();
    await laptop.synced();

    // Laptop records a second event and pushes it; Phone has not pulled it yet.
    laptop.store.record('theory', { type: 'end', run, result: 'completed' });
    await until(() => w.held('uid-alice').length === 2, 'laptop pushed');
    expect(phone.ids()).toHaveLength(1);

    // Phone attempts delete; erase wipes server events and then identity.remove fails.
    phone.server.fail.remove = 'failed';
    expect(await phone.account.remove()).toEqual({ ok: false, why: 'failed' });
    expect(phone.sync()).toBe('leaving');
    // The last sync before the mark brought the laptop's event, so the phone holds everything the account did.
    expect(phone.ids()).toEqual(laptop.ids());

    // Laptop wakes. Contract: the account can only be finished deleting, so nothing goes back to the server.
    laptop.wake();
    await rest();
    expect(w.held('uid-alice')).toEqual([]);
  });

  it('two tabs on one device: after a failed delete in Tab 1, neither tab sends anything back, whatever Tab 2 wrote mid-delete', async () => {
    const w = world();
    const browser = sharedStorage();
    const storeOrigin = origin();
    const pauseErase = gate();
    const tab1 = await openTab(w, {
      browser,
      storeOrigin,
      who: 'alice',
      wrapServer: (base) => ({
        ...base,
        async erase(uid) {
          await pauseErase.hold();
          return base.erase(uid);
        },
      }),
    });
    const tab2 = await openTab(w, { browser, storeOrigin, who: 'alice' });
    tab1.store.record('theory', answer);
    tab1.store.record('theory', { type: 'end', run, result: 'completed' });
    await tab1.account.signIn();
    tab2.server.set('uid-alice');
    await tab1.synced();
    await tab2.synced();

    tab1.server.fail.erase = 'offline';
    const removing = tab1.account.remove();
    await pauseErase.arrived;
    // Tab 2's sync is still running and saves its in-memory `sent` list back to localStorage.
    tab2.wake();
    await rest();
    pauseErase.release();

    expect(await removing).toEqual({ ok: false, why: 'offline' });
    await until(() => tab1.sync() === 'leaving' && tab2.sync() === 'leaving', "both tabs to say the delete didn't finish");
    await rest();
    // The erase took one of the two, and it stays gone.
    expect(w.held('uid-alice')).toHaveLength(1);
  });
});

describe('stopping, and a device with nothing saved', () => {
  it('stop() called while join() is awaiting device.write does not start sync on a stopped account', async () => {
    const w = world();
    const pauseWrite = gate();
    let gateNextWrite = false;
    const phone = await openTab(w, {
      who: 'alice',
      wrapDeviceWrite: (write) => async (uid) => {
        if (gateNextWrite) {
          gateNextWrite = false;
          await pauseWrite.hold();
        }
        return write(uid);
      },
    });
    phone.store.record('theory', answer);
    await phone.account.signIn();
    await phone.synced();
    await phone.account.signOut();

    phone.learner.name = 'bob';
    await phone.account.signIn();
    await until(() => phone.sync() === 'asking', 'bob asking');

    gateNextWrite = true;
    const joining = phone.account.join();
    await pauseWrite.arrived;
    const startsBeforeStop = phone.starts.length;
    phone.account.stop();
    pauseWrite.release();
    await joining;
    await rest();

    expect(phone.starts.length).toBe(startsBeforeStop);
    expect(w.held('uid-bob')).toEqual([]);
  });

  it('a device with nothing saved is never asked, even when signing back in to a previously auto-joined account', async () => {
    const w = world();
    const phone = await openTab(w, { who: 'alice' });
    await phone.account.signIn();
    await phone.synced();
    await phone.account.signOut();

    phone.learner.name = 'bob';
    await phone.account.signIn();
    await phone.synced();
    await phone.account.signOut();

    phone.learner.name = 'alice';
    await phone.account.signIn();
    await phone.synced();
    await phone.account.signOut();

    // Still nothing saved on the device. Bob signs back in: must join without asking!
    phone.learner.name = 'bob';
    const seen = states(phone.account);
    await phone.account.signIn();
    await rest();
    expect(seen).not.toContain('signed-in asking');
    expect(phone.sync()).toBe('ok');
  });

  it('a bare device with real webSyncDevice never transitions through asking while auto-joining', async () => {
    const w = world();
    const phone = await openTab(w, { who: 'alice', useWebDevice: true });
    await phone.account.signIn();
    await phone.synced();
    await phone.account.signOut();

    phone.learner.name = 'bob';
    const seen = states(phone.account);
    await phone.account.signIn();
    await phone.synced();
    expect(seen).not.toContain('signed-in asking');
  });
});
