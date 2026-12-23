/**
 * The Firestore rules in `firestore.rules`, against the emulator. `npm run check:sync` runs this.
 */
import { readFileSync } from 'node:fs';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import type { RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { deleteDoc, doc, getDoc, getDocs, collection, serverTimestamp, setDoc, Timestamp } from 'firebase/firestore';
import type { Firestore } from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

let env: RulesTestEnvironment;
beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-ridgesong', firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8085 } });
});
afterAll(() => env.cleanup());
beforeEach(() => env.clearFirestore());

const as = (uid: string | null): Firestore => (uid === null ? env.unauthenticatedContext() : env.authenticatedContext(uid)).firestore() as unknown as Firestore;
const event = (id: string) => JSON.stringify({ id, type: 'answer', day: '2026-12-23', at: 1 });
const good = (id = 'abc') => ({ c: 'theory', e: event(id), t: serverTimestamp() });
const place = (db: Firestore, uid: string, id = 'abc') => doc(db, 'learners', uid, 'events', id);

describe('the rules', () => {
  it('let a learner add their own events and read them back', async () => {
    const alice = as('alice');
    await assertSucceeds(setDoc(place(alice, 'alice'), good()));
    await assertSucceeds(getDoc(place(alice, 'alice')));
    await assertSucceeds(getDocs(collection(alice, 'learners', 'alice', 'events')));
  });

  it('keep every other account, and nobody signed in, out of them', async () => {
    await assertSucceeds(setDoc(place(as('alice'), 'alice'), good()));
    for (const db of [as('bob'), as(null)]) {
      await assertFails(getDoc(place(db, 'alice')));
      await assertFails(getDocs(collection(db, 'learners', 'alice', 'events')));
      await assertFails(setDoc(place(db, 'alice', 'other'), good('other')));
    }
  });

  it('take the course, the event as text, and the server\'s time, and nothing else', async () => {
    const alice = as('alice');
    await assertFails(setDoc(place(alice, 'alice'), { ...good(), streak: 40 }));
    await assertFails(setDoc(place(alice, 'alice'), { c: 'theory', e: event('abc') }));
    await assertFails(setDoc(place(alice, 'alice'), { ...good(), t: Timestamp.fromMillis(Date.parse('2030-01-01')) }));
    await assertFails(setDoc(place(alice, 'alice'), { ...good(), c: '' }));
    await assertFails(setDoc(place(alice, 'alice'), { ...good(), e: { id: 'abc' } }));
    await assertFails(setDoc(place(alice, 'alice'), { ...good(), e: 'x'.repeat(65537) }));
    await assertFails(setDoc(place(alice, 'alice', 'x'.repeat(65)), good()));
  });

  it('let an event be sent again as it was, and never changed or deleted', async () => {
    const alice = as('alice');
    await assertSucceeds(setDoc(place(alice, 'alice'), good()));
    await assertSucceeds(setDoc(place(alice, 'alice'), good()));
    await assertFails(setDoc(place(alice, 'alice'), { ...good(), e: JSON.stringify({ id: 'abc', type: 'answer', day: '2026-12-24', at: 2 }) }));
    await assertFails(setDoc(place(alice, 'alice'), { ...good(), c: 'other' }));
    await assertFails(deleteDoc(place(alice, 'alice')));
  });
});
