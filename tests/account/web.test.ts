import { beforeEach, describe, expect, it, vi } from 'vitest';
import { heldAlone, pageLocks, webAccount } from '../../src/account/web';
import type { Account } from '../../src/core/account';
import type { EventDraft, Run } from '../../src/core/events';
import type { Store } from '../../src/core/storage';
import { createStore } from '../../src/store/store';
import type { SyncLocks, SyncOptions } from '../../src/sync/sync';
import { fakeLocks, origin } from '../support/origin';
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

  it('runs at once where there is no lock to wait for: none in the browser, or one that can\'t be asked', async () => {
    let runs = 0;
    const work = () => Promise.resolve(++runs);
    const throws: SyncLocks = {
      request() {
        throw new Error('no locks here');
      },
    };
    expect(await heldAlone(throws, 'x', 10_000, work)).toBe(1);
    const refuses: SyncLocks = { request: () => Promise.reject(new Error('refused')) };
    expect(await heldAlone(refuses, 'x', 10_000, work)).toBe(2);
    expect(await heldAlone(null, 'x', 10_000, work)).toBe(3);
  });

  it('hands on what the work rejects with', async () => {
    await expect(heldAlone(locks(), 'x', 10_000, () => Promise.reject(new Error('the erase failed')))).rejects.toThrow('the erase failed');
  });
});

const run: Run = { kind: 'lesson', id: 'run-1', section: '1', lesson: 'chord-1' };
const answer: EventDraft = { type: 'answer', run, questionId: 'v1:spellChord:C:1', correct: true };
const NOW = Date.parse('2026-12-23T15:00:00Z');
const openStore = (): Promise<Store> => createStore({ backend: origin().tab(), now: () => NOW, timeZone: 'America/New_York', locks: fakeLocks() });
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
  const win = {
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
  return { win, items, asked, tell: (event: Partial<StorageEvent>) => heard.get('storage')?.forEach((listener) => listener(event)) };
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
    const alice = webAccount({ win: first.win, store, server: () => Promise.resolve(w.server(() => 'alice')), files });
    expect(await alice.signIn()).toEqual({ ok: true });
    await until(() => syncOf(alice) === 'ok', 'the first account syncs');
    expect(files.texts.get('ridgesong.sync')).toBe('uid-alice');
    expect(first.items.has('ridgesong.sync')).toBe(false);
    // The record sync was handed answers from the files too.
    expect(await handed[0]?.device.read()).toBe('uid-alice');
    await alice.signOut();
    // iOS clears the web view's localStorage and keeps the files. Another learner signs in on the next visit.
    const second = page();
    const bob = webAccount({ win: second.win, store, server: () => Promise.resolve(w.server(() => 'bob')), files });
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

  it('on the web is one record for the page, handed to every sync, that hears the window: a localStorage cleared under the page gets the account back at once', async () => {
    const w = world();
    const store = await openStore();
    store.record('theory', answer);
    const tab = page();
    const who = { name: 'alice' };
    const account = webAccount({ win: tab.win, store, server: () => Promise.resolve(w.server(() => who.name)) });
    expect(await account.signIn()).toEqual({ ok: true });
    await until(() => syncOf(account) === 'ok', 'the first account syncs');
    expect(tab.items.get('ridgesong.sync')).toBe('uid-alice');
    // The browser clears the site's localStorage under the open page, and the page hears of it.
    tab.items.clear();
    tab.tell({ key: null });
    expect(tab.items.get('ridgesong.sync')).toBe('uid-alice');
    // Whoever signs in next in this page is asked, by a sync handed the same record.
    await account.signOut();
    who.name = 'bob';
    expect(await account.signIn()).toEqual({ ok: true });
    await until(() => syncOf(account) === 'asking', 'the second account is asked');
    expect(w.held('uid-bob')).toEqual([]);
    expect(handed.length).toBeGreaterThan(1);
    expect(new Set(handed.map((options) => options.device)).size).toBe(1);
  });

  it("in the app always hands sync a lock: the web view's, and one the page keeps where the web view has none", async () => {
    const w = world();
    const store = await openStore();
    store.record('theory', answer);
    const bare = page(new Map(), { locks: false });
    const account = webAccount({ win: bare.win, store, server: () => Promise.resolve(w.server(() => 'alice')), files: appFiles() });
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
    await account.signOut();
    // With a lock manager, every step asks it.
    const full = page();
    const next = webAccount({ win: full.win, store: await openStore(), server: () => Promise.resolve(w.server(() => 'alice')), files: appFiles() });
    expect(await next.signIn()).toEqual({ ok: true });
    await until(() => syncOf(next) === 'ok', 'it syncs');
    expect(full.asked).toContain('ridgesong.sync');
    // On the web a browser with no lock manager goes without, as the contract says.
    handed.length = 0;
    const old = page(new Map(), { locks: false });
    const web = webAccount({ win: old.win, store: await openStore(), server: () => Promise.resolve(w.server(() => 'alice')) });
    expect(await web.signIn()).toEqual({ ok: true });
    await until(() => syncOf(web) === 'ok', 'it syncs');
    expect(handed[0]?.locks).toBeNull();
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
