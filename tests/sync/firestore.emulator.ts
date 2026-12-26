/**
 * Sync on the Firestore remote, against the emulator with the real rules: two devices on one
 * account, one that isn't, and what the server refuses. `npm run check:sync` runs this.
 */
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import type { RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { initializeApp } from 'firebase/app';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore/lite';
import type { Firestore } from 'firebase/firestore/lite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { EventDraft, Run } from '../../src/core/events';
import type { CarriedEvent, Store } from '../../src/core/storage';
import { createStore } from '../../src/store/store';
import { startSync } from '../../src/sync';
import type { SyncDevice, SyncMemory, SyncOptions } from '../../src/sync';
import { eraseEvents, firestoreRemote, isLeaving, markLeaving, requestsSettled, TEXT_LIMIT, TIME_LIMIT } from '../../src/sync/firestore';
import type { Remote } from '../../src/sync/remote';
import { PUSH_BATCH, SETTLE_MS } from '../../src/sync/sync';
import { fakeLocks, origin } from '../support/origin';
import { random } from '../support/sync-world';

let env: RulesTestEnvironment;
beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-ridgesong', firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8085 } });
});
afterAll(() => env.cleanup());
beforeEach(() => env.clearFirestore());

/** Firestore Lite signed in as `uid`, as the app has it. Nothing listens on port 9. */
let apps = 0;
const as = (uid: string, port = 8085): Firestore => {
  const db = getFirestore(initializeApp({ projectId: 'demo-ridgesong' }, `app-${apps++}`));
  connectFirestoreEmulator(db, '127.0.0.1', port, { mockUserToken: { sub: uid, firebase: { sign_in_provider: 'apple.com', identities: {} } } });
  return db;
};
/** The same, for a session that signed in at `authTime`, in seconds, as its token says. */
const asAt = (uid: string, authTime: number): Firestore => {
  const db = getFirestore(initializeApp({ projectId: 'demo-ridgesong' }, `app-${apps++}`));
  connectFirestoreEmulator(db, '127.0.0.1', 8085, { mockUserToken: { sub: uid, auth_time: authTime, firebase: { sign_in_provider: 'apple.com', identities: {} } } });
  return db;
};
const run: Run = { kind: 'lesson', id: 'run-1', section: '1', lesson: 'chord-1' };
const answer = (index = 0): EventDraft => ({ type: 'answer', run, questionId: `v1:spellChord:C:${index % 2 ? '1' : '4'}`, correct: true });
const made = (id: string, more: Record<string, unknown> = {}): CarriedEvent => ({ course: 'theory', event: { id, type: 'hint', day: '2026-12-23', at: 1, ...more } });
const openStore = (): Promise<Store> => createStore({ backend: origin().tab(), now: () => Date.now(), timeZone: 'America/New_York', locks: fakeLocks() });
function memory(text: string | null = null): SyncMemory {
  return {
    read: () => Promise.resolve(text),
    write: (next) => {
      text = next;
      return Promise.resolve();
    },
  };
}
function device(): SyncDevice {
  let account: string | null = null;
  return { read: () => Promise.resolve(account), write: (next) => Promise.resolve(void (account = next)) };
}
const start = (store: Store, options: Partial<SyncOptions> = {}) =>
  startSync({ store, remote: firestoreRemote(as('alice'), 'alice'), account: 'alice', memory: memory(), device: device(), now: () => Date.now(), ...options });
const ids = (store: Store) => store.carried().map(({ event }) => event.id).sort();
/** `remote`, and how many documents its pulls have read. */
function counted(remote: Remote): Remote & { read: number } {
  const box = {
    ...remote,
    read: 0,
    async pull(after: string | null, page: number) {
      const entries = await remote.pull(after, page);
      box.read += entries.length;
      return entries;
    },
  };
  return box;
}

describe('sync on Firestore', () => {
  it('brings two devices on one account to the same events, an answer played on the keys among them', async () => {
    const [phone, laptop] = [await openStore(), await openStore()];
    const keys: EventDraft = { type: 'answer', run, questionId: 'v1:spellChord:C:1', correct: true, given: { keys: [[60, 64, 67]] }, ms: 2400 };
    phone.record('theory', keys);
    phone.record('theory', { type: 'end', run, result: 'completed' });
    const onPhone = start(phone);
    await onPhone.now();
    expect(onPhone.problem()).toBeNull();
    const onLaptop = start(laptop);
    await onLaptop.now();
    expect(laptop.events('theory')).toEqual(phone.events('theory'));
    laptop.record('theory', { type: 'answer', run: { ...run, id: 'run-2' }, questionId: 'v1:spellChord:C:4', correct: false });
    await laptop.settled();
    await onLaptop.now();
    await onPhone.now();
    expect(ids(phone)).toHaveLength(3);
    expect(ids(phone)).toEqual(ids(laptop));
  });

  it("carries the learner's name between two devices under the rules as they stand, the newest edit standing on both, and erases it with the account", async () => {
    const [phone, laptop] = [await openStore(), await openStore()];
    phone.rename('Sam');
    phone.record('theory', { type: 'end', run, result: 'completed' });
    const [onPhone, onLaptop] = [start(phone), start(laptop)];
    await onPhone.now();
    expect(onPhone.problem()).toBeNull();
    await onLaptop.now();
    expect(laptop.name()).toBe('Sam');
    // Changed on the second device, in any script, and the first has it after its next sync.
    laptop.rename('山田 太郎 <b>&');
    await laptop.settled();
    await onLaptop.now();
    await onPhone.now();
    expect([phone.name(), laptop.name()]).toEqual(['山田 太郎 <b>&', '山田 太郎 <b>&']);
    // On the server a name is an event like any other, in the log that is no course.
    const held = await firestoreRemote(as('alice'), 'alice').pull(null, 50);
    expect(held.map(({ event }) => `${event?.course}:${String(event?.event['type'])}`).sort()).toEqual(['learner:name', 'learner:name', 'theory:end']);
    // Deleting the account's events takes the name with them.
    await eraseEvents(as('alice'), 'alice');
    expect(await firestoreRemote(as('alice'), 'alice').pull(null, 50)).toEqual([]);
    expect(phone.name()).toBe('山田 太郎 <b>&');
  });

  it('pulls in pages, reads a first push again a minute on, and after that reads nothing until there is something new', async () => {
    const [phone, laptop] = [await openStore(), await openStore()];
    for (let index = 0; index < 12; index++) phone.record('theory', answer(index));
    await start(phone, { pushBatch: 5 }).now();
    const clock = { now: Date.now() };
    const remote = counted(firestoreRemote(as('alice'), 'alice'));
    const onLaptop = start(laptop, { remote, pullPage: 5, now: () => clock.now });
    await onLaptop.now();
    expect(ids(laptop)).toEqual(ids(phone));
    expect(remote.read).toBe(12);
    clock.now += SETTLE_MS;
    await onLaptop.now();
    expect(remote.read).toBe(24);
    for (let visit = 0; visit < 3; visit++) await onLaptop.now();
    expect(remote.read).toBe(24);
    phone.record('theory', answer());
    await phone.settled();
    await start(phone).now();
    await onLaptop.now();
    expect(remote.read).toBe(25);
    expect(laptop.carried()).toHaveLength(13);
  });

  it('sends a whole push of the most events one takes', async () => {
    const phone = await openStore();
    await phone.merge(Array.from({ length: PUSH_BATCH }, (_, index) => made(`full-${index}`)));
    const remote = firestoreRemote(as('alice'), 'alice');
    await expect(remote.push(phone.carried())).resolves.toBeUndefined();
    expect(await remote.pull(null, PUSH_BATCH + 1)).toHaveLength(PUSH_BATCH);
  });

  it('sends again what the server already holds without a refusal, as after the device forgot what it sent', async () => {
    const phone = await openStore();
    phone.record('theory', { type: 'end', run, result: 'completed' });
    await start(phone).now();
    const again = start(phone);
    await again.now();
    expect(again.problem()).toBeNull();
    const remote = firestoreRemote(as('alice'), 'alice');
    await expect(remote.push(phone.carried())).resolves.toBeUndefined();
  });

  it('is refused another account\'s events', async () => {
    const sync = start(await openStore(), { remote: firestoreRemote(as('bob'), 'alice') });
    await sync.now();
    expect(sync.problem()).toBe('refused');
  });

  it('says offline at once when the server can\'t be reached, for a pull and for a push, and ends', async () => {
    const phone = await openStore();
    phone.record('theory', answer());
    const away = firestoreRemote(as('alice', 9), 'alice');
    await expect(away.push(phone.carried())).rejects.toMatchObject({ failure: 'offline' });
    await expect(away.pull(null, 5)).rejects.toMatchObject({ failure: 'offline' });
    await expect(away.latest()).rejects.toMatchObject({ failure: 'offline' });
    const sync = start(phone, { remote: away });
    await sync.now();
    expect(sync.problem()).toBe('offline');
  });

  it('counts a request that takes too long as offline', async () => {
    const slow = firestoreRemote(as('alice'), 'alice', 0);
    await expect(slow.pull(null, 5)).rejects.toMatchObject({ failure: 'offline' });
  });

  it('carries an event whose ID has the shape Firestore keeps for itself', async () => {
    const [phone, laptop] = [await openStore(), await openStore()];
    await phone.merge([made('__abcdefgh__'), made('plain')]);
    const sync = start(phone);
    await sync.now();
    expect(sync.problem()).toBeNull();
    await start(laptop).now();
    expect(ids(laptop)).toEqual(['__abcdefgh__', 'plain']);
  });

  it('never sends an event the rules can\'t take, and sends the rest with nothing to say', async () => {
    const [phone, laptop] = [await openStore(), await openStore()];
    const unfit = [made('has a space'), made('a/b'), made('line\nbreak'), made('x'.repeat(49)), made('too-big', { text: 'x'.repeat(TEXT_LIMIT) }), made('too-big-in-bytes', { text: 'é'.repeat(TEXT_LIMIT - 100) }), { ...made('long-course'), course: 'c'.repeat(65) }];
    // The limit is in UTF-8 bytes, and é is two of them.
    await phone.merge([...unfit, made('fine'), made('big-enough', { text: 'é'.repeat((TEXT_LIMIT - 400) / 2) })]);
    const sync = start(phone);
    await sync.now();
    expect(sync.problem()).toBeNull();
    await start(laptop).now();
    expect(ids(laptop)).toEqual(['big-enough', 'fine']);
  });

  it('keeps an event dated far ahead on the device that made it, and sends the rest', async () => {
    const [phone, laptop] = [await openStore(), await openStore()];
    for (let index = 0; index < 5; index++) phone.record('theory', answer(index));
    // A finished lesson, since an event this build can't read never holds the day.
    await phone.merge([made('next-year', { day: '2031-01-01', type: 'end', run: { kind: 'lesson', id: 'far-run', section: 'three-chords', lesson: 'one-chord' }, result: 'completed' })]);
    const sync = start(phone);
    await sync.now();
    expect(sync.problem()).toBe('refused');
    const onLaptop = start(laptop);
    await onLaptop.now();
    expect(ids(laptop)).toHaveLength(5);
    expect(ids(laptop)).not.toContain('next-year');
    // The phone that holds it is held to its day. The laptop is not.
    expect(phone.today()).toBe('2031-01-01');
    expect(laptop.today()).not.toBe('2031-01-01');
  });

  it('reads a place it can\'t make sense of as the start', async () => {
    const [phone, laptop] = [await openStore(), await openStore()];
    for (let index = 0; index < 3; index++) phone.record('theory', answer(index));
    await start(phone).now();
    for (const settled of ['[1798000000,9999999999,"eabc"]', '[9999999999999,0,"eabc"]', '[1798000000,0,"a/b"]', '[1798000000.5,0,"eabc"]', '[1,2]', 'nonsense', '']) {
      const sync = start(laptop, { memory: memory(JSON.stringify({ version: 1, settled, seen: null, sent: [], refused: [] })) });
      await sync.now();
      expect(sync.problem(), settled).toBeNull();
    }
    expect(ids(laptop)).toEqual(ids(phone));
  });

  it('says failed for a document with no time of the server\'s on it, which has no place in the order', async () => {
    await env.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore() as unknown as import('firebase/firestore').Firestore;
      await setDoc(doc(db, 'learners', 'alice', 'events', 'eabc'), { c: 'theory', d: 20261223, e: JSON.stringify(made('abc').event), t: 'yesterday' });
    });
    const sync = start(await openStore());
    await sync.now();
    expect(sync.problem()).toBe('failed');
  });

  it('passes by a document the app didn\'t write, and pulls what comes after it', async () => {
    const [phone, laptop] = [await openStore(), await openStore()];
    await env.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore() as unknown as import('firebase/firestore').Firestore;
      const put = (id: string, data: Record<string, unknown>) => setDoc(doc(db, 'learners', 'alice', 'events', id), { c: 'theory', d: 20261223, t: serverTimestamp(), ...data });
      await put('enot-json', { e: 'not json' });
      await put('eother-id', { e: JSON.stringify(made('mine').event) });
      await put('ewrong-day', { e: JSON.stringify(made('wrong-day', { day: '2031-01-01' }).event) });
      await put('eno-course', { c: '', e: JSON.stringify(made('no-course').event) });
      await put('e', { e: JSON.stringify({ ...made('x').event, id: '' }) });
      await put('ehas a space', { e: JSON.stringify(made('has a space').event) });
    });
    for (let index = 0; index < 3; index++) phone.record('theory', answer(index));
    await start(phone).now();
    const sync = start(laptop, { pullPage: 2 });
    await sync.now();
    expect(sync.problem()).toBeNull();
    expect(ids(laptop)).toEqual(ids(phone));
    expect(ids(laptop)).toHaveLength(3);
  });

  it('erases every event of an account a batch at a time, until none is left, and leaves another account alone', async () => {
    const [alice, bob] = [firestoreRemote(as('alice'), 'alice'), firestoreRemote(as('bob'), 'bob')];
    await alice.push(Array.from({ length: 23 }, (_, index) => made(`a${index}`)));
    await bob.push([made('b1')]);
    // Five at a time takes five passes.
    await eraseEvents(as('alice'), 'alice', TIME_LIMIT, 5);
    expect(await alice.pull(null, 50)).toEqual([]);
    expect(await bob.pull(null, 50)).toHaveLength(1);
    // Nobody else may: the rules let only the owner delete.
    await expect(eraseEvents(as('alice'), 'bob')).rejects.toMatchObject({ failure: 'refused' });
    expect(await bob.pull(null, 50)).toHaveLength(1);
    // With the server out of reach it says so, and deletes nothing.
    await expect(eraseEvents(as('bob', 9), 'bob', 2_000)).rejects.toMatchObject({ failure: 'offline' });
  });

  it('marks an account as being deleted before it erases, so a device still signed in puts nothing back, during the erase or in the hour after', async () => {
    const now = Math.floor(Date.now() / 1000);
    const [phoneDb, laptopDb] = [asAt('alice', now - 86_400), asAt('alice', now - 20)];
    const [onPhone, onLaptop] = [firestoreRemote(phoneDb, 'alice'), firestoreRemote(laptopDb, 'alice')];
    await onPhone.push(Array.from({ length: 12 }, (_, index) => made(`a${index}`)));
    expect(await isLeaving(phoneDb, 'alice')).toBe(false);
    await markLeaving(laptopDb, 'alice');
    // Nothing gets in from here on, an event or the learner's name, from the phone or from the laptop that marked it.
    for (const remote of [onPhone, onLaptop]) {
      await expect(remote.push([made('late')])).rejects.toMatchObject({ failure: 'refused' });
      await expect(remote.push([{ course: 'learner', event: { id: 'name', type: 'name', name: 'Sam', edit: 9, day: '2026-12-23', at: 1 } as never }])).rejects.toMatchObject({ failure: 'refused' });
    }
    // Either still reads what is there, and either can look for the mark.
    expect(await onPhone.pull(null, 50)).toHaveLength(12);
    expect(await isLeaving(phoneDb, 'alice')).toBe(true);
    // The laptop erases, with the phone still trying between its batches.
    const trying = (async () => {
      for (let tries = 0; tries < 6; tries++) await onPhone.push([made(`mid${tries}`)]).catch(() => {});
    })();
    await eraseEvents(laptopDb, 'alice', TIME_LIMIT, 5);
    await trying;
    await expect(onPhone.push([made('after')])).rejects.toMatchObject({ failure: 'refused' });
    expect(await onLaptop.pull(null, 50)).toEqual([]);
    // The phone's own sync says it was refused, which is when the account looks for the mark.
    const phone = await openStore();
    phone.record('theory', answer());
    await phone.settled();
    const sync = start(phone, { remote: onPhone });
    await sync.now();
    expect(sync.problem()).toBe('refused');
    sync.stop();
    expect(await onLaptop.pull(null, 50)).toEqual([]);
  });

  it('marks an account once and for all: a second mark leaves the first, a device left signed in can write none, and any of the learner\'s devices can finish the erase', async () => {
    const now = Math.floor(Date.now() / 1000);
    const [phoneDb, laptopDb] = [asAt('alice', now - 86_400), asAt('alice', now - 20)];
    await firestoreRemote(phoneDb, 'alice').push([made('one'), made('two')]);
    // The phone signed in a day ago. It can't mark the account, which it could not go on to delete.
    await expect(markLeaving(phoneDb, 'alice')).rejects.toMatchObject({ failure: 'refused' });
    expect(await isLeaving(laptopDb, 'alice')).toBe(false);
    await markLeaving(laptopDb, 'alice');
    // Marked already: there is nothing to write, for the laptop or for the phone finishing the delete after signing in again.
    await markLeaving(laptopDb, 'alice');
    await markLeaving(phoneDb, 'alice');
    // The phone finishes the erase the laptop left.
    await eraseEvents(phoneDb, 'alice');
    expect(await firestoreRemote(laptopDb, 'alice').pull(null, 50)).toEqual([]);
    expect(await isLeaving(phoneDb, 'alice')).toBe(true);
    // Nobody else's mark is theirs to look for, and out of reach both say so.
    await expect(isLeaving(asAt('bob', now), 'alice')).rejects.toMatchObject({ failure: 'refused' });
    await expect(markLeaving(as('alice', 9), 'alice', 2_000)).rejects.toMatchObject({ failure: 'offline' });
    await expect(isLeaving(as('alice', 9), 'alice', 2_000)).rejects.toMatchObject({ failure: 'offline' });
  });

  it('lets nothing it gave up waiting for land after: a slow push lands before the erase, and a slow delete is waited out', async () => {
    const db = as('alice');
    // A push given one millisecond is counted as offline, and is still on its way.
    await expect(firestoreRemote(db, 'alice', 1).push([made('late')])).rejects.toMatchObject({ failure: 'offline' });
    // The erase waits for it, so it deletes what the push brought, and nothing lands behind it.
    await eraseEvents(db, 'alice');
    await requestsSettled(db);
    expect(await firestoreRemote(db, 'alice').pull(null, 50)).toEqual([]);

    // An erase given one millisecond gives up, and says when what it sent has ended.
    await firestoreRemote(db, 'alice').push([made('a'), made('b')]);
    const error: unknown = await eraseEvents(db, 'alice', 1).then(
      () => null,
      (thrown: unknown) => thrown,
    );
    expect(error).toMatchObject({ failure: 'offline' });
    expect((error as { settled?: unknown }).settled).toBeInstanceOf(Promise);
    await (error as { settled: Promise<void> }).settled;
    // Whatever it deleted, it deleted before then: the next erase finds the rest, and sync counts nothing wrongly.
    await eraseEvents(db, 'alice');
    expect(await firestoreRemote(db, 'alice').pull(null, 50)).toEqual([]);
  });
});

/**
 * A smaller random run than the model's, on the real thing: three devices on one account and
 * one on another, against the emulator and the rules. The model's server is a stand-in, and
 * this is where its picture of Firestore is held to Firestore.
 */
describe('a random run on Firestore', () => {
  for (const seed of [1, 2, 3, 4]) {
    it(`brings three devices to the same events and leaves the other account alone, seed ${seed}`, async () => {
      const next = random(seed);
      const pick = (count: number) => Math.floor(next() * count);
      const clock = { now: Date.now() };
      const said: string[] = [];
      const devices = await Promise.all(
        ['alice', 'alice', 'alice', 'bob'].map(async (account, index) => {
          return { index, account, store: await openStore(), memory: memory(), joined: device(), remote: counted(firestoreRemote(as(account), account)), sync: null as ReturnType<typeof startSync> | null, made: 0 };
        }),
      );
      type Device = (typeof devices)[number];
      const open = (device: Device) => {
        device.sync?.stop();
        device.sync = startSync({ store: device.store, remote: device.remote, account: device.account, memory: device.memory, device: device.joined, now: () => clock.now, pullPage: 1 + pick(7), pushBatch: 1 + pick(5) });
        return device.sync;
      };
      for (const device of devices) open(device);
      for (let step = 0; step < 60; step++) {
        const device = devices[pick(devices.length)] as Device;
        const roll = pick(20);
        if (roll < 8) {
          device.store.record('theory', answer(step));
          said.push(`${step} device ${device.index} records`);
        } else if (roll < 13) {
          await device.sync?.now();
          said.push(`${step} device ${device.index} syncs: ${String(device.sync?.problem())}`);
        } else if (roll < 14) {
          // A day the rules refuse, as from a clock that was set a year ahead for one answer.
          const id = `far-${device.index}-${device.made++}`;
          await device.store.merge([made(id, { day: '2031-01-01' })]);
          said.push(`${step} device ${device.index} holds ${id}, dated far ahead`);
        } else if (roll < 15) {
          const id = `no fit ${device.index} ${device.made++}`;
          await device.store.merge([made(id)]);
          said.push(`${step} device ${device.index} holds "${id}", which is never sent`);
        } else if (roll < 16) {
          device.memory = memory();
          open(device);
          said.push(`${step} device ${device.index} loses what sync kept, and starts a new visit`);
        } else if (roll < 18) {
          open(device);
          said.push(`${step} device ${device.index} starts a new visit`);
        } else if (roll < 19) {
          // Stopped with whatever was on its way, and started again.
          void device.sync?.now();
          open(device);
          said.push(`${step} device ${device.index} is stopped mid-sync and started again`);
        } else {
          clock.now += [1000, SETTLE_MS / 2, SETTLE_MS][pick(3)] as number;
          said.push(`${step} time passes`);
        }
      }
      // At rest: a few syncs each, more than a minute apart by the devices' clock.
      for (let round = 0; round < 5; round++) {
        clock.now += SETTLE_MS + 1000;
        for (const device of devices) await device.sync?.now();
      }
      const script = said.join('\n');
      for (const account of ['alice', 'bob']) {
        const group = devices.filter((device) => device.account === account);
        const onServer = (await firestoreRemote(as(account), account).pull(null, 1000)).flatMap(({ event }) => (event ? [event.event.id] : [])).sort();
        // An ID with a space is never sent. A day far ahead is refused, and so is every answer the device records after it, since the device is held to that day.
        const far = (device: Device) => device.store.carried().filter(({ event }) => event.day === '2031-01-01' && !event.id.includes(' '));
        const sendable = (device: Device) => device.store.carried().flatMap(({ event }) => (event.day === '2031-01-01' || event.id.includes(' ') ? [] : [event.id])).sort();
        // The server holds what its devices made and could send, and nothing of the other account's.
        expect(onServer, script).toEqual([...new Set(group.flatMap(sendable))].sort());
        for (const device of group) {
          expect(sendable(device), `device ${device.index}\n${script}`).toEqual(onServer);
          expect(device.sync?.problem(), `device ${device.index}\n${script}`).toBe(far(device).length > 0 ? 'refused' : null);
        }
      }
      // And one more sync reads no document.
      clock.now += SETTLE_MS + 1000;
      for (const device of devices) {
        const before = device.remote.read;
        await device.sync?.now();
        expect(device.remote.read - before, `device ${device.index}\n${script}`).toBe(0);
      }
      for (const device of devices) device.sync?.stop();
    });
  }
});
