/**
 * A stand-in for one account's events on a server, for the sync loop's tests. It keeps each
 * event once, stamps it with its own clock, and hands entries back in stamp order, as
 * Firestore does. `world.now` is that clock, and a test moves it by hand. Two accounts
 * handed one `world` are on one server, with one clock.
 */
import type { CarriedEvent } from '../../src/core/storage';
import { RemoteError } from '../../src/sync/remote';
import type { Entry, Remote, RemoteFailure } from '../../src/sync/remote';

interface Held {
  readonly id: string;
  readonly course: string;
  readonly text: string;
  /** The stamp. */
  at: number;
  /** The order two entries with one stamp come back in. */
  order: number;
  /** A read sees the entry from this moment on. Later than `at` for a write that was slow to land. */
  shown: number;
}

export function account(start = Date.parse('2026-12-23T15:00:00Z'), world: { now: number } = { now: start }) {
  const held: Held[] = [];
  let order = 0;
  let down: RemoteFailure | null = null;
  /** `pullsLeft`: every pull after that many fails. `lag`: how long after its stamp the next writes are shown. */
  const limits = { pullsLeft: Infinity, lag: 0 };
  /** IDs the server refuses, and IDs it can never hold. */
  const refuses = new Set<string>();
  const unfit = new Set<string>();
  /** The size of each push that reached the server, each one a refused one too, and how many entries pulls have read. */
  const calls = { pushes: [] as number[], refusals: 0, read: 0, pulls: 0, latest: 0 };
  const shown = () => held.filter((entry) => entry.shown <= world.now).sort((a, b) => a.at - b.at || a.order - b.order);
  const remote = (): Remote => ({
    weigh: ({ event }) => (unfit.has(event.id) ? null : JSON.stringify(event).length),
    async push(list) {
      if (down) throw new RemoteError(down);
      calls.pushes.push(list.length);
      if (list.some(({ event }) => refuses.has(event.id))) {
        calls.refusals += 1;
        throw new RemoteError('refused');
      }
      for (const { course, event } of list) {
        const before = held.find(({ id }) => id === event.id);
        // Sent again, an event keeps its text and takes a new stamp.
        if (before) Object.assign(before, { at: world.now, order: order++, shown: world.now + limits.lag });
        else held.push({ id: event.id, course, text: JSON.stringify(event), at: world.now, order: order++, shown: world.now + limits.lag });
      }
    },
    async pull(after, page): Promise<readonly Entry[]> {
      if (down || limits.pullsLeft <= 0) throw new RemoteError(down ?? 'offline');
      limits.pullsLeft -= 1;
      calls.pulls += 1;
      const [at, place] = after === null ? [-Infinity, -Infinity] : after.split('.').map(Number);
      const slice = shown()
        .filter((entry) => entry.at > (at as number) || (entry.at === at && entry.order > (place as number)))
        .slice(0, page);
      calls.read += slice.length;
      return slice.map((entry) => ({ cursor: `${entry.at}.${entry.order}`, at: entry.at, event: { course: entry.course, event: JSON.parse(entry.text) as CarriedEvent['event'] } }));
    },
    async latest() {
      if (down) throw new RemoteError(down);
      calls.latest += 1;
      return shown().at(-1)?.at ?? null;
    },
  });
  return { world, held, calls, limits, refuses, unfit, remote, fail: (failure: RemoteFailure | null) => void (down = failure) };
}

export type Account = ReturnType<typeof account>;
