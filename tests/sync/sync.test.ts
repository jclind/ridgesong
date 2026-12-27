import { describe, expect, it } from 'vitest';
import type { EventDraft, Run } from '../../src/core/events';
import { STORAGE_KEY } from '../../src/core/storage';
import type { CarriedEvent, Store } from '../../src/core/storage';
import { createStore } from '../../src/store/store';
import { mirroredBackend } from '../../src/store/native-backend';
import type { AppFiles } from '../../src/store/native-backend';
import { webBackend } from '../../src/store/web-backend';
import { startSync } from '../../src/sync';
import { backendSyncDevice, webSyncDevice, webSyncMemory } from '../../src/sync';
import type { SyncDevice, SyncMemory, SyncOptions } from '../../src/sync';
import { RemoteError } from '../../src/sync/remote';
import type { Remote } from '../../src/sync/remote';
import { REFUSALS, RETRY_MS, SETTLE_MS } from '../../src/sync/sync';
import { account } from '../support/account';
import type { Account } from '../support/account';
import { fakeLocks, origin } from '../support/origin';
import type { Tab } from '../support/origin';

const run: Run = { kind: 'lesson', id: 'run-1', section: '1', lesson: 'chord-1' };
const answer = (questionId: `v${number}:${string}` = 'v1:spellChord:C:1'): EventDraft => ({ type: 'answer', run, questionId, correct: true });
/** An event as another build or another device made it, to hand to a store or a server whole. */
const made = (id: string, day = '2026-12-23'): CarriedEvent => ({ course: 'theory', event: { id, type: 'hint', day, at: 1 } });

function memory(): SyncMemory & { text: string | null } {
  const box = {
    text: null as string | null,
    read: () => Promise.resolve(box.text),
    write: (text: string) => {
      box.text = text;
      return Promise.resolve();
    },
  };
  return box;
}

function device(): SyncDevice & { account: string | null } {
  const box = {
    account: null as string | null,
    read: () => Promise.resolve(box.account),
    write: (name: string) => {
      box.account = name;
      return Promise.resolve();
    },
  };
  return box;
}

const openStore = (tab: Tab = origin().tab()): Promise<Store> => createStore({ backend: tab, now: () => Date.parse('2026-12-23T15:00:00Z'), timeZone: 'America/New_York', locks: fakeLocks() });
const ids = (store: Store) => store.carried().map(({ event }) => event.id).sort();
/** Sync for the account `alice` on `server`, with a memory and a device of its own unless one is handed in. */
const start = (server: Account, store: Store, options: Partial<SyncOptions> = {}) =>
  startSync({ store, remote: server.remote(), account: 'alice', memory: memory(), device: device(), now: () => server.world.now, ...options });
const until = async (done: () => boolean) => {
  for (let wait = 0; wait < 200 && !done(); wait++) await new Promise((resolve) => setTimeout(resolve, 1));
  expect(done()).toBe(true);
};
const MINUTE = 60_000;
/** Web Locks as a browser has them: one line of waiters for each name. */
function namedLocks() {
  const lines = new Map<string, Promise<unknown>>();
  return {
    request<Result>(name: string, work: () => Promise<Result>): Promise<Result> {
      const result = (lines.get(name) ?? Promise.resolve()).then(work);
      lines.set(name, result.catch(() => undefined));
      return result;
    },
  };
}

describe('sync', () => {
  it('brings two devices on one account to the same events', async () => {
    const server = account();
    const [phone, laptop] = [await openStore(), await openStore()];
    phone.record('theory', answer());
    const onPhone = start(server, phone);
    await onPhone.now();
    const onLaptop = start(server, laptop);
    await onLaptop.now();
    expect(ids(laptop)).toEqual(ids(phone));
    laptop.record('theory', answer('v1:spellChord:C:4'));
    await onLaptop.now();
    await onPhone.now();
    expect(ids(phone)).toHaveLength(2);
    expect(ids(phone)).toEqual(ids(laptop));
    expect(onPhone.problem()).toBeNull();
  });

  it('sends each event once: what it pulled, and what it already sent, never go up again', async () => {
    const server = account();
    const [phone, laptop] = [await openStore(), await openStore()];
    for (const id of ['1', '4', '5']) phone.record('theory', answer(`v1:spellChord:C:${id}`));
    await start(server, phone).now();
    const before = server.calls.pushes.length;
    const onLaptop = start(server, laptop);
    await onLaptop.now();
    await onLaptop.now();
    expect(server.calls.pushes.length).toBe(before);
    expect(server.held).toHaveLength(3);
  });

  it('pushes a new answer without being asked, once it is recorded', async () => {
    const server = account();
    const phone = await openStore();
    const sync = start(server, phone);
    await sync.now();
    phone.record('theory', answer());
    await until(() => server.held.length === 1);
    expect(sync.problem()).toBeNull();
  });

  it('keeps going offline: says so, keeps the answers on the device, and sends them when the server answers again', async () => {
    const server = account();
    const phone = await openStore();
    server.fail('offline');
    const sync = start(server, phone);
    let told = 0;
    sync.subscribe(() => (told += 1));
    phone.record('theory', answer());
    await sync.now();
    expect(sync.problem()).toBe('offline');
    expect(phone.carried()).toHaveLength(1);
    server.fail(null);
    await sync.now();
    expect(sync.problem()).toBeNull();
    expect(told).toBe(2);
    expect(server.held).toHaveLength(1);
  });

  it('says offline for an answer recorded while the server is away, and the next sync asked for still ends', async () => {
    const server = account();
    const phone = await openStore();
    const sync = start(server, phone);
    await sync.now();
    server.fail('offline');
    phone.record('theory', answer());
    await until(() => sync.problem() === 'offline');
    await sync.now();
    server.fail(null);
    await sync.now();
    expect(sync.problem()).toBeNull();
    expect(server.held).toHaveLength(1);
  });

  it('says when the server refuses, as for an account signed out', async () => {
    const server = account();
    server.fail('refused');
    const sync = start(server, await openStore());
    await sync.now();
    expect(sync.problem()).toBe('refused');
  });

  it('starts over with a full pull when what it kept is lost, and sends only what the server lacks', async () => {
    const server = account();
    const phone = await openStore();
    for (const id of ['1', '4']) phone.record('theory', answer(`v1:spellChord:C:${id}`));
    const kept = memory();
    const first = start(server, phone, { memory: kept });
    await first.now();
    first.stop();
    phone.record('theory', answer('v1:spellChord:C:5'));
    await phone.settled();
    kept.text = null;
    const sent = server.calls.pushes.length;
    await start(server, phone, { memory: kept }).now();
    expect(server.calls.pushes.slice(sent)).toEqual([1]);
    expect(server.held).toHaveLength(3);
  });

  it('reads a memory in any other layout as nothing known, so a wrong one can\'t keep an event off the server', async () => {
    const server = account();
    const phone = await openStore();
    // Each text says the server holds an event it doesn't, and each is laid out wrong in one way.
    const wrong = (id: string) => [
      `not what sync writes ${id}`,
      JSON.stringify({ version: 2, settled: null, seen: null, sent: [id], refused: [] }),
      JSON.stringify({ version: 1, settled: 7, seen: null, sent: [id], refused: [] }),
      JSON.stringify({ version: 1, settled: null, seen: ['a', 2], sent: [id], refused: [] }),
      JSON.stringify({ version: 1, settled: null, seen: [1], sent: [id], refused: [] }),
      JSON.stringify({ version: 1, settled: null, seen: null, sent: id, refused: [] }),
      JSON.stringify({ version: 1, settled: null, seen: null, sent: [id] }),
      JSON.stringify({ version: 1, settled: null, seen: null, sent: [id], refused: [7] }),
    ];
    for (let layout = 0; layout < wrong('').length; layout++) {
      const event = phone.record('theory', answer());
      await phone.settled();
      const kept = memory();
      kept.text = wrong(event.id)[layout] ?? null;
      const sync = start(server, phone, { memory: kept });
      await sync.now();
      sync.stop();
      expect(server.held.map(({ id }) => id), kept.text ?? '').toContain(event.id);
    }
    // Laid out right, the same claim is believed.
    const event = phone.record('theory', answer());
    await phone.settled();
    const kept = memory();
    kept.text = JSON.stringify({ version: 1, settled: null, seen: null, sent: [event.id], refused: [] });
    await start(server, phone, { memory: kept }).now();
    expect(server.held.map(({ id }) => id)).not.toContain(event.id);
  });

  it('sends a long log in batches, by count and by weight, and pulls it in pages', async () => {
    const server = account();
    const [phone, laptop, tablet] = [await openStore(), await openStore(), await openStore()];
    for (let index = 0; index < 23; index++) phone.record('theory', answer(`v1:spellChord:C:${index % 2 ? '1' : '4'}`));
    await start(server, phone, { pushBatch: 5 }).now();
    expect(Math.max(...server.calls.pushes)).toBe(5);
    await start(server, laptop, { pullPage: 4 }).now();
    expect(ids(laptop)).toEqual(ids(phone));
    // Three events of 400,000 characters each: two fit under the weight of one push, the third goes alone.
    const heavy = server.calls.pushes.length;
    await tablet.merge(['a', 'b', 'c'].map((id) => ({ course: 'theory', event: { id, type: 'hint', day: '2026-12-23', at: 1, text: 'x'.repeat(400_000) } })));
    await start(server, tablet).now();
    expect(server.calls.pushes.slice(heavy)).toEqual([2, 1]);
  });

  it('carries an event a newer build wrote, which this build can\'t read', async () => {
    const server = account();
    const [phone, laptop] = [await openStore(), await openStore()];
    await phone.merge([made('newer')]);
    await start(server, phone).now();
    await start(server, laptop).now();
    expect(laptop.carried()).toEqual([made('newer')]);
    expect(laptop.events('theory')).toEqual([]);
  });

  it('still says a pull failed after a push that had nothing to send', async () => {
    const server = account();
    const [phone, laptop] = [await openStore(), await openStore()];
    for (let index = 0; index < 4; index++) phone.record('theory', answer(`v1:spellChord:C:${index % 2 ? '1' : '4'}`));
    await start(server, phone).now();
    // The first page comes, and its merge asks for a push. The second page doesn't.
    server.limits.pullsLeft = 1;
    const sync = start(server, laptop, { pullPage: 2 });
    // The sync that starts on its own, with no second pull asked for after it.
    await until(() => laptop.carried().length === 2);
    await laptop.settled();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(sync.problem()).toBe('offline');
  });

  it('runs one pull or push at a time, however often it is asked, and leaves nothing unsent', async () => {
    const server = account();
    const phone = await openStore();
    const remote = server.remote();
    let busy = 0;
    let most = 0;
    const counted = <Value>(request: Promise<Value>): Promise<Value> => {
      most = Math.max(most, (busy += 1));
      return request.finally(() => (busy -= 1));
    };
    const slow: Remote = { weigh: remote.weigh, push: (list) => counted(remote.push(list)), pull: (after, page) => counted(remote.pull(after, page)), latest: () => counted(remote.latest()) };
    const sync = start(server, phone, { remote: slow });
    sync.subscribe(() => {
      throw new Error('a listener that throws');
    });
    const asked: Promise<void>[] = [];
    for (let index = 0; index < 20; index++) {
      phone.record('theory', answer());
      asked.push(sync.now());
    }
    await Promise.all(asked);
    await sync.now();
    expect(most).toBe(1);
    expect(server.held).toHaveLength(20);
  });
});

describe('what a pull keeps', () => {
  it('keeps the wait out of memory and lets a second sync pull at once', async () => {
    const server = account();
    await server.remote().push([made('remote')]);
    const tab = origin().tab();
    const store = await openStore(tab);
    tab.failWrites = true;
    const shared = { memory: memory(), device: device() };
    const first = start(server, store, shared);
    await first.now();
    expect(first.problem()).toBe('failed');
    const text = JSON.parse(shared.memory.text ?? '') as object;
    expect(text).toMatchObject({ version: 1, settled: null, sent: [] });
    expect(text).not.toHaveProperty('blockedAt');
    expect(text).not.toHaveProperty('unsaved');
    server.world.now += RETRY_MS - 1;
    await first.now();
    expect(server.calls.pulls).toBe(1);
    const second = start(server, await openStore(), shared);
    await second.now();
    expect(server.calls.pulls).toBe(2);
    expect(second.problem()).toBeNull();
    // The second sync's saved pull does not end the first sync's wait.
    await first.now();
    expect(server.calls.pulls).toBe(2);
    expect(first.problem()).toBe('failed');
    first.stop();
    second.stop();
  });

  it.each([false, true])('ignores old wait fields without losing the stored place, malformed: %s', async (malformed) => {
    const server = account();
    await server.remote().push([made('known'), made('remote')]);
    const store = await openStore();
    await store.merge([made('known')]);
    const kept = memory();
    kept.text = JSON.stringify({ version: 1, settled: `${server.held[0]?.at}.0`, seen: null, sent: ['known'], refused: [],
      blockedAt: malformed ? 'ignored' : server.world.now, unsaved: malformed ? 7 : ['remote'] });
    const sync = start(server, store, { memory: kept });
    await sync.now();
    expect(server.calls.read).toBe(1);
    expect(server.calls.pushes).toEqual([2]);
    expect(ids(store)).toEqual(['known', 'remote']);
    expect(sync.problem()).toBeNull();
    expect(JSON.parse(kept.text ?? '')).not.toHaveProperty('blockedAt');
    expect(JSON.parse(kept.text ?? '')).not.toHaveProperty('unsaved');
    sync.stop();
  });

  it.each(['reload', 'another tab'])('pulls an unsaved page at once after storage recovers and %s opens', async (visit) => {
    const server = account();
    await server.remote().push([made('saved')]);
    server.world.now += 2 * MINUTE;
    await server.remote().push([made('unsaved')]);
    const home = origin();
    const tab = home.tab();
    const store = await openStore(tab);
    const shared = { memory: memory(), device: device(), locks: namedLocks() };
    const remote = server.remote();
    let pages = 0;
    const first = start(server, store, { ...shared, pullPage: 1, remote: { ...remote, pull(after, page) {
      if (++pages === 2) tab.failWrites = true;
      return remote.pull(after, page);
    } } });
    await first.now();
    tab.failWrites = false;
    const own = store.record('theory', answer());
    await store.settled();
    await first.now();
    expect(server.held.some(({ id }) => id === own.id)).toBe(true);
    expect(pages).toBe(2);
    expect(JSON.parse(shared.memory.text ?? '')).toMatchObject({ sent: expect.not.arrayContaining(['unsaved']) });
    if (visit === 'reload') first.stop();
    const before = server.calls.pushes.length;
    const pulls = server.calls.pulls;
    const next = start(server, await openStore(home.tab()), shared);
    await next.now();
    expect(server.calls.pushes.length).toBe(before);
    expect(server.calls.pulls).toBeGreaterThan(pulls);
    expect(JSON.parse(shared.memory.text ?? '')).toMatchObject({ sent: expect.arrayContaining(['unsaved']) });
    expect(next.problem()).toBeNull();
    first.stop();
    next.stop();
  });

  it.each(['asked', 'answer'])('tries one batch when sign-in ends during the wait, triggered by %s', async (trigger) => {
    const server = account();
    await server.remote().push([made('remote')]);
    const tab = origin().tab();
    const store = await openStore(tab);
    tab.failWrites = true;
    const kept = memory();
    const remote = server.remote();
    const sent: number[] = [];
    let ended = false;
    const sync = start(server, trigger === 'asked' ? { ...store, subscribe: () => () => undefined } : store, { memory: kept, remote: { ...remote, push(list) {
      if (ended) {
        sent.push(list.length);
        return Promise.reject(new RemoteError('refused'));
      }
      return remote.push(list);
    } } });
    await sync.now();
    ended = true;
    await store.merge(['a', 'b', 'c', 'd'].map((id) => made(id)));
    if (trigger === 'asked') await sync.now();
    else {
      await until(() => sent.length > 0);
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(sent).toEqual([4]);
    expect(JSON.parse(kept.text ?? '')).toMatchObject({ refused: [] });
    sync.stop();
  });

  it.each(['network', 'waiting', 'signed-out'])('can repeat a previously unsaved event after reload when the new pull is %s', async (reason) => {
    const server = account();
    await server.remote().push([made('one'), made('two')]);
    const home = origin();
    const tab = home.tab();
    const store = await openStore(tab);
    tab.failWrites = true;
    const shared = { memory: memory(), device: device() };
    const first = start(server, store, shared);
    await first.now();
    tab.failWrites = false;
    store.record('theory', answer());
    await store.settled();
    await first.now();
    expect(JSON.parse(shared.memory.text ?? '')).toMatchObject({ sent: expect.not.arrayContaining(['one', 'two']) });
    first.stop();

    const nextTab = home.tab();
    const next = await openStore(nextTab);
    if (reason !== 'network') {
      // An answer made before sync starts leaves a failed write, even though both old events are saved.
      nextTab.failWrites = true;
      next.record('theory', answer());
      await next.settled();
    }
    const before = server.held.map(({ id, course, text }) => ({ id, course, text }));
    const remote = server.remote();
    let pages = 0;
    const sent: (readonly CarriedEvent[])[] = [];
    const interrupted: Remote = { ...remote,
      async pull(after, page) {
        if (++pages === 2 && reason === 'network') throw new RemoteError('offline');
        const entries = await remote.pull(after, page);
        if (reason === 'signed-out') server.fail('refused');
        return entries;
      },
      push(list) {
        sent.push(list);
        return remote.push(list);
      },
    };
    const sync = start(server, next, { ...shared, remote: interrupted, pullPage: 1 });
    await sync.now();
    if (reason === 'network') {
      expect(sent).toEqual([]);
      expect(sync.problem()).toBe('offline');
      // A later answer asks only for a push, before the next pull reaches the second event.
      next.record('theory', answer());
      await until(() => sent.length > 0);
      await until(() => (JSON.parse(shared.memory.text ?? '{}') as { sent?: string[] }).sent?.includes('two') ?? false);
    } else {
      expect(pages).toBe(1);
      expect(sync.problem()).toBe('failed');
    }
    expect(sent[0]).toContainEqual(made('two'));
    expect(sent.flat().some(({ event }) => event.id === 'one')).toBe(false);
    // A repeat changes only its server stamp. A refused batch changes nothing.
    for (const held of before) expect(server.held.find(({ id }) => id === held.id)).toMatchObject(held);
    sync.stop();
  });

  it('stops at the first unsaved page, restarts the wait on failure, and retries when the clock goes back', async () => {
    const server = account();
    await server.remote().push(['one', 'two', 'three'].map((id) => made(id)));
    server.world.now += 2 * MINUTE;
    await server.remote().push([made('four')]);
    const home = origin();
    const tab = home.tab();
    const store = await openStore(tab);
    const kept = memory();
    const remote = server.remote();
    let pages = 0;
    const fault: Remote = { ...remote, async pull(after, page) {
      pages += 1;
      if (pages === 2) tab.failWrites = true;
      return remote.pull(after, page);
    } };
    const sync = start(server, store, { remote: fault, memory: kept, pullPage: 1 });
    await sync.now();
    expect(server.calls.pulls).toBe(2);
    expect(sync.problem()).toBe('failed');
    const cursor = JSON.parse(kept.text ?? '') as { settled: string };
    expect(cursor.settled).toBe(`${server.held[0]?.at}.0`);
    await sync.now();
    expect(server.calls.pulls).toBe(2);
    server.world.now += RETRY_MS - 1;
    await sync.now();
    expect(server.calls.pulls).toBe(2);
    server.world.now += 1;
    await sync.now();
    expect(server.calls.pulls).toBe(3);
    expect(sync.problem()).toBe('failed');
    await sync.now();
    expect(server.calls.pulls).toBe(3);
    server.world.now += RETRY_MS - 1;
    await sync.now();
    expect(server.calls.pulls).toBe(3);
    server.world.now -= RETRY_MS;
    await sync.now();
    expect(server.calls.pulls).toBe(4);
    await sync.now();
    expect(server.calls.pulls).toBe(4);
    tab.failWrites = false;
    server.world.now += RETRY_MS;
    await sync.now();
    expect(ids(store)).toEqual(['four', 'one', 'three', 'two']);
    expect(sync.problem()).toBeNull();
    expect(ids(await openStore(home.tab()))).toEqual(ids(store));
    // A saved pull ended the wait, so a new event comes down without another hour. The clock is back inside the hour the ended wait would have run.
    server.world.now -= 1;
    await server.remote().push([made('five')]);
    await sync.now();
    expect(ids(store)).toContain('five');
    sync.stop();
  });

  it('drops a wait the clock went back on, so a try that then fails offline starts no wait when the clock passes the old time', async () => {
    const server = account();
    await server.remote().push([made('one')]);
    const home = origin();
    const tab = home.tab();
    const store = await openStore(tab);
    tab.failWrites = true;
    const sync = start(server, store);
    await sync.now();
    expect(sync.problem()).toBe('failed');
    tab.failWrites = false;
    server.world.now -= 10 * MINUTE;
    server.fail('offline');
    await sync.now();
    expect(sync.problem()).toBe('offline');
    server.fail(null);
    server.world.now += 10 * MINUTE;
    await sync.now();
    expect(sync.problem()).toBeNull();
    expect(ids(store)).toEqual(['one']);
    sync.stop();
  });

  it('keeps its place only once the events it pulled are saved, so a pull whose save failed comes again after a reload', async () => {
    const server = account();
    const phone = await openStore();
    for (const id of ['1', '4']) phone.record('theory', answer(`v1:spellChord:C:${id}`));
    const onPhone = start(server, phone);
    await onPhone.now();
    server.world.now += 5 * MINUTE;
    // A newer answer on the server, so the first two are old enough to settle the first time they are read.
    phone.record('theory', answer('v1:spellChord:C:5'));
    await onPhone.now();
    const laptop = origin();
    const tab = laptop.tab();
    const kept = memory();
    const before = await openStore(tab);
    tab.failWrites = true;
    const sync = start(server, before, { memory: kept });
    await sync.now();
    expect(sync.problem()).toBe('failed');
    expect(JSON.parse(kept.text ?? '')).toMatchObject({ settled: null });
    sync.stop();
    // The page is reloaded once storage works again: the pull starts where it did, and brings the events back.
    const after = await openStore(laptop.tab());
    expect(after.carried()).toEqual([]);
    await start(server, after, { memory: kept }).now();
    expect(ids(after)).toEqual(ids(phone));
  });

  it('on a device that can\'t save, still sends its own answers, and never sends back what it pulled', async () => {
    const server = account();
    const phone = await openStore();
    for (const id of ['1', '4']) phone.record('theory', answer(`v1:spellChord:C:${id}`));
    await start(server, phone).now();
    const tab = origin().tab();
    const laptop = await openStore(tab);
    tab.failWrites = true;
    for (const id of ['5', '1', '4']) laptop.record('theory', answer(`v1:spellChord:F:${id}`));
    const sent = server.calls.pushes.length;
    const kept = memory();
    const sync = start(server, laptop, { memory: kept });
    await sync.now();
    await sync.now();
    // The three the learner would lose with the tab, and not the two that came from the server.
    expect(server.held).toHaveLength(5);
    expect(server.calls.pushes.slice(sent)).toEqual([3]);
    expect(sync.problem()).toBe('failed');
    // The two it pulled are not written down as held: after a reload the device may not hold them.
    expect((JSON.parse(kept.text ?? '') as { sent: string[] }).sent).toHaveLength(3);
  });

  it('on a device that can\'t save, sends its answers when asked to, with nothing on the server to pull', async () => {
    const server = account();
    const tab = origin().tab();
    const laptop = await openStore(tab);
    tab.failWrites = true;
    for (const id of ['5', '1', '4']) laptop.record('theory', answer(`v1:spellChord:F:${id}`));
    await laptop.settled();
    expect(laptop.problem()).toBe('write-failed');
    await start(server, laptop).now();
    expect(server.held).toHaveLength(3);
  });

  it('saves what it pulled once storage works again, with no reload', async () => {
    const server = account();
    const phone = await openStore();
    for (const id of ['1', '4']) phone.record('theory', answer(`v1:spellChord:C:${id}`));
    await start(server, phone).now();
    const home = origin();
    const tab = home.tab();
    const laptop = await openStore(tab);
    tab.failWrites = true;
    const kept = memory();
    const sync = start(server, laptop, { memory: kept });
    await sync.now();
    expect(sync.problem()).toBe('failed');
    tab.failWrites = false;
    // This saves the pulled events too, but only a pull may take them out of this sync's unsaved list.
    const own = laptop.record('theory', answer());
    await laptop.settled();
    await sync.now();
    expect(JSON.parse(kept.text ?? '')).toMatchObject({ sent: [own.id] });
    server.world.now += RETRY_MS;
    await sync.now();
    expect(sync.problem()).toBeNull();
    expect(ids(await openStore(home.tab()))).toEqual([...ids(phone), own.id].sort());
    expect((JSON.parse(kept.text ?? '') as { sent: string[] }).sent.sort()).toEqual(ids(laptop));
    sync.stop();
  });

  it('pulls everything again on a device that lost its saved progress and kept what sync knew', async () => {
    const server = account();
    const laptop = origin();
    const kept = memory();
    const first = await openStore(laptop.tab());
    for (const id of ['1', '4', '5']) first.record('theory', answer(`v1:spellChord:C:${id}`));
    const sync = start(server, first, { memory: kept });
    for (let visit = 0; visit < 3; visit++) {
      await sync.now();
      server.world.now += 5 * MINUTE;
    }
    sync.stop();
    // What sync kept says the device holds everything up to the end of the server's log.
    const before = server.calls.read;
    await start(server, first, { memory: kept }).now();
    expect(server.calls.read).toBe(before);
    // The stored progress is gone, as when a browser clears one key and not the other.
    laptop.texts.clear();
    const after = await openStore(laptop.tab());
    expect(after.carried()).toEqual([]);
    const again = start(server, after, { memory: kept });
    await again.now();
    expect(ids(after)).toEqual(ids(first));
    expect(again.problem()).toBeNull();
  });

  it('still pulls everything again when the first pull after the loss failed', async () => {
    const server = account();
    const laptop = origin();
    const kept = memory();
    const first = await openStore(laptop.tab());
    for (const id of ['1', '4', '5']) first.record('theory', answer(`v1:spellChord:C:${id}`));
    const sync = start(server, first, { memory: kept });
    for (let visit = 0; visit < 3; visit++) {
      await sync.now();
      server.world.now += 5 * MINUTE;
    }
    sync.stop();
    laptop.texts.clear();
    const after = await openStore(laptop.tab());
    server.fail('offline');
    const again = start(server, after, { memory: kept });
    await again.now();
    expect(again.problem()).toBe('offline');
    server.fail(null);
    await again.now();
    expect(ids(after)).toEqual(ids(first));
  });

  it('forgets an ID that is on neither side after one full pull, so it doesn\'t bring the whole log down on every visit', async () => {
    const server = account();
    const [phone, laptop] = [await openStore(), await openStore()];
    for (const id of ['1', '4', '5']) phone.record('theory', answer(`v1:spellChord:C:${id}`));
    await start(server, phone).now();
    server.world.now += 5 * MINUTE;
    const kept = memory();
    kept.text = JSON.stringify({ version: 1, settled: null, seen: null, sent: ['gone'], refused: [] });
    const reads: number[] = [];
    for (let visit = 0; visit < 4; visit++) {
      const before = server.calls.read;
      const sync = start(server, laptop, { memory: kept });
      await sync.now();
      sync.stop();
      reads.push(server.calls.read - before);
      server.world.now += 5 * MINUTE;
    }
    // The whole log, the last lesson once more a visit later, and then nothing.
    expect(reads).toEqual([3, 3, 0, 0]);
    expect(kept.text).not.toContain('gone');
  });

  it('keeps its place in the page when the memory can\'t be written, over what an older write left there', async () => {
    const server = account();
    const [phone, laptop] = [await openStore(), await openStore()];
    const onPhone = start(server, phone);
    phone.record('theory', answer());
    await onPhone.now();
    server.world.now += 5 * MINUTE;
    const kept = memory();
    const onLaptop = start(server, laptop, { memory: kept });
    await onLaptop.now();
    server.world.now += 5 * MINUTE;
    await onLaptop.now();
    // From here the memory holds its old text and takes no new one.
    kept.write = () => Promise.reject(new Error('storage full'));
    for (let index = 0; index < 5; index++) phone.record('theory', answer(`v1:spellChord:C:${index % 2 ? '1' : '4'}`));
    await onPhone.now();
    server.world.now += 5 * MINUTE;
    await onLaptop.now();
    server.world.now += 5 * MINUTE;
    await onLaptop.now();
    const before = server.calls.read;
    for (let visit = 0; visit < 3; visit++) await onLaptop.now();
    expect(server.calls.read).toBe(before);
    expect(ids(laptop)).toEqual(ids(phone));
  });

  it('doesn\'t take another tab\'s place: each tab pulls what its own store lacks', async () => {
    const server = account();
    const phone = await openStore();
    const onPhone = start(server, phone);
    await onPhone.now();
    const shared = { memory: memory(), device: device(), locks: fakeLocks() };
    // Two tabs whose stores hear nothing of each other, as two that have not yet been told of a write.
    const tabs = [await openStore(), await openStore()] as const;
    const syncs = tabs.map((store) => start(server, store, shared));
    await Promise.all(syncs.map((sync) => sync.now()));
    phone.record('theory', answer());
    await onPhone.now();
    // The first tab pulls the answer and, a while later, writes down a place past it.
    for (let visit = 0; visit < 2; visit++) {
      server.world.now += 5 * MINUTE;
      await syncs[0]?.now();
    }
    await syncs[1]?.now();
    for (const store of tabs) expect(ids(store)).toEqual(ids(phone));
  });

  it('pushes nothing after a pull that failed partway, though a page it merged asked for a push', async () => {
    const server = account();
    const [phone, laptop] = [await openStore(), await openStore()];
    for (let index = 0; index < 4; index++) phone.record('theory', answer(`v1:spellChord:C:${index % 2 ? '1' : '4'}`));
    await start(server, phone).now();
    laptop.record('theory', answer('v1:spellChord:G:1'));
    await laptop.settled();
    server.limits.pullsLeft = 1;
    const sent = server.calls.pushes.length;
    const sync = start(server, laptop, { pullPage: 2 });
    await sync.now();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(sync.problem()).toBe('offline');
    expect(laptop.carried()).toHaveLength(3);
    expect(server.calls.pushes.length).toBe(sent);
  });

  it('beside a newer build\'s saved progress, sends its own answers and keeps no place past what it couldn\'t save', async () => {
    const server = account();
    await server.remote().push([made('from-server')]);
    server.world.now += 5 * MINUTE;
    const home = origin();
    home.texts.set(STORAGE_KEY, JSON.stringify({ version: 99, courses: { theory: { events: [] } } }));
    const store = await openStore(home.tab());
    expect(store.problem()).toBe('newer-build');
    const own = store.record('theory', answer());
    const kept = memory();
    const sync = start(server, store, { memory: kept });
    await sync.now();
    expect(sync.problem()).toBe('failed');
    expect(server.held.map(({ id }) => id).sort()).toEqual(['from-server', own.id].sort());
    expect(JSON.parse(kept.text ?? '')).toMatchObject({ settled: null, sent: [own.id] });
  });

  it('reads a settled entry once: a sync with nothing new reads nothing', async () => {
    const server = account();
    const [phone, laptop] = [await openStore(), await openStore()];
    const onPhone = start(server, phone);
    for (let lesson = 0; lesson < 2; lesson++) {
      for (const id of ['1', '4', '5']) phone.record('theory', answer(`v1:spellChord:C:${id}`));
      await onPhone.now();
      server.world.now += 5 * MINUTE;
    }
    const read = async (sync: { now(): Promise<void> }) => {
      const before = server.calls.read;
      await sync.now();
      return server.calls.read - before;
    };
    // A new device reads the whole log once. It can't tell how old the newest lesson is, so that one is read once more, a minute on.
    const kept = memory();
    const onLaptop = start(server, laptop, { memory: kept });
    await onLaptop.now();
    expect(ids(laptop)).toEqual(ids(phone));
    server.world.now += SETTLE_MS;
    expect(await read(onLaptop)).toBe(3);
    expect(await read(onLaptop)).toBe(0);
    // An answer just taken in is read again on the next pull, and after a minute never again.
    phone.record('theory', answer('v1:spellChord:G:1'));
    await onPhone.now();
    expect(await read(onLaptop)).toBe(1);
    expect(await read(onLaptop)).toBe(1);
    server.world.now += SETTLE_MS;
    expect(await read(onLaptop)).toBe(1);
    expect(await read(onLaptop)).toBe(0);
    // And the place is kept for the next visit.
    onLaptop.stop();
    expect(await read(start(server, laptop, { memory: kept }))).toBe(0);
    expect(ids(laptop)).toHaveLength(7);
  });

  it('reads a first big push twice at most: once when it lands, and once a minute or more later', async () => {
    const server = account();
    const [phone, laptop] = [await openStore(), await openStore()];
    for (let index = 0; index < 12; index++) phone.record('theory', answer(`v1:spellChord:C:${index % 2 ? '1' : '4'}`));
    const onPhone = start(server, phone);
    await onPhone.now();
    const onLaptop = start(server, laptop, { pullPage: 5 });
    await onLaptop.now();
    const before = server.calls.read;
    for (let visit = 0; visit < 3; visit++) {
      server.world.now += SETTLE_MS;
      await onLaptop.now();
      await onPhone.now();
    }
    // The laptop read all 12 as they landed and once more, and the phone read its own 12 twice.
    expect(server.calls.read - before).toBe(12 + 24);
    expect(ids(laptop)).toEqual(ids(phone));
  });

  it('still gets an event the server showed late, after a newer one was pulled', async () => {
    const server = account();
    const [phone, laptop, tablet] = [await openStore(), await openStore(), await openStore()];
    // The phone's write is stamped first and shown half a minute later. The laptop's lands in between.
    phone.record('theory', answer('v1:spellChord:C:1'));
    server.limits.lag = 30_000;
    await start(server, phone).now();
    server.limits.lag = 0;
    server.world.now += 1000;
    laptop.record('theory', answer('v1:spellChord:C:4'));
    await start(server, laptop).now();
    server.world.now += 1000;
    const onTablet = start(server, tablet);
    await onTablet.now();
    expect(ids(tablet)).toEqual(ids(laptop));
    server.world.now += 45_000;
    await onTablet.now();
    expect(ids(tablet)).toEqual([...ids(phone), ...ids(laptop)].sort());
  });

  it('still gets an event the server showed just under a minute late, though a pull in between found the newer one most of a minute old', async () => {
    const server = account();
    const [phone, laptop, tablet] = [await openStore(), await openStore(), await openStore()];
    phone.record('theory', answer('v1:spellChord:C:1'));
    server.limits.lag = SETTLE_MS - 1000;
    await start(server, phone).now();
    server.limits.lag = 0;
    server.world.now += 1000;
    laptop.record('theory', answer('v1:spellChord:C:4'));
    await start(server, laptop).now();
    server.world.now += 1000;
    const onTablet = start(server, tablet);
    await onTablet.now();
    // The laptop's answer is 41 seconds old here, and the phone's, stamped before it, is still to come.
    server.world.now += 40_000;
    await onTablet.now();
    expect(ids(tablet)).toEqual(ids(laptop));
    server.world.now += 20_000;
    await onTablet.now();
    expect(ids(tablet)).toEqual([...ids(phone), ...ids(laptop)].sort());
  });

  it('settles all but the last minute of a long log on its first pull, though the log comes in pages', async () => {
    const server = account();
    const [phone, laptop] = [await openStore(), await openStore()];
    const onPhone = start(server, phone);
    for (let lesson = 0; lesson < 3; lesson++) {
      for (const id of ['1', '4', '5']) phone.record('theory', answer(`v1:spellChord:C:${id}`));
      await onPhone.now();
      server.world.now += 5 * MINUTE;
    }
    const onLaptop = start(server, laptop, { pullPage: 2 });
    await onLaptop.now();
    expect(ids(laptop)).toEqual(ids(phone));
    const before = server.calls.read;
    server.world.now += SETTLE_MS;
    await onLaptop.now();
    // Each page was judged by the newest stamp on the server, read first, and not by its own. So only the last lesson is read again.
    expect(server.calls.read - before).toBe(3);
  });

  it('still gets a late event when the pull was frozen between two pages for longer than a minute', async () => {
    const server = account();
    const tablet = await openStore();
    const remote = server.remote();
    await remote.push([made('old')]);
    server.world.now += 10 * MINUTE;
    // Stamped a second before the head of the log, and shown twenty seconds after it.
    server.limits.lag = 21_000;
    await remote.push([made('late')]);
    server.limits.lag = 0;
    server.world.now += 1000;
    await remote.push([made('head')]);
    server.world.now += 1000;
    // The first page is full and ends at the head. The tab is frozen before the second, and a newer event lands meanwhile.
    let pages = 0;
    const frozen: Remote = {
      ...remote,
      async pull(after, page) {
        pages += 1;
        if (pages === 2) {
          server.world.now += 2 * MINUTE;
          await remote.push([made('newer')]);
        }
        return remote.pull(after, page);
      },
    };
    const onTablet = start(server, tablet, { remote: frozen, pullPage: 2 });
    await onTablet.now();
    await onTablet.now();
    expect(ids(tablet)).toEqual(['head', 'late', 'newer', 'old']);
  });

  it('takes a clock set back for no time gone by, and settles again once time has', async () => {
    const server = account();
    const [phone, laptop] = [await openStore(), await openStore()];
    phone.record('theory', answer());
    await start(server, phone).now();
    const clock = { now: server.world.now + 365 * 24 * 60 * MINUTE };
    const onLaptop = start(server, laptop, { now: () => clock.now });
    await onLaptop.now();
    clock.now = server.world.now;
    const before = server.calls.read;
    await onLaptop.now();
    clock.now += SETTLE_MS;
    server.world.now += SETTLE_MS;
    await onLaptop.now();
    await onLaptop.now();
    expect(server.calls.read - before).toBe(2);
    expect(ids(laptop)).toEqual(ids(phone));
  });
});

describe('what a push leaves out', () => {
  it('sends the rest when the server refuses one event, and says so', async () => {
    const server = account();
    const [phone, laptop] = [await openStore(), await openStore()];
    for (let index = 0; index < 9; index++) phone.record('theory', answer(`v1:spellChord:C:${index % 2 ? '1' : '4'}`));
    const [bad] = ids(phone);
    server.refuses.add(bad as string);
    const sync = start(server, phone);
    await sync.now();
    expect(server.held).toHaveLength(8);
    expect(sync.problem()).toBe('refused');
    // A later answer goes up without the refused one in its way, and the refused one is not sent each time.
    const sent = server.calls.pushes.length;
    phone.record('theory', answer('v1:spellChord:G:1'));
    await until(() => server.held.length === 9);
    expect(server.calls.pushes.slice(sent)).toEqual([1]);
    await start(server, laptop).now();
    expect(ids(laptop)).toHaveLength(9);
  });

  it('finds a refused answer recorded after the first sync, by pulling first to see the account is not what is refused', async () => {
    const server = account();
    const phone = await openStore();
    const sync = start(server, phone);
    await sync.now();
    const pulls = server.calls.pulls;
    const event = phone.record('theory', answer());
    server.refuses.add(event.id);
    await until(() => sync.problem() === 'refused');
    expect(server.calls.pulls).toBe(pulls + 1);
    phone.record('theory', answer('v1:spellChord:C:4'));
    await until(() => server.held.length === 1);
    expect(sync.problem()).toBe('refused');
  });

  it('tells its listeners of every refusal by the server, though it said refused already, and not of a refusal that only stands', async () => {
    const server = account();
    const phone = await openStore();
    const sync = start(server, phone);
    await sync.now();
    let told = 0;
    sync.subscribe(() => (told += 1));
    const first = phone.record('theory', answer());
    server.refuses.add(first.id);
    await until(() => sync.problem() === 'refused');
    await sync.now();
    expect(told).toBe(1);
    // An answer that goes through changes nothing sync says, and the refused one is not sent with it: nobody is told.
    phone.record('theory', answer('v1:spellChord:C:4'));
    await until(() => server.held.length === 1);
    await sync.now();
    expect(sync.problem()).toBe('refused');
    expect(told).toBe(1);
    // The server refuses another. Sync says what it said before, and its listeners hear of it all the same: why the
    // server refuses can have changed, as when the account has been marked as being deleted since.
    const second = phone.record('theory', answer('v1:spellChord:G:1'));
    server.refuses.add(second.id);
    await until(() => told > 1);
    expect(sync.problem()).toBe('refused');
    sync.stop();
  });

  it('gives up on a push the server refuses whole, after looking into only so many refusals', async () => {
    const server = account();
    const phone = await openStore();
    for (let index = 0; index < 100; index++) phone.record('theory', answer(`v1:spellChord:C:${index % 2 ? '1' : '4'}`));
    for (const id of ids(phone)) server.refuses.add(id);
    const sync = start(server, phone);
    await sync.now();
    expect(sync.problem()).toBe('refused');
    expect(server.calls.refusals).toBe(REFUSALS + 1);
  });

  it('takes an account signed out after the first sync for what it is, and holds no event against it', async () => {
    const server = account();
    const phone = await openStore();
    const sync = start(server, phone);
    await sync.now();
    server.fail('refused');
    phone.record('theory', answer());
    await until(() => sync.problem() === 'refused');
    expect(server.calls.refusals).toBe(0);
    server.fail(null);
    await sync.now();
    expect(sync.problem()).toBeNull();
    expect(server.held).toHaveLength(1);
  });

  it('writes down each refused event it finds, so more of them than one push looks into are all found over a few visits', async () => {
    const server = account();
    const phone = await openStore();
    await phone.merge(Array.from({ length: 80 }, (_, index) => made(`bad-${String(index).padStart(2, '0')}`, '2026-12-01')));
    for (let index = 0; index < 5; index++) phone.record('theory', answer(`v1:spellChord:C:${index % 2 ? '1' : '4'}`));
    for (const { event } of phone.carried()) if (event.id.startsWith('bad-')) server.refuses.add(event.id);
    const kept = memory();
    const visits: number[] = [];
    for (let visit = 0; visit < 6 && server.held.length < 5; visit++) {
      const sync = start(server, phone, { memory: kept });
      await sync.now();
      sync.stop();
      visits.push(server.held.length);
    }
    expect(server.held, `events on the server after each visit: ${visits.join(', ')}`).toHaveLength(5);
    // The day they were held back for comes: they go together, on the next visit, in one push.
    server.refuses.clear();
    const sent = server.calls.pushes.length;
    const sync = start(server, phone, { memory: kept });
    await sync.now();
    expect(sync.problem()).toBeNull();
    expect(server.held).toHaveLength(85);
    expect(server.calls.pushes.slice(sent)).toEqual([80]);
    expect(JSON.parse(kept.text ?? '')).toMatchObject({ refused: [] });
  });

  it('sends a refused event again once its time has come, though another is refused for good', async () => {
    const server = account();
    const phone = await openStore();
    await phone.merge([made('soon'), made('never')]);
    server.refuses.add('soon').add('never');
    const kept = memory();
    const first = start(server, phone, { memory: kept });
    await first.now();
    first.stop();
    expect(JSON.parse(kept.text ?? '')).toMatchObject({ refused: ['never', 'soon'] });
    server.refuses.delete('soon');
    const sync = start(server, phone, { memory: kept });
    await sync.now();
    expect(server.held.map(({ id }) => id)).toEqual(['soon']);
    expect(JSON.parse(kept.text ?? '')).toMatchObject({ refused: ['never'] });
    expect(sync.problem()).toBe('refused');
  });

  it('sends the refused events again an hour into the same visit, so a good event refused while the sign-in was gone for one push goes up', async () => {
    const server = account();
    const phone = await openStore();
    phone.record('theory', answer());
    const remote = server.remote();
    // The sign-in is gone for the one push, and back before sync reads to see whether it was the account that was refused.
    let pushes = 0;
    const gone: Remote = { ...remote, push: (list) => ((pushes += 1) === 1 ? Promise.reject(new RemoteError('refused')) : remote.push(list)) };
    const sync = start(server, phone, { remote: gone });
    await sync.now();
    expect(sync.problem()).toBe('refused');
    // Within the hour it is left alone, however often sync is asked.
    server.world.now += RETRY_MS - 1;
    await sync.now();
    await sync.now();
    expect(pushes).toBe(1);
    server.world.now += 1;
    await sync.now();
    expect(server.held).toHaveLength(1);
    expect(sync.problem()).toBeNull();
  });

  it('gets to a refused event whose day has come, though more refused events than one push looks into stand before it', async () => {
    const server = account();
    const phone = await openStore();
    await phone.merge([...Array.from({ length: 80 }, (_, index) => made(`bad-${String(index).padStart(2, '0')}`, '2026-12-01')), made('soon', '2026-12-02')]);
    const all = phone.carried().map(({ event }) => event.id);
    for (const id of all) if (id !== 'soon') server.refuses.add(id);
    // Earlier visits found all 81 refused, the one whose day has now come last.
    const kept = memory();
    kept.text = JSON.stringify({ version: 1, settled: null, seen: null, sent: [], refused: all });
    const sync = start(server, phone, { memory: kept });
    const tries: number[] = [];
    for (let hour = 0; hour < 4 && server.held.length === 0; hour++) {
      await sync.now();
      tries.push(server.calls.refusals);
      server.world.now += RETRY_MS;
    }
    // Each try looks into as many refusals as one push may, and starts where the last one stopped.
    expect(server.held.map(({ id }) => id), `refusals after each try: ${tries.join(', ')}`).toEqual(['soon']);
    expect(tries[0]).toBe(REFUSALS + 1);
    expect(sync.problem()).toBe('refused');
    // A try that was cut off is still the hour's try: a sync asked for within the hour sends none of them again.
    sync.stop();
    const next = start(server, phone, { memory: kept });
    await next.now();
    const after = server.calls.refusals;
    expect(after - (tries.at(-1) ?? 0)).toBe(REFUSALS + 1);
    await next.now();
    expect(server.calls.refusals).toBe(after);
  });

  it('counts no try of the refused events while the sign-in was gone, and sends them at the next sync once it is back', async () => {
    const server = account();
    const phone = await openStore();
    await phone.merge([made('soon')]);
    const kept = memory();
    kept.text = JSON.stringify({ version: 1, settled: null, seen: null, sent: [], refused: ['soon'] });
    const remote = server.remote();
    // The pull goes through, and from then on the account is refused everything.
    const ending: Remote = {
      ...remote,
      async pull(after, page) {
        const entries = await remote.pull(after, page);
        server.fail('refused');
        return entries;
      },
    };
    const sync = start(server, phone, { remote: ending, memory: kept });
    await sync.now();
    expect(sync.problem()).toBe('refused');
    server.fail(null);
    ending.pull = remote.pull;
    await sync.now();
    expect(server.held.map(({ id }) => id)).toEqual(['soon']);
    expect(sync.problem()).toBeNull();
  });

  it('holds an event refused no longer once another tab has sent it', async () => {
    const server = account();
    const phone = await openStore();
    await phone.merge([made('soon')]);
    server.refuses.add('soon');
    const shared = { memory: memory(), device: device() };
    const first = start(server, phone, shared);
    await first.now();
    expect(first.problem()).toBe('refused');
    // Its day comes, and a tab opened after sends it on its first try.
    server.refuses.clear();
    const second = start(server, phone, shared);
    await second.now();
    expect(server.held.map(({ id }) => id)).toEqual(['soon']);
    // The first tab reads what the second wrote down before its next push.
    phone.record('theory', answer());
    await until(() => server.held.length === 2 && first.problem() === null);
    expect(JSON.parse(shared.memory.text ?? '')).toMatchObject({ refused: [] });
  });

  it('takes a clock set back for an hour gone by, and sends the refused events again', async () => {
    const server = account();
    const phone = await openStore();
    await phone.merge([made('soon')]);
    server.refuses.add('soon');
    const clock = { now: server.world.now + 24 * 60 * MINUTE };
    const sync = start(server, phone, { now: () => clock.now });
    await sync.now();
    expect(sync.problem()).toBe('refused');
    server.refuses.clear();
    clock.now = server.world.now;
    await sync.now();
    expect(server.held.map(({ id }) => id)).toEqual(['soon']);
    expect(sync.problem()).toBeNull();
  });

  it('sends an event it has just found refused once, not again in the same push, and it stands in no older one\'s way', async () => {
    const server = account();
    const phone = await openStore();
    await phone.merge([made('older')]);
    server.refuses.add('older');
    const kept = memory();
    const first = start(server, phone, { memory: kept });
    await first.now();
    first.stop();
    await phone.merge([made('newer')]);
    server.refuses.delete('older');
    server.refuses.add('newer');
    const sent = server.calls.pushes.length;
    const sync = start(server, phone, { memory: kept });
    await sync.now();
    expect(server.held.map(({ id }) => id)).toEqual(['older']);
    // The new one alone and refused, then the older one alone and taken.
    expect(server.calls.pushes.slice(sent)).toEqual([1, 1]);
    expect(JSON.parse(kept.text ?? '')).toMatchObject({ refused: ['newer'] });
  });

  it('holds nothing against the events when the sign-in ends between the pull and the push', async () => {
    const server = account();
    const phone = await openStore();
    for (let index = 0; index < 5; index++) phone.record('theory', answer(`v1:spellChord:C:${index % 2 ? '1' : '4'}`));
    const remote = server.remote();
    // The pull goes through, and from then on the account is refused everything.
    const ending: Remote = {
      ...remote,
      async pull(after, page) {
        const entries = await remote.pull(after, page);
        server.fail('refused');
        return entries;
      },
    };
    const kept = memory();
    const sync = start(server, phone, { remote: ending, memory: kept });
    await sync.now();
    expect(sync.problem()).toBe('refused');
    expect(JSON.parse(kept.text ?? '')).toMatchObject({ refused: [] });
    server.fail(null);
    ending.pull = remote.pull;
    await sync.now();
    expect(server.held).toHaveLength(5);
    expect(sync.problem()).toBeNull();
  });

  it('keeps the visit\'s second try for the refused when the first was cut off, and forgets one that came down or can no longer be sent', async () => {
    const server = account();
    const phone = await openStore();
    await phone.merge([made('was-refused'), made('came-down'), made('now-unfit')]);
    await server.remote().push([made('came-down')]);
    server.unfit.add('now-unfit');
    const kept = memory();
    kept.text = JSON.stringify({ version: 1, settled: null, seen: null, sent: [], refused: ['was-refused', 'came-down', 'now-unfit'] });
    const remote = server.remote();
    let pushes = 0;
    const flaky: Remote = { ...remote, push: (list) => ((pushes += 1) === 1 ? Promise.reject(new RemoteError('offline')) : remote.push(list)) };
    const sync = start(server, phone, { remote: flaky, memory: kept });
    await sync.now();
    expect(sync.problem()).toBe('offline');
    await sync.now();
    expect(sync.problem()).toBeNull();
    expect(server.held.map(({ id }) => id).sort()).toEqual(['came-down', 'was-refused']);
    expect(JSON.parse(kept.text ?? '')).toMatchObject({ refused: [] });
  });

  it('holds an event refused no longer once it has come down from the server', async () => {
    const server = account();
    const phone = await openStore();
    await phone.merge([made('refused-here')]);
    server.refuses.add('refused-here');
    const sync = start(server, phone);
    await sync.now();
    expect(sync.problem()).toBe('refused');
    // Another device sends the same event, and this one pulls it later in the same visit.
    server.refuses.clear();
    await server.remote().push([made('refused-here')]);
    await sync.now();
    expect(sync.problem()).toBeNull();
  });

  it('looks into no more refusals than one push may, though the pull before it merged an event', async () => {
    const server = account();
    const phone = await openStore();
    await server.remote().push([made('from-server')]);
    for (let index = 0; index < 100; index++) phone.record('theory', answer(`v1:spellChord:C:${index % 2 ? '1' : '4'}`));
    for (const id of ids(phone)) server.refuses.add(id);
    const sync = start(server, phone);
    await sync.now();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(server.calls.refusals).toBe(REFUSALS + 1);
    expect(server.calls.pulls).toBe(1);
  });

  it('never sends an event the server can never hold, and sends the rest with nothing to say', async () => {
    const server = account();
    const phone = await openStore();
    await phone.merge([made('has a space'), made('fine')]);
    server.unfit.add('has a space');
    const sync = start(server, phone);
    await sync.now();
    await sync.now();
    expect(server.held.map(({ id }) => id)).toEqual(['fine']);
    expect(server.calls.pushes).toEqual([1]);
    expect(sync.problem()).toBeNull();
  });
});

describe('one device, one account', () => {
  it('joins the first account that syncs it, and sends a second account nothing until the learner has said so', async () => {
    const server = { alice: account(), bob: account() };
    const laptop = await openStore();
    const joined = device();
    laptop.record('theory', answer());
    const alice = start(server.alice, laptop, { device: joined });
    await alice.now();
    alice.stop();
    expect(joined.account).toBe('alice');
    await server.bob.remote().push([made('bobs')]);
    const options = { account: 'bob', device: joined };
    const bob = start(server.bob, laptop, options);
    let told = 0;
    bob.subscribe(() => (told += 1));
    await bob.now();
    laptop.record('theory', answer('v1:spellChord:C:4'));
    await laptop.settled();
    await bob.now();
    expect(bob.problem()).toBe('other-account');
    expect(told).toBe(1);
    expect(server.bob.held.map(({ id }) => id)).toEqual(['bobs']);
    expect(server.bob.calls.pulls).toBe(0);
    expect(ids(laptop)).toHaveLength(2);
    bob.stop();
    // The entry asks the learner, writes the account down, and starts sync again.
    await joined.write('bob');
    const agreed = start(server.bob, laptop, options);
    await agreed.now();
    expect(agreed.problem()).toBeNull();
    expect(server.bob.held).toHaveLength(3);
    expect(ids(laptop)).toHaveLength(3);
  });

  it('waits when the device can\'t say which account it joined, or can\'t keep it', async () => {
    const server = account();
    const laptop = await openStore();
    laptop.record('theory', answer());
    const joined = device();
    const working = { read: joined.read, write: joined.write };
    const blocked = () => Promise.reject(new Error('storage blocked'));
    for (const broken of ['read', 'write'] as const) {
      Object.assign(joined, { [broken]: blocked });
      const sync = start(server, laptop, { device: joined });
      await sync.now();
      expect(sync.problem(), broken).toBe('failed');
      expect(server.held).toEqual([]);
      expect(server.calls.pulls).toBe(0);
      Object.assign(joined, working);
      await sync.now();
      expect(sync.problem(), broken).toBeNull();
      expect(server.held).toHaveLength(1);
      sync.stop();
      joined.account = null;
      server.held.length = 0;
      await server.remote().pull(null, 1);
      server.calls.pulls = 0;
    }
  });

  it('lets one account in when two start on a new device at once', async () => {
    const server = { alice: account(), bob: account() };
    await server.alice.remote().push([made('hers')]);
    await server.bob.remote().push([made('his')]);
    const home = origin();
    // Storage that takes a moment to answer, so both ask whose the device is before either has written.
    const joined = device();
    joined.read = () => {
      const held = joined.account;
      return new Promise((resolve) => setTimeout(() => resolve(held), 1));
    };
    const shared = { device: joined, locks: namedLocks() };
    const alice = start(server.alice, await openStore(home.tab()), shared);
    const bob = start(server.bob, await openStore(home.tab()), { ...shared, account: 'bob' });
    await Promise.all([alice.now(), bob.now()]);
    expect([alice.problem(), bob.problem()]).toEqual([null, 'other-account']);
    expect(server.alice.held.map(({ id }) => id)).toEqual(['hers']);
    expect(server.bob.held.map(({ id }) => id)).toEqual(['his']);
    expect(server.bob.calls.pulls).toBe(0);
  });

  it('merges and sends nothing more once the device is another account\'s, though a pull was on its way', async () => {
    const server = account();
    await server.remote().push([made('hers')]);
    const laptop = await openStore();
    laptop.record('theory', answer());
    const joined = device();
    const remote = server.remote();
    // Another tab hands the device to another account while the page is still coming.
    const switched: Remote = {
      ...remote,
      async pull(after, page) {
        const entries = await remote.pull(after, page);
        joined.account = 'bob';
        return entries;
      },
    };
    const sync = start(server, laptop, { remote: switched, device: joined });
    await sync.now();
    expect(sync.problem()).toBe('other-account');
    expect(laptop.carried()).toHaveLength(1);
    expect(server.held.map(({ id }) => id)).toEqual(['hers']);
  });

  it('merges nothing once the device has forgotten whose it is, though a pull was on its way, and joins again at the next sync', async () => {
    const server = account();
    await server.remote().push([made('hers')]);
    const laptop = await openStore();
    const joined = device();
    const remote = server.remote();
    // The browser clears what the page kept while the page is still coming. Another account could join the device next.
    const cleared: Remote = {
      ...remote,
      async pull(after, page) {
        const entries = await remote.pull(after, page);
        joined.account = null;
        return entries;
      },
    };
    const sync = start(server, laptop, { remote: cleared, device: joined });
    await sync.now();
    expect(sync.problem()).toBe('failed');
    expect(laptop.carried()).toEqual([]);
    cleared.pull = remote.pull;
    await sync.now();
    expect(joined.account).toBe('alice');
    expect(ids(laptop)).toEqual(['hers']);
    expect(sync.problem()).toBeNull();
  });

  it('sends nothing more once the device is another account\'s, though a push was under way', async () => {
    const server = account();
    const laptop = await openStore();
    for (let index = 0; index < 3; index++) laptop.record('theory', answer(`v1:spellChord:C:${index % 2 ? '1' : '4'}`));
    const joined = device();
    const remote = server.remote();
    const switched: Remote = {
      ...remote,
      async push(list) {
        await remote.push(list);
        joined.account = 'bob';
      },
    };
    const sync = start(server, laptop, { remote: switched, device: joined, pushBatch: 1 });
    await sync.now();
    expect(sync.problem()).toBe('other-account');
    expect(server.held).toHaveLength(1);
  });

  it('makes the pull it couldn\'t start, once the device can say whose it is', async () => {
    const server = account();
    await server.remote().push([made('on-server')]);
    const laptop = await openStore();
    const joined = device();
    const read = joined.read;
    joined.read = () => Promise.reject(new Error('storage blocked'));
    const sync = start(server, laptop, { device: joined });
    await until(() => sync.problem() === 'failed');
    joined.read = read;
    // An answer asks only for a push. The pull that was owed comes with it.
    laptop.record('theory', answer());
    await until(() => server.held.length === 2);
    expect(ids(laptop)).toContain('on-server');
    expect(sync.problem()).toBeNull();
  });

  it('makes the pull that was cut off between two pages, once the device can say whose it is again', async () => {
    const server = account();
    await server.remote().push([made('first-page')]);
    server.world.now += 1000;
    await server.remote().push([made('second-page')]);
    const laptop = await openStore();
    const joined = device();
    const read = joined.read;
    const remote = server.remote();
    // The first page is merged. The second comes, and by then the device's storage is blocked.
    let pages = 0;
    const blocked: Remote = {
      ...remote,
      async pull(after, page) {
        const entries = await remote.pull(after, page);
        if ((pages += 1) === 2) joined.read = () => Promise.reject(new Error('storage blocked'));
        return entries;
      },
    };
    const sync = start(server, laptop, { remote: blocked, device: joined, pullPage: 1 });
    await until(() => sync.problem() === 'failed');
    expect(ids(laptop)).toEqual(['first-page']);
    joined.read = read;
    // An answer asks only for a push. The pull that never reached its end comes with it.
    laptop.record('theory', answer());
    await until(() => server.held.length === 3);
    expect(ids(laptop)).toContain('second-page');
    expect(sync.problem()).toBeNull();
  });

  it('makes the pull that was cut off when the device went to another account, once it is this one\'s again', async () => {
    const server = account();
    await server.remote().push([made('on-server')]);
    const laptop = await openStore();
    const joined = device();
    const remote = server.remote();
    const switched: Remote = {
      ...remote,
      async pull(after, page) {
        const entries = await remote.pull(after, page);
        joined.account = 'bob';
        return entries;
      },
    };
    const sync = start(server, laptop, { remote: switched, device: joined });
    await until(() => sync.problem() === 'other-account');
    // Another tab asks the learner, who says the device is the first account's after all.
    switched.pull = remote.pull;
    joined.account = 'alice';
    laptop.record('theory', answer());
    await until(() => server.held.length === 2);
    expect(ids(laptop)).toContain('on-server');
    expect(sync.problem()).toBeNull();
  });

  it('gives a sync asked for while the device was found to be another account\'s a step of its own', async () => {
    const server = account();
    await server.remote().push([made('on-server')]);
    const laptop = await openStore();
    const joined = device();
    const remote = server.remote();
    const switched: Remote = {
      ...remote,
      async pull(after, page) {
        const entries = await remote.pull(after, page);
        joined.account = 'bob';
        return entries;
      },
    };
    const sync = start(server, laptop, { remote: switched, device: joined });
    // The entry hears other-account, the device is this account's again, and the entry asks for a sync, all before the step has ended.
    let asked: Promise<void> | null = null;
    sync.subscribe(() => {
      if (sync.problem() !== 'other-account' || asked) return;
      switched.pull = remote.pull;
      joined.account = 'alice';
      asked = sync.now();
    });
    await until(() => asked !== null);
    await asked;
    expect(ids(laptop)).toEqual(['on-server']);
    expect(sync.problem()).toBeNull();
  });

  it('stops when another tab has joined the device to another account', async () => {
    const server = account();
    const laptop = await openStore();
    const joined = device();
    const sync = start(server, laptop, { device: joined });
    await sync.now();
    joined.account = 'bob';
    laptop.record('theory', answer());
    await until(() => sync.problem() === 'other-account');
    expect(server.held).toEqual([]);
  });

  it("skips a step it is not given the lock for, says so, and makes it at the next: it never runs beside another tab's step, or after a delete it could not wait for", async () => {
    for (const how of ['never given', 'refused', 'thrown'] as const) {
      const server = account();
      const real = namedLocks();
      let held = false;
      const locks = {
        request<Result>(name: string, work: () => Promise<Result>): Promise<Result> {
          if (held) return real.request(name, work);
          if (how === 'never given') return new Promise<Result>(() => undefined);
          if (how === 'refused') return Promise.reject<Result>(new Error('no locks here'));
          throw new Error('no locks here');
        },
      };
      const phone = await openStore();
      phone.record('theory', answer());
      const sync = start(server, phone, { locks, lockWait: 5 });
      await sync.now();
      // Nothing was read and nothing sent. Sync says it failed, so nobody takes the device for one that holds all the server does.
      expect(sync.problem(), how).toBe('failed');
      expect(server.held, how).toEqual([]);
      expect(server.calls.pulls, how).toBe(0);
      // The lock comes. The next step, here one a new answer asks for, makes the pull that was owed and sends everything.
      held = true;
      phone.record('theory', answer('v1:spellChord:C:4'));
      await until(() => server.held.length === 2);
      await until(() => sync.problem() === null);
      expect(server.calls.pulls, how).toBe(1);
      sync.stop();
    }
  });

  it('writes an answer to the server once, not once for each open tab, and sends back nothing a tab pulled', async () => {
    const server = account();
    const phone = await openStore();
    for (const id of ['1', '4']) phone.record('theory', answer(`v1:spellChord:C:${id}`));
    await start(server, phone).now();
    const home = origin();
    // A push takes a while, so the second tab hears of the answer while the first is still sending it.
    const remote = server.remote();
    const slow: Remote = { ...remote, push: (list) => new Promise((resolve) => setTimeout(resolve, 5)).then(() => remote.push(list)) };
    const shared = { remote: slow, memory: memory(), device: device(), locks: fakeLocks() };
    const tabs = [await openStore(home.tab()), await openStore(home.tab())] as const;
    const syncs = tabs.map((store) => start(server, store, shared));
    await Promise.all(syncs.map((sync) => sync.now()));
    await until(() => tabs.every((store) => store.carried().length === 2));
    await Promise.all(syncs.map((sync) => sync.now()));
    const sent = server.calls.pushes.length;
    tabs[0].record('theory', answer('v1:spellChord:C:5'));
    await until(() => tabs[1].carried().length === 3 && server.held.length === 3);
    await Promise.all(syncs.map((sync) => sync.now()));
    expect(server.calls.pushes.slice(sent)).toEqual([1]);
  });
});

describe('what sync keeps in the page\'s storage', () => {
  /** A `Storage` with only what sync uses. */
  const storage = () => {
    const texts = new Map<string, string>();
    return { texts, getItem: (key: string) => texts.get(key) ?? null, setItem: (key: string, text: string) => void texts.set(key, text) } as unknown as Storage & { texts: Map<string, string> };
  };

  it('keeps one memory for each account, and one account for the device, under keys that are no saved progress', async () => {
    const box = storage();
    await webSyncMemory(() => box, 'alice').write('hers');
    await webSyncMemory(() => box, 'bob').write('his');
    await webSyncDevice(() => box).write('alice');
    expect([...box.texts]).toEqual([['ridgesong.sync.alice', 'hers'], ['ridgesong.sync.bob', 'his'], ['ridgesong.sync', 'alice']]);
    expect(await webSyncMemory(() => box, 'alice').read()).toBe('hers');
    expect(await webSyncMemory(() => box, 'carol').read()).toBeNull();
    expect(await webSyncDevice(() => box).read()).toBe('alice');
    for (const key of box.texts.keys()) expect(key.startsWith(STORAGE_KEY)).toBe(false);
  });

  it('keeps the device\'s account in the app\'s files, so a phone that cleared localStorage still knows whose it is', async () => {
    const items = new Map<string, string>();
    const local = { getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, text: string) => void items.set(key, text), removeItem: (key: string) => void items.delete(key), key: (index: number) => [...items.keys()][index] ?? null, length: 0 };
    const files = new Map<string, string>();
    const disk = { full: false };
    const app: AppFiles = {
      read: (key) => Promise.resolve(files.get(key) ?? null),
      write: (key, text) => (disk.full ? Promise.reject(new Error('disk full')) : Promise.resolve(void files.set(key, text))),
      keys: (prefix) => Promise.resolve([...files.keys()].filter((key) => key.startsWith(prefix))),
      remove: (key) => Promise.resolve(void files.delete(key)),
    };
    const backend = mirroredBackend(webBackend(() => local), app);
    const server = { alice: account(), bob: account() };
    const phone = await createStore({ backend, now: () => Date.parse('2026-12-23T15:00:00Z'), timeZone: 'America/New_York', locks: fakeLocks() });
    phone.record('theory', answer());
    await phone.settled();
    // The file can't be written: the device joins no account, in the file or anywhere else, and nothing is sent.
    disk.full = true;
    const alice = start(server.alice, phone, { device: backendSyncDevice(app) });
    await alice.now();
    expect(alice.problem()).toBe('failed');
    expect(server.alice.held).toEqual([]);
    expect(items.has('ridgesong.sync')).toBe(false);
    disk.full = false;
    await alice.now();
    alice.stop();
    expect(server.alice.held).toHaveLength(1);
    expect(files.get('ridgesong.sync')).toBe('alice');
    // iOS clears the web view's localStorage and keeps the app's files. Saved progress comes back from its file, and the account is still in its own.
    items.clear();
    const bob = start(server.bob, phone, { account: 'bob', device: backendSyncDevice(app) });
    await bob.now();
    expect(bob.problem()).toBe('other-account');
    expect(server.bob.held).toEqual([]);
    bob.stop();
    // Handed the mirrored backend, the same failed write leaves the account in localStorage alone, where the next read finds it and iOS can clear it.
    files.delete('ridgesong.sync');
    disk.full = true;
    await backendSyncDevice(backend).write('alice').catch(() => undefined);
    expect([items.get('ridgesong.sync'), files.get('ridgesong.sync')]).toEqual(['alice', undefined]);
  });

  it('puts the device\'s account back when localStorage is cleared under an open page, so the next account to sign in is asked', async () => {
    const server = { alice: account(), bob: account() };
    await server.bob.remote().push([made('bobs')]);
    const box = storage();
    const laptop = await openStore();
    const first = laptop.record('theory', answer());
    const alice = start(server.alice, laptop, { device: webSyncDevice(() => box) });
    await alice.now();
    alice.stop();
    // The learner has signed out. Site data is cleared with the page still open, and the page's store saves its progress again at the next answer.
    box.texts.clear();
    laptop.record('theory', answer('v1:spellChord:C:4'));
    await laptop.settled();
    const bob = start(server.bob, laptop, { account: 'bob', device: webSyncDevice(() => box) });
    await bob.now();
    expect(bob.problem()).toBe('other-account');
    expect(box.texts.get('ridgesong.sync')).toBe('alice');
    expect(server.bob.held.map(({ id }) => id)).toEqual(['bobs']);
    expect(ids(laptop)).not.toContain('bobs');
    expect(ids(laptop)).toContain(first.id);
  });

  it('puts the account back as soon as the page hears localStorage was cleared, so a tab opened after finds it', async () => {
    const texts = new Map<string, string>();
    /** One tab's `localStorage`: the same texts, and an object of the tab's own. */
    const tab = () => ({ getItem: (key: string) => texts.get(key) ?? null, setItem: (key: string, text: string) => void texts.set(key, text) }) as unknown as Storage;
    const heard: ((event: StorageEvent) => void)[] = [];
    const events = { addEventListener: (_type: string, listener: (event: StorageEvent) => void) => void heard.push(listener) } as unknown as Pick<Window, 'addEventListener'>;
    const first = tab();
    await webSyncDevice(() => first, events).write('alice');
    const tell = (event: Partial<StorageEvent>) => heard.forEach((listener) => listener(event as StorageEvent));
    // Another tab changes some other key, and then the account to another one: neither is a loss, and nothing is put back.
    tell({ key: 'ridgesong.progress', newValue: null });
    texts.set('ridgesong.sync', 'bob');
    tell({ key: 'ridgesong.sync', newValue: 'bob' });
    expect(texts.get('ridgesong.sync')).toBe('bob');
    expect(await webSyncDevice(() => first).read()).toBe('bob');
    // Cleared whole, and then the one key removed.
    for (const event of [{ key: null }, { key: 'ridgesong.sync', newValue: null }]) {
      texts.clear();
      tell(event);
      expect(texts.get('ridgesong.sync')).toBe('bob');
    }
    expect(await webSyncDevice(tab).read()).toBe('bob');
    // A page that never saw an account has none to put back.
    texts.clear();
    expect(await webSyncDevice(tab).read()).toBeNull();
  });

  it('rejects, and never throws, in a browser that blocks storage', async () => {
    const blocked = (): Storage => {
      throw new Error('storage blocked');
    };
    await expect(webSyncMemory(blocked, 'alice').read()).rejects.toThrow('storage blocked');
    await expect(webSyncMemory(blocked, 'alice').write('text')).rejects.toThrow('storage blocked');
    await expect(webSyncDevice(blocked).read()).rejects.toThrow('storage blocked');
    await expect(webSyncDevice(blocked).write('alice')).rejects.toThrow('storage blocked');
  });
});

describe('stop', () => {
  it('writes nothing down after it: not what a push on its way sent, and not the account', async () => {
    const server = account();
    const phone = await openStore();
    phone.record('theory', answer());
    const remote = server.remote();
    const holder: { sync?: { stop(): void } } = {};
    const kept = memory();
    const stopping: Remote = {
      ...remote,
      async push(list) {
        await remote.push(list);
        holder.sync?.stop();
        // Signing out clears the account's key right after it stops sync.
        kept.text = null;
      },
    };
    holder.sync = start(server, phone, { remote: stopping, memory: kept });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(server.held).toHaveLength(1);
    expect(kept.text).toBeNull();
    const joined = device();
    const read = joined.read;
    const late: { sync?: { stop(): void } } = {};
    joined.read = () => {
      late.sync?.stop();
      return read();
    };
    late.sync = start(server, phone, { device: joined });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(joined.account).toBeNull();
  });

  it('says nothing more once a listener has stopped it, and nothing after a write that was on its way', async () => {
    const server = account();
    server.fail('offline');
    const first = start(server, await openStore());
    let late = 0;
    first.subscribe(() => first.stop());
    first.subscribe(() => (late += 1));
    await first.now();
    expect(late).toBe(0);
    server.fail(null);
    // Stopped while the memory is being written at the end of a pull that failed to save.
    const tab = origin().tab();
    const laptop = await openStore(tab);
    await server.remote().push([made('from-server')]);
    tab.failWrites = true;
    const kept = memory();
    const holder: { sync?: { stop(): void } } = {};
    const write = kept.write;
    let writes = 0;
    // The pull's second write is its last thing, with only what it says of itself to come.
    kept.write = (text) => {
      if ((writes += 1) === 2) holder.sync?.stop();
      return write(text);
    };
    const second = start(server, laptop, { memory: kept });
    holder.sync = second;
    let told = 0;
    second.subscribe(() => (told += 1));
    await second.now();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(writes).toBe(2);
    expect(told).toBe(0);
    expect(second.problem()).toBeNull();
  });

  it('writes nothing down once a listener has stopped it, though the step was on its way to a push', async () => {
    const server = account();
    await server.remote().push([made('from-server')]);
    const tab = origin().tab();
    const laptop = await openStore(tab);
    tab.failWrites = true;
    // An answer of its own to send, so the push would read the device's account before sending it.
    laptop.record('theory', answer());
    // What sync kept names a refused event the device no longer holds. The push would strike it from the list.
    const kept = memory();
    kept.text = JSON.stringify({ version: 1, settled: null, seen: null, sent: [], refused: ['gone'] });
    const joined = device();
    let reads = 0;
    const read = joined.read;
    joined.read = () => {
      reads += 1;
      return read();
    };
    const sync = start(server, laptop, { memory: kept, device: joined });
    // The pull couldn't save, and the entry signs out on hearing so.
    sync.subscribe(() => {
      sync.stop();
      reads = 0;
    });
    await sync.now();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(JSON.parse(kept.text ?? '')).toMatchObject({ refused: ['gone'] });
    // The step ended where the listener stopped it: it never got as far as its push.
    expect(reads).toBe(0);
    expect(server.held.map(({ id }) => id)).toEqual(['from-server']);
  });

  it('ends a wait for the lock: the sync asked for resolves, and the step never runs', async () => {
    const server = account();
    const joined = device();
    let reads = 0;
    const read = joined.read;
    joined.read = () => {
      reads += 1;
      return read();
    };
    const never = { request: <Result>() => new Promise<Result>(() => undefined) };
    const sync = start(server, await openStore(), { device: joined, locks: never, lockWait: 60_000 });
    const asked = sync.now();
    await new Promise((resolve) => setTimeout(resolve, 5));
    sync.stop();
    await asked;
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(reads).toBe(0);
    expect(server.calls.pulls).toBe(0);
  });

  it('says nothing after it, when a pull on its way fails', async () => {
    const server = account();
    const holder: { sync?: { stop(): void } } = {};
    const failing: Remote = {
      ...server.remote(),
      latest() {
        holder.sync?.stop();
        return Promise.reject(new RemoteError('offline'));
      },
    };
    const sync = start(server, await openStore(), { remote: failing });
    holder.sync = sync;
    let told = 0;
    sync.subscribe(() => (told += 1));
    await sync.now();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(told).toBe(0);
    expect(sync.problem()).toBeNull();
  });

  it('ends sync where it stands: nothing more is pulled, merged, or sent, and asking again does nothing', async () => {
    const server = account();
    const [phone, laptop] = [await openStore(), await openStore()];
    for (let index = 0; index < 6; index++) phone.record('theory', answer(`v1:spellChord:C:${index % 2 ? '1' : '4'}`));
    await start(server, phone).now();
    laptop.record('theory', answer('v1:spellChord:G:1'));
    const remote = server.remote();
    const holder: { sync?: { stop(): void } } = {};
    // Stopped while the first page is on its way.
    const stopping: Remote = {
      ...remote,
      pull(after, page) {
        holder.sync?.stop();
        return remote.pull(after, page);
      },
    };
    const sync = start(server, laptop, { remote: stopping, pullPage: 2 });
    holder.sync = sync;
    await sync.now();
    await sync.now();
    laptop.record('theory', answer('v1:spellChord:G:4'));
    await laptop.settled();
    await new Promise((resolve) => setTimeout(resolve, 10));
    // The phone's own, and the one page that was on its way.
    expect(server.calls.pulls).toBe(2);
    expect(laptop.carried()).toHaveLength(2);
    expect(server.held).toHaveLength(6);
  });
});
