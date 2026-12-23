/**
 * The remote on Cloud Firestore. Each event is one document, `learners/{uid}/events/{id}`,
 * holding its course, the event as JSON text, and the moment the server took it in.
 * `firestore.rules` at the root of the repo says who may read and write them.
 */
import { Timestamp, collection, doc, documentId, getDocsFromServer, limit, orderBy, query, serverTimestamp, startAfter, writeBatch } from 'firebase/firestore';
import type { Firestore, QueryConstraint } from 'firebase/firestore';
import type { CarriedEvent } from '../core/storage';
import { RemoteError } from './remote';
import type { Cursor, Pulled, Remote, RemoteFailure } from './remote';

/** How far back a pull that overlaps starts, in seconds: well past any gap between the server's clock and the order it commits in. */
export const OVERLAP_SECONDS = 60;

/** The fields of one event's document. Short names, since every event is one. */
export interface EventDocument {
  /** The course. */
  readonly c: string;
  /** The event as JSON text. Firestore holds no list inside a list, and an answer's keys are one, so the event goes as text. */
  readonly e: string;
  /** When the server took it in. A pull goes in this order. */
  readonly t: Timestamp;
}

/** A Firestore error by its code. Read from the error itself, since a second copy of the SDK throws errors of its own class. */
const failureOf = (error: unknown): RemoteFailure => {
  const code: unknown = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
  if (code === 'unavailable' || code === 'deadline-exceeded') return 'offline';
  if (code === 'permission-denied' || code === 'unauthenticated') return 'refused';
  return 'failed';
};

/** A cursor is the server's time, as seconds and nanoseconds, and the last document's ID. */
const cursorOf = (time: Timestamp, id: string): Cursor => `${time.seconds}.${time.nanoseconds}.${id}`;

function readCursor(cursor: Cursor): { time: Timestamp; id: string } | null {
  const match = /^(-?\d+)\.(\d+)\.(.+)$/.exec(cursor);
  if (!match) return null;
  return { time: new Timestamp(Number(match[1]), Number(match[2])), id: match[3] ?? '' };
}

/** The one event a document holds, or `null` for a document that holds none this build can carry. */
function eventOf(data: Record<string, unknown>): CarriedEvent | null {
  if (typeof data.c !== 'string' || data.c === '' || typeof data.e !== 'string') return null;
  try {
    const event: unknown = JSON.parse(data.e);
    if (typeof event !== 'object' || event === null || Array.isArray(event) || typeof (event as { id?: unknown }).id !== 'string') return null;
    return { course: data.c, event: event as CarriedEvent['event'] };
  } catch {
    return null;
  }
}

/** The events of the account `uid` on `db`. */
export function firestoreRemote(db: Firestore, uid: string): Remote {
  const events = collection(db, 'learners', uid, 'events');
  return {
    async push(list) {
      const batch = writeBatch(db);
      for (const { course, event } of list) batch.set(doc(events, event.id), { c: course, e: JSON.stringify(event), t: serverTimestamp() });
      try {
        await batch.commit();
      } catch (error) {
        throw new RemoteError(failureOf(error), error);
      }
    },
    async pull(after, page, overlap): Promise<Pulled> {
      const from = after === null ? null : readCursor(after);
      const order: QueryConstraint[] = [orderBy('t'), orderBy(documentId())];
      if (from && overlap) order.push(startAfter(new Timestamp(from.time.seconds - OVERLAP_SECONDS, from.time.nanoseconds)));
      else if (from) order.push(startAfter(from.time, from.id));
      let snapshot;
      try {
        snapshot = await getDocsFromServer(query(events, ...order, limit(page)));
      } catch (error) {
        throw new RemoteError(failureOf(error), error);
      }
      const pulled: CarriedEvent[] = [];
      let cursor = after;
      for (const document of snapshot.docs) {
        const data = document.data();
        const event = eventOf(data);
        if (event) pulled.push(event);
        if (data.t instanceof Timestamp) cursor = cursorOf(data.t, document.id);
      }
      return { events: pulled, cursor, read: snapshot.size };
    },
  };
}
