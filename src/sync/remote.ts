/**
 * The server's side of sync, as the sync loop sees it. `firestore.ts` is the one the app
 * uses, and a test hands in its own. CONTRACTS.md, "Sync", has the rules.
 */
import type { CarriedEvent } from '../core/storage';

/** Where a pull stopped, in the server's own order. The sync loop keeps it and never reads it. */
export type Cursor = string;

/** What a pull brought back: the events, in the server's order, and where the next pull starts. */
export interface Pulled {
  readonly events: readonly CarriedEvent[];
  /** Where the next pull starts. The same cursor that was handed in when nothing came back. */
  readonly cursor: Cursor | null;
  /** How many entries the page held, the ones that were no event among them. Fewer than asked for means the server has no more. */
  readonly read: number;
}

/** Why a push or a pull didn't go through. */
export type RemoteFailure =
  /** No network, or the server didn't answer in time. The next try may work. */
  | 'offline'
  /** The server said no: the account is signed out, or the rules refused it. Trying again won't help until that changes. */
  | 'refused'
  /** Anything else. */
  | 'failed';

/** Thrown by a remote, so the loop can tell the three apart. */
export class RemoteError extends Error {
  constructor(readonly failure: RemoteFailure, cause?: unknown) {
    super(`Sync ${failure}`, { cause });
  }
}

export interface Remote {
  /**
   * Puts events on the server, all of them or none. Resolves once the server has them.
   * Sending one the server already holds changes nothing. Rejects with a `RemoteError`.
   */
  push(events: readonly CarriedEvent[]): Promise<void>;
  /**
   * Up to `page` entries the server got after `after`, or from the start with `null`.
   * With `overlap`, it starts a little before `after`, so an event the server took in at the
   * same moment as the last one pulled isn't missed. Rejects with a `RemoteError`.
   */
  pull(after: Cursor | null, page: number, overlap: boolean): Promise<Pulled>;
}
