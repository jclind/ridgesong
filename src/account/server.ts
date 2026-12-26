/**
 * The server's side of an account, as the account on this device sees it: who is signed in,
 * and each account's events. `firebase.ts` is the one the app uses, and a test or a preview
 * hands in its own. CONTRACTS.md, "Accounts", has the rules.
 */
import type { Remote } from '../sync/remote';

/** Who is signed in, as whatever keeps accounts says. Every rejection is an `AccountError`. */
export interface Identity {
  /** True when `again` shows the way in once more, so a page can say so before the tap. */
  readonly asks: boolean;
  /** The ID of the account signed in on this device, or `null`. */
  current(): string | null;
  /** Calls `changed` whenever that changes: here, in another tab, or because the server ended it. Returns a function that stops it. */
  watch(changed: (account: string | null) => void): () => void;
  /** Shows the way in and resolves to the account's ID. Called inside a tap. */
  signIn(): Promise<string>;
  /** Forgets who is signed in on this device. The account itself stays. */
  signOut(): Promise<void>;
  /**
   * Asks the server whether the account signed in is still there. Resolves to false when it
   * is gone, deleted on another device or shut out, having signed out here. Rejects when the
   * server can't be asked.
   */
  confirm(): Promise<boolean>;
  /**
   * Has the learner prove once more that they are `account`, which deleting an account asks
   * for. Called inside a tap. Rejects when somebody else is signed in by then.
   */
  again(account: string): Promise<void>;
  /** Deletes `account`, after `again`. Rejects, having deleted nothing, when it is not the account signed in: another tab may have signed somebody else in. */
  remove(account: string): Promise<void>;
}

export interface Server {
  readonly identity: Identity;
  /** The events of one account, for sync. */
  remote(account: string): Remote;
  /** Deletes every event the server holds for the account. Rejects with a `RemoteError`. */
  erase(account: string): Promise<void>;
}
