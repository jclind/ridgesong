/**
 * The Firestore rules in `firestore.rules`, against the emulator. `npm run check:sync` runs this.
 */
import { readFileSync } from 'node:fs';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import type { RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, collectionGroup, deleteDoc, doc, getDoc, getDocs, serverTimestamp, setDoc, Timestamp, updateDoc } from 'firebase/firestore';
import type { Firestore } from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

let env: RulesTestEnvironment;
beforeAll(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-ridgesong', firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8085 } });
});
afterAll(() => env.cleanup());
beforeEach(() => env.clearFirestore());

const as = (uid: string | null): Firestore => (uid === null ? env.unauthenticatedContext() : env.authenticatedContext(uid, { firebase: { sign_in_provider: 'apple.com', identities: {} } })).firestore() as unknown as Firestore;
/** A session of `uid` that signed in with Apple at `authTime`, in seconds, as a token says it. */
const session = (uid: string, authTime: number): Firestore => env.authenticatedContext(uid, { auth_time: authTime, firebase: { sign_in_provider: 'apple.com', identities: {} } }).firestore() as unknown as Firestore;
/** The mark of an account on its way out. */
const mark = (db: Firestore, uid: string) => doc(db, 'leaving', uid);
/** The day `days` from now, in UTC, as the rules count it: 20261223. */
const day = (days = 0) => Number(new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10).replaceAll('-', ''));
const event = (id: string) => JSON.stringify({ id, type: 'answer', day: '2026-12-23', at: 1 });
const good = (id = 'abc') => ({ c: 'theory', d: day(), e: event(id), t: serverTimestamp() });
const place = (db: Firestore, uid: string, id = 'eabc') => doc(db, 'learners', uid, 'events', id);

describe('the rules', () => {
  it('refuse another provider and a token with no provider, even for the owner', async () => {
    await assertSucceeds(setDoc(place(as('alice'), 'alice'), good()));
    for (const token of [{ firebase: { sign_in_provider: 'password' as const, identities: {} } }, {}]) {
      const db = env.authenticatedContext('alice', token).firestore() as unknown as Firestore;
      await assertFails(getDoc(place(db, 'alice')));
      await assertFails(getDocs(collection(db, 'learners', 'alice', 'events')));
      await assertFails(setDoc(place(db, 'alice', 'eother'), good('other')));
      await assertFails(setDoc(place(db, 'alice'), good()));
    }
  });

  it('bound course and event text by UTF-8 bytes', async () => {
    const db = as('alice');
    for (const [index, character] of ['é', '€', '😀'].entries()) {
      const bytes = new TextEncoder().encode(character).length;
      for (const [field, bound] of [['c', 64], ['e', 65536]] as const) {
        const text = character.repeat(Math.floor(bound / bytes)) + 'x'.repeat(bound % bytes);
        await assertSucceeds(setDoc(place(db, 'alice', `eok${index}${field}`), { ...good(), [field]: text }));
        await assertFails(setDoc(place(db, 'alice', `ebad${index}${field}`), { ...good(), [field]: text + 'x' }));
      }
    }
  });

  it('let a learner add their own events and read them back', async () => {
    const alice = as('alice');
    await assertSucceeds(setDoc(place(alice, 'alice'), good()));
    await assertSucceeds(getDoc(place(alice, 'alice')));
    await assertSucceeds(getDocs(collection(alice, 'learners', 'alice', 'events')));
  });

  it("take the learner's name as they take any event, in the log that is no course, and keep it from everyone else", async () => {
    const name = { c: 'learner', d: day(), e: JSON.stringify({ id: 'abc', type: 'name', name: 'Sam', edit: 1, day: '2026-12-23', at: 1 }), t: serverTimestamp() };
    await assertSucceeds(setDoc(place(as('alice'), 'alice'), name));
    for (const db of [as('bob'), as(null)]) await assertFails(getDoc(place(db, 'alice')));
    // A name is never changed in place either: a new name is a new event.
    await assertFails(updateDoc(place(as('alice'), 'alice'), { e: JSON.stringify({ id: 'abc', type: 'name', name: 'Eve', edit: 1, day: '2026-12-23', at: 1 }), t: serverTimestamp() }));
    await assertSucceeds(deleteDoc(place(as('alice'), 'alice')));
  });

  it('keep every other account, and nobody signed in, out of them', async () => {
    await assertSucceeds(setDoc(place(as('alice'), 'alice'), good()));
    for (const db of [as('bob'), as(null)]) {
      await assertFails(getDoc(place(db, 'alice')));
      await assertFails(getDocs(collection(db, 'learners', 'alice', 'events')));
      await assertFails(getDocs(collectionGroup(db, 'events')));
      await assertFails(setDoc(place(db, 'alice', 'eother'), good('other')));
    }
    // Nothing else in the database is anyone's to read or write.
    await assertFails(getDoc(doc(as('alice'), 'learners', 'alice')));
    await assertFails(setDoc(doc(as('alice'), 'learners', 'alice'), { name: 'Alice' }));
    await assertFails(setDoc(doc(as('alice'), 'learners', 'alice', 'other', 'eabc'), good()));
  });

  it('take the course, the day, the event as text, and the server\'s time, and nothing else', async () => {
    const alice = as('alice');
    await assertFails(setDoc(place(alice, 'alice'), { ...good(), streak: 40 }));
    await assertFails(setDoc(place(alice, 'alice'), { c: 'theory', d: day(), e: event('abc') }));
    await assertFails(setDoc(place(alice, 'alice'), { c: 'theory', e: event('abc'), t: serverTimestamp() }));
    await assertFails(setDoc(place(alice, 'alice'), { ...good(), t: Timestamp.fromMillis(Date.parse('2030-01-01')) }));
    await assertFails(setDoc(place(alice, 'alice'), { ...good(), t: Timestamp.now() }));
    await assertFails(setDoc(place(alice, 'alice'), { ...good(), c: '' }));
    await assertFails(setDoc(place(alice, 'alice'), { ...good(), c: 'x'.repeat(65) }));
    await assertFails(setDoc(place(alice, 'alice'), { ...good(), e: { id: 'abc' } }));
    await assertFails(setDoc(place(alice, 'alice'), { ...good(), e: '' }));
    await assertFails(setDoc(place(alice, 'alice'), { ...good(), e: 'x'.repeat(65537) }));
    await assertSucceeds(setDoc(place(alice, 'alice'), { ...good(), e: 'x'.repeat(65536) }));
  });

  it('take only an ID of the letters an event\'s ID is made of, after the prefix', async () => {
    const alice = as('alice');
    for (const id of ['eabc', 'e__abcdefgh__', 'eA-z_09', `e${'x'.repeat(48)}`]) await assertSucceeds(setDoc(place(alice, 'alice', id), good()));
    for (const id of ['abc', 'e', `e${'x'.repeat(49)}`, 'ea b', 'ea\nb', 'ea.b', 'eé']) await assertFails(setDoc(place(alice, 'alice', id), good()));
  });

  it('refuse a day more than two past the server\'s, so a clock set ahead stays on its own device', async () => {
    const alice = as('alice');
    for (const d of [0, 19700101, day(-400), day(1), day(2)]) await assertSucceeds(setDoc(place(alice, 'alice', `e${d}`), { ...good(), d }));
    for (const d of [day(4), day(365), 29991231, -1, 20261223.5, '20261223', null]) await assertFails(setDoc(place(alice, 'alice', 'efuture'), { ...good(), d }));
  });

  it('let an event be sent again as it was, and never changed', async () => {
    const alice = as('alice');
    await assertSucceeds(setDoc(place(alice, 'alice'), good()));
    await assertSucceeds(setDoc(place(alice, 'alice'), good()));
    await assertFails(setDoc(place(alice, 'alice'), { ...good(), e: JSON.stringify({ id: 'abc', type: 'answer', day: '2026-12-24', at: 2 }) }));
    await assertFails(setDoc(place(alice, 'alice'), { ...good(), c: 'other' }));
    await assertFails(setDoc(place(alice, 'alice'), { ...good(), d: day(-1) }));
    await assertFails(updateDoc(place(alice, 'alice'), { e: event('other') }));
    await assertFails(setDoc(place(alice, 'alice'), { streak: 40 }, { merge: true }));
  });

  it('let a learner delete their own events, as Delete account does, and nobody else\'s', async () => {
    const alice = as('alice');
    await assertSucceeds(setDoc(place(alice, 'alice'), good()));
    await assertSucceeds(setDoc(place(alice, 'alice', 'esecond'), good('second')));
    for (const db of [as('bob'), as(null)]) await assertFails(deleteDoc(place(db, 'alice')));
    await assertSucceeds(deleteDoc(place(alice, 'alice')));
    // Gone for good: a read finds nothing, and the other event is still there.
    expect((await getDoc(place(alice, 'alice'))).exists()).toBe(false);
    expect((await getDocs(collection(alice, 'learners', 'alice', 'events'))).docs.map((document) => document.id)).toEqual(['esecond']);
    // Nothing but an event is anyone's to delete.
    await assertFails(deleteDoc(doc(alice, 'learners', 'alice')));
  });
});

describe('the mark of an account on its way out', () => {
  /** The phone signed in long ago, and the laptop a moment ago, as the one that deletes has just done. */
  const [THEN, NOW] = [1_800_000_000, 1_800_009_000];
  const leaving = (authTime: number) => ({ t: authTime, at: serverTimestamp() });

  it('shuts the events to every session but the one that wrote it: no read, no new event, and nothing sent again', async () => {
    const [phone, laptop] = [session('alice', THEN), session('alice', NOW)];
    await assertSucceeds(setDoc(place(phone, 'alice'), good()));
    await assertSucceeds(setDoc(mark(laptop, 'alice'), leaving(NOW)));
    // The phone's token is still good. It gets nothing in and nothing out.
    await assertFails(setDoc(place(phone, 'alice', 'elate'), good('late')));
    await assertFails(setDoc(place(phone, 'alice'), good()));
    await assertFails(getDoc(place(phone, 'alice')));
    await assertFails(getDocs(collection(phone, 'learners', 'alice', 'events')));
    // The learner's name is an event like any other.
    await assertFails(setDoc(place(phone, 'alice', 'ename'), { c: 'learner', d: day(), e: JSON.stringify({ id: 'name', type: 'name', name: 'Sam', edit: 2, day: '2026-12-23', at: 1 }), t: serverTimestamp() }));
    // The laptop still reads what is there, which is how it finds what to erase, and erases it.
    expect((await assertSucceeds(getDocs(collection(laptop, 'learners', 'alice', 'events')))).docs.map((document) => document.id)).toEqual(['eabc']);
    await assertSucceeds(deleteDoc(place(laptop, 'alice')));
    expect((await getDocs(collection(laptop, 'learners', 'alice', 'events'))).empty).toBe(true);
    // And a session that signs in later, on any device, is as shut as the phone until the mark is gone.
    await assertFails(setDoc(place(session('alice', NOW + 60), 'alice', 'elater'), good('later')));
    // Bob is not touched by Alice's mark.
    await assertSucceeds(setDoc(place(session('bob', THEN), 'bob'), good()));
  });

  it('is written only by the account itself, with its own sign-in time and the server\'s time, and nothing else', async () => {
    const laptop = session('alice', NOW);
    for (const db of [session('bob', NOW), as(null)]) await assertFails(setDoc(mark(db, 'alice'), leaving(NOW)));
    // Not by a sign-in that is not Apple's, which the events are shut to as well.
    await assertFails(setDoc(mark(env.authenticatedContext('alice', { auth_time: NOW }).firestore() as unknown as Firestore, 'alice'), leaving(NOW)));
    // Not another session's time, which would let that session through.
    await assertFails(setDoc(mark(laptop, 'alice'), leaving(THEN)));
    await assertFails(setDoc(mark(laptop, 'alice'), { t: NOW, at: Timestamp.fromMillis(Date.now() + 86_400_000 * 365) }));
    await assertFails(setDoc(mark(laptop, 'alice'), { t: NOW }));
    await assertFails(setDoc(mark(laptop, 'alice'), { ...leaving(NOW), name: 'Alice' }));
    await assertSucceeds(setDoc(mark(laptop, 'alice'), leaving(NOW)));
    // Nobody reads it, the account among them.
    for (const db of [laptop, session('bob', NOW), as(null)]) {
      await assertFails(getDoc(mark(db, 'alice')));
      await assertFails(getDocs(collection(db, 'leaving')));
    }
  });

  it('is not taken away or written over by a device that signed in before it, and is by the session that wrote it or a later one', async () => {
    const [phone, laptop] = [session('alice', THEN), session('alice', NOW)];
    await assertSucceeds(setDoc(mark(laptop, 'alice'), leaving(NOW)));
    await assertFails(deleteDoc(mark(phone, 'alice')));
    await assertFails(setDoc(mark(phone, 'alice'), leaving(THEN)));
    await assertFails(setDoc(mark(phone, 'alice'), leaving(NOW)));
    for (const db of [session('bob', NOW + 60), as(null)]) await assertFails(deleteDoc(mark(db, 'alice')));
    // Still shut.
    await assertFails(setDoc(place(phone, 'alice'), good()));
    // A second try at the delete, after signing in again, writes it over with its own time.
    const again = session('alice', NOW + 60);
    await assertSucceeds(setDoc(mark(again, 'alice'), leaving(NOW + 60)));
    await assertSucceeds(setDoc(place(again, 'alice'), good()));
    await assertFails(setDoc(place(laptop, 'alice', 'eold'), good('old')));
    // The delete stopped and the account stays: the mark is taken away, and every session is let in again.
    await assertSucceeds(deleteDoc(mark(again, 'alice')));
    await assertSucceeds(setDoc(place(phone, 'alice', 'eback'), good('back')));
    // Taking away a mark that isn't there is no error, since the answer to the first try can be lost.
    await assertSucceeds(deleteDoc(mark(again, 'alice')));
  });

  it('shuts nobody out past a day, so one left by a delete that stopped mends itself', async () => {
    const phone = session('alice', THEN);
    // Written as the server would have a day and a minute ago, past the rules, as nothing else can.
    await env.withSecurityRulesDisabled((admin) => setDoc(doc(admin.firestore() as unknown as Firestore, 'leaving', 'alice'), { t: NOW, at: Timestamp.fromMillis(Date.now() - 86_460_000) }));
    await assertSucceeds(setDoc(place(phone, 'alice'), good()));
    await env.withSecurityRulesDisabled((admin) => setDoc(doc(admin.firestore() as unknown as Firestore, 'leaving', 'alice'), { t: NOW, at: Timestamp.fromMillis(Date.now() - 86_340_000) }));
    await assertFails(setDoc(place(phone, 'alice', 'eshut'), good('shut')));
  });
});
