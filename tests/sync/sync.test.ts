import { describe, expect, it } from 'vitest';
import type { EventDraft, Run } from '../../src/core/events';
import type { CarriedEvent, Store } from '../../src/core/storage';
import { createStore } from '../../src/store/store';
import { startSync } from '../../src/sync';
import type { SyncMemory } from '../../src/sync';
import { RemoteError } from '../../src/sync/remote';
import type { Remote, RemoteFailure } from '../../src/sync/remote';
import { fakeLocks, origin } from '../support/origin';

const run: Run = { kind: 'lesson', id: 'run-1', section: '1', lesson: 'chord-1' };
const answer = (questionId: `v${number}:${string}`): EventDraft => ({ type: 'answer', run, questionId, correct: true });

/** One account's events on a server: each kept once, in the order the server took them in. */
function server() {
  const held: { id: string; course: string; text: string }[] = [];
  let down: RemoteFailure | null = null;
  const pushes: number[] = [];
  const remote = (): Remote => ({
    push(list) {
      if (down) return Promise.reject(new RemoteError(down));
      pushes.push(list.length);
      for (const { course, event } of list) if (!held.some(({ id }) => id === event.id)) held.push({ id: event.id, course, text: JSON.stringify(event) });
      return Promise.resolve();
    },
    pull(after, page) {
      if (down) return Promise.reject(new RemoteError(down));
      const from = after === null ? 0 : Number(after);
      const slice = held.slice(from, from + page);
      return Promise.resolve({ events: slice.map(({ course, text }) => ({ course, event: JSON.parse(text) as CarriedEvent['event'] })), cursor: slice.length ? String(from + slice.length) : after, read: slice.length });
    },
  });
  return { held, pushes, remote, fail: (failure: RemoteFailure | null) => void (down = failure) };
}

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

const openStore = (): Promise<Store> => createStore({ backend: origin().tab(), now: () => Date.parse('2026-12-23T15:00:00Z'), timeZone: 'America/New_York', locks: fakeLocks() });
const ids = (store: Store) => store.carried().map(({ event }) => event.id).sort();

describe('sync', () => {
  it('brings two devices on one account to the same events', async () => {
    const account = server();
    const [phone, laptop] = [await openStore(), await openStore()];
    phone.record('theory', answer('v1:spellChord:C:1'));
    const onPhone = startSync({ store: phone, remote: account.remote(), memory: memory() });
    await onPhone.now();
    const onLaptop = startSync({ store: laptop, remote: account.remote(), memory: memory() });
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
    const account = server();
    const [phone, laptop] = [await openStore(), await openStore()];
    for (const id of ['1', '4', '5']) phone.record('theory', answer(`v1:spellChord:C:${id}`));
    await startSync({ store: phone, remote: account.remote(), memory: memory() }).now();
    const before = account.pushes.length;
    const onLaptop = startSync({ store: laptop, remote: account.remote(), memory: memory() });
    await onLaptop.now();
    await onLaptop.now();
    expect(account.pushes.length).toBe(before);
    expect(account.held).toHaveLength(3);
  });

  it('pushes a new answer without being asked, once it is recorded', async () => {
    const account = server();
    const phone = await openStore();
    const sync = startSync({ store: phone, remote: account.remote(), memory: memory() });
    await sync.now();
    phone.record('theory', answer('v1:spellChord:C:1'));
    await phone.settled();
    await sync.now();
    expect(account.held).toHaveLength(1);
    sync.stop();
    phone.record('theory', answer('v1:spellChord:C:4'));
    await phone.settled();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(account.held).toHaveLength(1);
  });

  it('keeps going offline: says so, keeps the answers on the device, and sends them when the server answers again', async () => {
    const account = server();
    const phone = await openStore();
    account.fail('offline');
    const sync = startSync({ store: phone, remote: account.remote(), memory: memory() });
    let told = 0;
    sync.subscribe(() => (told += 1));
    phone.record('theory', answer('v1:spellChord:C:1'));
    await sync.now();
    expect(sync.problem()).toBe('offline');
    expect(phone.carried()).toHaveLength(1);
    account.fail(null);
    await sync.now();
    expect(sync.problem()).toBeNull();
    expect(told).toBe(2);
    expect(account.held).toHaveLength(1);
  });

  it('says when the server refuses, as for an account signed out', async () => {
    const account = server();
    account.fail('refused');
    const sync = startSync({ store: await openStore(), remote: account.remote(), memory: memory() });
    await sync.now();
    expect(sync.problem()).toBe('refused');
  });

  it('starts over with a full pull when what it kept is lost or unreadable, and sends only what the server lacks', async () => {
    const account = server();
    const phone = await openStore();
    for (const id of ['1', '4']) phone.record('theory', answer(`v1:spellChord:C:${id}`));
    const kept = memory();
    const first = startSync({ store: phone, remote: account.remote(), memory: kept });
    await first.now();
    first.stop();
    phone.record('theory', answer('v1:spellChord:C:5'));
    await phone.settled();
    kept.text = 'not what sync writes';
    const pushed = account.pushes.reduce((sum, count) => sum + count, 0);
    await startSync({ store: phone, remote: account.remote(), memory: kept }).now();
    expect(account.pushes.reduce((sum, count) => sum + count, 0) - pushed).toBe(1);
    expect(account.held).toHaveLength(3);
  });

  it('sends a long log in batches and pulls it in pages', async () => {
    const account = server();
    const [phone, laptop] = [await openStore(), await openStore()];
    for (let index = 0; index < 23; index++) phone.record('theory', answer(`v1:spellChord:C:${index % 2 ? '1' : '4'}`));
    await startSync({ store: phone, remote: account.remote(), memory: memory(), pushBatch: 5 }).now();
    expect(Math.max(...account.pushes)).toBe(5);
    await startSync({ store: laptop, remote: account.remote(), memory: memory(), pullPage: 4 }).now();
    expect(ids(laptop)).toEqual(ids(phone));
  });

  it('carries an event a newer build wrote, which this build can\'t read', async () => {
    const account = server();
    const [phone, laptop] = [await openStore(), await openStore()];
    await phone.merge([{ course: 'theory', event: { id: 'newer', type: 'hint', day: '2026-12-23', at: 1 } }]);
    await startSync({ store: phone, remote: account.remote(), memory: memory() }).now();
    await startSync({ store: laptop, remote: account.remote(), memory: memory() }).now();
    expect(laptop.carried()).toEqual([{ course: 'theory', event: { id: 'newer', type: 'hint', day: '2026-12-23', at: 1 } }]);
    expect(laptop.events('theory')).toEqual([]);
  });
});
