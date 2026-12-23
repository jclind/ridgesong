/**
 * Sync on the Firestore remote, against the emulator with the real rules: two devices on one
 * account, and one that isn't. `npm run check:sync` runs this.
 */
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment } from '@firebase/rules-unit-testing';
import type { RulesTestEnvironment } from '@firebase/rules-unit-testing';
import type { Firestore } from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { EventDraft, Run } from '../../src/core/events';
import type { Store } from '../../src/core/storage';
import { createStore } from '../../src/store/store';
import { startSync } from '../../src/sync';
import type { SyncMemory } from '../../src/sync';
import { firestoreRemote } from '../../src/sync/firestore';
import { fakeLocks, origin } from '../support/origin';

let env: RulesTestEnvironment;
beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-ridgesong', firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8085 } });
});
afterAll(() => env.cleanup());
beforeEach(() => env.clearFirestore());

const as = (uid: string): Firestore => env.authenticatedContext(uid).firestore() as unknown as Firestore;
const run: Run = { kind: 'lesson', id: 'run-1', section: '1', lesson: 'chord-1' };
const openStore = (): Promise<Store> => createStore({ backend: origin().tab(), now: () => Date.now(), timeZone: 'America/New_York', locks: fakeLocks() });
function memory(): SyncMemory {
  let text: string | null = null;
  return {
    read: () => Promise.resolve(text),
    write: (next) => {
      text = next;
      return Promise.resolve();
    },
  };
}
const ids = (store: Store) => store.carried().map(({ event }) => event.id).sort();

describe('sync on Firestore', () => {
  it('brings two devices on one account to the same events, an answer played on the keys among them', async () => {
    const [phone, laptop] = [await openStore(), await openStore()];
    const keys: EventDraft = { type: 'answer', run, questionId: 'v1:spellChord:C:1', correct: true, given: { keys: [[60, 64, 67]] }, ms: 2400 };
    phone.record('theory', keys);
    phone.record('theory', { type: 'end', run, result: 'completed' });
    const onPhone = startSync({ store: phone, remote: firestoreRemote(as('alice'), 'alice'), memory: memory() });
    await onPhone.now();
    expect(onPhone.problem()).toBeNull();
    const onLaptop = startSync({ store: laptop, remote: firestoreRemote(as('alice'), 'alice'), memory: memory() });
    await onLaptop.now();
    expect(laptop.events('theory')).toEqual(phone.events('theory'));
    laptop.record('theory', { type: 'answer', run: { ...run, id: 'run-2' }, questionId: 'v1:spellChord:C:4', correct: false });
    await laptop.settled();
    await onLaptop.now();
    await onPhone.now();
    expect(ids(phone)).toHaveLength(3);
    expect(ids(phone)).toEqual(ids(laptop));
  });

  it('pulls in pages, and a pull that starts a little early brings back nothing twice', async () => {
    const [phone, laptop] = [await openStore(), await openStore()];
    for (let index = 0; index < 12; index++) phone.record('theory', { type: 'answer', run, questionId: `v1:spellChord:C:${index % 2 ? '1' : '4'}`, correct: true });
    await startSync({ store: phone, remote: firestoreRemote(as('alice'), 'alice'), memory: memory(), pushBatch: 5 }).now();
    const onLaptop = startSync({ store: laptop, remote: firestoreRemote(as('alice'), 'alice'), memory: memory(), pullPage: 5 });
    await onLaptop.now();
    expect(ids(laptop)).toEqual(ids(phone));
    await onLaptop.now();
    expect(laptop.carried()).toHaveLength(12);
  });

  it('sends again what the server already holds without a refusal, as after the device forgot what it sent', async () => {
    const phone = await openStore();
    phone.record('theory', { type: 'end', run, result: 'completed' });
    await startSync({ store: phone, remote: firestoreRemote(as('alice'), 'alice'), memory: memory() }).now();
    const again = startSync({ store: phone, remote: firestoreRemote(as('alice'), 'alice'), memory: memory() });
    await again.now();
    expect(again.problem()).toBeNull();
    const remote = firestoreRemote(as('alice'), 'alice');
    await expect(remote.push(phone.carried())).resolves.toBeUndefined();
  });

  it('is refused another account\'s events', async () => {
    const sync = startSync({ store: await openStore(), remote: firestoreRemote(as('bob'), 'alice'), memory: memory() });
    await sync.now();
    expect(sync.problem()).toBe('refused');
  });
});
