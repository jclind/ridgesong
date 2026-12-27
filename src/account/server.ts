/**
 * The server's side of an account, as the account on this device sees it: who is signed in,
 * and each account's events. `firebase.ts` is the one the app uses, and a test or a preview
 * hands in its own. CONTRACTS.md, "Accounts", has the rules.
 */
import type { Remote } from '../sync/remote';

/** What the server says of the account signed in. Only `gone` says the account itself is no more. */
export type Standing = 'stands' | 'gone' | 'ended';

/** Who is signed in, as whatever keeps accounts says. Every rejection is an `AccountError`. */
export interface Identity {
  /** True when `again` shows the way in once more, so a page can say so before the tap. */
  readonly asks: boolean;
  /** The ID of the account signed in on this device, or `null`. */
  current(): string | null;
  /**
   * The account whose saved session this side dropped as it loaded, because the server said then that there is no such
   * user, or `null`. Firebase asks about the session it saved as it starts, and drops one it can't renew before anything
   * here can ask. So this is the server's word that an account is gone, for a page that opens with nobody signed in.
   * Left out, a side that drops nobody as it loads.
   */
  goneAtStart?(): string | null;
  /** Calls `changed` whenever that changes: here, in another tab, or because the server ended it. Returns a function that stops it. */
  watch(changed: (account: string | null) => void): () => void;
  /** Shows the way in and resolves to the account's ID. Called inside a tap. */
  signIn(): Promise<string>;
  /** Forgets who is signed in on this device. The account itself stays. */
  signOut(): Promise<void>;
  /**
   * Asks the server whether the account signed in is still there. `stands`: it is. `gone`:
   * the server says there is no such user. `ended`: the session is over for another reason,
   * such as a token that has run out or an account shut out, or there is none on this device.
   * The account may well still exist then. With either of the last two it has signed out
   * here. Rejects when the server can't be asked.
   */
  confirm(): Promise<Standing>;
  /**
   * Has the learner prove once more that they are `account`, which deleting an account asks
   * for. Called inside a tap. Rejects when somebody else is signed in by then.
   */
  again(account: string): Promise<void>;
  /**
   * Tells whoever signed the learner in that the app's access is over, with what `again` handed back. Apple asks it of
   * any app that deletes an account. It comes before anything of the account is erased: when it rejects, nothing has
   * changed, the account stands with all it holds, and the next try calls `again` first. A way in with nobody to tell resolves.
   */
  revoke(account: string): Promise<void>;
  /** Deletes `account`, after `again` and `revoke`. Rejects, having deleted nothing, when it is not the account signed in: another tab may have signed somebody else in. */
  remove(account: string): Promise<void>;
}

export interface Server {
  readonly identity: Identity;
  /** The events of one account, for sync. */
  remote(account: string): Remote;
  /**
   * Marks the account as being deleted, which a delete does before it erases anything. From then on the server takes
   * nothing more for the account from any device: one that is still signed in holds a token that is good for up to an
   * hour, and could otherwise put events back while they are erased or after the account is gone. The mark is never
   * taken away, so from here the account can only be finished deleting. An account already marked is left as it is.
   * Rejects with a `RemoteError`, or an `AccountError` when `account` is not who is signed in.
   */
  mark(account: string): Promise<void>;
  /** True when the account is marked as being deleted. Rejects with a `RemoteError`. */
  marked(account: string): Promise<boolean>;
  /** Deletes every event the server holds for the account. Rejects with a `RemoteError`. */
  erase(account: string): Promise<void>;
}
