/**
 * The remote on Cloud Firestore. Each event is one document, `learners/{uid}/events/e{id}`,
 * holding its course, its day as a number, the event as JSON text, and the moment the server
 * took it in. `firestore.rules` at the root of the repo says who may read and write them.
 *
 * It uses Firestore Lite, which asks the server each time and keeps no queue of its own. The
 * full client holds a write until the network is back and its promise never settles, so sync
 * could not say it was offline. The device's own log is the queue here.
 */
import { collection, deleteDoc, doc, documentId, getDocs, limit, orderBy, query, serverTimestamp, setDoc, startAfter, Timestamp, writeBatch } from 'firebase/firestore/lite';
import type { Firestore, QueryConstraint } from 'firebase/firestore/lite';
import { isLocalDate } from '../core/day';
import type { CarriedEvent } from '../core/storage';
import { RemoteError } from './remote';
import type { Cursor, Entry, Remote, RemoteFailure } from './remote';

/** How long one request may take, in milliseconds. A request that hangs on a bad network is counted as offline. */
export const TIME_LIMIT = 20_000;
/** A document's ID is this and the event's ID. Firestore keeps IDs of the shape `__x__` for itself, and an event's ID can have it. */
export const ID_PREFIX = 'e';
/** The IDs the rules take: what `newId` makes, with room to spare. An event with any other is never sent. */
const EVENT_ID = /^[A-Za-z0-9_-]{1,48}$/;
/** The most UTF-8 bytes the rules take for a course name and event text. */
export const COURSE_LIMIT = 64;
export const TEXT_LIMIT = 65536;
const utf8 = new TextEncoder();

/** The fields of one event's document. Short names, since every event is one. */
export interface EventDocument {
  /** The course. */
  readonly c: string;
  /** The event's day as a number, `20261223`, or 0 for an event with no day. The rules refuse a day more than two past the server's. */
  readonly d: number;
  /** The event as JSON text. Firestore holds no list inside a list, and an answer's keys are one, so the event goes as text. */
  readonly e: string;
  /** When the server took it in. A pull goes in this order. */
  readonly t: Timestamp;
}

/**
 * A Firestore error by its code, read from the error itself. Lite names a request that got
 * no answer `unknown`, and any answer of 400 `failed-precondition`, as for an ID the server won't take.
 */
export const failureOf = (error: unknown): RemoteFailure => {
  const code: unknown = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
  if (code === 'unknown' || code === 'unavailable' || code === 'deadline-exceeded') return 'offline';
  // Lite asks Firebase Auth for the learner's token before each request, and hands on Auth's own error when it has none to give.
  if (code === 'auth/network-request-failed') return 'offline';
  if (typeof code === 'string' && code.startsWith('auth/')) return 'refused';
  if (code === 'permission-denied' || code === 'unauthenticated' || code === 'failed-precondition' || code === 'invalid-argument' || code === 'out-of-range') return 'refused';
  return 'failed';
};

/** `request`, or a rejection like the server's own for one that takes too long. The request itself is left to end as it will. */
function limited<Value>(request: Promise<Value>, ms: number): Promise<Value> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Object.assign(new Error('The request took too long'), { code: 'deadline-exceeded' })), ms);
    request.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

/**
 * The requests on their way to each database. One that takes too long is given up on, and is
 * still on its way: nothing can call it back. Deleting an account waits for all of them.
 */
const onTheirWay = new WeakMap<Firestore, Set<Promise<unknown>>>();
function tracked<Value>(db: Firestore, request: Promise<Value>): Promise<Value> {
  const set = onTheirWay.get(db) ?? new Set<Promise<unknown>>();
  onTheirWay.set(db, set);
  set.add(request);
  const done = () => void set.delete(request);
  request.then(done, done);
  return request;
}
/** Resolves once every request on its way to `db` has ended, one way or the other. */
export const requestsSettled = (db: Firestore): Promise<void> => Promise.allSettled([...(onTheirWay.get(db) ?? [])]).then(() => {});

/** An event's day as the rules read it. Only a real date counts, as in the store, which takes no day from anything else. */
export const dayNumber = (event: CarriedEvent['event']): number => (isLocalDate(event.day) ? Number(event.day.replaceAll('-', '')) : 0);

/** A stamp read from a document, whichever copy of the SDK made it. */
function stampOf(value: unknown): Timestamp | null {
  if (typeof value !== 'object' || value === null) return null;
  const { seconds, nanoseconds } = value as { seconds?: unknown; nanoseconds?: unknown };
  if (typeof seconds !== 'number' || typeof nanoseconds !== 'number') return null;
  try {
    return new Timestamp(seconds, nanoseconds);
  } catch {
    return null;
  }
}

/** A cursor is the server's time, as seconds and nanoseconds, and the document's ID. */
const cursorOf = (time: Timestamp, id: string): Cursor => JSON.stringify([time.seconds, time.nanoseconds, id]);

/** A cursor's time and ID, or `null` for a text that is none, which a pull reads as the start. */
function readCursor(cursor: Cursor): { time: Timestamp; id: string } | null {
  try {
    const value: unknown = JSON.parse(cursor);
    if (!Array.isArray(value) || value.length !== 3) return null;
    const [seconds, nanoseconds, id]: unknown[] = value;
    // Firestore takes no ID with a slash in it, and a time that is no whole number is none it made.
    if (!Number.isInteger(seconds) || !Number.isInteger(nanoseconds) || typeof id !== 'string' || id === '' || id.includes('/')) return null;
    const time = stampOf({ seconds, nanoseconds });
    return time ? { time, id } : null;
  } catch {
    return null;
  }
}

/**
 * The one event a document holds, or `null` for a document that holds none this build can
 * carry: one the app didn't write, whose ID or day is not its event's.
 */
function eventOf(id: string, data: Record<string, unknown>): CarriedEvent | null {
  if (typeof data.c !== 'string' || data.c === '' || typeof data.e !== 'string') return null;
  try {
    const event: unknown = JSON.parse(data.e);
    if (typeof event !== 'object' || event === null || Array.isArray(event)) return null;
    const carried = event as CarriedEvent['event'];
    if (typeof carried.id !== 'string' || !EVENT_ID.test(carried.id) || ID_PREFIX + carried.id !== id || dayNumber(carried) !== data.d) return null;
    return { course: data.c, event: carried };
  } catch {
    return null;
  }
}

/** The events of the account `uid` on `db`. `timeLimit` is for a test. */
export function firestoreRemote(db: Firestore, uid: string, timeLimit = TIME_LIMIT): Remote {
  const events = collection(db, 'learners', uid, 'events');
  const ask = async <Value>(request: () => Promise<Value>): Promise<Value> => {
    try {
      return await limited(tracked(db, request()), timeLimit);
    } catch (error) {
      throw new RemoteError(failureOf(error), error);
    }
  };
  return {
    weigh({ course, event }) {
      if (!EVENT_ID.test(event.id) || course === '' || utf8.encode(course).length > COURSE_LIMIT) return null;
      try {
        const text = JSON.stringify(event);
        const bytes = utf8.encode(text).length;
        return bytes > TEXT_LIMIT ? null : bytes;
      } catch {
        return null;
      }
    },
    push(list) {
      return ask(() => {
        const batch = writeBatch(db);
        for (const { course, event } of list) batch.set(doc(events, ID_PREFIX + event.id), { c: course, d: dayNumber(event), e: JSON.stringify(event), t: serverTimestamp() });
        return batch.commit();
      });
    },
    async pull(after, page): Promise<readonly Entry[]> {
      const from = after === null ? null : readCursor(after);
      const order: QueryConstraint[] = [orderBy('t'), orderBy(documentId())];
      if (from) order.push(startAfter(from.time, from.id));
      const snapshot = await ask(() => getDocs(query(events, ...order, limit(page))));
      return snapshot.docs.map((document) => {
        const data = document.data();
        const time = stampOf(data.t);
        // The rules put the server's time on every document. One with none has no place in the order, and a pull that passed it by could not tell its end.
        if (!time) throw new RemoteError('failed');
        return { cursor: cursorOf(time, document.id), at: time.toMillis(), event: eventOf(document.id, data) };
      });
    },
    async latest() {
      const snapshot = await ask(() => getDocs(query(events, orderBy('t', 'desc'), limit(1))));
      const time = stampOf(snapshot.docs[0]?.data().t);
      return time ? time.toMillis() : null;
    },
  };
}

/** Where the mark of an account on its way out is kept: `leaving/{uid}`. */
export const LEAVING = 'leaving';

/**
 * Marks the account `uid` as on its way out, which Delete account does before it erases anything. From then on the
 * rules shut the account's events to every session but this one, so a device that is still signed in, whose token is
 * good for up to an hour, can put nothing back. `authTime` is when this session signed in, in seconds, as its token
 * says. The mark holds that and the server's time, and nothing else. Rejects with a `RemoteError`.
 */
export async function markLeaving(db: Firestore, uid: string, authTime: number, timeLimit = TIME_LIMIT): Promise<void> {
  // A request given up on may still be on its way, one that takes a mark away among them. It lands first.
  await requestsSettled(db);
  try {
    await limited(tracked(db, setDoc(doc(db, LEAVING, uid), { t: authTime, at: serverTimestamp() })), timeLimit);
  } catch (error) {
    throw new RemoteError(failureOf(error), error, requestsSettled(db));
  }
}

/** Takes the mark away, for an account whose delete stopped and that still stands. One that isn't there is no error. Rejects with a `RemoteError`. */
export async function liftLeaving(db: Firestore, uid: string, timeLimit = TIME_LIMIT): Promise<void> {
  try {
    await limited(tracked(db, deleteDoc(doc(db, LEAVING, uid))), timeLimit);
  } catch (error) {
    throw new RemoteError(failureOf(error), error, requestsSettled(db));
  }
}

/** How many documents one pass of `eraseEvents` deletes. A batch holds 500 at most. */
export const ERASE_BATCH = 400;

/**
 * Deletes every event the server holds for the account `uid`, a batch at a time, until a
 * read finds none. Only Delete account calls it, and the rules let only the owner. Rejects
 * with a `RemoteError`, having deleted the batches before the one that failed. A request that
 * took too long may still land, and the error's `settled` says when none is left on its way.
 */
export async function eraseEvents(db: Firestore, uid: string, timeLimit = TIME_LIMIT, size = ERASE_BATCH): Promise<void> {
  const events = collection(db, 'learners', uid, 'events');
  // A push that was given up on may still be on its way. It lands first, so it can't land after.
  await requestsSettled(db);
  for (;;) {
    try {
      const snapshot = await limited(tracked(db, getDocs(query(events, limit(size)))), timeLimit);
      if (snapshot.empty) return;
      const batch = writeBatch(db);
      for (const document of snapshot.docs) batch.delete(document.ref);
      await limited(tracked(db, batch.commit()), timeLimit);
    } catch (error) {
      // A delete given up on may still land. Whoever goes on from here waits for `settled` first.
      throw new RemoteError(failureOf(error), error, requestsSettled(db));
    }
  }
}
