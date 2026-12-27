/**
 * The server's side of sync, as the sync loop sees it. `firestore.ts` is the one the app
 * uses, and a test hands in its own. CONTRACTS.md, "Sync", has the rules.
 */
import type { CarriedEvent } from '../core/storage';

/** A place in the server's own order. The sync loop keeps it and never reads it. */
export type Cursor = string;

/** One entry a pull read. A pull hands entries back in the server's order, oldest first. */
export interface Entry {
  /** Where the entry is. A pull handed this cursor starts just after it. */
  readonly cursor: Cursor;
  /** When the server took the entry in, by the server's clock, in milliseconds. */
  readonly at: number;
  /** The event, or `null` for an entry that holds none this build can carry. */
  readonly event: CarriedEvent | null;
}

/** Why a push or a pull didn't go through. */
export type RemoteFailure =
  /** No network, or the server didn't answer in time. The next try may work. */
  | 'offline'
  /** The server said no: the account is signed out, or the rules refused what was sent. The same try again won't help. */
  | 'refused'
  /** Anything else. */
  | 'failed';

/** Thrown by a remote, so the loop can tell the three apart. */
export class RemoteError extends Error {
  /**
   * `settled` resolves once every request the remote had given up waiting for has ended, one
   * way or the other. A request that took too long is counted as offline and may still land.
   * Only deleting an account waits for it: a delete that lands late would take events sync has since counted as held.
   */
  constructor(readonly failure: RemoteFailure, cause?: unknown, readonly settled?: Promise<void>) {
    super(`Sync ${failure}`, { cause });
  }
}

export interface Remote {
  /**
   * How much of a push an event takes up, or `null` for an event this server can never
   * hold, whoever sends it. The loop never sends one, so it can't stand in the way of the rest.
   */
  weigh(event: CarriedEvent): number | null;
  /**
   * Puts events on the server, all of them or none. Resolves once the server has them, and
   * never waits for a network that isn't there. Sending one the server already holds changes
   * nothing but its place in the server's order, so other devices read it once more. Rejects with a `RemoteError`.
   */
  push(events: readonly CarriedEvent[]): Promise<void>;
  /**
   * Up to `page` entries, starting just after `after`, or from the start with `null` or with
   * a cursor it can't read. Fewer than `page` means the server has no more. Rejects with a
   * `RemoteError`.
   */
  pull(after: Cursor | null, page: number): Promise<readonly Entry[]>;
  /** The newest stamp on the server, as an entry's `at`, or `null` when it holds nothing. Rejects with a `RemoteError`. */
  latest(): Promise<number | null>;
}
