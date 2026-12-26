import { beforeEach, describe, expect, it, vi } from 'vitest';
import { heldAlone, heldBehind, pageLocks, webAccount } from '../../src/account/web';
import type { Account } from '../../src/core/account';
import type { EventDraft, Run } from '../../src/core/events';
import type { Store } from '../../src/core/storage';
import { createStore } from '../../src/store/store';
import type { Streams } from '../../src/store/codec';
import type { SyncLocks, SyncOptions } from '../../src/sync/sync';
import { openedAccount } from '../support/kit';
import { fakeLocks, origin } from '../support/origin';
import type { Origin } from '../support/origin';
import { world } from '../support/servers';

/** What each sync the account started was handed, by the real `startSync`, which still runs. */
const handed: SyncOptions[] = [];
vi.mock('../../src/sync/sync', async (original) => {
  const real = await original<typeof import('../../src/sync/sync')>();
  return {
    ...real,
    startSync: (options: SyncOptions) => {
      handed.push(options);
      return real.startSync(options);
    },
  };
});
beforeEach(() => void (handed.length = 0));

/** A lock manager for one name: one holder at a time, in the order asked. */
function locks(): SyncLocks {
  let last: Promise<unknown> = Promise.resolve();
  return {
    request(_name, run) {
      const result = last.then(run);
      last = result.catch(() => undefined);
      return result;
    },
  };
}
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

describe('work that runs alone on the device', () => {
  it('waits for a step of sync on its way, and holds the next off until it is over', async () => {
    const lock = locks();
    const log: string[] = [];
    let endStep = () => {};
    void lock.request('ridgesong.sync', () => new Promise<void>((resolve) => (endStep = () => resolve(void log.push('step over')))));
    let endWork = () => {};
    const work = heldAlone(lock, 'ridgesong.sync', 10_000, () => {
      log.push('work');
      return new Promise<string>((resolve) => (endWork = () => resolve('done')));
    });
    void lock.request('ridgesong.sync', () => Promise.resolve(void log.push('next step')));
    await tick();
    expect(log).toEqual([]);
    endStep();
    await tick();
    expect(log).toEqual(['step over', 'work']);
    endWork();
    expect(await work).toBe('done');
    await tick();
    expect(log).toEqual(['step over', 'work', 'next step']);
  });

  it("does not run when the lock is not given in time: another tab's step is still running, and what it sends could land after", async () => {
    let runs = 0;
    const work = () => Promise.resolve(++runs);
    let give: (() => void) | null = null;
    const late: SyncLocks = { request: (_name, run) => new Promise((resolve) => (give = () => resolve(run()))) };
    await expect(heldAlone(late, 'x', 10, work)).rejects.toMatchObject({ why: 'failed' });
    expect(runs).toBe(0);
    // Given late, after the wait was over: still not run.
    (give as (() => void) | null)?.();
    await tick();
    expect(runs).toBe(0);
  });

  it("does not run when the lock can't be asked for: nothing says no other tab is partway through a step", async () => {
    let runs = 0;
    const work = () => Promise.resolve(++runs);
    const throws: SyncLocks = {
      request() {
        throw new Error('no locks here');
      },
    };
    await expect(heldAlone(throws, 'x', 10_000, work)).rejects.toMatchObject({ why: 'failed' });
    const refuses: SyncLocks = { request: () => Promise.reject(new Error('refused')) };
    await expect(heldAlone(refuses, 'x', 10_000, work)).rejects.toMatchObject({ why: 'failed' });
    expect(runs).toBe(0);
  });

  it('hands on what the work rejects with', async () => {
    await expect(heldAlone(locks(), 'x', 10_000, () => Promise.reject(new Error('the erase failed')))).rejects.toThrow('the erase failed');
  });
});

describe('work that runs only behind the lock, and can be tried again', () => {
  it('says it ran once the work is over, and hands on what the work rejects with', async () => {
    const log: string[] = [];
    expect(await heldBehind(locks(), 'x', 10_000, () => Promise.resolve(void log.push('work')))).toBe('ran');
    expect(log).toEqual(['work']);
    await expect(heldBehind(locks(), 'x', 10_000, () => Promise.reject(new Error('the look failed')))).rejects.toThrow('the look failed');
  });

  it("says busy, with the work not run, when the lock is not given in time or can't be asked for", async () => {
    let runs = 0;
    const work = () => Promise.resolve(void ++runs);
    let give: (() => void) | null = null;
    const late: SyncLocks = { request: (_name, run) => new Promise((resolve) => (give = () => resolve(run()))) };
    expect(await heldBehind(late, 'x', 10, work)).toBe('busy');
    // Given late, after the wait was over: still not run.
    (give as (() => void) | null)?.();
    await tick();
    const throws: SyncLocks = {
      request() {
        throw new Error('no locks here');
      },
    };
    expect(await heldBehind(throws, 'x', 10_000, work)).toBe('busy');
    const refuses: SyncLocks = { request: () => Promise.reject(new Error('refused')) };
    expect(await heldBehind(refuses, 'x', 10_000, work)).toBe('busy');
    expect(runs).toBe(0);
  });
});

const run: Run = { kind: 'lesson', id: 'run-1', section: '1', lesson: 'chord-1' };
const answer: EventDraft = { type: 'answer', run, questionId: 'v1:spellChord:C:1', correct: true };
const NOW = Date.parse('2026-12-23T15:00:00Z');
const storeOn = (saved: Origin, streams?: Streams): Promise<Store> => createStore({ backend: saved.tab(), now: () => NOW, timeZone: 'America/New_York', locks: fakeLocks(), ...(streams ? { streams } : {}) });
const openStore = (): Promise<Store> => storeOn(origin());
const until = async (done: () => boolean, what = 'it') => {
  for (let wait = 0; wait < 400 && !done(); wait++) await new Promise((resolve) => setTimeout(resolve, 1));
  expect(done(), what).toBe(true);
};
const syncOf = (account: Account) => {
  const state = account.state();
  return state.status === 'signed-in' ? state.sync : null;
};

/** A window as far as the account asks one: its `localStorage`, its events, and a lock manager when `locks` says so. */
function page(items = new Map<string, string>(), { locks = true } = {}) {
  const heard = new Map<string, Set<(event: unknown) => void>>();
  const asked: string[] = [];
  let last: Promise<unknown> = Promise.resolve();
  const manager = {
    request(name: string, work: () => Promise<unknown>) {
      asked.push(name);
      const result = last.then(work);
      last = result.catch(() => undefined);
      return result;
    },
  };
  const loads = { again: 0 };
  const win = {
    // Counts each time the page is asked to load again.
    location: { reload: () => void (loads.again += 1) },
    localStorage: {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, text: string) => void items.set(key, text),
      removeItem: (key: string) => void items.delete(key),
    },
    navigator: locks ? { locks: manager } : {},
    performance: { timeOrigin: NOW, now: () => 0 },
    document: { visibilityState: 'visible', addEventListener: () => {}, removeEventListener: () => {} },
    addEventListener: (type: string, listener: (event: unknown) => void) => void (heard.get(type) ?? heard.set(type, new Set()).get(type))?.add(listener),
    removeEventListener: (type: string, listener: (event: unknown) => void) => void heard.get(type)?.delete(listener),
  } as unknown as Window;
  return {
    win,
    items,
    asked,
    loads,
    tell: (event: Partial<StorageEvent>) => heard.get('storage')?.forEach((listener) => listener(event)),
    /** The browser shows the page again: one it kept for Back and Forward when `kept`, or one it loaded. */
    shown: (kept: boolean) => heard.get('pageshow')?.forEach((listener) => listener({ persisted: kept })),
  };
}

/** The app's own files. `slow` makes each answer a moment late, as a file does beside `localStorage`. */
function appFiles() {
  const texts = new Map<string, string>();
  const later = <Value>(value: () => Value) => new Promise<Value>((resolve) => setTimeout(() => resolve(value()), 2));
  return {
    texts,
    read: (key: string) => later(() => texts.get(key) ?? null),
    write: (key: string, text: string) => later(() => void texts.set(key, text)),
    remove: (key: string) => later(() => void texts.delete(key)),
  };
}

describe("the device's account, as the page wires it", () => {
  it("in the app is kept in the app's own files and nowhere else, so a cleared localStorage can't make the device forget whose progress it holds", async () => {
    const w = world();
    const files = appFiles();
    const store = await openStore();
    store.record('theory', answer);
    const first = page();
    const alice = openedAccount({ win: first.win, store, server: () => Promise.resolve(w.server(() => 'alice')), files });
    expect(await alice.signIn()).toEqual({ ok: true });
    await until(() => syncOf(alice) === 'ok', 'the first account syncs');
    expect(files.texts.get('ridgesong.sync')).toBe('uid-alice');
    expect(first.items.has('ridgesong.sync')).toBe(false);
    // The record sync was handed answers from the files too.
    expect(await handed[0]?.device.read()).toBe('uid-alice');
    await alice.signOut();
    // iOS clears the web view's localStorage and keeps the files. Another learner signs in on the next visit.
    const second = page();
    const bob = openedAccount({ win: second.win, store, server: () => Promise.resolve(w.server(() => 'bob')), files });
    expect(await bob.signIn()).toEqual({ ok: true });
    await until(() => syncOf(bob) === 'asking', 'the second account is asked');
    expect(w.held('uid-bob')).toEqual([]);
    // Yes writes the file, and deleting the account removes it.
    await bob.join();
    await until(() => syncOf(bob) === 'ok', 'the second account syncs');
    expect(files.texts.get('ridgesong.sync')).toBe('uid-bob');
    expect(await bob.remove()).toEqual({ ok: true });
    expect(files.texts.has('ridgesong.sync')).toBe(false);
    expect(second.items.has('ridgesong.sync')).toBe(false);
  });

  it('on the web is one record for the page, handed to every sync, that hears the window: a localStorage cleared under the page gets the account back at once, before the page starts over', async () => {
    const w = world();
    const store = await openStore();
    store.record('theory', answer);
    const tab = page();
    const who = { name: 'alice' };
    const server = w.server(() => who.name);
    const account = openedAccount({ win: tab.win, store, server: () => Promise.resolve(server) });
    expect(await account.signIn()).toEqual({ ok: true });
    await until(() => syncOf(account) === 'ok', 'the first account syncs');
    expect(tab.items.get('ridgesong.sync')).toBe('uid-alice');
    // Signed out and in again in the same page, the record is the same one.
    await account.signOut();
    expect(await account.signIn()).toEqual({ ok: true });
    await until(() => syncOf(account) === 'ok', 'the account syncs again');
    expect(handed.length).toBeGreaterThan(1);
    expect(new Set(handed.map((options) => options.device)).size).toBe(1);
    // The browser clears the site's localStorage under the open page, and the page hears of it. The record is put back at once.
    tab.items.clear();
    tab.tell({ key: null });
    expect(tab.items.get('ridgesong.sync')).toBe('uid-alice');
    // The hint went with the rest, which is as if another tab had signed out: the page starts over, once.
    expect(tab.loads.again).toBe(1);
    // Whoever signs in next, in the page that loads, is asked: the record was back in storage before it loaded.
    who.name = 'bob';
    const next = openedAccount({ win: tab.win, store, server: () => Promise.resolve(server) });
    expect(next.state()).toEqual({ status: 'signed-out' });
    expect(await next.signIn()).toEqual({ ok: true });
    await until(() => syncOf(next) === 'asking', 'the second account is asked');
    expect(w.held('uid-bob')).toEqual([]);
  });

  it('looks at the account again when the browser puts the page back from the ones it keeps for Back and Forward, where no other news reaches it', async () => {
    const w = world();
    const tab = page();
    const server = w.server(() => 'alice');
    const account = openedAccount({ win: tab.win, store: await openStore(), server: () => Promise.resolve(server) });
    expect(await account.signIn()).toEqual({ ok: true });
    await until(() => syncOf(account) === 'ok', 'the account syncs');
    // The page as it is first shown says nothing new.
    tab.shown(false);
    expect(tab.loads.again).toBe(0);
    // Another tab signed out while the page was kept aside. No storage event came, and the page is not told it is visible.
    tab.items.delete('ridgesong.account');
    tab.shown(true);
    expect(tab.loads.again).toBe(1);
  });

  it('hears another tab join the device to an account, on the web, and starts over for it', async () => {
    const w = world();
    const store = await openStore();
    store.record('theory', answer);
    const tab = page();
    const who = { name: 'alice' };
    const server = w.server(() => who.name);
    const account = openedAccount({ win: tab.win, store, server: () => Promise.resolve(server) });
    expect(await account.signIn()).toEqual({ ok: true });
    await until(() => syncOf(account) === 'ok', 'the first account syncs');
    await account.signOut();
    who.name = 'bob';
    expect(await account.signIn()).toEqual({ ok: true });
    await until(() => syncOf(account) === 'asking', 'the second account is asked');
    // The learner said yes in another tab.
    tab.items.set('ridgesong.sync', 'uid-bob');
    tab.tell({ key: 'ridgesong.sync' });
    expect(tab.loads.again).toBe(1);
    // Other keys of the page's are no news of the account.
    tab.tell({ key: 'ridgesong.progress' });
    expect(tab.loads.again).toBe(1);
  });

  it("keeps a sign-out it could not finish under a key of its own, and the next page on that storage finishes it as it opens", async () => {
    const w = world();
    const tab = page();
    const server = w.server(() => 'alice');
    const first = openedAccount({ win: tab.win, store: await openStore(), server: () => Promise.resolve(server) });
    expect(await first.signIn()).toEqual({ ok: true });
    server.fail.signOut = true;
    await first.signOut();
    expect(first.state()).toEqual({ status: 'signed-out' });
    expect(tab.items.get('ridgesong.account.leaving')).toBe('uid-alice');
    expect(tab.items.has('ridgesong.account')).toBe(false);
    expect(server.identity.current()).toBe('uid-alice');
    server.fail.signOut = false;
    const next = openedAccount({ win: tab.win, store: await openStore(), server: () => Promise.resolve(server) });
    await until(() => server.identity.current() === null, 'the session to be ended');
    await until(() => !tab.items.has('ridgesong.account.leaving'), 'nothing to be owed');
    expect(next.state()).toEqual({ status: 'signed-out' });
  });

  it("in the app always hands sync a lock, one the page keeps, whether or not the web view has a lock manager or will answer one", async () => {
    const w = world();
    /** A web view whose lock manager refuses every request, as one that won't let the page have it does. */
    const refusing = page();
    Object.assign(refusing.win.navigator, { locks: { request: () => Promise.reject(new Error('SecurityError')) } });
    for (const view of [page(new Map(), { locks: false }), page(), refusing]) {
      handed.length = 0;
      const store = await openStore();
      store.record('theory', answer);
      const account = openedAccount({ win: view.win, store, server: () => Promise.resolve(w.server(() => 'alice')), files: appFiles() });
      expect(await account.signIn()).toEqual({ ok: true });
      await until(() => syncOf(account) === 'ok', 'it syncs');
      const locks = handed[0]?.locks;
      expect(locks).toBeTruthy();
      // It is a lock: the second asker starts after the first is over.
      const log: string[] = [];
      let end = () => {};
      void locks?.request('ridgesong.sync', () => new Promise<void>((resolve) => (end = () => resolve(void log.push('first over')))));
      void locks?.request('ridgesong.sync', () => Promise.resolve(void log.push('second')));
      await tick();
      expect(log).toEqual([]);
      end();
      await tick();
      expect(log).toEqual(['first over', 'second']);
      // The web view's own manager is not what holds it.
      expect(view.asked).toEqual([]);
      await account.signOut();
    }
    // On the web the browser's lock manager is asked.
    handed.length = 0;
    const full = page();
    const next = openedAccount({ win: full.win, store: await openStore(), server: () => Promise.resolve(w.server(() => 'alice')) });
    expect(await next.signIn()).toEqual({ ok: true });
    await until(() => syncOf(next) === 'ok', 'it syncs');
    expect(full.asked).toContain('ridgesong.sync');
    await next.signOut();
  });

  it('is not made at all in a browser with no Web Locks, which is then as a build with no accounts: nothing is read, and nothing of the server loads', async () => {
    const w = world();
    let loads = 0;
    const server = () => Promise.resolve((loads += 1, w.server(() => 'alice')));
    // A hint, a delete's mark, and a note from an earlier visit change nothing: there is no account to come back as.
    for (const kept of [[], [['ridgesong.account', 'uid-alice']], [['ridgesong.account', '~uid-alice'], ['ridgesong.account.halt', JSON.stringify({ account: 'uid-alice', marked: true })]]] as const) {
      const old = page(new Map(kept.map(([key, text]) => [key, text])), { locks: false });
      const before = new Map(old.items);
      expect(webAccount({ win: old.win, store: await openStore(), server })).toBeNull();
      await tick();
      expect(old.items).toEqual(before);
    }
    // A lock manager the browser won't hand over is no lock manager.
    const blocked = page();
    Object.defineProperty(blocked.win.navigator, 'locks', { get: () => { throw new Error('SecurityError'); } });
    expect(webAccount({ win: blocked.win, store: await openStore(), server })).toBeNull();
    expect(loads).toBe(0);
  });

  it('keeps one holder at a time for each name, in the order asked, and goes on after work that fails', async () => {
    const locks = pageLocks();
    const log: string[] = [];
    const failed = locks.request('a', () => Promise.reject(new Error('no')));
    const after = locks.request('a', () => Promise.resolve(log.push('after')));
    const other = locks.request('b', () => Promise.resolve(log.push('other')));
    await expect(failed).rejects.toThrow('no');
    await after;
    await other;
    expect(log).toEqual(['other', 'after']);
  });
});

describe("whose progress a device holds, when the page can't see it", () => {
  /** Signs the second learner in, and says what they were shown once sync has settled on something. */
  const second = async (bob: Account) => {
    expect(await bob.signIn()).toEqual({ ok: true });
    await until(() => ['ok', 'asking'].includes(syncOf(bob) ?? ''), 'the second account syncs or is asked');
    return bob.state();
  };

  it('a page that opened signed out remembers the account all the same, so site data cleared under it leaves the next learner asked', async () => {
    const w = world();
    const saved = origin();
    const store = await storeOn(saved);
    store.record('theory', answer);
    const first = page();
    const alice = openedAccount({ win: first.win, store, server: () => Promise.resolve(w.server(() => 'alice')) });
    expect(await alice.signIn()).toEqual({ ok: true });
    await until(() => syncOf(alice) === 'ok', 'the first account syncs');
    await alice.signOut();
    // A later visit, signed out: a new page on the same storage, with the saved progress.
    const next = page(first.items);
    const later = await storeOn(saved);
    const bob = openedAccount({ win: next.win, store: later, server: () => Promise.resolve(w.server(() => 'bob')) });
    await tick();
    // The browser clears the site's data under it. The page still holds the progress, and saves it again at the next answer.
    next.items.clear();
    saved.texts.clear();
    next.tell({ key: null });
    later.record('theory', answer);
    await later.settled();
    expect(await second(bob)).toEqual({ status: 'signed-in', id: 'uid-bob', sync: 'asking' });
    expect(w.held('uid-bob')).toEqual([]);
  });

  it('puts the account back by the time progress is saved again, when the first try at it failed', async () => {
    const w = world();
    const saved = origin();
    const first = page();
    const store = await storeOn(saved);
    store.record('theory', answer);
    const alice = openedAccount({ win: first.win, store, server: () => Promise.resolve(w.server(() => 'alice')) });
    expect(await alice.signIn()).toEqual({ ok: true });
    await until(() => syncOf(alice) === 'ok', 'the first account syncs');
    await alice.signOut();
    // Site data is cleared under the open page, and for that moment nothing can be written.
    const storage = first.win.localStorage;
    const setItem = storage.setItem;
    storage.setItem = () => {
      throw new Error('storage blocked');
    };
    first.items.clear();
    saved.texts.clear();
    first.tell({ key: null });
    storage.setItem = setItem;
    expect(first.items.has('ridgesong.sync')).toBe(false);
    // Storage is back. The next answer saves all the progress again, and the account with it.
    store.record('theory', answer);
    await store.settled();
    await tick();
    expect(first.items.get('ridgesong.sync')).toBe('uid-alice');
    // The next visit, and another learner.
    const next = page(first.items);
    const bob = openedAccount({ win: next.win, store: await storeOn(saved), server: () => Promise.resolve(w.server(() => 'bob')) });
    expect(await second(bob)).toEqual({ status: 'signed-in', id: 'uid-bob', sync: 'asking' });
    expect(w.held('uid-bob')).toEqual([]);
  });

  it("asks while this tab is still reading what another tab saved: a store that hasn't finished is not a device with nothing on it", async () => {
    let arrive = () => {};
    let release = () => {};
    const arrived = new Promise<void>((resolve) => (arrive = resolve));
    const waiting = new Promise<void>((resolve) => (release = resolve));
    /** Decompression that stops partway until it is let go, as a slow phone's does. */
    class Slow {
      readonly writable: WritableStream<Uint8Array>;
      readonly readable: ReadableStream<Uint8Array>;
      constructor(format: CompressionFormat) {
        const real = new DecompressionStream(format);
        this.writable = real.writable as WritableStream<Uint8Array>;
        this.readable = (real.readable as ReadableStream<Uint8Array>).pipeThrough(
          new TransformStream<Uint8Array, Uint8Array>({
            async transform(chunk, out) {
              arrive();
              await waiting;
              out.enqueue(chunk);
            },
          }),
        );
      }
    }
    const saved = origin();
    const w = world();
    // Two tabs open on a device with nothing saved.
    const hers = await storeOn(saved);
    const his = await storeOn(saved, { CompressionStream, DecompressionStream: Slow as unknown as typeof DecompressionStream });
    const first = page();
    const alice = openedAccount({ win: first.win, store: hers, server: () => Promise.resolve(w.server(() => 'alice')) });
    expect(await alice.signIn()).toEqual({ ok: true });
    await until(() => syncOf(alice) === 'ok', 'the first account syncs');
    hers.record('theory', answer);
    await hers.settled();
    // The other tab has heard of the save and is still reading it when she signs out and he signs in there.
    await arrived;
    await alice.signOut();
    expect(his.carried()).toEqual([]);
    expect(his.problem()).toBeNull();
    const next = page(first.items);
    const bob = openedAccount({ win: next.win, store: his, server: () => Promise.resolve(w.server(() => 'bob')) });
    expect(await bob.signIn()).toEqual({ ok: true });
    // Long enough for a device taken for bare to be joined.
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(next.items.get('ridgesong.sync')).toBe('uid-alice');
    release();
    await until(() => ['ok', 'asking'].includes(syncOf(bob) ?? ''), 'the second account syncs or is asked');
    expect(bob.state()).toEqual({ status: 'signed-in', id: 'uid-bob', sync: 'asking' });
    expect(w.held('uid-bob')).toEqual([]);
  });
});
